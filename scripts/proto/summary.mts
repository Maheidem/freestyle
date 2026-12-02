// summary.txt of a run (specs/proto-tool.md "Run pipeline" 3): pure, ≤ 25 lines.

export type FrameResult = {
  state: string;
  theme: string;
  exact: number;
  over16: number;
  pass: boolean;
  /** Edits applied in this state. */
  edits: number;
};

export type SummaryData = {
  topic: string;
  title: string;
  frames: FrameResult[];
  warnings: string[];
  /** Output paths, relative to the repo root. */
  outputs: string[];
  acceptance: string[];
};

export const MAX_SUMMARY_LINES = 25;
export const FIDELITY_LIMIT = 0.05; // over16 percent

const pct = (n: number): string => (Number.isFinite(n) ? n.toFixed(3) : "NaN");

export function formatSummary(d: SummaryData): string {
  const failed = d.frames.filter((f) => !f.pass).length;
  const head = `${d.topic}: ${d.title} — ${failed ? `FIDELITY FAILED (${failed}/${d.frames.length})` : `OK (${d.frames.length} frames)`}`;
  const frames = d.frames.map(
    (f) =>
      `${f.pass ? "pass" : "FAIL"} ${f.state}.${f.theme} over16=${pct(f.over16)}% exact=${pct(f.exact)}% edits=${f.edits}`,
  );
  const tail = [
    ...d.outputs.map((p) => `out: ${p}`),
    ...(d.acceptance.length
      ? ["Acceptance:", ...d.acceptance.map((a) => `- ${a}`)]
      : []),
  ];
  const warnBudget = Math.max(
    0,
    MAX_SUMMARY_LINES - 1 - frames.length - tail.length,
  );
  const warnings = d.warnings.map((w) => `warning: ${w}`);
  const shownWarnings =
    warnings.length > warnBudget
      ? [
          ...warnings.slice(0, Math.max(0, warnBudget - 1)),
          `warning: … ${warnings.length - warnBudget + 1} more in run.log`,
        ]
      : warnings;
  return [head, ...frames, ...shownWarnings, ...tail]
    .slice(0, MAX_SUMMARY_LINES)
    .join("\n");
}
