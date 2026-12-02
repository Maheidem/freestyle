// Shared seeding helpers for the scenarios (columns: apps/server/src/lib/schema.ts).
import { DatabaseSync } from "node:sqlite";

export const MIN = 60_000;
export const VOICE = ["local-mlx", "local-mlx/qwen3-0.6b-8bit"] as const;
export const LLM = [
  "local-mlx-llm",
  "local-mlx-llm/gemma-4-e2b-qat-4bit",
] as const;

export function upsertSetting(
  db: DatabaseSync,
  key: string,
  value: string,
): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

/** First-run state of a Mac that has used the app for weeks. */
export function seedFirstRun(db: DatabaseSync): void {
  db.prepare(
    "INSERT OR IGNORE INTO dismissed_notifications (key) VALUES ('today.tutorial_hero')",
  ).run();
  upsertSetting(db, "meeting_enhance_prompt_seen", "true");
  upsertSetting(db, "advanced_mode", "true");
}

/** Opens the DB, runs `fn`, adds the first-run rows, closes. */
export function withDb(dbPath: string, fn: (db: DatabaseSync) => void): void {
  const db = new DatabaseSync(dbPath);
  try {
    fn(db);
    seedFirstRun(db);
  } finally {
    db.close();
  }
}
