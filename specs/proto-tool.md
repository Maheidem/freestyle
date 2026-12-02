# `pnpm proto`: high-fidelity prototypes a small model can make

Status: in progress on branch `feat/proto-tool` (worktree
`~/Documents/dev/apps/openstyle-proto`).

## Summary

A spec-driven prototype tool for Openstyle. The model writes about 20–40 lines
of YAML. The tool does everything else:

- starts the real isolated app with a named fictional data scenario;
- reaches each UI state through steps;
- captures the current screen pixel-exact (the `scripts/prototype-snapshot/snapshot.mjs` method);
- applies declarative mock edits to get the proposed screen;
- compiles declarative interactions into a click-through board;
- writes one `compare.png`, one self-contained `review.html` and a short `summary.txt`.

A model never reads or edits app HTML or CSS. It reads a short skill, a
compact outline of the screen and one image.

Owner choices: proposal source = mock edits only; review surface = a local
review page (pi opens it in ego-browser, asks approval with `ask_user`);
interactivity = declarative actions plus an optional raw-script escape hatch;
spec format = YAML; storage = inside the project, gitignored.

## Where things live

| Path | Tracked | Content |
| --- | --- | --- |
| `scripts/proto/` | yes | tool code (`.mts`, run with `scripts/meeting-v2/ts-register.mjs`), runtime, scenarios, tests |
| `scripts/proto/lib/*.mjs` | yes | modules shared with `snapshot.mjs` (plain `.mjs` so `node snapshot.mjs` keeps working) |
| `scripts/proto/examples/*.yaml` | yes | 3 example specs, also used by the tests |
| `.proto/<topic>/spec.yaml` | no (gitignored) | the working spec |
| `.proto/<topic>/script.js` | no | optional escape-hatch script |
| `.proto/<topic>/out/` | no | all outputs; replaced on each run |
| `.agents/skills/pi-proto/SKILL.md` | yes | the pi skill, at most 60 lines |

- `.proto/` goes in `.gitignore` (biome has `vcs.useIgnoreFile: true`, so that covers biome) and knip ignore.
- Root `package.json` already has (done): scripts `proto` and `proto:test`; devDependencies `yaml` and `zod` (`catalog:`).
- CI: add a `pnpm proto:test` step to the `Checks` job in `.github/workflows/build.yml`, after the knip step.
- knip: the tool files must not be reported as unused, and `yaml`/`zod` must not be reported as unused root deps. Prefer a root workspace entry (`"."` with `entry: ["scripts/proto/cli.mts", "scripts/proto/*.test.mts", "scripts/prototype-snapshot/snapshot.mjs"]`, `project: ["scripts/proto/**"]`) if it does not create new findings elsewhere; otherwise ignoreFiles + ignoreDependencies. `pnpm run knip` must exit 0.

## CLI

All commands run from the repo root. `run` and `inspect` start the app, so
they re-run themselves under `scripts/test-runner/run.sh "$PWD" -- <process.execPath> --import ./scripts/meeting-v2/ts-register.mjs scripts/proto/cli.mts <args>`
with env `OPENSTYLE_TEST_RUNNER=1` when that variable is not set (run.sh
passes the whole env through job.json). The model never types that wrapper.

| Command | What it does | Starts the app |
| --- | --- | --- |
| `pnpm proto scenarios` | lists scenarios: id, one-line description, default route | no |
| `pnpm proto new <topic> [--scenario s] [--route r]` | writes a commented skeleton `.proto/<topic>/spec.yaml`; refuses if it exists | no |
| `pnpm proto check <topic>` | validates the spec only; prints `OK` or numbered errors | no |
| `pnpm proto inspect <topic> [--state id]` or `pnpm proto inspect --scenario s --route r` | prints a short outline (header, counts, at most 60 element rows, `outline: <path>` last), writes the full `out/outline.txt` and `out/inspect.png` (no topic: writes to `.proto/_inspect/out/`) | yes |
| `pnpm proto run <topic> [--theme dark\|light] [--state id] [--build]` | full pipeline | yes |
| `pnpm proto clean [<topic>]` | deletes `.proto/<topic>/out` (or all `out/`) | no |

Exit codes: 0 ok, 2 spec invalid, 3 target not found/ambiguous, 4 fidelity
gate failed, 5 stale build, 1 anything else. `run`, `inspect` and `check` end
with a last stdout line `exit=<n>` (the outer process prints it; the re-exec
under the runner gets `OPENSTYLE_PROTO_CHILD=1` and does not), so the code
stays visible when the output is cut.

