// Target resolution in the live app (specs/proto-tool.md "Spec format",
// "Run pipeline" 2.2): Playwright locators, `data-proto` stamping and the
// candidate list of a target error (exit 3).
import { ProtoError } from "./errors.mts";
import {
  collectOutline,
  formatElement,
  type OutlineElement,
  rankCandidates,
} from "./outline.mts";
import type { Target } from "./spec.mts";
import { describeTarget } from "./targets.mts";

// The few Playwright members used here (playwright is loaded at runtime from
// apps/electron, so no type import).
export type Locator = {
  count(): Promise<number>;
  nth(i: number): Locator;
  filter(o: { visible: boolean }): Locator;
  evaluate<R, A>(fn: (el: Element, arg: A) => R, arg: A): Promise<R>;
  evaluateAll<R, A>(fn: (els: Element[], arg: A) => R, arg: A): Promise<R>;
  click(o?: { timeout?: number }): Promise<void>;
  hover(o?: { timeout?: number }): Promise<void>;
  fill(v: string, o?: { timeout?: number }): Promise<void>;
};
export type Page = {
  getByTestId(id: string): Locator;
  getByRole(role: string, o?: { name?: string; exact?: boolean }): Locator;
  getByText(t: string, o?: { exact?: boolean }): Locator;
  getByLabel(t: string, o?: { exact?: boolean }): Locator;
  locator(css: string): Locator;
  evaluate(fn: any, arg?: any): Promise<any>;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `loc.count()`, with a bad CSS selector as a spec error (exit 2). */
async function countOf(
  loc: Locator,
  t: Target,
  where: string,
): Promise<number> {
  try {
    return await loc.count();
  } catch (e) {
    if (t.css !== undefined && /not a valid selector/.test(String(e)))
      throw new ProtoError(
        2,
        where,
        `invalid css selector '${t.css}'`,
        "in single-quoted YAML put ONE backslash before [ and ] ('span.text-\\[11px\\]'), or use a testid/role/text target",
      );
    throw e;
  }
}

/** The visible matches of a target, before nth/all. */
export function locatorFor(page: Page, t: Target): Locator {
  const base = t.testid
    ? page.getByTestId(t.testid)
    : t.role
      ? page.getByRole(
          t.role,
          t.name !== undefined ? { name: t.name, exact: true } : {},
        )
      : t.text !== undefined
        ? page.getByText(t.text, { exact: true })
        : t.label !== undefined
          ? page.getByLabel(t.label, { exact: true })
          : page.locator(t.css ?? "");
  return base.filter({ visible: true });
}

/** Up to 5 candidate lines for a target that did not resolve. */
export async function candidatesFor(page: Page, t: Target): Promise<string[]> {
  try {
    const data = await page.evaluate(collectOutline, "");
    // Same-looking elements (8 chips) count as one candidate line.
    const seen = new Map<string, { el: OutlineElement; n: number }>();
    for (const el of data.elements as OutlineElement[]) {
      const line = formatElement(el);
      const hit = seen.get(line);
      if (hit) hit.n++;
      else seen.set(line, { el, n: 1 });
    }
    const byLine = [...seen.values()];
    return rankCandidates(
      t,
      byLine.map((x) => x.el),
    ).map((el) => {
      const n = byLine.find((x) => x.el === el)?.n ?? 1;
      return `${formatElement(el)}${n > 1 ? ` (×${n}, use nth)` : ""}`;
    });
  } catch {
    return [];
  }
}

async function targetError(
  page: Page,
  where: string,
  t: Target,
  count: number,
): Promise<ProtoError> {
  const what =
    count === 0
      ? `no visible element matches ${describeTarget(t)}`
      : t.nth !== undefined
        ? `${describeTarget(t)} needs ${t.nth + 1} matches, found ${count}`
        : `${describeTarget(t)} matches ${count} elements`;
  const fix =
    count > 1
      ? "add nth: <0-based index> (or all: true in edits and interactions); see pnpm proto inspect"
      : "pick a target from the candidates or pnpm proto inspect";
  return new ProtoError(3, where, what, fix, await candidatesFor(page, t));
}

/**
 * The one element a step acts on. Waits up to `waitMs` for the target to
 * appear; then it must match exactly once (or have an nth-th match).
 */
export async function resolveOne(
  page: Page,
  t: Target,
  where: string,
  waitMs = 5000,
): Promise<Locator> {
  const loc = locatorFor(page, t);
  const need = (t.nth ?? 0) + 1;
  const end = Date.now() + waitMs;
  let n = await countOf(loc, t, where);
  while (n < need && Date.now() < end) {
    await sleep(200);
    n = await countOf(loc, t, where);
  }
  if (n < need || (t.nth === undefined && n !== 1))
    throw await targetError(page, where, t, n);
  return loc.nth(t.nth ?? 0);
}

export type StampEntry = {
  id: string;
  target: Target;
  where: string;
  /** Edit targets must be present; interaction targets may be absent. */
  required: boolean;
};

const addStamp = (els: Element[], id: string): number => {
  for (const el of els) {
    const ids = (el.getAttribute("data-proto") ?? "").split(/\s+/);
    if (!ids.includes(id))
      el.setAttribute("data-proto", [...ids, id].filter(Boolean).join(" "));
  }
  return els.length;
};

/**
 * Adds each entry's id to `data-proto` of its matches. With `keep`, an id
 * already stamped in the page stays as is (re-stamp after edits: an edit may
 * have changed the text a target matches by, and nth must keep its element).
 * Returns the number of stamped elements per id.
 */
export async function stampTargets(
  page: Page,
  entries: StampEntry[],
  { keep = false } = {},
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const e of entries) {
    const sel = `[data-proto~="${e.id}"]`;
    if (keep && !e.target.all) {
      const have = await page.evaluate(
        (s: string) => document.querySelectorAll(s).length,
        sel,
      );
      if (have) {
        out[e.id] = have;
        continue;
      }
    }
    const loc = locatorFor(page, e.target);
    const n = await countOf(loc, e.target, e.where);
    const nth = e.target.nth;
    const missing = nth !== undefined ? n <= nth : n === 0;
    if (missing) {
      if (e.required) throw await targetError(page, e.where, e.target, n);
      out[e.id] = 0;
      continue;
    }
    if (!e.target.all && nth === undefined && n > 1)
      throw await targetError(page, e.where, e.target, n);
    // addStamp is self-contained: Playwright sends its source to the page.
    out[e.id] = await (e.target.all ? loc : loc.nth(nth ?? 0)).evaluateAll(
      addStamp,
      e.id,
    );
  }
  return out;
}
