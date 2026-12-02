// The app half of `pnpm proto` (specs/proto-tool.md "Run pipeline",
// "Inspect outline"): start the isolated app, reach each state, capture the
// current screen, apply the mock edits, capture the proposed screen, gate
// the fidelity of the copy, and write compare.png, review.html, summary.txt,
// run.log and manifest.json. `inspect` prints the outline of one state.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { PROTO_ROOT, parseArgs, REPO } from "./cli.mts";
import { compileInteractions } from "./compile.mts";
import { APPLY_EDITS, toPageEdits } from "./edits.mts";
import { formatError, ProtoError } from "./errors.mts";
import { assertFreshBuild, BUILD_COMMANDS } from "./freshness.mts";
import { composeGrid, pixelDiff } from "./lib/diff.mjs";
import {
  BACKDROPS,
  freePort,
  gotoRoute,
  launchDashboard,
  prepareShot,
  renderOffscreen,
  sleep,
  startIsolated,
} from "./lib/isolated-app.mjs";
import { writeOutputs } from "./lib/outputs.mjs";
import { SERIALIZE } from "./lib/serialize.mjs";
import {
  collectOutline,
  formatInspectStdout,
  formatOutline,
  type OutlineData,
} from "./outline.mts";
import {
  type Page,
  resolveOne,
  type StampEntry,
  stampTargets,
} from "./resolve.mts";
import { buildReviewHtml, type ReviewFrame } from "./review.mts";
import { loadSeed, SCENARIOS } from "./scenarios/index.mts";
import { loadSpec, type Spec, type Step, type Target } from "./spec.mts";
import { FIDELITY_LIMIT, type FrameResult, formatSummary } from "./summary.mts";
import {
  actionTargets,
  assignTargetIds,
  type TargetIds,
  targetKey,
} from "./targets.mts";

const WATCHDOG_MS = 10 * 60_000;
const TOPIC_RE = /^[a-z][a-z0-9-]*$/;
type Theme = "dark" | "light";

/** Full log in `<out>/run.log`; `say` also prints to stdout. */
function makeLog(file: string) {
  const log = (m: string) =>
    appendFileSync(file, `${new Date().toISOString().slice(11, 19)} ${m}\n`);
  return {
    log,
    say: (m: string) => {
      log(m);
      console.log(m);
    },
  };
}
type Log = ReturnType<typeof makeLog>;

function startWatchdog(log: Log): void {
  setTimeout(() => {
    log.say(
      formatError({
        where: "watchdog",
        what: "10 minutes passed, aborting",
        fix: "fewer states or themes; see out/run.log",
      }),
    );
    process.exit(1);
  }, WATCHDOG_MS).unref();
  for (const sig of ["SIGINT", "SIGTERM"] as const)
    process.on(sig, () => process.exit(130));
}

function loadValidSpec(topic: string): Spec {
  if (!TOPIC_RE.test(topic))
    throw new ProtoError(1, "cli", `bad topic '${topic}'`, "e.g. my-topic");
  const res = loadSpec(join(PROTO_ROOT, topic));
  if (res.ok) return res.spec;
  for (const e of res.errors) console.error(e);
  throw new ProtoError(
    2,
    "spec.yaml",
    `${res.errors.length} spec error(s)`,
    `fix them, then pnpm proto check ${topic}`,
  );
}

type App = Awaited<ReturnType<typeof launchDashboard>> & {
  dash: Page & {
    screenshot(o: { path: string }): Promise<Buffer>;
    keyboard: { press(k: string): Promise<void> };
  };
};

