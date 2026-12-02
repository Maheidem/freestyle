---
name: pi-feature
description: pi-only. The harness for building a feature or fix in Openstyle with pi - issue and user-visible acceptance, a high-fidelity prototype from a real DOM snapshot approved by the owner, branch and worktree, implementation, a proof ladder (unit, red-to-green e2e of the real user action), real-life QA in the isolated app with an evidence folder, council when quality changes, all long runs in delegated children, then ship. Use before writing any feature or bug-fix code.
---

# Feature harness (pi)

pi-only skill. A main pi session is the coordinator. It plans, edits small
things, delegates every long run (tests, builds, E2E, CI waits, releases) to
background children with `delegate`, watches them with `delegate_status`, and
acts on their reports. It never blocks itself on a 15-minute command.

Why this exists: PR #449 (click a "Them N" chip to rename the speaker)
shipped in 3.1.0-alpha.6 with unit tests of two pure helpers only. Nobody
clicked the chip. In the app nothing happened: every segment of the speaker
opened a popover at once and they closed each other. One E2E that clicked a
chip on a speaker with 3 segments would have caught it.

## 1. Before code

1. `bash scripts/branch-status.sh` → 0 problems; at most 2 open PRs.
2. An issue exists (`GH_TOKEN="$(gh auth token -u Maheidem)" gh issue create ...`).
3. Write the acceptance as **what the user does and sees**, with realistic
   data shapes: "on a meeting where Them 1 has many lines, click any Them 1
   chip → a name box opens and stays open; Save renames every Them 1 chip".
   Not "SpeakerChip renders a Popover". List the edge data: many rows per
   entity, zero rows, Me vs Them, long names, other locales.
4. Non-trivial: a spec section in `specs/` first (house rule), with the
   Mermaid diagram rules of `AGENTS.md`.
5. Unclear owner choice (UX, scope, naming) → `ask_user`, not a guess.

## 1b. High-fidelity prototype (any visible UI change)

The owner approves the look and the click flow **before** code. Owner rule
(2026-11-11): a hi-fi board comes from a real DOM snapshot of the running
app, never drawn by hand. Mechanics: `.claude/skills/prototype-snapshot/SKILL.md`
(read `live-testing` first). A child runs:

```bash
scripts/test-runner/run.sh "$PWD" -- node scripts/prototype-snapshot/snapshot.mjs \
  --out "$HOME/Library/Application Support/Openstyle-eval/proto/<topic>" --name <screen> \
  [--route /meetings] [--click "button:<name>"] [--theme light]
```

- Pass: last line `DIFF ... over16` below 0.05 %. Look at `<screen>.diff.png`.
- Fix board: edit only the changed element in `<screen>.html` (a copy named
  `<screen>.proposed.html`); a click-through board wires only the part under
  test (skill section 6). Snapshot both themes when colors change.
- pi has no claude.ai Design canvas (`Artifact` is a Claude Code tool). Show
  the owner the local boards instead: open the `.html` files with ego-browser
  (`/Users/maheidem/.agents/skills/ego-browser/SKILL.md`), screenshot current
  vs proposed side by side, and ask with `ask_user` (approve / change / drop).
  A board for the shared canvas: ask the main Claude Code session to publish it.
- The approved board is the acceptance for step 4's UI checks. Record its path
  in the PR body.

## 2. Branch

```bash
bash scripts/branch-start.sh feat/topic <issue> "<goal>" "specs/x.md#n"
```

A second lane while a PR is in flight: a worktree, not a branch switch:
`git worktree add -b fix/topic ../openstyle-topic origin/main`, then
`pnpm install` there. Every Node command: `PATH="/opt/homebrew/opt/node@22/bin:$PATH"`.

## 3. Build it

Small edits: the coordinator. Bigger or parallel work: a `delegate` child
with a brief (template below). Follow the LLM design ethos and the UI
conventions in `AGENTS.md` (tokens, `t()` for every string, 7 locales).

## 4. Proof ladder (each rung run by a delegated child)

| Change touches | Required proof |
| --- | --- |
| pure logic | unit test (`pnpm --filter <pkg> test tests/<file>.test.ts`, no `--`) |
| any UI interaction | Playwright E2E that does the user action on realistic data and asserts the visible result; it must FAIL with the fix stashed and PASS with it (red → green) |
| visible layout | prototype board approved (1b) and real-life QA screenshots (4b) |
| meeting transcript / summary quality | council verdict (`.claude/skills/council/SKILL.md`) |
| server route | route test in `apps/server/tests/` |

Always: `pnpm biome check .`, `pnpm --filter @openstyle/electron typecheck`,
`pnpm run knip` (new files must be imported or listed).

## 4b. Real-life QA with evidence (before ship, every user-facing change)

Green tests are not "it works". A child runs the built branch in the isolated
app (`.claude/skills/live-testing/SKILL.md`: Test Runner, quiet mode,
fictional data, never port 4649 or the owner's profile) and does the
acceptance steps as a user would. For a built-in LLM change use
`.claude/skills/app-check/SKILL.md` (one command does the whole proof).

Evidence folder (not `/tmp`, macOS cleans it):
`~/Library/Application Support/Openstyle-eval/qa/<topic>-<YYYYMMDD-HHMM>/`

| File | Content |
| --- | --- |
| `NN-<step>.png` | one screenshot per acceptance step, light and dark when colors changed |
| `run.log` | commands and their output |
| `manifest.json` | `{commit, branch, acceptance: [{step, expected, seen, screenshot, verdict}], visionReview, knownGaps, tccPrompts}` |

- Look at every screenshot before a verdict (spinners, empty states, cut-off
  text). The driving model looks itself; without image support, use the local
  Qwen vision model (raw API, `~/.pi/agent/AGENTS.md` "Vision fallback") and
  record model + verdict in `visionReview`. A model look is not a human look:
  say so in `knownGaps`.
- Compare against the approved prototype board when there is one.
- A step that does not match is a failed QA: fix, re-run the ladder, re-QA.
- The PR body links the folder and pastes the acceptance table.

## 5. Ship

Child: `bash scripts/branch-ship.sh <pr>` (bash timeout >= 3700 s). The PR
body's "Done when" lists each proof rung with its evidence (test name, red
output line, screenshot path). Then release: `.agents/skills/pi-release/SKILL.md`.
Order of the whole flow: `.agents/skills/pi-ship-flow/SKILL.md`.

## Child brief template

pi children load no skills and see no history. Every brief carries:

```text
Worktree/repo: <abs path>, branch <name>. Node: prefix every command with
PATH="/opt/homebrew/opt/node@22/bin:$PATH".
Read first: <AGENTS.md sections>, <skill files>, <source files>.
Objective: <one deliverable>. Acceptance: <user-visible behavior + commands that must pass>.
Proof: <which ladder rungs; for E2E the red-then-green check with git stash, popped on every exit path>.
Constraints: no commit, push, branch, PR or merge; no port 4649; no edits
outside <paths>; bash timeout >= 2400 s for E2E/builds, foreground; stop at
any macOS dialog; kill the app processes you start by PID.
Report: commands with pass/fail, key output lines, files changed, git status --short, surprises.
```

## Monitoring children

- `delegate_status` (no runId) for the queue; with runId for one run's tail.
  Children run one at a time; a queued child is not stuck.
- A child that reports a failure it could not explain → ask Claude
  (`timeout 300 claude -p "<what ran, exact error>"`) before re-briefing.
- Correct a live child with `delegate_send`; continue a finished one with
  `resumeFrom`, not a cold re-brief.