Every error is one line: `ERROR <where>: <what>. Fix: <hint>`. `<where>` for spec
errors is `spec.yaml:<line> <path>` (use `yaml` `parseDocument` + `LineCounter`
to map a zod path to a line). Target errors list up to 5 candidates as indented
lines (`  candidate: button "Save" testid=meetings-speaker-chip-save`). A run
prints at most ~25 lines; the full log goes to `out/run.log`.

Build freshness: `run`/`inspect` exit 5 when the newest file in
`apps/electron/out` is older than the newest file under `apps/electron/src`,
`apps/server/src`, `packages/*/src`, or the newest file in `apps/server/dist`
is older than the newest under `apps/server/src`, `packages/*/src`. The message
names the build commands: `pnpm turbo build --filter=@openstyle/server && pnpm --filter @openstyle/electron build`.
`--build` runs those first.

## Spec format (zod-validated YAML)

```yaml
topic: speaker-chip-rename          # = folder name
title: Rename a speaker from the transcript chip
scenario: meeting-speakers           # from `pnpm proto scenarios`
route: /meetings                     # default: the scenario's route
size: 1440x900                       # default
themes: [dark, light]                # default [dark]
settings: { chat_research: "false" } # optional settings rows
acceptance:                          # shown on the review page
  - Clicking any Them 1 chip opens one name box
states:                              # each is reached from a fresh route load; 1..4
  - id: transcript
  - id: editing
    steps:
      - click: { testid: meetings-speaker-chip, nth: 2 }
      - fill: { target: { testid: meetings-speaker-chip-input }, value: Ana Souza }
edits:
  - states: [editing]                # optional; default all states
    target: { css: "[data-slot=popover-content]" }
    style: { width: 20rem }
  - target: { testid: meetings-speaker-chip-input }
    after: '<p class="text-xs text-muted-foreground">Speaker name</p>'
interactions:
  - on: { click: { testid: meetings-speaker-chip, all: true } }
    do: [{ goto: editing }]
  - on: { click: { role: button, name: Save } }
    do: [{ setText: { target: { testid: meetings-speaker-chip, nth: 2 }, from: { testid: meetings-speaker-chip-input } } }, { goto: transcript }]
  - on: { key: Escape }
    do: [{ goto: transcript }]
script: script.js                    # optional escape hatch
```

**Target**: exactly one of `testid`, `role` (+ optional `name`), `text`,
`label`, `css`; optional `nth` (0-based int ≥ 0). `name`/`text`/`label` match
exactly. Playwright: `getByTestId`, `getByRole(role,{name,exact:true})`,
`getByText(t,{exact:true})`, `getByLabel(l,{exact:true})`, `locator(css)`, then
`.filter({ visible: true })`. Without `nth`, more than one match is ambiguous
(exit 3). In edits and interactions `all: true` matches every element (`nth`
and `all` are exclusive; `all` is not allowed in steps); `nth` there counts
within the state.

**Steps** (one key each): `click: <target>`, `hover: <target>`,
`fill: {target, value}`, `press: <key>`, `wait: <ms ≤ 5000>`, `waitFor: <target>`.

**Edit ops** (exactly one per edit, plus `target` and optional `states`):
`text`, `style` (object, merged), `addClass`, `removeClass` (space-separated),
`attr` (`{name: value|null}`, null removes), `remove: true`, `before`, `after`,
`prepend`, `append`, `replace` (HTML strings), `hide: true`. No free-form CSS.

**Interactions**: `on:` one of `click|input|change: <target>` or `key: <key>`
(document-wide). `do:` ≥ 1 actions in order, one key each: `goto: <state>`;
`show|hide|toggle: <target>`; `addClass|removeClass|toggleClass: {target, class}`;
`setText: {target, value | from: <input target>}`; `setValue: {target, value}`;
`focus: <target>`.

**Script escape hatch**: `script.js` is plain JS wrapped as
`(proto) => { ... }`. API: `proto.$(target)`, `proto.$$(target)`,
`proto.goto(state)`, `proto.on(event, target, fn)`, `proto.state`,
`proto.show`, `proto.hide`, `proto.setText`. Targets in the script are the
same objects as in YAML, but only targets that also appear somewhere in the
spec are stamped; a script may also pass a raw CSS selector string. It runs
after the declarative bindings; a thrown error shows a red banner in Play mode.

**Cross-reference checks** (`check`, exit 2): `topic` equals the folder name;
state ids unique, `^[a-z][a-z0-9-]*$`; `edits[].states` and every `goto` name a
known state; `scenario` is a known id; `size` is `WxH` with 480 ≤ W,H ≤ 3000;
`themes` ⊆ {dark, light}, unique; ≤ 4 states; `script` file exists.

