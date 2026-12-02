// The prototype-snapshot seed (site-captures data plus colored folders and
// extra meetings), shared with snapshot.mjs through lib/demo-seed.mjs.
import { seedDemo } from "../lib/demo-seed.mjs";
import { withDb } from "./common.mts";

export function seed(dbPath: string): void {
  seedDemo(dbPath);
  withDb(dbPath, () => {});
}