/** Isolated server on a free port + seeded scenario + the built app. */
async function withApp<R>(
  o: {
    scenario: string;
    settings: Record<string, string>;
    W: number;
    H: number;
    log: Log;
  },
  fn: (app: App) => Promise<R>,
): Promise<R> {
  const seed = await loadSeed(o.scenario);
  if (!seed)
    throw new ProtoError(
      2,
      "scenario",
      `unknown scenario '${o.scenario}'`,
      `use one of: ${SCENARIOS.map((s) => s.id).join(", ")}`,
    );
  const port = await freePort();
  const iso = await startIsolated({
    port,
    seed,
    settingsRows: Object.entries(o.settings),
  });
  o.log.log(`server on 127.0.0.1:${port}, scenario ${o.scenario}`);
  try {
    const app = (await launchDashboard(iso, { W: o.W, H: o.H })) as App;
    try {
      return await fn(app);
    } finally {
      await app.close();
    }
  } finally {
    iso.stop();
  }
}

async function runSteps(
  dash: App["dash"],
  steps: Step[],
  where: string,
): Promise<void> {
  for (const [j, s] of steps.entries()) {
    const at = `${where} steps[${j}]`;
    if (s.click) await (await resolveOne(dash, s.click, at)).click();
    else if (s.hover) await (await resolveOne(dash, s.hover, at)).hover();
    else if (s.fill)
      await (await resolveOne(dash, s.fill.target, at)).fill(s.fill.value);
    else if (s.press) await dash.keyboard.press(s.press);
    else if (s.wait !== undefined) await sleep(s.wait);
    else if (s.waitFor) await resolveOne(dash, s.waitFor, at, 10000);
    await sleep(s.wait !== undefined || s.waitFor ? 0 : 700);
  }
}

/** Reach a state from a fresh route load: theme, reload, route, steps. */
async function reachState(
  app: App,
  o: { theme: Theme; route: string; steps: Step[]; where: string },
): Promise<void> {
  await gotoRoute(app.dash, { theme: o.theme, route: o.route });
  await runSteps(app.dash, o.steps, o.where);
  await app.sizeAndFocus();
}

/** Edit targets of one state (required) + every interaction target (optional). */
function stampEntries(spec: Spec, state: string, ids: TargetIds): StampEntry[] {
  const byId = new Map<string, StampEntry>();
  const add = (t: Target, where: string, required: boolean) => {
    const id = ids.get(targetKey(t))?.id;
    if (!id) return;
    const had = byId.get(id);
    if (!had || (required && !had.required))
      byId.set(id, { id, target: t, where, required });
  };
  spec.edits.forEach((e, i) => {
    if (!e.states || e.states.includes(state))
      add(e.target, `state ${state} edits[${i}]`, true);
  });
  spec.interactions.forEach((it, i) => {
    const where = `state ${state} interactions[${i}]`;
    const trig = it.on.click ?? it.on.input ?? it.on.change;
    if (trig) add(trig, where, false);
    for (const a of it.do)
      for (const t of actionTargets(a)) add(t, where, false);
  });
  return [...byId.values()];
}
type Capture = FrameResult & {
  lost: number[];
  stamped: Record<string, number>;
  css: string;
  fragment: string;
  files: Record<"current" | "proposed" | "snap" | "diff", string>;
};

