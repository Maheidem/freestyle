// Prototype snapshot: a standalone HTML copy of one real Openstyle screen.
//
// Run from the repo root, through the Test Runner (live-testing skill):
//   scripts/test-runner/run.sh "$PWD" -- node scripts/prototype-snapshot/snapshot.mjs \
//     --out /tmp/proto-snap --name meeting [--theme dark|light] [--size 1440x900] \
//     [--route /meetings] [--click "button:Summary instructions"] \
//     [--setting meeting_summary_instructions=@file.txt]
//
// The run is isolated: its own server on 127.0.0.1:8791, a throwaway profile
// and HOME in a temp dir, fictional seed data (site-captures seed plus the
// extra folders below). It writes into --out:
//   <name>.html       standalone page: DOM + all CSS + fonts/images as data: URIs
//   <name>.frag.html  the same DOM as a fragment (wrapper div), assets as files
//   <name>.css        the scoped CSS, asset urls relative (assets/<file>)
//   assets/           fonts and images that the CSS and DOM use
//   <name>.real.png   CDP screenshot of the real app window
//   <name>.snap.png   screenshot of <name>.html, rendered by the same Electron
//   <name>.diff.png   changed pixels in red
// and prints one line: "DIFF <name> exact=<pct>% over16=<pct>% size=WxH".
//
// See .claude/skills/prototype-snapshot/SKILL.md.
//
// The work lives in scripts/proto/lib/ (shared with `pnpm proto`).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { seedDemo } from "../proto/lib/demo-seed.mjs";
import { pixelDiff } from "../proto/lib/diff.mjs";
import {
  BACKDROPS,
  gotoRoute,
  launchDashboard,
  missingBuild,
  prepareShot,
  renderOffscreen,
  sleep,
  startIsolated,
} from "../proto/lib/isolated-app.mjs";
import { writeOutputs } from "../proto/lib/outputs.mjs";
import { SERIALIZE } from "../proto/lib/serialize.mjs";

const { values: opt } = parseArgs({
  options: {
    out: { type: "string" },
    name: { type: "string", default: "screen" },
    theme: { type: "string", default: "dark" },
    size: { type: "string", default: "1440x900" },
    route: { type: "string", default: "/meetings" },
    click: { type: "string", multiple: true, default: [] },
    setting: { type: "string", multiple: true, default: [] },
  },
});
if (!opt.out) {
  console.error("missing --out <dir>");
  process.exit(1);
}
const [W, H] = opt.size.split("x").map(Number);
const OUT = resolve(opt.out);
mkdirSync(join(OUT, "assets"), { recursive: true });
const PORT = 8791;
const BACKDROP = opt.theme === "dark" ? BACKDROPS.dark : BACKDROPS.light;

for (const f of missingBuild()) {
  console.error(`missing build output: ${f} (live-testing skill, Build)`);
  process.exit(1);
}
const say = (m) => console.log(`[prototype-snapshot] ${m}`);

// Cleanup runs on exit (registered by the lib); signals exit through it.
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => process.exit(130));
setTimeout(() => {
  console.error("watchdog: 4 minutes passed, aborting");
  process.exit(3);
}, 240000).unref();

// --setting key=value (value "@file" reads the file).
const settingsRows = opt.setting.map((s) => {
  const eq = s.indexOf("=");
  const value = s.slice(eq + 1);
  return [
    s.slice(0, eq),
    value.startsWith("@") ? readFileSync(value.slice(1), "utf8") : value,
  ];
});
const iso = await startIsolated({ port: PORT, seed: seedDemo, settingsRows });
say("isolated server and fictional data ready");

const { app, dash, sizeAndFocus, close } = await launchDashboard(iso, {
  W,
  H,
});
let result;
let snapPng;
try {
  await gotoRoute(dash, { theme: opt.theme, route: opt.route });
  for (const c of opt.click) {
    const i = c.indexOf(":");
    const role = c.slice(0, i);
    const name = c.slice(i + 1);
    await dash
      .getByRole(role, { name, exact: true })
      .first()
      .click({ timeout: 15000 });
    await sleep(1200);
  }
  await sizeAndFocus();
  await prepareShot(dash, { W, H, backdrop: BACKDROP });
  await dash.screenshot({ path: join(OUT, `${opt.name}.real.png`) });
  result = await dash.evaluate(SERIALIZE, { W, H, backdrop: BACKDROP });
  const { standalonePath } = writeOutputs(result, {
    outDir: OUT,
    name: opt.name,
    backdrop: BACKDROP,
  });
  snapPng = await renderOffscreen(app, standalonePath, W, H);
} finally {
  await close();
}
writeFileSync(join(OUT, `${opt.name}.snap.png`), snapPng);

const diff = pixelDiff(
  join(OUT, `${opt.name}.real.png`),
  join(OUT, `${opt.name}.snap.png`),
  join(OUT, `${opt.name}.diff.png`),
);
for (const n of result.notes) say(`note: ${n}`);
say(
  `css ${Math.round(result.css.length / 1024)} KB, fragment ${Math.round(result.frag.length / 1024)} KB, ${result.assets.length} assets`,
);
console.log(`DIFF ${opt.name} ${diff.line} size=${W}x${H}`);
process.exit(0);
