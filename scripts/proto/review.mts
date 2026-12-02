// review.html of a run (specs/proto-tool.md "Run pipeline" 3): a pure
// builder. One self-contained page: Compare, Toggle (T key) and Play modes,
// state tabs, theme switch, acceptance list. Play mounts the proposed
// fragments live with the inlined runtime and compiled interactions.
import type { ProtoConfig } from "./compile.mts";

export type ReviewFrame = {
  state: string;
  theme: string;
  /** data: URLs of the shots. */
  current: string;
  proposed: string;
  /** Proposed fragment HTML, assets inline. */
  fragment: string;
};

export type ReviewData = {
  topic: string;
  title: string;
  acceptance: string[];
  states: string[];
  themes: string[];
  size: { width: number; height: number };
  frames: ReviewFrame[];
  /** The one shared CSS (scoped to .os-root), assets inline. */
  css: string;
  /** Text of runtime.js. */
  runtime: string;
  config: ProtoConfig;
  /** Text of the escape-hatch script.js, the body of `(proto) => {}`. */
  script?: string;
};

const esc = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
/** JSON that is safe inside a <script> element. */
const scriptJson = (v: unknown): string =>
  JSON.stringify(v)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
const scriptText = (s: string): string =>
  s.replace(/<\/script/gi, "<\\/script");

const CHROME_CSS = `
html,body{margin:0;padding:0;background:#16171a;color:#e6e7ea;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;overflow:hidden}
#pv-bar{position:fixed;inset:0 0 auto 0;height:44px;display:flex;align-items:center;gap:14px;padding:0 12px;background:#0f1012;border-bottom:1px solid #2a2c31;z-index:10;box-sizing:border-box}
#pv-bar h1{font-size:13px;font-weight:600;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:28vw}
.pv-group{display:flex;gap:2px;background:#1d1f23;border-radius:7px;padding:2px}
.pv-btn{all:unset;cursor:pointer;padding:4px 10px;border-radius:5px;color:#b8bac0;font-size:12px}
.pv-btn:hover{color:#fff}
.pv-btn[aria-pressed=true]{background:#3a3d44;color:#fff}
#pv-reset{border:1px solid #3a3d44}
#pv-main{position:fixed;inset:44px 0 0 0;display:flex}
#pv-view{flex:1;position:relative;overflow:hidden}
#pv-aside{width:240px;border-left:1px solid #2a2c31;padding:12px;box-sizing:border-box;overflow:auto;background:#121316}
#pv-aside h2{font-size:12px;margin:0 0 8px;color:#9a9ca3;text-transform:uppercase;letter-spacing:.04em}
#pv-aside ul{margin:0;padding-left:16px}
#pv-aside li{margin:0 0 8px}
.pv-pane{position:absolute;inset:0;display:none;padding:12px;box-sizing:border-box}
.pv-pane.pv-on{display:flex}
#pv-compare{gap:12px}
#pv-compare figure,#pv-toggle figure{margin:0;flex:1;display:flex;flex-direction:column;min-width:0}
figcaption{font-size:12px;color:#9a9ca3;margin:0 0 6px}
.pv-pane img{max-width:100%;max-height:calc(100% - 24px);object-fit:contain;object-position:top left;border:1px solid #2a2c31}
#pv-play{padding:0;flex-direction:column}
#pv-banner{display:none;background:#b42318;color:#fff;padding:6px 12px;font-size:12px}
#pv-banner.pv-on{display:block}
#pv-stage{position:relative;flex:1;overflow:hidden}
#pv-scale{position:absolute;left:0;top:0;transform-origin:0 0}
#pv-root .proto-state[hidden]{display:none!important}
`;

