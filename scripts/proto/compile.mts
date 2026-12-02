// Compiles the declarative interactions into the runtime config
// (specs/proto-tool.md "Design of the compiled interactions").
import type { Action, Spec } from "./spec.mts";
import { idFor, selFor, type TargetIds } from "./targets.mts";

export type CompiledAction =
  | { op: "goto"; state: string }
  | { op: "show" | "hide" | "toggle" | "focus"; sel: string }
  | { op: "addClass" | "removeClass" | "toggleClass"; sel: string; cls: string }
  | { op: "setText"; sel: string; value?: string; fromSel?: string }
  | { op: "setValue"; sel: string; value: string };

export type ProtoConfig = {
  states: string[];
  initial: string;
  bindings: {
    on:
      | { type: "click" | "input" | "change"; sel: string }
      | { type: "key"; key: string };
    do: CompiledAction[];
  }[];
  /** targetKey → selector, so the escape-hatch script can pass YAML targets. */
  targets: Record<string, string>;
};

function compileAction(
  a: Action,
  sel: (t: Parameters<typeof idFor>[1]) => string,
): CompiledAction {
  if (a.goto !== undefined) return { op: "goto", state: a.goto };
  for (const op of ["show", "hide", "toggle", "focus"] as const) {
    const t = a[op];
    if (t) return { op, sel: sel(t) };
  }
  for (const op of ["addClass", "removeClass", "toggleClass"] as const) {
    const c = a[op];
    if (c) return { op, sel: sel(c.target), cls: c.class };
  }
  if (a.setText) {
    const { target, value, from } = a.setText;
    return from
      ? { op: "setText", sel: sel(target), fromSel: sel(from) }
      : { op: "setText", sel: sel(target), value };
  }
  if (a.setValue)
    return {
      op: "setValue",
      sel: sel(a.setValue.target),
      value: a.setValue.value,
    };
  throw new Error(`empty action: ${JSON.stringify(a)}`);
}

export function compileInteractions(spec: Spec, ids: TargetIds): ProtoConfig {
  const sel = (t: Parameters<typeof idFor>[1]) => selFor(idFor(ids, t));
  return {
    states: spec.states.map((s) => s.id),
    initial: spec.states[0].id,
    bindings: spec.interactions.map((it) => {
      const { key } = it.on;
      const type = (["click", "input", "change"] as const).find(
        (k) => it.on[k],
      );
      const on =
        type && it.on[type]
          ? { type, sel: sel(it.on[type]) }
          : { type: "key" as const, key: key ?? "" };
      return { on, do: it.do.map((a) => compileAction(a, sel)) };
    }),
    targets: Object.fromEntries([...ids].map(([k, v]) => [k, selFor(v.id)])),
  };
}