async function captureState(
  app: App,
  o: {
    spec: Spec;
    ids: TargetIds;
    state: { id: string; steps: Step[] };
    theme: Theme;
    frames: string;
    log: Log;
  },
): Promise<Capture> {
  const { spec, ids, state, theme, frames, log } = o;
  const { width: W, height: H } = spec.size;
  const name = `${state.id}.${theme}`;
  const backdrop = BACKDROPS[theme];
  const where = `state ${state.id} (${theme})`;
  await reachState(app, {
    theme,
    route: spec.route,
    steps: state.steps,
    where: `state ${state.id}`,
  });
  const entries = stampEntries(spec, state.id, ids);
  const stamped = await stampTargets(app.dash, entries);
  log.log(`${name}: stamped ${JSON.stringify(stamped)}`);
  await prepareShot(app.dash, { W, H, backdrop });

  const files = {
    current: join(frames, `${name}.current.png`),
    proposed: join(frames, `${name}.proposed.png`),
    snap: join(frames, `${name}.snap.png`),
    diff: join(frames, `${name}.diff.png`),
  };
  await app.dash.screenshot({ path: files.current });
  const cur = await app.dash.evaluate(SERIALIZE, { W, H, backdrop });
  for (const n of cur.notes) log.log(`${name} current note: ${n}`);
  const curOut = writeOutputs(cur, {
    outDir: frames,
    name: `${name}.current`,
    backdrop,
  });

  const edits = toPageEdits(spec.edits, state.id, ids);
  const res = (await app.dash.evaluate(APPLY_EDITS, edits)) as {
    lost: number[];
    missing: number[];
  };
  // Targets that exist only inside edit-inserted HTML get their ids now.
  const restamped = await stampTargets(
    app.dash,
    entries.map((e) => ({ ...e, required: false })),
    { keep: true },
  );
  log.log(
    `${name}: ${edits.length} edit(s), lost ${JSON.stringify(res.lost)}, restamped ${JSON.stringify(restamped)}`,
  );
  await sleep(400);
  await app.dash.screenshot({ path: files.proposed });
  const pro = await app.dash.evaluate(SERIALIZE, { W, H, backdrop });
  const proOut = writeOutputs(pro, {
    outDir: frames,
    name: `${name}.proposed`,
    backdrop,
  });

  writeFileSync(
    files.snap,
    await renderOffscreen(app.app, curOut.standalonePath, W, H),
  );
  const diff = pixelDiff(files.current, files.snap, files.diff);
  log.log(`${name}: fidelity ${diff.line}`);
  if (!Number.isFinite(diff.over16))
    throw new ProtoError(
      1,
      where,
      `pixel diff failed: ${diff.line}`,
      "python3 with Pillow must be installed",
    );
  return {
    state: state.id,
    theme,
    exact: diff.exact,
    over16: diff.over16,
    pass: diff.over16 < FIDELITY_LIMIT,
    edits: edits.length,
    lost: [...res.lost, ...res.missing],
    stamped,
    css: curOut.cssInline,
    fragment: proOut.fragInline,
    files,
  };
}

const dataUrl = (png: string) =>
  `data:image/png;base64,${readFileSync(png).toString("base64")}`;

