// Play-mode runtime of `pnpm proto` (specs/proto-tool.md "Runtime semantics").
// A classic script: review.html inlines it, node tests run it in a vm context.
// It defines globalThis.createProto and nothing else. `script` is the
// escape-hatch function `(proto) => { ... }` (review.html inlines the user's
// script.js as that function's body), never a string.
//
// Each state's proposed fragment is a `.proto-state[data-state=<id>]` under
// `root`. Triggers fire only inside the active state (delegation on root,
// keys on document). Reads come from the active state; mutations apply to
// the matches in all states, so a change stays visible after goto.

function createProto({ document, root, config, onError, script }) {
  const report = (err) => {
    if (onError) onError(err);
  };
  let current = config.initial;
  const states = () => Array.from(root.querySelectorAll(".proto-state"));
  const active = () =>
    states().find((s) => s.getAttribute("data-state") === current);
  const inAll = (sel) =>
    states().flatMap((s) => Array.from(s.querySelectorAll(sel)));
  const inActive = (sel) => {
    const a = active();
    return a ? Array.from(a.querySelectorAll(sel)) : [];
  };
  const isHidden = (el) => el.hidden || el.style.display === "none";
  const setHidden = (el, hide) => {
    el.hidden = false;
    el.style.display = hide ? "none" : "";
  };
  const textOf = (el) =>
    el.value !== undefined && el.value !== null ? el.value : el.textContent;

  function goto(id) {
    if (!config.states.includes(id)) throw new Error(`unknown state '${id}'`);
    current = id;
    for (const s of states()) s.hidden = s.getAttribute("data-state") !== id;
  }

  function run(action) {
    const { op, sel, cls } = action;
    if (op === "goto") return goto(action.state);
    if (op === "focus") return inActive(sel)[0]?.focus?.();
    if (op === "setText" && action.fromSel) {
      const src = inActive(action.fromSel)[0];
      const value = src ? textOf(src) : "";
      for (const el of inAll(sel)) el.textContent = value;
      return;
    }
    for (const el of inAll(sel)) {
      if (op === "show") setHidden(el, false);
      else if (op === "hide") setHidden(el, true);
      else if (op === "toggle") setHidden(el, !isHidden(el));
      else if (op === "setText") el.textContent = action.value;
      else if (op === "setValue") el.value = action.value;
      else if (
        op === "addClass" ||
        op === "removeClass" ||
        op === "toggleClass"
      ) {
        const method = op.slice(0, -5);
        for (const c of cls.split(/\s+/).filter(Boolean))
          el.classList[method](c);
      } else throw new Error(`unknown op '${op}'`);
    }
  }

  const safe = (fn) => {
    try {
      fn();
    } catch (err) {
      report(err);
    }
  };
  // The element `sel` matches from the event target, if it is in the state
  // that was active when the event started (a goto by an earlier listener
  // of the same event does not re-route it).
  const seen = new WeakMap();
  const hitIn = (event, sel) => {
    if (!seen.has(event)) seen.set(event, active());
    const el = event.target?.closest?.(sel);
    return el && el.closest(".proto-state") === seen.get(event) ? el : null;
  };

  const listeners = [];
  const listen = (node, type, fn) => {
    node.addEventListener(type, fn);
    listeners.push([node, type, fn]);
  };
  for (const type of ["click", "input", "change"]) {
    const mine = config.bindings.filter((b) => b.on.type === type);
    if (!mine.length) continue;
    listen(root, type, (event) => {
      for (const b of mine)
        if (hitIn(event, b.on.sel)) safe(() => b.do.forEach(run));
    });
  }
  const keys = config.bindings.filter((b) => b.on.type === "key");
  if (keys.length)
    listen(document, "keydown", (event) => {
      for (const b of keys)
        if (event.key === b.on.key) safe(() => b.do.forEach(run));
    });

  // Escape-hatch script API: targets are YAML-style objects or CSS strings.
  const selOf = (target) => {
    if (typeof target === "string") return target;
    const key = JSON.stringify(
      Object.fromEntries(
        Object.entries(target)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    );
    const sel = config.targets?.[key];
    if (!sel) throw new Error(`target not in the spec: ${key}`);
    return sel;
  };
  const proto = {
    $: (t) => inActive(selOf(t))[0] ?? null,
    $$: (t) => inActive(selOf(t)),
    goto,
    get state() {
      return current;
    },
    on(type, target, fn) {
      const sel = selOf(target);
      listen(root, type, (event) => {
        const el = hitIn(event, sel);
        if (el) safe(() => fn(el, event));
      });
    },
    show: (t) => run({ op: "show", sel: selOf(t) }),
    hide: (t) => run({ op: "hide", sel: selOf(t) }),
    setText: (t, value) => run({ op: "setText", sel: selOf(t), value }),
  };

  safe(() => goto(current));
  if (script) safe(() => script(proto));

  return {
    proto,
    goto: (id) => safe(() => goto(id)),
    dispose() {
      for (const [node, type, fn] of listeners)
        node.removeEventListener(type, fn);
      listeners.length = 0;
    },
  };
}

globalThis.createProto = createProto;
