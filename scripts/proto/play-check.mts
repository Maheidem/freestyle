// Live check of review.html Play mode (specs/proto-tool.md "Tests", live
// checks) for the speaker-chip-rename example: headless Chromium, no app.
//
//   pnpm proto run speaker-chip-rename
//   node --import ./scripts/meeting-v2/ts-register.mjs scripts/proto/play-check.mts
//
// Writes screenshots to .proto/speaker-chip-rename/evidence/ and exits 1 on
// the first failed expectation.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TOPIC = "speaker-chip-rename";
const NAME = "Ana Souza";
const review = join(REPO, ".proto", TOPIC, "out", "review.html");
const evidence = join(REPO, ".proto", TOPIC, "evidence");
mkdirSync(evidence, { recursive: true });

const { chromium } = createRequire(join(REPO, "apps/electron/package.json"))(
  "playwright",
);
const browser = await chromium.launch({ headless: true });
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
  if (!ok) failed = true;
};
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  await page.goto(pathToFileURL(review).href);
  check(await page.locator("#pv-cur").isVisible(), "Compare shows images");
  await page.screenshot({ path: join(evidence, "0-compare.png") });
  await page.click('[data-mode="play"]');
  const active = "#pv-root .proto-state:not([hidden])";
  const state = () => page.locator(active).first().getAttribute("data-state");
  check((await state()) === "transcript", "Play starts in transcript");
  await page.screenshot({ path: join(evidence, "1-play-transcript.png") });

  await page
    .locator(`${active} [data-testid="meetings-speaker-chip"]`)
    .nth(2)
    .click();
  check((await state()) === "editing", "chip click shows editing");
  check(
    await page.locator(`${active} [data-testid="proto-name-box"]`).isVisible(),
    "the name box is visible",
  );
  await page.locator(`${active} [data-testid="proto-name-input"]`).fill(NAME);
  await page.screenshot({ path: join(evidence, "2-editing-typed.png") });

  await page.locator(`${active} [data-testid="proto-name-save"]`).click();
  check((await state()) === "transcript", "Rename returns to transcript");
  const renamed = await page
    .locator(`${active} [aria-label="Edit speaker Them 1"]`)
    .allTextContents();
  check(
    renamed.length === 6 && renamed.every((t: string) => t === NAME),
    `the 6 Them 1 chips read "${NAME}" (${JSON.stringify(renamed)})`,
  );
  await page.screenshot({ path: join(evidence, "3-renamed.png") });

  await page
    .locator(`${active} [data-testid="meetings-speaker-chip"]`)
    .first()
    .click();
  check((await state()) === "editing", "chip click opens editing again");
  await page.keyboard.press("Escape");
  check((await state()) === "transcript", "Escape closes the box");
  await page.screenshot({ path: join(evidence, "4-escape.png") });

  check(
    !(await page.locator("#pv-banner.pv-on").count()),
    "no script error banner",
  );
  check(!errors.length, `no page errors ${JSON.stringify(errors)}`);
} finally {
  await browser.close();
}
console.log(`evidence: ${evidence}`);
process.exitCode = failed ? 1 : 0;
