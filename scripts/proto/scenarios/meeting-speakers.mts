// One meeting with unnamed speakers: Me, Them 1 ×6, Them 2 ×4 (no
// meeting_speakers rows) and one unidentified system line; calendar linked.
import { MIN, VOICE, withDb } from "./common.mts";

const ID = "meet_proto_speakers";
// [source, speaker_label, text]
const LINES: ["mic" | "system", string | null, string][] = [
  [
    "mic",
    null,
    "Thanks for joining. Let us go through the onboarding numbers.",
  ],
  [
    "system",
    "1",
    "Sure. Signups are up twelve percent since the new welcome screen.",
  ],
  [
    "system",
    "2",
    "Most of that came from the referral link in the newsletter.",
  ],
  ["system", "1", "But the drop-off on the second step is still high."],
  ["mic", null, "Is that the workspace naming step?"],
  ["system", "1", "Yes. People stop there and never come back."],
  ["system", "2", "We could suggest a name from the email domain."],
  ["system", "1", "That would help. I can draft the copy this week."],
  ["system", null, "Sorry, someone joined late, can you repeat that?"],
  ["system", "2", "Suggest a workspace name from the email domain."],
  ["mic", null, "Good. Priya, can you check the numbers again next Friday?"],
  ["system", "1", "Will do. I will share a short report in the channel."],
  ["system", "2", "And I will update the help article."],
  ["system", "1", "Great, that covers it from my side."],
];
const ATTENDEES = [
  {
    name: "Jordan Blake",
    email: "jordan.blake@example.com",
    isOrganizer: true,
  },
  { name: "Priya Raman", email: "priya.raman@example.com", isOrganizer: false },
  {
    name: "Tomás Herrera",
    email: "tomas.herrera@example.com",
    isOrganizer: false,
  },
];

export function seed(dbPath: string): void {
  withDb(dbPath, (db) => {
    const start = Date.now() - 90 * MIN;
    const ms = 28 * MIN;
    db.prepare(
      `INSERT INTO meetings
         (id, title, started_at, ended_at, duration_ms, status, audio_dir,
          stt_provider, stt_model, language, context, folder_id, created_at,
          calendar_event_id, calendar_title, calendar_start, calendar_end,
          calendar_url, calendar_attendees)
       VALUES (?, ?, ?, ?, ?, 'transcribed', NULL, ?, ?, 'en', NULL, NULL, ?,
               ?, ?, ?, ?, NULL, ?)`,
    ).run(
      ID,
      "Onboarding funnel review",
      start,
      start + ms,
      ms,
      VOICE[0],
      VOICE[1],
      start,
      "evt_proto_onboarding",
      "Onboarding funnel review",
      start,
      start + 30 * MIN,
      JSON.stringify(ATTENDEES),
    );
    const seg = db.prepare(
      `INSERT INTO meeting_segments
         (id, meeting_id, source, idx, start_ms, end_ms, text, status, speaker_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ok', ?)`,
    );
    const step = Math.floor(ms / LINES.length);
    LINES.forEach(([source, label, text], i) => {
      const at = i * step + 2000;
      seg.run(
        `${ID}-seg-${i}`,
        ID,
        source,
        i,
        at,
        at + step - 4000,
        text,
        label,
      );
    });
  });
}