## Design of the compiled interactions (decided)

- Each distinct target (stable JSON key of the target object, including
  nth/all) used in edits, interactions or the `from` of actions gets an id
  `t<n>`. In the live page every matched element gets that id added to the
  space-separated attribute `data-proto` (selector `[data-proto~="t3"]`).
  Stamping happens before the current capture, so both serializations carry it.
- Compiler output (pure function `compileInteractions(spec, targetIds)`):

  ```json
  { "states": ["transcript", "editing"], "initial": "transcript",
    "bindings": [
      { "on": { "type": "click", "sel": "[data-proto~=\"t1\"]" },
        "do": [ { "op": "goto", "state": "editing" } ] },
      { "on": { "type": "key", "key": "Escape" }, "do": [ ... ] } ] }
  ```
  Action shapes: `{op:"goto",state}`, `{op:"show"|"hide"|"toggle",sel}`,
  `{op:"addClass"|"removeClass"|"toggleClass",sel,cls}`,
  `{op:"setText",sel,value}` or `{op:"setText",sel,fromSel}`,
  `{op:"setValue",sel,value}`, `{op:"focus",sel}`.
- Runtime semantics (`scripts/proto/runtime.js`, plain JS ~150 lines, exports
  a factory `createProto({ document, root, config, onError })` usable both in
  the page and in node tests with a fake DOM): each state's proposed fragment
  sits in `<div class="proto-state" data-state="<id>">` under the play root;
  `goto` hides all and shows one. Triggers match only inside the active state
  (event delegation on the root with `closest(sel)`; keys on `document`).
  Reads (`fromSel`) come from the active state. Mutations (setText, setValue,
  show/hide/toggle, classes) apply to matches in **all** states, so a change
  made in one state stays visible after `goto`. `focus` acts on the active state.
- The page also gets a Reset button (re-renders the original fragments).

## Run pipeline

1. Validate (exit 2), check build freshness (exit 5). Start the isolated
   server on a **free port** (not 8791), seed the scenario plus `settings`,
   launch the built app in quiet mode with sRGB and scale 1, as `snapshot.mjs`.
2. For each theme, then each state (`--theme`/`--state` restrict):
   1. set theme (`localStorage.theme`), reload, go to route, run steps (each
      step target must resolve to exactly one element, else exit 3);
   2. resolve every target used by this state's edits and by all interactions
      and actions (Playwright locators), stamp `data-proto`. Missing/ambiguous
      edit target → exit 3 with candidates; a target absent in a state is fine
      for interactions; ambiguous (no nth/all) is always exit 3; an invalid
      `css` selector is exit 2 (one-backslash YAML hint). Each `all: true`
      edit adds a summary warning with its match count per frame;
   3. neutralize hover and focus, add the snap-helper backdrop (as snapshot.mjs);
   4. current shot `frames/<state>.<theme>.current.png`, serialize (`current` fragment);
   5. apply this state's edits to the live DOM (mark each edited/inserted
      node with `data-proto-edit="<i>"`), wait 2 animation frames, re-stamp
      the interaction targets (an id already in the page keeps its element;
      targets that exist only inside inserted HTML get their id now), verify
      each edit is still present (else warning `edit lost on re-render:
      edits[i]` and exit 4 is NOT used — it is a summary warning), proposed shot
      `frames/<state>.<theme>.proposed.png`, serialize (`proposed` fragment);
   6. fidelity gate on the current capture: render the standalone current page
      offscreen in the same Electron and diff with the real shot. Pass when
      `over16 < 0.05%`, else exit 4 (diff PNG kept).
3. Outputs in `out/` (folder replaced on each run): `compare.png` (grid, one
   row per state×theme, columns Current | Proposed, labelled, ≤ 1600 px wide),
   `review.html`, `summary.txt` (≤ 25 lines: per state/theme fidelity numbers
   and edits applied; warnings; output paths; acceptance list), `frames/`,
   `run.log`, `manifest.json` (commit, dirty flag, spec sha256, per-state numbers).

`review.html`: self-contained (fonts and images inline as data URLs; one
shared CSS — warn in summary if CSS differs between captures). Modes:
Compare (current and proposed PNGs side by side), Toggle (one frame, `T`
switches), Play (proposed fragments live with the compiled interactions,
scaled to fit). State tabs, theme switch, acceptance list. Runtime inlined.

