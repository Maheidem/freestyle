import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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

// The inline speaker editor of the transcript (specs/speaker-name-box.md):
// the box opens empty, the existing name is the placeholder, Save on an
// untouched field is a no-op, and a field edited then emptied on purpose
// clears the confirmation. Realistic data: 4 Them 1 lines, a calendar
// invite with three fictional attendees, one unconfirmed AI suggestion
// for Them 1.

test.describe.configure({ mode: "serial" });

const MEETING = "speaker-name-box-e2e";
const TITLE = "Garden onboarding sync";

let app: ElectronApplication;
let page: Page;
let userDataDir: string;
let patchCount = 0;

const chips = () => page.getByTestId("meetings-speaker-chip");
const inputs = () => page.getByTestId("meetings-speaker-chip-input");

function seedSuggestions(): void {
  const db = new DatabaseSync(join(userDataDir, "freestyle.db"));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const attendees = [
      {
        name: "Jordan Blake",
        email: "jordan.blake@example.com",
        isOrganizer: true,
      },
      {
        name: "Priya Raman",
        email: "priya.raman@example.com",
        isOrganizer: false,
      },
      {
        name: "Tomás Herrera",
        email: "tomas.herrera@example.com",
        isOrganizer: false,
      },
    ];
    db.prepare(
      `UPDATE meetings
         SET calendar_event_id = 'evt_speaker_name_box',
             calendar_title = ?,
             calendar_attendees = ?
       WHERE id = ?`,
    ).run(TITLE, JSON.stringify(attendees), MEETING);
    db.prepare(
      `INSERT INTO meeting_speakers
         (meeting_id, speaker_label, suggested_name, suggested_evidence,
          suggested_kind, updated_at)
       VALUES (?, '1', ?, ?, 'name', ?)`,
    ).run(MEETING, "Priya Raman", "addressed as Priya", Date.now());
  } finally {
    db.close();
  }
}

test.beforeAll(async () => {
  userDataDir = mkdtempSync(join(tmpdir(), "openstyle-e2e-speaker-name-box-"));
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
  await page.route("**/api/meetings/*/speakers/*", (route) => {
    if (route.request().method() === "PATCH") patchCount++;
    void route.continue();
  });
  const settingsRes = await fetch(
    `${embeddedServerUrl(app)}/api/settings/meeting_enhance_prompt_seen`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: "true" }),
    },
  );
  expect(settingsRes.status, "PUT meeting_enhance_prompt_seen").toBe(200);
  seedMeeting(userDataDir, MEETING, TITLE, [
    {
      source: "mic",
      label: null,
      text: "Morning, let us walk through the funnel.",
    },
    {
      source: "system",
      label: "1",
      text: "Sure. Signups are up twelve percent.",
    },
    {
      source: "system",
      label: "2",
      text: "Most of that came from the newsletter.",
    },
    {
      source: "system",
      label: "1",
      text: "But the drop-off on the second step is high.",
    },
    { source: "mic", label: null, text: "Is that the workspace naming step?" },
    {
      source: "system",
      label: "1",
      text: "Yes. People stop there and never come back.",
    },
    {
      source: "system",
      label: "1",
      text: "That would help. I can draft the copy.",
    },
    {
      source: "system",
      label: "2",
      text: "And I will update the help article.",
    },
  ]);
  seedSuggestions();
  // openMeeting reloads the page, which is what makes the seeded meeting
  // visible in the list.
  await openMeeting(page, TITLE);
  await expect(chips()).toHaveCount(6, { timeout: 20_000 });
});

test.afterAll(async () => {
  if (app) await closeApp(app);
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
});

test("the box opens empty with the existing name as placeholder; an untouched Save is a no-op", async () => {
  const before = patchCount;
  await chips().nth(0).click();
  await expect(inputs()).toHaveCount(1, { timeout: 10_000 });
  await expect(inputs()).toBeVisible();
  // The input is never pre-filled; the existing suggestion stays visible
  // as the placeholder.
  await expect(inputs()).toHaveValue("");
  await expect(inputs()).toHaveAttribute("placeholder", "Priya Raman");

  // An untouched Save must not wipe or change anything.
  await page.getByTestId("meetings-speaker-chip-save").click();
  await expect(inputs()).toHaveCount(0, { timeout: 10_000 });
  expect(patchCount, "no PATCH for an untouched field").toBe(before);
  await expect(chips().nth(0)).toHaveText(/^them 1$/i);
});

test("typing a name and saving renames every chip of the speaker", async () => {
  const before = patchCount;
  await chips().nth(0).click();
  await expect(inputs()).toHaveValue("");
  await inputs().fill("Ana Ferreira");
  await page.getByTestId("meetings-speaker-chip-save").click();
  await expect(inputs()).toHaveCount(0, { timeout: 10_000 });
  expect(patchCount, "one PATCH for the rename").toBe(before + 1);
  for (const i of [0, 2, 3, 4]) {
    await expect(chips().nth(i)).toHaveText(/^ana ferreira$/i, {
      timeout: 10_000,
    });
  }
  await expect(chips().nth(1)).toHaveText(/^them 2$/i);
  await expect(chips().nth(5)).toHaveText(/^them 2$/i);
});

test("a field edited then emptied on purpose clears the confirmation", async () => {
  const before = patchCount;
  await chips().nth(0).click();
  await expect(inputs()).toHaveValue("");
  await expect(inputs()).toHaveAttribute("placeholder", "Ana Ferreira");
  // The user edits and then empties the field on purpose.
  await inputs().fill("Ana Ferreira");
  await inputs().fill("");
  await page.getByTestId("meetings-speaker-chip-save").click();
  await expect(inputs()).toHaveCount(0, { timeout: 10_000 });
  expect(patchCount, "one PATCH for the clear").toBe(before + 1);
  for (const i of [0, 2, 3, 4]) {
    await expect(chips().nth(i)).toHaveText(/^them 1$/i, { timeout: 10_000 });
  }
});
