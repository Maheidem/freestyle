// Build freshness (specs/proto-tool.md "CLI"): `run`/`inspect` refuse a
// stale build with exit 5.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ProtoError } from "./errors.mts";

export const BUILD_COMMANDS =
  "pnpm turbo build --filter=@openstyle/server && pnpm --filter @openstyle/electron build";

/** Newest mtime (ms) of any file under `dir`; 0 when missing. */
export function newestMtime(dir: string): number {
  if (!existsSync(dir)) return 0;
  let max = 0;
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || e.parentPath.includes("node_modules")) continue;
    max = Math.max(max, statSync(join(e.parentPath, e.name)).mtimeMs);
  }
  return max;
}

/** The stale outputs, empty when the build is fresh. */
export function staleOutputs(repo: string): string[] {
  const pkgs = existsSync(join(repo, "packages"))
    ? readdirSync(join(repo, "packages")).map((p) =>
        join(repo, "packages", p, "src"),
      )
    : [];
  const newest = (dirs: string[]) => Math.max(0, ...dirs.map(newestMtime));
  const serverSrc = newest([join(repo, "apps/server/src"), ...pkgs]);
  const appSrc = Math.max(
    serverSrc,
    newestMtime(join(repo, "apps/electron/src")),
  );
  const out: string[] = [];
  if (newestMtime(join(repo, "apps/electron/out")) < appSrc)
    out.push("apps/electron/out");
  if (newestMtime(join(repo, "apps/server/dist")) < serverSrc)
    out.push("apps/server/dist");
  return out;
}

export function assertFreshBuild(repo: string): void {
  const stale = staleOutputs(repo);
  if (stale.length)
    throw new ProtoError(
      5,
      "build",
      `${stale.join(" and ")} older than the sources`,
      `run ${BUILD_COMMANDS} (or add --build)`,
    );
}
