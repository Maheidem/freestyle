import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatInspectStdout,
  formatOutline,
  normDistance,
  type OutlineElement,
  rankCandidates,
} from "./outline.mts";

const el = (o: Partial<OutlineElement>): OutlineElement => ({
  role: "button",
  name: "",
  testid: null,
  rect: { x: 0, y: 0, w: 10, h: 10 },
  tag: "button",
  classes: "",
  text: "",
  ...o,
});
const base = {
  route: "/meetings",
  state: "transcript",
  size: "1440x900",
  landmarks: [{ kind: "h1", text: "Meetings" }],
  tokens: ["--accent-passive-tint"],
  classes: ["text-muted-foreground"],
};

test("header, rows, landmarks and tokens", () => {
  const out = formatOutline({
    ...base,
    elements: [
      el({
        name: "Save",
        testid: "meetings-speaker-chip-save",
        rect: { x: 1.4, y: 2, w: 30, h: 20 },
      }),
      el({ name: "Cancel" }),
    ],
  });
  const lines = out.split("\n");
  assert.equal(
    lines[0],
    "route /meetings · state transcript · size 1440x900 · meetings-* test ids 1",
  );
  assert.ok(
    lines.includes(
      '#1 button "Save" testid=meetings-speaker-chip-save [1,2,30,20]',
    ),
  );
  assert.ok(lines.includes('#2 button "Cancel" [0,0,10,10]'));
  assert.ok(lines.includes('h1 "Meetings"'));
  assert.ok(lines.includes("Tokens: --accent-passive-tint"));
});

test("repeated test ids collapse", () => {
  const chips = [..."11111222"].map((n) =>
    el({ name: `Them ${n}`, testid: "meetings-speaker-chip" }),
  );
  const out = formatOutline({ ...base, elements: chips });
  const rows = out.split("\n").filter((l) => l.startsWith("#"));
  assert.equal(rows.length, 2);
  assert.match(rows[1], /nth-of-same=1\/8/);
  assert.ok(
    out.includes("   … meetings-speaker-chip ×8 (Them 1 ×5, Them 2 ×3)"),
  );
  assert.ok(
    out.includes(
      "Repeated test ids:\nmeetings-speaker-chip ×8 (Them 1 ×5, Them 2 ×3)",
    ),
  );
});

test("line cap", () => {
  const many = Array.from({ length: 400 }, (_, i) => el({ name: `Item ${i}` }));
  const lines = formatOutline({ ...base, elements: many }).split("\n");
  assert.ok(lines.length <= 150, `${lines.length} lines`);
  assert.ok(lines.some((l) => /^… \d+ more elements/.test(l)));
  assert.equal(lines.at(-1), "Common classes: text-muted-foreground");
});

test("candidate ranking: closest testid first, role breaks ties, top 5", () => {
  assert.equal(normDistance("abc", "abc"), 0);
  assert.equal(normDistance("abc", "xyz"), 1);
  const els = [
    el({ testid: "meetings-segment" }),
    el({ testid: "meetings-speaker-chip-save", name: "Save" }),
    el({ testid: "meetings-speaker-chip" }),
    el({ testid: "meetings-speaker-chip-input", role: "textbox" }),
    el({ testid: "x1" }),
    el({ testid: "x2" }),
    el({ testid: "x3" }),
  ];
  const top = rankCandidates({ testid: "meetings-speaker-chp" }, els);
  assert.equal(top.length, 5);
  assert.equal(top[0].testid, "meetings-speaker-chip");
  const byName = rankCandidates({ role: "button", name: "Sav" }, [
    el({ role: "link", name: "Save" }),
    el({ role: "button", name: "Save" }),
  ]);
  assert.equal(byName[0].role, "button");
});

test("inspect stdout is short and ends with the outline path", () => {
  const els = Array.from({ length: 100 }, (_, i) => el({ name: `B${i}` }));
  const out = formatInspectStdout(
    { ...base, elements: els },
    { outline: ".proto/x/out/outline.txt", png: ".proto/x/out/inspect.png" },
  );
  const lines = out.split("\n");
  assert.ok(lines.length <= 70, `${lines.length} lines`);
  assert.equal(lines.at(-1), "outline: .proto/x/out/outline.txt");
  assert.ok(
    lines.includes(
      "counts: 100 interactive, 1 landmarks, 1 tokens, 1 common classes",
    ),
  );
  assert.ok(
    lines.includes("… 40 more elements (read .proto/x/out/outline.txt)"),
  );
  assert.ok(!lines.some((l) => l.startsWith("Tokens:")));
});
