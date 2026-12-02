// The snapshot's fictional demo data: the site-captures seed plus colored
// folders and extra meetings (so the folder rail looks lived-in).
import { DatabaseSync } from "node:sqlite";
import { seedDatabase } from "../../site-captures/seed-data.mjs";

/** Seed the demo data into a DB whose schema already exists. */
export function seedDemo(path) {
  seedDatabase(path);
  seedExtra(path);
}

function seedExtra(path) {
  const db = new DatabaseSync(path);
  const MIN = 60000;
  const now = Date.now();
  try {
    const color = db.prepare(
      "UPDATE meeting_folders SET color = ? WHERE id = ?",
    );
    color.run("blue", "folder_product");
    color.run("orange", "folder_customers");
    color.run("green", "folder_hiring");
    db.prepare(
      `INSERT INTO meeting_folders (id, name, description, color, created_at, updated_at)
       VALUES ('folder_personal', 'Personal', NULL, 'violet', ?, ?)`,
    ).run(now - 40 * 24 * 60 * MIN, now);
    const meet = db.prepare(
      `INSERT INTO meetings
         (id, title, started_at, ended_at, duration_ms, status, audio_dir,
          stt_provider, stt_model, language, context, folder_id, created_at)
       VALUES (?, ?, ?, ?, ?, 'summarized', NULL, 'local-mlx',
               'local-mlx/qwen3-0.6b-8bit', 'en', NULL, ?, ?)`,
    );
    const seg = db.prepare(
      `INSERT INTO meeting_segments
         (id, meeting_id, source, idx, start_ms, end_ms, text, status, speaker_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ok', NULL)`,
    );
    // [title, folder, days ago, minutes]
    const EXTRA = [
      ["Sprint planning", "folder_product", 3, 47],
      ["Design review: settings page", "folder_product", 6, 38],
      ["Roadmap check-in", "folder_product", 9, 29],
      ["Release retro", "folder_product", 13, 41],
      ["Onboarding call with Lumen Labs", "folder_customers", 4, 33],
      ["Support escalation review", "folder_customers", 8, 21],
      ["Phone screen: backend role", "folder_hiring", 5, 26],
      ["Dentist reschedule", "folder_personal", 7, 6],
      ["Bank call notes", "folder_personal", 11, 14],
      ["Quick sync", null, 2, 9],
      ["Vendor demo", null, 10, 35],
    ];
    EXTRA.forEach(([title, folder, days, minutes], i) => {
      const id = `meet_extra_${i}`;
      const start = now - days * 24 * 60 * MIN - 3 * 60 * MIN;
      meet.run(
        id,
        title,
        start,
        start + minutes * MIN,
        minutes * MIN,
        folder,
        start,
      );
      seg.run(`${id}-s0`, id, "mic", 0, 2000, 9000, "Okay, let us start.");
      seg.run(`${id}-s1`, id, "system", 1, 9000, 16000, "Sounds good.");
    });
    // No speaker names in the main meeting: the other side shows as
    // "Them 1" / "Them 2" (the app never shows a bare "Them").
    db.prepare(
      "DELETE FROM meeting_speakers WHERE meeting_id = 'meet_demo_product_sync'",
    ).run();
  } finally {
    db.close();
  }
}
