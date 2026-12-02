// Mock edits on the live DOM (specs/proto-tool.md "Run pipeline" 2.5).
// `toPageEdits` is pure; `APPLY_EDITS` runs in the page (self-contained).
import { EDIT_OPS, type Edit } from "./spec.mts";
import { idFor, selFor, type TargetIds } from "./targets.mts";

export type PageEdit = { i: number; sel: string; op: string; value: unknown };

/** The edits of one state, in spec order, with their stamped selectors. */
export function toPageEdits(
  edits: Edit[],
  state: string,
  ids: TargetIds,
): PageEdit[] {
  return edits.flatMap((e, i) => {
    if (e.states && !e.states.includes(state)) return [];
    const op = EDIT_OPS.find((k) => e[k] !== undefined);
    if (!op) return [];
    return [{ i, sel: selFor(idFor(ids, e.target)), op, value: e[op] }];
  });
}

/**
 * Applies the edits, marks each edited or inserted element with
 * `data-proto-edit~=<i>`, waits 2 animation frames and returns the indexes
 * of the edits a re-render undid (`lost`) and of the edits that found no
 * element (`missing`).
 */
export const APPLY_EDITS = async (
  edits: { i: number; sel: string; op: string; value: unknown }[],
) => {
  const mark = (el: Element, i: number) => {
    const ids = (el.getAttribute("data-proto-edit") ?? "").split(/\s+/);
    if (!ids.includes(String(i)))
      el.setAttribute(
        "data-proto-edit",
        [...ids, String(i)].filter(Boolean).join(" "),
      );
  };
  const nodesOf = (html: string, i: number): Node[] => {
    // The mock HTML comes from the local spec author (a design mock).
    const frag = document.createRange().createContextualFragment(html);
    const nodes = Array.from(frag.childNodes);
    for (const n of nodes) if (n instanceof Element) mark(n, i);
    return nodes;
  };
  const prop = (k: string) =>
    k.includes("-") ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const checks: { i: number; ok: () => boolean }[] = [];
  const missing: number[] = [];
  for (const { i, sel, op, value } of edits) {
    const els = Array.from(document.querySelectorAll(sel));
    if (!els.length) {
      missing.push(i);
      continue;
    }
    for (const el of els) {
      const h = el as HTMLElement;
      if (op === "text") {
        h.textContent = String(value);
        mark(h, i);
        checks.push({ i, ok: () => h.isConnected && h.textContent === value });
      } else if (op === "style") {
        const entries = Object.entries(value as Record<string, unknown>);
        for (const [k, v] of entries) h.style.setProperty(prop(k), String(v));
        mark(h, i);
        checks.push({
          i,
          ok: () =>
            h.isConnected &&
            entries.every(([k]) => h.style.getPropertyValue(prop(k)) !== ""),
        });
      } else if (op === "addClass" || op === "removeClass") {
        const cls = String(value).split(/\s+/).filter(Boolean);
        if (op === "addClass") h.classList.add(...cls);
        else h.classList.remove(...cls);
        mark(h, i);
        const want = op === "addClass";
        checks.push({
          i,
          ok: () =>
            h.isConnected && cls.every((c) => h.classList.contains(c) === want),
        });
      } else if (op === "attr") {
        const entries = Object.entries(value as Record<string, string | null>);
        for (const [k, v] of entries)
          if (v === null) h.removeAttribute(k);
          else h.setAttribute(k, v);
        mark(h, i);
        checks.push({
          i,
          ok: () =>
            h.isConnected && entries.every(([k, v]) => h.getAttribute(k) === v),
        });
      } else if (op === "hide") {
        h.style.setProperty("display", "none", "important");
        mark(h, i);
        checks.push({
          i,
          ok: () => h.isConnected && h.style.display === "none",
        });
      } else if (op === "remove") {
        const parent = h.parentElement;
        h.remove();
        checks.push({ i, ok: () => !h.isConnected && !!parent?.isConnected });
      } else {
        const nodes = nodesOf(String(value), i);
        if (op === "before") h.before(...nodes);
        else if (op === "after") h.after(...nodes);
        else if (op === "prepend") h.prepend(...nodes);
        else if (op === "append") h.append(...nodes);
        else if (op === "replace") h.replaceWith(...nodes);
        checks.push({ i, ok: () => nodes.every((n) => n.isConnected) });
      }
    }
  }
  for (let k = 0; k < 2; k++)
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  const lost = [...new Set(checks.filter((c) => !c.ok()).map((c) => c.i))].sort(
    (a, b) => a - b,
  );
  return { lost, missing };
};
