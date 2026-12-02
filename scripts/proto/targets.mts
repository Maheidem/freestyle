// Target ids (specs/proto-tool.md "Design of the compiled interactions"):
// every distinct target of edits, triggers, actions and `from` gets `t<n>`;
// the pipeline stamps it into `data-proto` on each matched element.
import type { Action, Spec, Target } from "./spec.mts";

/** Stable JSON of a target: sorted keys, so key order in YAML never matters. */
export function targetKey(t: Target): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(t)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
}

export const selFor = (id: string): string => `[data-proto~="${id}"]`;

/** The targets of one action, in field order. */
export function actionTargets(a: Action): Target[] {
  const out: Target[] = [];
  for (const k of ["show", "hide", "toggle", "focus"] as const)
    if (a[k]) out.push(a[k]);
  for (const k of ["addClass", "removeClass", "toggleClass"] as const)
    if (a[k]) out.push(a[k].target);
  if (a.setText) {
    out.push(a.setText.target);
    if (a.setText.from) out.push(a.setText.from);
  }
  if (a.setValue) out.push(a.setValue.target);
  return out;
}

export type TargetIds = Map<string, { id: string; target: Target }>;

/** Assigns t0..tn in spec order: edits, then each trigger and its actions. */
export function assignTargetIds(spec: Spec): TargetIds {
  const ids: TargetIds = new Map();
  const add = (t: Target) => {
    const k = targetKey(t);
    if (!ids.has(k)) ids.set(k, { id: `t${ids.size}`, target: t });
  };
  for (const e of spec.edits) add(e.target);
  for (const it of spec.interactions) {
    const trig = it.on.click ?? it.on.input ?? it.on.change;
    if (trig) add(trig);
    for (const a of it.do) actionTargets(a).forEach(add);
  }
  return ids;
}

/** The id of a target; throws if the target was never assigned. */
export function idFor(ids: TargetIds, t: Target): string {
  const hit = ids.get(targetKey(t));
  if (!hit) throw new Error(`target not assigned: ${describeTarget(t)}`);
  return hit.id;
}

/** Short human text of a target for messages and summaries. */
export function describeTarget(t: Target): string {
  return `${targetHead(t)}${t.nth !== undefined ? ` nth=${t.nth}` : ""}${t.all ? " all" : ""}`;
}

function targetHead(t: Target): string {
  const q = (s: string) => JSON.stringify(s);
  if (t.testid) return `testid=${t.testid}`;
  if (t.role)
    return `role=${t.role}${t.name !== undefined ? ` name=${q(t.name)}` : ""}`;
  if (t.text !== undefined) return `text=${q(t.text)}`;
  if (t.label !== undefined) return `label=${q(t.label)}`;
  return `css=${q(t.css ?? "")}`;
}
