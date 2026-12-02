// The inspect outline (specs/proto-tool.md "Inspect outline"): a pure
// formatter, a pure candidate ranker, and a self-contained in-page collector.
import type { Target } from "./spec.mts";

export type OutlineElement = {
  role: string;
  name: string;
  testid: string | null;
  rect: { x: number; y: number; w: number; h: number };
  tag: string;
  classes: string;
  text: string;
};

export type OutlineData = {
  route: string;
  state: string;
  size: string;
  elements: OutlineElement[];
  landmarks: { kind: string; text: string }[];
  tokens: string[];
  classes: string[];
};

export const MAX_LINES = 150;
const COLLAPSE_AT = 4; // a test id seen this often is collapsed after 2 rows

const cut = (s: string, n = 60): string =>
  s.length > n ? `${s.slice(0, n - 1)}…` : s;

/** `button "Save" testid=x` — also the candidate line of target errors. */
export function formatElement(el: OutlineElement): string {
  return [
    el.role || el.tag,
    el.name ? JSON.stringify(cut(el.name)) : "",
    el.testid ? `testid=${el.testid}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

const sameKey = (el: OutlineElement): string =>
  el.testid ? `t:${el.testid}` : `r:${el.role}|${el.name}`;

function countBy<T>(items: T[], key: (x: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of items) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return m;
}

type OutlineParts = { head: string[]; rows: string[]; tail: string[] };

function outlineParts(data: OutlineData): OutlineParts {
  const els = data.elements;
  const meetingIds = els.filter((e) =>
    e.testid?.startsWith("meetings-"),
  ).length;
  const head = [
    `route ${data.route} · state ${data.state} · size ${data.size} · meetings-* test ids ${meetingIds}`,
    "nth-of-same is 0-based (use it as nth); rect is [x,y,w,h]",
  ];

  const totals = countBy(els, sameKey);
  const seen = new Map<string, number>();
  const rows: string[] = [];
  const repeats: string[] = [];
  els.forEach((el, i) => {
    const k = sameKey(el);
    const n = totals.get(k) ?? 1;
    const idx = seen.get(k) ?? 0;
    seen.set(k, idx + 1);
    if (el.testid && n >= COLLAPSE_AT && idx >= 2) {
      if (idx === 2) {
        const names = [
          ...countBy(
            els.filter((e) => e.testid === el.testid),
            (e) => e.name,
          ),
        ]
          .map(([name, c]) => `${cut(name, 30)} ×${c}`)
          .join(", ");
        const line = `${el.testid} ×${n} (${names})`;
        rows.push(`   … ${line}`);
        repeats.push(line);
      }
      return;
    }
    const r = el.rect;
    rows.push(
      `#${i + 1} ${formatElement(el)}${n > 1 ? ` nth-of-same=${idx}/${n}` : ""} [${[r.x, r.y, r.w, r.h].map(Math.round).join(",")}]`,
    );
  });

  const tail = [
    ...(repeats.length ? ["Repeated test ids:", ...repeats] : []),
    "Landmarks and headings:",
    ...data.landmarks.map((l) => `${l.kind} ${JSON.stringify(cut(l.text))}`),
    `Tokens: ${data.tokens.join(", ") || "-"}`,
    `Common classes: ${data.classes.slice(0, 15).join(" ") || "-"}`,
  ];
  head.push(`Interactive (${els.length}):`);
  return { head, rows, tail };
}

/** `rows` capped at `max` lines, the last one saying how many were cut. */
function capRows(rows: string[], max: number, more: string): string[] {
  return rows.length > max
    ? [
        ...rows.slice(0, Math.max(0, max)),
        `… ${rows.length - max} more elements (${more})`,
      ]
    : rows;
}

export function formatOutline(data: OutlineData): string {
  const { head, rows, tail } = outlineParts(data);
  const budget = MAX_LINES - head.length - tail.length - 1;
  return [
    ...head,
    ...capRows(rows, budget, "narrow with --state or a route"),
    ...tail,
  ]
    .slice(0, MAX_LINES)
    .join("\n");
}

export const SHORT_ROWS = 60;

/**
 * The short stdout of `inspect`: header, counts, at most SHORT_ROWS element
 * rows, then `outline: <path>` (the full outline is in that file).
 */
export function formatInspectStdout(
  data: OutlineData,
  paths: { outline: string; png: string },
): string {
  const { head, rows } = outlineParts(data);
  return [
    ...head.slice(0, 1),
    `counts: ${data.elements.length} interactive, ${data.landmarks.length} landmarks, ${data.tokens.length} tokens, ${data.classes.length} common classes`,
    ...head.slice(1),
    ...capRows(rows, SHORT_ROWS, `read ${paths.outline}`),
    "Landmarks, Tokens and Common classes: read the outline file",
    `screenshot: ${paths.png}`,
    `outline: ${paths.outline}`,
  ].join("\n");
}

