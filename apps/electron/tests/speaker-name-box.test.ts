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
// the box opens empty, the existing name (confirmed, else the suggestion)
// is the input placeholder AND the first option of the dropdown, which
// lists the invitee names and the names already confirmed for speakers in
// this meeting (deduped case-insensitively), and saving an empty box
// clears the name. Realistic data: 4 Them 1 lines and 2 Them 2 lines, a
// calendar invite with three fictional attendees, one unconfirmed AI
// suggestion for Them 1 and one confirmed name (Jordan Blake) for Them 2.

test.describe.configure({ mode: "serial" });

const MEETING = "speaker-name-box-e2e";
const TITLE = "Garden onboarding sync";

let app: ElectronApplication;
let page: Page;
let userDataDir: string;

const chips = () => page.getByTestId("meetings-speaker-chip");
const inputs = () => page.getByTestId("meetings-speaker-chip-input");
const dropdownOptions = () =>
  page
    .locator("datalist option")
    .evaluateAll((els) => els.map((el) => el.getAttribute("value")));

function seedSpeakers(): void {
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
    // A confirmed name for Them 2 (also an invitee — the dedupe case).
    db.prepare(
      `INSERT INTO meeting_speakers
         (meeting_id, speaker_label, display_name, confirmed_at, updated_at)
       VALUES (?, '2', ?, ?, ?)`,
    ).run(MEETING, "Jordan Blake", Date.now(), Date.now());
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
  seedSpeakers();
  // openMeeting reloads the page, which is what makes the seeded meeting
  // visible in the list.
  await openMeeting(page, TITLE);
  await expect(chips()).toHaveCount(6, { timeout: 20_000 });
});

test.afterAll(async () => {
  if (app) await closeApp(app);
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
});

test("the box opens empty; the existing name is the placeholder and the first dropdown option", async () => {
  await chips().nth(0).click();
  await expect(inputs()).toHaveCount(1, { timeout: 10_000 });
  await expect(inputs()).toBeVisible();
  await expect(inputs()).toHaveValue("");
  await expect(inputs()).toHaveAttribute("placeholder", "Priya Raman");
  // Dropdown: existing name first, then the invitee names and the confirmed
  // names of this meeting's speakers, deduped case-insensitively.
  await expect
    .poll(async () => await dropdownOptions())
    .toEqual(["Priya Raman", "Jordan Blake", "Tomás Herrera"]);
  // Close the box so the next test's clicks are not intercepted by it.
  await page.keyboard.press("Escape");
  await expect(inputs()).toHaveCount(0, { timeout: 10_000 });
});

test("saving an empty box clears the confirmed name", async () => {
  await expect(chips().nth(1)).toHaveText(/^jordan blake$/i);
  await chips().nth(1).click();
  await expect(inputs()).toHaveValue("");
  await expect(inputs()).toHaveAttribute("placeholder", "Jordan Blake");
  await page.getByTestId("meetings-speaker-chip-save").click();
  await expect(inputs()).toHaveCount(0, { timeout: 10_000 });
  for (const i of [1, 5]) {
    await expect(chips().nth(i)).toHaveText(/^them 2$/i, { timeout: 10_000 });
  }
});

test("typing a name and saving renames every chip; saving an empty box then clears it", async () => {
  await chips().nth(0).click();
  await expect(inputs()).toHaveValue("");
  await inputs().fill("Ana Ferreira");
  await page.getByTestId("meetings-speaker-chip-save").click();
  await expect(inputs()).toHaveCount(0, { timeout: 10_000 });
  for (const i of [0, 2, 3, 4]) {
    await expect(chips().nth(i)).toHaveText(/^ana ferreira$/i, {
      timeout: 10_000,
    });
  }
  // The confirmed name is back as the placeholder and the first option.
  await chips().nth(0).click();
  await expect(inputs()).toHaveAttribute("placeholder", "Ana Ferreira");
  await expect
    .poll(async () => await dropdownOptions())
    .toEqual(["Ana Ferreira", "Jordan Blake", "Priya Raman", "Tomás Herrera"]);
  await page.getByTestId("meetings-speaker-chip-save").click();
  await expect(inputs()).toHaveCount(0, { timeout: 10_000 });
  for (const i of [0, 2, 3, 4]) {
    await expect(chips().nth(i)).toHaveText(/^them 1$/i, { timeout: 10_000 });
  }
});
