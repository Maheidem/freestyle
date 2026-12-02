// No meetings and no folders: the first-run meetings page.
import { withDb } from "./common.mts";

export function seed(dbPath: string): void {
  withDb(dbPath, () => {});
}
