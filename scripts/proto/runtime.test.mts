import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

// A tiny fake DOM: enough for `.proto-state` and `[data-proto~="tN"]`.
type Listener = (e: { type: string; target?: El; key?: string }) => void;
class Node0 {
  listeners = new Map<string, Listener[]>();
  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  }
  emit(e: { type: string; target?: El; key?: string }) {
    for (const fn of this.listeners.get(e.type) ?? []) fn(e);
  }
}
class El extends Node0 {
  attrs: Record<string, string>;
  children: El[] = [];
  parent: El | null = null;
  hidden = false;
  textContent = "";
  value: string | undefined;
  style: Record<string, string> = {};
  focused = false;
  classes = new Set<string>();
  classList = {
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
    toggle: (c: string) =>
      this.classes.has(c) ? this.classes.delete(c) : this.classes.add(c),
  };
  constructor(attrs: Record<string, string> = {}, children: El[] = []) {
    super();
    this.attrs = attrs;
    for (const c of children) {
      c.parent = this;
      this.children.push(c);
    }
  }
  getAttribute(n: string) {
    return this.attrs[n] ?? null;
  }
  focus() {
    this.focused = true;
  }
  matches(sel: string): boolean {
    if (sel === ".proto-state")
      return (this.attrs.class ?? "").split(" ").includes("proto-state");
    const m = /^\[data-proto~="(\w+)"\]$/.exec(sel);
    if (!m) throw new Error(`fake DOM: unsupported selector ${sel}`);
    return (this.attrs["data-proto"] ?? "").split(" ").includes(m[1]);
  }
  querySelectorAll(sel: string): El[] {
    return this.children.flatMap((c) => [
      ...(c.matches(sel) ? [c] : []),
      ...c.querySelectorAll(sel),
    ]);
  }
  closest(sel: string): El | null {
    for (let n: El | null = this; n; n = n.parent) if (n.matches(sel)) return n;
    return null;
  }
}

const runtime = readFileSync(new URL("./runtime.js", import.meta.url), "utf8");
function load() {
  const ctx: Record<string, any> = {};
  vm.runInNewContext(runtime, ctx);
  return ctx.createProto;
}

const state = (id: string, kids: El[]) =>
  new El({ class: "proto-state", "data-state": id }, kids);
const tag = (ids: string, extra: Partial<El> = {}) =>
  Object.assign(new El({ "data-proto": ids }), extra);

function fixture(script?: (proto: any) => void) {
  const chipA = tag("t2");
  const chipB = tag("t2");
  const inputB = tag("t0", { value: "Priya Raman" });
  const save = tag("t1");
  const root = new El({}, [
    state("transcript", [chipA]),
    state("editing", [chipB, inputB, save]),
  ]);
  const document = new Node0();
  const errors: unknown[] = [];
  const s = (n: number) => `[data-proto~="t${n}"]`;
  const config = {
    states: ["transcript", "editing"],
    initial: "transcript",
    bindings: [
      {
        on: { type: "click", sel: s(2) },
        do: [{ op: "goto", state: "editing" }],
      },
      {
        on: { type: "click", sel: s(1) },
        do: [
          { op: "setText", sel: s(2), fromSel: s(0) },
          { op: "goto", state: "transcript" },
        ],
      },
      {
        on: { type: "key", key: "Escape" },
        do: [{ op: "goto", state: "transcript" }],
      },
    ],
    targets: { '{"testid":"chip"}': s(2) },
  };
  const api = load()({
    document,
    root,
    config,
    onError: (e: unknown) => errors.push(e),
    script,
  });
  const [tr, ed] = root.children;
  const click = (target: El) => root.emit({ type: "click", target });
  return {
    api,
    root,
    document,
    errors,
    tr,
    ed,
    chipA,
    chipB,
    inputB,
    save,
    click,
  };
}

test("starts in the initial state", () => {
  const f = fixture();
  assert.equal(f.tr.hidden, false);
  assert.equal(f.ed.hidden, true);
});

test("goto on click, triggers only inside the active state", () => {
  const f = fixture();
  f.click(f.save); // save is in the hidden state: ignored
  assert.equal(f.api.proto.state, "transcript");
  f.click(f.chipA);
  assert.equal(f.api.proto.state, "editing");
  assert.equal(f.tr.hidden, true);
  assert.equal(f.ed.hidden, false);
});

test("setText from the active input applies to all states", () => {
  const f = fixture();
  f.click(f.chipA);
  f.click(f.save);
  assert.equal(f.api.proto.state, "transcript");
  assert.equal(f.chipA.textContent, "Priya Raman");
  assert.equal(f.chipB.textContent, "Priya Raman");
});

test("key binding on document", () => {
  const f = fixture();
  f.api.goto("editing");
  f.document.emit({ type: "keydown", key: "Enter" });
  assert.equal(f.api.proto.state, "editing");
  f.document.emit({ type: "keydown", key: "Escape" });
  assert.equal(f.api.proto.state, "transcript");
});

test("class, show/hide, setValue and focus ops", () => {
  const f = fixture();
  f.api.dispose();
  const ctx = load();
  const el = tag("t9");
  const root = new El({}, [state("a", [el])]);
  const sel = '[data-proto~="t9"]';
  const config = {
    states: ["a"],
    initial: "a",
    bindings: [
      {
        on: { type: "click", sel },
        do: [
          { op: "addClass", sel, cls: "on big" },
          { op: "toggleClass", sel, cls: "big" },
          { op: "hide", sel },
          { op: "toggle", sel },
          { op: "setValue", sel, value: "v" },
          { op: "focus", sel },
        ],
      },
    ],
  };
  ctx({ document: new Node0(), root, config });
  root.emit({ type: "click", target: el });
  assert.deepEqual([...el.classes], ["on"]);
  assert.equal(el.style.display, "");
  assert.equal(el.value, "v");
  assert.equal(el.focused, true);
});

test("script API, and script errors go to onError", () => {
  const f = fixture((proto) => {
    proto.on("click", { testid: "chip" }, (el: El) => {
      el.textContent = "clicked";
    });
    proto.setText('[data-proto~="t1"]', "Rename");
  });
  assert.equal(f.save.textContent, "Rename");
  f.click(f.chipA);
  assert.equal(f.chipA.textContent, "clicked");
  assert.equal(f.api.proto.$({ testid: "chip" }), f.chipB);
  assert.equal(f.errors.length, 0);
  const bad = fixture(() => {
    throw new Error("boom");
  });
  assert.equal((bad.errors[0] as Error).message, "boom");
  const unknown = fixture((proto) => proto.$({ testid: "nope" }));
  assert.match(String(unknown.errors[0]), /target not in the spec/);
});

test("dispose removes the listeners", () => {
  const f = fixture();
  f.api.dispose();
  f.click(f.chipA);
  assert.equal(f.api.proto.state, "transcript");
});
