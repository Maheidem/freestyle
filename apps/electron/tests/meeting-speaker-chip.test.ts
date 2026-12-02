import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import {
  closeApp,
  embeddedServerUrl,
  launchOpenstyle,
  waitForDashboardWindow,
} from "./helpers/e2e-app";
import { openMeeting, seedMeeting } from "./helpers/enhance-fixture";

// The inline speaker editor of the transcript: a click on a "Them N" chip
// opens one popover. The open state was keyed by the speaker label, so every
// chip of that label opened a popover at once, they dismissed each other and
// none stayed open. Every fixture line is fictional.

test.describe.configure({ mode: "serial" });

const MEETING = "speaker-chip-e2e";
const TITLE = "Pelican garden sync";

let app: ElectronApplication;
let page: Page;
let userDataDir: string;

const chips = () => page.getByTestId("meetings-speaker-chip");
const inputs = () => page.getByTestId("meetings-speaker-chip-input");

test.beforeAll(async () => {
  userDataDir = mkdtempSync(join(tmpdir(), "openstyle-e2e-speaker-chip-"));
  writeFileSync(
    join(userDataDir, "settings.json"),
    JSON.stringify({ onboardingComplete: true }),
  );
  writeFileSync(
    join(userDataDir, "config.freestyle.json"),
    JSON.stringify({ version: 1, flags: { meetings: true } }),
  );
  app = await launchOpenstyle({ userDataDir, timeout: 60_000 });
  page = await waitForDashboardWindow(app, 25_000);
  const res = await fetch(
    `${embeddedServerUrl(app)}/api/settings/meeting_enhance_prompt_seen`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: "true" }),
    },
  );
  expect(res.status, "PUT meeting_enhance_prompt_seen").toBe(200);
  // One Me line, three lines of "Them 1", one line of "Them 2".
  seedMeeting(userDataDir, MEETING, TITLE, [
    { source: "mic", label: null, text: "Morning, the tulip beds look dry." },
    { source: "system", label: "1", text: "I can water them after lunch." },
    { source: "system", label: "1", text: "The hose by the shed is broken." },
    { source: "system", label: "1", text: "I will buy a new one on Friday." },
    { source: "system", label: "2", text: "Please get the green one." },
  ]);
  await openMeeting(page, TITLE);
  await expect(chips()).toHaveCount(4, { timeout: 20_000 });
});

test.afterAll(async () => {
  if (app) await closeApp(app);
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
});

test("a chip opens its editor; Save renames every chip of the speaker", async () => {
  await expect(chips().nth(1)).toHaveText(/^them 1$/i);
  await chips().nth(1).click();
  await expect(inputs()).toHaveCount(1);
  await expect(inputs()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(inputs()).toHaveCount(1);
  await expect(inputs()).toBeVisible();
  await expect(chips().nth(1)).toHaveAttribute("aria-expanded", "true");

  await inputs().fill("Ana");
  await page.getByTestId("meetings-speaker-chip-save").click();

  await expect(inputs()).toHaveCount(0);
  for (const i of [0, 1, 2]) {
    await expect(chips().nth(i)).toHaveText(/^ana$/i, { timeout: 10_000 });
  }
  // The other speaker keeps its label.
  await expect(chips().nth(3)).toHaveText(/^them 2$/i);
});

test("a second chip of the same speaker replaces the open editor", async () => {
  // Open the lower chip first: its popover opens below it, so the chip of
  // the earlier row stays clickable (the popover would cover a lower one).
  await chips().nth(2).click();
  await expect(inputs()).toHaveCount(1);
  await expect(inputs()).toBeVisible();
  await expect(chips().nth(2)).toHaveAttribute("aria-expanded", "true");

  await chips().nth(0).click();
  await expect(chips().nth(0)).toHaveAttribute("aria-expanded", "true");
  await expect(chips().nth(2)).toHaveAttribute("aria-expanded", "false");
  await page.waitForTimeout(500);
  await expect(inputs()).toHaveCount(1);
  await expect(inputs()).toBeVisible();
});