function git(args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: REPO, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

function runBuild(log: Log): void {
  log.say(`building: ${BUILD_COMMANDS}`);
  const r = spawnSync("bash", ["-c", BUILD_COMMANDS], {
    cwd: REPO,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  log.log(`${r.stdout ?? ""}${r.stderr ?? ""}`);
  if (r.status !== 0)
    throw new ProtoError(
      1,
      "build",
      `build failed (exit ${r.status})`,
      "see out/run.log",
    );
}

/** `pnpm proto run <topic> [--theme dark|light] [--state id] [--build]` */
export async function runCommand(args: string[]): Promise<number> {
  const { pos, opts } = parseArgs(args);
  const topic = pos[0] ?? "";
  const spec = loadValidSpec(topic);
  const dir = join(PROTO_ROOT, topic);
  const out = join(dir, "out");
  const frames = join(out, "frames");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const log = makeLog(join(out, "run.log"));
  startWatchdog(log);
  try {
    return await run(spec, { dir, out, frames, opts, log });
  } catch (e) {
    if (e instanceof ProtoError) log.log(formatError(e));
    else log.log(String((e as Error)?.stack ?? e));
    throw e;
  }
}

async function run(
  spec: Spec,
  o: {
    dir: string;
    out: string;
    frames: string;
    opts: Record<string, string | true>;
    log: Log;
  },
): Promise<number> {
  const { dir, out, frames, opts, log } = o;
  if (opts.build) runBuild(log);
  assertFreshBuild(REPO);
  const themes = spec.themes.filter(
    (t) => typeof opts.theme !== "string" || t === opts.theme,
  ) as Theme[];
  const states = spec.states.filter(
    (s) => typeof opts.state !== "string" || s.id === opts.state,
  );
  if (!themes.length || !states.length)
    throw new ProtoError(
      1,
      "cli",
      `no ${themes.length ? "state" : "theme"} matches --${themes.length ? "state" : "theme"}`,
      `use one of: ${(themes.length ? spec.states.map((s) => s.id) : spec.themes).join(", ")}`,
    );
  const ids = assignTargetIds(spec);
  log.log(
    `run ${spec.topic}: ${states.length} state(s) × ${themes.length} theme(s), size ${spec.size.width}x${spec.size.height}`,
  );

  const caps: Capture[] = await withApp(
    {
      scenario: spec.scenario,
      settings: spec.settings,
      W: spec.size.width,
      H: spec.size.height,
      log,
    },
    async (app) => {
      const list: Capture[] = [];
      for (const theme of themes)
        for (const state of states)
          list.push(
            await captureState(app, { spec, ids, state, theme, frames, log }),
          );
      return list;
    },
  );

  const warnings: string[] = [];
  for (const c of caps)
    for (const i of c.lost)
      warnings.push(
        `edit lost on re-render: edits[${i}] (${c.state}.${c.theme})`,
      );
  // `all: true` can hit more than the author meant (same class elsewhere).
  spec.edits.forEach((e, i) => {
    const id = e.target.all ? ids.get(targetKey(e.target))?.id : undefined;
    if (!id) return;
    const hits = caps
      .filter((c) => !e.states || e.states.includes(c.state))
      .map((c) => `${c.stamped[id] ?? 0} in ${c.state}.${c.theme}`);
    if (hits.length)
      warnings.push(
        `edits[${i}] all: true matched ${hits.join(", ")}; check compare.png for extra hits`,
      );
  });
  const css = caps[0].css;
  const odd = caps.filter((c) => c.css !== css);
  if (odd.length)
    warnings.push(
      `CSS differs in ${odd.map((c) => `${c.state}.${c.theme}`).join(", ")}; review.html uses the CSS of ${caps[0].state}.${caps[0].theme}`,
    );

  const rel = (p: string) => relative(REPO, p);
  const comparePng = join(out, "compare.png");
  composeGrid({
    rows: caps.map((c) => ({
      label: `${c.state} · ${c.theme}`,
      current: c.files.current,
      proposed: c.files.proposed,
    })),
    out: comparePng,
  });

  const config = compileInteractions(spec, ids);
  const captured = states.map((s) => s.id);
  const scriptFile = spec.script ? join(dir, spec.script) : null;
  const reviewFrames: ReviewFrame[] = caps.map((c) => ({
    state: c.state,
    theme: c.theme,
    current: dataUrl(c.files.current),
    proposed: dataUrl(c.files.proposed),
    fragment: c.fragment,
  }));
  const reviewHtml = join(out, "review.html");
  writeFileSync(
    reviewHtml,
    buildReviewHtml({
      topic: spec.topic,
      title: spec.title,
      acceptance: spec.acceptance,
      states: captured,
      themes,
      size: spec.size,
      frames: reviewFrames,
      css,
      runtime: readFileSync(new URL("./runtime.js", import.meta.url), "utf8"),
      config: { ...config, states: captured, initial: captured[0] },
      script: scriptFile ? readFileSync(scriptFile, "utf8") : undefined,
    }),
  );

  const specText = readFileSync(join(dir, "spec.yaml"));
  const frameResults: FrameResult[] = caps.map(
    ({ state, theme, exact, over16, pass, edits }) => ({
      state,
      theme,
      exact,
      over16,
      pass,
      edits,
    }),
  );
  writeFileSync(
    join(out, "manifest.json"),
    `${JSON.stringify(
      {
        topic: spec.topic,
        createdAt: new Date().toISOString(),
        commit: git(["rev-parse", "HEAD"]),
        dirty: git(["status", "--porcelain"]) !== "",
        specSha256: createHash("sha256").update(specText).digest("hex"),
        scenario: spec.scenario,
        route: spec.route,
        size: spec.size,
        fidelityLimitOver16: FIDELITY_LIMIT,
        frames: caps.map((c) => ({
          state: c.state,
          theme: c.theme,
          exact: c.exact,
          over16: c.over16,
          pass: c.pass,
          edits: c.edits,
          lostEdits: c.lost,
          files: Object.fromEntries(
            Object.entries(c.files).map(([k, v]) => [k, rel(v)]),
          ),
        })),
        warnings,
      },
      null,
      2,
    )}\n`,
  );

  const summary = formatSummary({
    topic: spec.topic,
    title: spec.title,
    frames: frameResults,
    warnings,
    outputs: [rel(comparePng), rel(reviewHtml), rel(join(out, "run.log"))],
    acceptance: spec.acceptance,
  });
  writeFileSync(join(out, "summary.txt"), `${summary}\n`);
  log.log(summary);
  console.log(summary);

  const failed = caps.filter((c) => !c.pass);
  if (failed.length)
    throw new ProtoError(
      4,
      `fidelity ${failed.map((c) => `${c.state}.${c.theme}`).join(", ")}`,
      `over16 ${failed.map((c) => `${c.over16.toFixed(3)}%`).join(", ")} ≥ ${FIDELITY_LIMIT}%`,
      `the copy differs from the app; see ${failed.map((c) => rel(c.files.diff)).join(", ")} (scrolled or animated content is the usual cause)`,
    );
  return 0;
}

/**
 * `pnpm proto inspect <topic> [--state id]` or
 * `pnpm proto inspect --scenario s --route r`.
 */
export async function inspectCommand(args: string[]): Promise<number> {
  const { pos, opts } = parseArgs(args);
  const topic = pos[0];
  let o: {
    scenario: string;
    route: string;
    theme: Theme;
    W: number;
    H: number;
    settings: Record<string, string>;
    state: { id: string; steps: Step[] };
    out: string;
  };
  if (topic) {
    const spec = loadValidSpec(topic);
    const want = typeof opts.state === "string" ? opts.state : undefined;
    const state = want
      ? spec.states.find((s) => s.id === want)
      : spec.states[0];
    if (!state)
      throw new ProtoError(
        1,
        "inspect",
        `unknown state '${want}'`,
        `use one of: ${spec.states.map((s) => s.id).join(", ")}`,
      );
    o = {
      scenario: spec.scenario,
      route: spec.route,
      theme: spec.themes[0] as Theme,
      W: spec.size.width,
      H: spec.size.height,
      settings: spec.settings,
      state,
      out: join(PROTO_ROOT, topic, "out"),
    };
  } else {
    const scenario = SCENARIOS.find((s) => s.id === opts.scenario);
    if (!scenario)
      throw new ProtoError(
        1,
        "inspect",
        "missing topic or --scenario",
        `pnpm proto inspect <topic> or --scenario <${SCENARIOS.map((s) => s.id).join("|")}> --route /path`,
      );
    o = {
      scenario: scenario.id,
      route: typeof opts.route === "string" ? opts.route : scenario.route,
      theme: "dark",
      W: 1440,
      H: 900,
      settings: {},
      state: { id: "current", steps: [] },
      out: join(PROTO_ROOT, "_inspect", "out"),
    };
  }
  mkdirSync(o.out, { recursive: true });
  const logFile = join(o.out, "inspect.log");
  if (existsSync(logFile)) rmSync(logFile);
  const log = makeLog(logFile);
  startWatchdog(log);
  const data = await withApp(
    { scenario: o.scenario, settings: o.settings, W: o.W, H: o.H, log },
    async (app) => {
      await reachState(app, {
        theme: o.theme,
        route: o.route,
        steps: o.state.steps,
        where: `state ${o.state.id}`,
      });
      await prepareShot(app.dash, {
        W: o.W,
        H: o.H,
        backdrop: BACKDROPS[o.theme],
      });
      await app.dash.screenshot({ path: join(o.out, "inspect.png") });
      return (await app.dash.evaluate(
        collectOutline,
        o.state.id,
      )) as OutlineData;
    },
  );
  const outline = join(o.out, "outline.txt");
  writeFileSync(outline, `${formatOutline(data)}\n`);
  console.log(
    formatInspectStdout(data, {
      outline: relative(REPO, outline),
      png: relative(REPO, join(o.out, "inspect.png")),
    }),
  );
  return 0;
}