const APP_JS = `
(() => {
  const data = JSON.parse(document.getElementById("pv-data").textContent);
  const $ = (s) => document.querySelector(s);
  const ui = { mode: "compare", state: data.states[0], theme: data.themes[0], side: "proposed" };
  let live = null;
  const frame = () => data.frames[ui.state + "|" + ui.theme];
  const press = (sel, on) => { for (const b of document.querySelectorAll(sel)) b.setAttribute("aria-pressed", String(on(b))); };
  const banner = (msg) => { const b = $("#pv-banner"); b.textContent = msg ? "Prototype script error: " + msg : ""; b.classList.toggle("pv-on", !!msg); };
  function mountPlay() {
    if (live) live.dispose();
    banner("");
    const root = $("#pv-root");
    root.textContent = "";
    for (const id of data.config.states) {
      const tpl = document.querySelector('template[data-state="' + id + '"][data-theme="' + ui.theme + '"]');
      const div = document.createElement("div");
      div.className = "proto-state";
      div.dataset.state = id;
      if (tpl) div.append(tpl.content.cloneNode(true));
      root.append(div);
    }
    let script;
    if (data.script != null) {
      try { script = new Function("proto", data.script); }
      catch (err) { banner(String(err && err.message || err)); }
    }
    live = globalThis.createProto({ document, root, config: data.config, script,
      onError: (err) => banner(String(err && err.message || err)) });
    ui.state = live.proto.state;
    fit();
  }
  function fit() {
    const st = $("#pv-stage");
    const s = Math.min(st.clientWidth / data.size.width, st.clientHeight / data.size.height, 1);
    const sc = $("#pv-scale");
    sc.style.width = data.size.width + "px";
    sc.style.height = data.size.height + "px";
    sc.style.transform = "scale(" + s + ")";
  }
  function render() {
    for (const p of document.querySelectorAll(".pv-pane")) p.classList.toggle("pv-on", p.id === "pv-" + ui.mode);
    press("[data-mode]", (b) => b.dataset.mode === ui.mode);
    press("[data-theme-tab]", (b) => b.dataset.themeTab === ui.theme);
    press("[data-state-tab]", (b) => b.dataset.stateTab === ui.state);
    $("#pv-reset").style.display = ui.mode === "play" ? "" : "none";
    const f = frame();
    if (f) {
      $("#pv-cur").src = f.current;
      $("#pv-pro").src = f.proposed;
      $("#pv-one").src = f[ui.side];
      $("#pv-one-cap").textContent = (ui.side === "current" ? "Current" : "Proposed") + " — press T to switch";
    }
  }
  for (const b of document.querySelectorAll("[data-mode]"))
    b.addEventListener("click", () => { const was = ui.mode; ui.mode = b.dataset.mode; if (ui.mode === "play" && was !== "play") mountPlay(); render(); if (ui.mode === "play") fit(); });
  for (const b of document.querySelectorAll("[data-theme-tab]"))
    b.addEventListener("click", () => { ui.theme = b.dataset.themeTab; if (ui.mode === "play") mountPlay(); render(); });
  for (const b of document.querySelectorAll("[data-state-tab]"))
    b.addEventListener("click", () => { ui.state = b.dataset.stateTab; if (ui.mode === "play" && live) live.goto(ui.state); render(); });
  $("#pv-reset").addEventListener("click", () => { mountPlay(); render(); });
  // After the runtime's own listeners: keep the state tabs in step with goto.
  const sync = () => setTimeout(() => { if (ui.mode === "play" && live && ui.state !== live.proto.state) { ui.state = live.proto.state; render(); } });
  $("#pv-root").addEventListener("click", sync);
  document.addEventListener("keydown", sync);
  document.addEventListener("keydown", (e) => {
    if (ui.mode !== "toggle" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "t" || e.key === "T") { ui.side = ui.side === "current" ? "proposed" : "current"; render(); }
  });
  addEventListener("resize", fit);
  render();
})();
`;

export function buildReviewHtml(d: ReviewData): string {
  const frames = Object.fromEntries(
    d.frames.map((f) => [
      `${f.state}|${f.theme}`,
      { current: f.current, proposed: f.proposed },
    ]),
  );
  const payload = {
    states: d.states,
    themes: d.themes,
    size: d.size,
    frames,
    config: d.config,
    script: d.script ?? null,
  };
  const tabs = (attr: string, items: string[]) =>
    items
      .map(
        (x) =>
          `<button type="button" class="pv-btn" ${attr}="${esc(x)}" aria-pressed="false">${esc(x)}</button>`,
      )
      .join("");
  const templates = d.frames
    .map(
      (f) =>
        `<template data-state="${esc(f.state)}" data-theme="${esc(f.theme)}">${f.fragment}</template>`,
    )
    .join("\n");
  const acceptance = d.acceptance.length
    ? `<ul>${d.acceptance.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>`
    : "<p>No acceptance items.</p>";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(d.topic)} · proto review</title>
<style>${d.css}</style>
<style>${CHROME_CSS}</style>
</head><body>
<div id="pv-bar">
<h1 title="${esc(d.title)}">${esc(d.title)}</h1>
<div class="pv-group" role="group" aria-label="Mode">
<button type="button" class="pv-btn" data-mode="compare" aria-pressed="true">Compare</button>
<button type="button" class="pv-btn" data-mode="toggle" aria-pressed="false">Toggle</button>
<button type="button" class="pv-btn" data-mode="play" aria-pressed="false">Play</button>
</div>
<div class="pv-group" role="group" aria-label="State">${tabs("data-state-tab", d.states)}</div>
<div class="pv-group" role="group" aria-label="Theme">${tabs("data-theme-tab", d.themes)}</div>
<button type="button" class="pv-btn" id="pv-reset">Reset</button>
</div>
<div id="pv-main"><div id="pv-view">
<section class="pv-pane pv-on" id="pv-compare">
<figure><figcaption>Current</figcaption><img id="pv-cur" alt="Current"></figure>
<figure><figcaption>Proposed</figcaption><img id="pv-pro" alt="Proposed"></figure>
</section>
<section class="pv-pane" id="pv-toggle"><figure><figcaption id="pv-one-cap"></figcaption><img id="pv-one" alt="Frame"></figure></section>
<section class="pv-pane" id="pv-play"><div id="pv-banner" role="alert"></div><div id="pv-stage"><div id="pv-scale"><div id="pv-root"></div></div></div></section>
</div>
<aside id="pv-aside"><h2>Acceptance</h2>${acceptance}</aside></div>
${templates}
<script type="application/json" id="pv-data">${scriptJson(payload)}</script>
<script>${scriptText(d.runtime)}</script>
<script>${APP_JS}</script>
</body></html>
`;
}
