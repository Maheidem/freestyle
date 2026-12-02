import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReviewHtml, type ReviewData } from "./review.mts";
import { formatSummary, MAX_SUMMARY_LINES } from "./summary.mts";

const data = (o: Partial<ReviewData> = {}): ReviewData => ({
  topic: "t",
  title: "Rename <b>",
  acceptance: ["One box", "Escape closes"],
  states: ["a", "b"],
  themes: ["dark"],
  size: { width: 1440, height: 900 },
  frames: ["a", "b"].map((state) => ({
    state,
    theme: "dark",
    current: "data:image/png;base64,AA==",
    proposed: "data:image/png;base64,BB==",
    fragment: `<div class="os-root">${state}</div>`,
  })),
  css: ".os-root{color:red}",
  runtime: "globalThis.createProto = () => {}; // </script> in a comment",
  config: { states: ["a", "b"], initial: "a", bindings: [], targets: {} },
  ...o,
});

test("review.html: one CSS, templates per frame, modes, safe inlining", () => {
  const html = buildReviewHtml(data({ script: "proto.goto('</script>')" }));
  assert.equal(html.match(/\.os-root\{color:red\}/g)?.length, 1);
  assert.match(html, /<template data-state="a" data-theme="dark">/);
  assert.match(html, /<template data-state="b" data-theme="dark">/);
  for (const m of ["compare", "toggle", "play"])
    assert.match(html, new RegExp(`data-mode="${m}"`));
  assert.match(html, /id="pv-reset"/);
  assert.match(html, /<li>Escape closes<\/li>/);
  assert.match(html, /Rename &lt;b&gt;/);
  // Exactly the 3 page scripts close; inlined text never ends one early.
  assert.equal(html.match(/<\/script>/g)?.length, 3);
  assert.match(html, /new Function\("proto", data\.script\)/);
  assert.doesNotMatch(html, /src="(?!data:)|href="http/);
});

test("review.html without a script passes null", () => {
  assert.match(buildReviewHtml(data()), /"script":null/);
});

test("summary: numbers, warnings, outputs, line cap", () => {
  const frames = ["a", "b", "c", "d"].flatMap((state) =>
    ["dark", "light"].map((theme) => ({
      state,
      theme,
      exact: 0.02,
      over16: state === "d" ? 0.2 : 0.01,
      pass: state !== "d",
      edits: 2,
    })),
  );
  const text = formatSummary({
    topic: "t",
    title: "T",
    frames,
    warnings: Array.from({ length: 30 }, (_, i) => `w${i}`),
    outputs: ["out/compare.png", "out/review.html"],
    acceptance: ["A1", "A2"],
  });
  const lines = text.split("\n");
  assert.ok(lines.length <= MAX_SUMMARY_LINES);
  assert.match(lines[0], /FIDELITY FAILED \(2\/8\)/);
  assert.ok(lines.includes("FAIL d.dark over16=0.200% exact=0.020% edits=2"));
  assert.ok(lines.includes("pass a.light over16=0.010% exact=0.020% edits=2"));
  assert.ok(lines.some((l) => /more in run\.log/.test(l)));
  assert.ok(lines.includes("out: out/review.html"));
  assert.equal(lines.at(-1), "- A2");
});
