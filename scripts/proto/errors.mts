// One error type and one line format for every `pnpm proto` failure
// (specs/proto-tool.md "CLI"): `ERROR <where>: <what>. Fix: <hint>`.

export class ProtoError extends Error {
  exitCode: number;
  where: string;
  what: string;
  fix: string;
  candidates: string[];

  constructor(
    exitCode: number,
    where: string,
    what: string,
    fix: string,
    candidates: string[] = [],
  ) {
    super(`${where}: ${what}`);
    this.exitCode = exitCode;
    this.where = where;
    this.what = what;
    this.fix = fix;
    this.candidates = candidates;
  }
}

const trimDot = (s: string): string => s.trim().replace(/\.+$/, "");

/** One error line, plus up to 5 indented candidate lines. */
export function formatError(e: {
  where: string;
  what: string;
  fix: string;
  candidates?: string[];
}): string {
  const head = `ERROR ${e.where}: ${trimDot(e.what)}. Fix: ${trimDot(e.fix)}`;
  const cands = (e.candidates ?? [])
    .slice(0, 5)
    .map((c) => `  candidate: ${c}`);
  return [head, ...cands].join("\n");
}
