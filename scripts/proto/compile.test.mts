import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compileInteractions } from "./compile.mts";
import { parseSpec } from "./spec.mts";
import {
  assignTargetIds,
  describeTarget,
  selFor,
  targetKey,
} from "./targets.mts";

const file = join(
  dirname(fileURLToPath(import.meta.url)),
  "examples/speaker-chip-rename.yaml",
);

function example() {
  const r = parseSpec(readFileSync(file, "utf8"), {
    folderName: "speaker-chip-rename",
  });
  assert.ok(r.ok);
  return r.spec;
}

test("target keys ignore key order", () => {
  assert.equal(
    targetKey({ nth: 1, testid: "x" }),
    targetKey({ testid: "x", nth: 1 }),
  );
  assert.notEqual(
    targetKey({ testid: "x" }),
    targetKey({ testid: "x", nth: 0 }),
  );
  assert.equal(selFor("t3"), '[data-proto~="t3"]');
  assert.equal(
    describeTarget({ role: "button", name: "Save", nth: 2 }),
    'role=button name="Save" nth=2',
  );
});

test("ids: edits first, then triggers, actions and from, deduplicated", () => {
  const ids = assignTargetIds(example());
  assert.deepEqual(
    [...ids.values()].map((v) => `${v.id} ${describeTarget(v.target)}`),
    [
      "t0 testid=meetings-speaker-chip nth=0",
      "t1 testid=meetings-speaker-chip all",
      "t2 testid=proto-name-save",
      't3 role=button name="Edit speaker Them 1" all',
      "t4 testid=proto-name-input",
      "t5 testid=proto-name-cancel",
    ],
  );
});

test("compiles the example to the expected config", () => {
  const spec = example();
  const config = compileInteractions(spec, assignTargetIds(spec));
  const s = (n: number) => `[data-proto~="t${n}"]`;
  assert.deepEqual(config, {
    states: ["transcript", "editing"],
    initial: "transcript",
    bindings: [
      {
        on: { type: "click", sel: s(1) },
        do: [{ op: "goto", state: "editing" }],
      },
      {
        on: { type: "click", sel: s(2) },
        do: [
          { op: "setText", sel: s(3), fromSel: s(4) },
          { op: "goto", state: "transcript" },
        ],
      },
      {
        on: { type: "click", sel: s(5) },
        do: [{ op: "goto", state: "transcript" }],
      },
      {
        on: { type: "key", key: "Escape" },
        do: [{ op: "goto", state: "transcript" }],
      },
    ],
    targets: {
      [targetKey({ testid: "meetings-speaker-chip", nth: 0 })]: s(0),
      [targetKey({ testid: "meetings-speaker-chip", all: true })]: s(1),
      [targetKey({ testid: "proto-name-save" })]: s(2),
      [targetKey({
        role: "button",
        name: "Edit speaker Them 1",
        all: true,
      })]: s(3),
      [targetKey({ testid: "proto-name-input" })]: s(4),
      [targetKey({ testid: "proto-name-cancel" })]: s(5),
    },
  });
});

test("every action shape", () => {
  const r = parseSpec(
    `topic: t
title: T
scenario: demo
states: [{ id: a }]
interactions:
  - on: { input: { css: "#i" } }
    do:
      - show: { css: ".x" }
      - hide: { css: ".x" }
      - toggle: { css: ".x" }
      - addClass: { target: { css: ".x" }, class: on }
      - removeClass: { target: { css: ".x" }, class: on }
      - toggleClass: { target: { css: ".x" }, class: on }
      - setText: { target: { css: ".x" }, value: hi }
      - setValue: { target: { css: "#i" }, value: v }
      - focus: { css: "#i" }
`,
    { folderName: "t" },
  );
  assert.ok(r.ok, r.ok ? "" : r.errors.join("\n"));
  const c = compileInteractions(r.spec, assignTargetIds(r.spec));
  const [i, x] = ['[data-proto~="t0"]', '[data-proto~="t1"]'];
  assert.deepEqual(c.bindings[0].on, { type: "input", sel: i });
  assert.deepEqual(c.bindings[0].do, [
    { op: "show", sel: x },
    { op: "hide", sel: x },
    { op: "toggle", sel: x },
    { op: "addClass", sel: x, cls: "on" },
    { op: "removeClass", sel: x, cls: "on" },
    { op: "toggleClass", sel: x, cls: "on" },
    { op: "setText", sel: x, value: "hi" },
    { op: "setValue", sel: i, value: "v" },
    { op: "focus", sel: i },
  ]);
});