Limits: ≤ 4 states × 2 themes; watchdog 10 minutes.

## Inspect outline (the model's main input)

Text, ≤ ~150 lines (pure formatter `formatOutline(data)` in `outline.mts`,
the in-page collector separate):
- header: route, state, size, count of `meetings-*` test ids;
- numbered visible interactive elements in document order:
  `#12 button "Save" testid=… nth-of-same=2/5 [x,y,w,h]`;
- landmarks and headings, text cut to 60 chars;
- repeated test ids collapsed: `meetings-speaker-chip ×8 (Them 1 ×5, Them 2 ×3)`;
- design-token cheat sheet: CSS custom property names used on screen
  (in class names like `bg-[var(--x)]` and the theme tokens) and the 15 most
  common utility classes on text, button and chip elements.

Candidate ranking (pure `rankCandidates(target, elements)`): closest by testid
and name (normalized edit distance), role match as a tiebreak; top 5.

## Scenarios (fictional data, committed)

`scripts/proto/scenarios/<id>.mts` exports `{ id, description, route, seed(dbPath, ctx) }`;
`scenarios/index.mts` holds the static list. Seeding uses direct `node:sqlite`.

| id | Data | Default route |
| --- | --- | --- |
| `demo` | today's snapshot seed: `seedDatabase` from `scripts/site-captures/seed-data.mjs` + `seedExtra` (colored folders) | `/meetings` |
| `meeting-speakers` | one open meeting with 14 lines: Me, Them 1 ×6, Them 2 ×4 unnamed (no `meeting_speakers` rows), one unidentified line (`system` source, `speaker_label` NULL); calendar columns set (`calendar_title`, `calendar_attendees` JSON array of `{name,email,isOrganizer}` with 3 attendees) | `/meetings` |
| `meetings-empty` | no meetings, no folders | `/meetings` |
| `dictation-history` | 25 `transcription_history` rows across 3 languages (`language` column) and 5 days | `/` |

All scenarios also need the default models configured (as snapshot.mjs does
via `POST /api/models/configured`) and the first-run settings (tutorial
dismissed, `meeting_enhance_prompt_seen`).

## Refactor of `snapshot.mjs` (no behavior change)

Split into `scripts/proto/lib/`: `isolated-app.mjs` (scratch dirs, model
stubs, server start on a given port, model config, launch, dashboard window,
size/focus, prepare-shot helper, offscreen render, cleanup), `serialize.mjs`
(the in-page serializer, unchanged), `outputs.mjs` (asset hashing, scoped css
+ fragment, standalone page), `diff.mjs` (the Pillow diff; plus
`composeGrid` for `compare.png`). `snapshot.mjs` becomes a thin CLI with the
same flags, files and last `DIFF` line; port 8791 stays its default.
The Claude `prototype-snapshot` skill gets one line pointing to `pnpm proto`.

## pi skill `pi-proto` (≤ 60 lines)

When to use (any visible UI change, before code; `pi-feature` 1b points
here); the loop (new → inspect → edit spec → check → run it yourself with bash
timeout 900 s (or delegate it) → read summary.txt, then compare.png (no image
support: local Qwen vision via raw API, see ~/.pi/agent/AGENTS.md) → open
review.html in ego-browser → ask the owner with `ask_user`
approve/change/drop); cheat sheet; exit codes + fixes; rules (fictional data
only, never edit `out/`, prefer testid/role over css, no new colors — use
tokens from the outline). `.agents/skills/README.md` and `pi-ship-flow` link it.

## Tests

`pnpm proto:test` (node:test, no app, runs in CI): schema (examples parse;
unknown op, two ops in one edit, goto to unknown state, nth < 0, bad size
each give the expected one-line message and path); compiler (expected JSON);
runtime against a small fake DOM (goto, setText from input, key binding);
candidate ranking; outline formatting (repeats collapse, line cap).

Live checks (each in a delegated child): snapshot regression
(`over16 < 0.05%`, same files); each example spec runs exit 0; Play-mode
Playwright check of `speaker-chip-rename`; error UX (misspelled testid → exit
3 with right candidate first; stale build → exit 5); small-model trial
(pi child on `local-mac/Qwen3.8-27B@adaptive`, ≤ 3 runs); hygiene (no TCC
prompts, no leftover process on the port, nothing under `.proto/` in git
status, biome/knip/proto:test pass).

## Assumptions

Mock edits only; local approval loop only; edits apply to the live DOM before
the proposed capture (re-render loss is reported, no auto-retry);
`.proto/` per worktree; macOS arm64 only.