/** Levenshtein distance divided by the longer length (0 = same, 1 = unrelated). */
export function normDistance(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (!s.length && !t.length) return 0;
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const row = [i];
    for (let j = 1; j <= t.length; j++)
      row[j] = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1),
      );
    prev = row;
  }
  return prev[t.length] / Math.max(s.length, t.length);
}

function distance(t: Target, el: OutlineElement): number {
  const d = (q: string, v: string | null) => (v ? normDistance(q, v) : 1);
  if (t.testid) return d(t.testid, el.testid);
  if (t.role)
    return t.name !== undefined ? d(t.name, el.name) : d(t.role, el.role);
  if (t.text !== undefined)
    return Math.min(d(t.text, el.text), d(t.text, el.name));
  if (t.label !== undefined) return d(t.label, el.name);
  return Math.min(d(t.css ?? "", el.testid), d(t.css ?? "", el.name));
}

/** The 5 elements closest to a target that did not resolve. */
export function rankCandidates(
  t: Target,
  elements: OutlineElement[],
): OutlineElement[] {
  return elements
    .map((el, i) => ({
      el,
      i,
      d: distance(t, el),
      role: t.role && el.role === t.role ? 0 : 1,
    }))
    .sort((a, b) => a.d - b.d || a.role - b.role || a.i - b.i)
    .slice(0, 5)
    .map((x) => x.el);
}

/**
 * In-page collector for Playwright `page.evaluate(collectOutline, state)`.
 * Self-contained on purpose: no imports, no outer variables.
 */
export function collectOutline(state = ""): OutlineData {
  const SEL =
    "button,a[href],input,textarea,select,[role=button],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=link],[role=combobox],[role=option],[data-testid]";
  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return (
      r.width > 0 &&
      r.height > 0 &&
      cs.visibility !== "hidden" &&
      cs.display !== "none"
    );
  };
  const clean = (s: string | null | undefined): string =>
    (s ?? "").replace(/\s+/g, " ").trim();
  const roleOf = (el: Element): string => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (tag === "input") {
      const type = (el as HTMLInputElement).type;
      if (type === "checkbox" || type === "radio") return type;
      return type === "button" || type === "submit" ? "button" : "textbox";
    }
    return tag === "button" ? "button" : tag;
  };
  const nameOf = (el: Element): string => {
    const aria = el.getAttribute("aria-label");
    if (aria) return clean(aria);
    const by = el.getAttribute("aria-labelledby");
    if (by) return clean(document.getElementById(by)?.textContent);
    const id = el.getAttribute("id");
    const label = id
      ? document.querySelector(`label[for="${CSS.escape(id)}"]`)
      : null;
    if (label) return clean(label.textContent);
    return clean(
      el.getAttribute("placeholder") ||
        (el as HTMLElement).innerText ||
        el.getAttribute("title"),
    );
  };
  const all = Array.from(document.querySelectorAll(SEL)).filter(visible);
  const elements = all.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      role: roleOf(el),
      name: nameOf(el).slice(0, 120),
      testid: el.getAttribute("data-testid"),
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      tag: el.tagName.toLowerCase(),
      classes: typeof el.className === "string" ? el.className : "",
      text: clean((el as HTMLElement).innerText).slice(0, 120),
    };
  });
  const landmarks = Array.from(
    document.querySelectorAll(
      "main,nav,aside,header,footer,[role=dialog],h1,h2,h3,h4",
    ),
  )
    .filter(visible)
    .map((el) => ({
      kind: el.getAttribute("role") || el.tagName.toLowerCase(),
      text: clean((el as HTMLElement).innerText).slice(0, 60),
    }));
  const tokens = new Set<string>();
  for (const el of Array.from(document.querySelectorAll("[class*='var(--']")))
    for (const m of el.className.toString().matchAll(/var\((--[\w-]+)\)/g))
      tokens.add(m[1]);
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        const sr = rule as CSSStyleRule;
        if (!sr.style || !/^(:root|\.dark|html)/.test(sr.selectorText ?? ""))
          continue;
        for (const prop of Array.from(sr.style))
          if (prop.startsWith("--")) tokens.add(prop);
      }
    } catch {
      // cross-origin sheet
    }
  }
  const counts = new Map<string, number>();
  for (const el of Array.from(
    document.querySelectorAll(
      "p,span,h1,h2,h3,h4,label,button,a,[data-slot=badge]",
    ),
  ).filter(visible))
    for (const c of el.className.toString().split(/\s+/).filter(Boolean))
      counts.set(c, (counts.get(c) ?? 0) + 1);
  return {
    route: location.pathname,
    state,
    size: `${innerWidth}x${innerHeight}`,
    elements,
    landmarks,
    tokens: [...tokens].slice(0, 60),
    classes: [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([c]) => c),
  };
}
