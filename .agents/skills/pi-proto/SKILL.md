---
name: pi-proto
description: pi-only. Make a high-fidelity prototype of a visible UI change before code with `pnpm proto` - a short YAML spec, the real isolated app with fictional data, current vs proposed frames, a click-through review page. Use for any prototype, mock, board or hi-fi request, and for pi-feature step 1b.
---

# Prototypes with `pnpm proto` (pi)

You write ~20–40 lines of YAML in `.proto/<topic>/spec.yaml` (gitignored). The tool starts the real app isolated (Test Runner, free port, fictional scenario), captures each state pixel-exact, applies your mock edits and writes `out/summary.txt`, `out/compare.png`, `out/review.html`. Use it for every visible UI change, before code. Spec: `specs/proto-tool.md`. Examples in `scripts/proto/examples/` (copy the closest, then change it to the task):

- popover or editing state, mock box with click-through: `speaker-chip-rename.yaml`
- empty state, text and button changes: `meetings-empty-cta.yaml`
- inserted row or filter chips in a list: `history-filter.yaml`

## Loop

1. `pnpm proto scenarios`, then `pnpm proto new <topic> --scenario <id> [--route /x]` (commented skeleton). Topic: lowercase, digits, `-`.
2. `pnpm proto inspect <topic> [--state id]` (starts the app: bash timeout 900 s) prints a short outline and `outline: <path>`; the full one is `out/outline.txt`, the shot `out/inspect.png`. No spec yet: `pnpm proto inspect --scenario <id> --route /x`.
3. Pick targets from the numbered outline (`nth-of-same=i/n` → `nth: i`). Edit `spec.yaml`: `acceptance`, `states` (+ steps), `edits`, `interactions`.
4. `pnpm proto check <topic>` until it prints `OK` (no app, instant).
5. Run it yourself with bash timeout 900 s (or delegate it), never piped: `pnpm proto run <topic> [--state id] [--theme dark|light] [--build]`.
6. Read `out/summary.txt`: head `OK` or `FIDELITY FAILED`, one `pass|FAIL <state>.<theme> over16=…` line per frame, `warning:` lines, acceptance. Then look at `out/compare.png` (one row per state×theme, Current | Proposed). No image support: send it to the local Qwen vision model by the raw API (`~/.pi/agent/AGENTS.md` "Vision fallback").
7. Open `out/review.html` in ego-browser (`~/.agents/skills/ego-browser/SKILL.md`): Compare, Toggle (`T` key), Play (click-through, Reset). Ask the owner with `ask_user`: approve / change / drop. Change → step 3. Approved → put the `.proto/<topic>/` path in the PR body.

## Cheat sheet (one key per step, edit op and action)

| Part | Shape |
| --- | --- |
| Target | one of `testid`, `role` (+ `name`), `text`, `label`, `css`; `nth: 0..`; `all: true` in edits/interactions only. `name`/`text`/`label` match exactly; visible elements only |
| Top keys | `topic` (= folder), `title`, `scenario`, `route`, `size: 1440x900`, `themes: [dark, light]`, `settings`, `acceptance`, `states` (1–4, id `a-z0-9-`), `edits`, `interactions`, `script` |
| Steps | `click: T`, `hover: T`, `fill: {target: T, value}`, `press: Escape`, `wait: ms` (≤ 5000), `waitFor: T` |
| Edits | `target: T` + optional `states: [id]` + one op: `text`, `style: {k: v}`, `addClass`, `removeClass`, `attr: {name: v or null}`, `remove: true`, `hide: true`, `before`/`after`/`prepend`/`append`/`replace: "<html>"` |
| Triggers | `on:` `click: T`, `input: T`, `change: T`, or `key: Escape` |
| Actions | `do:` list of `goto: state`, `show`/`hide`/`toggle: T`, `addClass`/`removeClass`/`toggleClass: {target: T, class}`, `setText: {target: T, value or from: T}`, `setValue: {target: T, value}`, `focus: T` |

Each state starts from a fresh route load; steps must hit exactly one element. Mutations from actions apply in all states, so a rename stays after `goto`. A target that exists only in inserted HTML works in interactions (see `speaker-chip-rename.yaml`). Escape hatch: `script: script.js` (body of `(proto) => {}`; `proto.$`, `$$`, `goto`, `on`), only when actions cannot do it.

## Exit codes

Do not pipe proto commands (no `| tail`, `| head`): the last stdout line is `exit=<n>`.

| Code | Meaning | Fix |
| --- | --- | --- |
| 0 | OK | read summary.txt |
| 1 | other: bad topic/flag, spec already exists, build failed, no Pillow, 10 min watchdog | read the `ERROR … Fix:` line and `out/run.log` |
| 2 | spec invalid | each line is `ERROR spec.yaml:<line> <path>: … Fix: …`; fix, then `pnpm proto check` |
| 3 | target matches 0 or >1 visible elements | use a `candidate:` line or the outline; add `nth`, or `all: true` in edits/interactions |
| 4 | fidelity gate: copy differs from the app (`over16` ≥ 0.05 %) | look at the diff PNG named in the error; scrolled or animating content: add a `waitFor`/`wait` step, pick a still state |
| 5 | stale build | add `--build`, or run `pnpm turbo build --filter=@openstyle/server && pnpm --filter @openstyle/electron build` |

Warning `edit lost on re-render: edits[i]`: React redrew that node. Target a stabler parent, or reach the state with steps first. Warning `edits[i] all: true matched N`: check N is the count you meant (a class can hit other cards). `all: true` inserts the same HTML everywhere; a value that differs per row (language, name) needs one edit per row with `nth`.

## Rules

- Fictional data only: the scenarios. Never the owner's DB, profile or port 4649.
- Never edit files in `out/` (each run replaces it) or any app code. The spec is the only input.
- Prefer `testid` and `role` targets; `css` only when nothing else is unique.
- No new colors. Use the tokens from the outline (`Tokens:` line, as `bg-[var(--x)]`) and `specs/design-system.md`.
- Inserted HTML uses only classes the app already ships (outline `Common classes:`, or copy them from an existing element; see the examples). A new button or badge next to an existing one copies that element's classes (find them with `rg` on its text in `apps/electron/src`; read only). Tailwind builds only classes the app code uses: a new class has no style.
