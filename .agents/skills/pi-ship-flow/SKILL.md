---
name: pi-ship-flow
description: pi-only. The one-page map from "start work" to "users have the update" in Openstyle, with one script per step - session start, branch-start, local checks, branch-ship (ready, auto-merge, wait, close-out), release dry-run, release, verify. Use at session start and whenever unsure what the next step is.
---

# Ship flow (pi) — feature to release, one command per step

pi-only skill (lives in `.agents/skills/`, Claude Code never loads it). A main
pi session is the coordinator, with the same duties and rights as the main
Claude Code session. pi children (the `delegate` tool) only edit and test on
the branch their brief names; they never push, merge or release.

## What pi lacks vs Claude Code — do it by hand

- No SessionStart hook: run step 0 yourself at the start of every session.
- No guard hook (`scripts/guard-hook.sh`): nothing stops a wrong `gh` account,
  a push to main or a force push. The scripts below are the guard; use them.
- `bash` tool timeouts: E2E and release need `timeout` >= 2400 s; branch-ship
  needs >= its wait (default 60 min → 3700 s). Never background them.
- Owner rule (2026-12-02): every long run (tests, E2E, builds, branch-ship's
  CI wait, release dry-run/real run) goes to a background `delegate` child.
  The coordinator watches it with `delegate_status` and acts on the report.
  Building a feature: `.agents/skills/pi-feature/SKILL.md`.
- Owner decisions (version, stale-artifact cleanup, real release go-ahead,
  what to do with uncommitted owner files): use `ask_user`, never guess.
Every step has a script. Do not do a step by hand when its script exists;
if a script fails, read its message, fix the cause, run it again. If the
cause is unclear, ask Claude before improvising:
`timeout 300 claude -p "<what ran, the exact error, what you think>"`.

| # | Step | Command | Done when |
| --- | --- | --- | --- |
| 0 | Session start | `bash scripts/branch-status.sh` (`--fix` closes out merged PRs) | `Result: 0 problem(s)` |
| 1 | Start work | `bash scripts/branch-start.sh feat/topic <issue> "<goal>" "<spec#section>"` | draft PR URL printed |
| 1b | Prototype (visible UI change, before code) | `pnpm proto run <topic>` — `.agents/skills/pi-proto/SKILL.md` | owner approved `review.html` via `ask_user` |
| 2 | Change + local checks | `pnpm biome check .`; `pnpm --filter @openstyle/server test tests/<file>.test.ts` (no `--`); electron: `pnpm --filter @openstyle/electron typecheck` | all green |
| 3 | Commit + push | `git commit` (Conventional Commit), `git push` | pushed |
| 4 | Ship the PR | `bash scripts/branch-ship.sh <pr>` | `PR #n merged` + `0 problem(s)` |
| 5 | Release dry-run | `pnpm release:local <version> --dry-run` | 6 assets in `dist/release-<version>/`, notarized |
| 6 | Release (owner's go-ahead in this session) | `pnpm release:local <version>` | `DONE: <version> is published` |
| 7 | Verify | `bash scripts/release-verify.sh <version>` | `RESULT: PASS` |

Step 5–7 details and pass criteria: `.agents/skills/pi-release/SKILL.md`.
Mechanics: `.claude/skills/release/SKILL.md`. Branch rules:
`.claude/skills/branch-lifecycle/SKILL.md`.

## Rules the scripts do not enforce

- `gh` by hand: prefix `GH_TOKEN="$(gh auth token -u Maheidem)"` (the scripts set it).
- Uncommitted owner work (for example `CLAUDE.md` notes) is never committed
  by you. If the release needs a clean tree:
  `git stash push -u -m "owner notes" -- <files>`, release, `git stash pop`.
  Pop it on every exit path.
- Release version: explicit, above `apps/electron/package.json` and the last
  tag; Dev = next Stable + `-alpha.N`. Never `auto` during a Dev series.
- Stale release leftovers (a `release/<version>` branch, an open
  `publish: ...` issue) are deleted only with the owner's go-ahead.
- A quality change to meeting output needs the council verdict
  (`.claude/skills/council/SKILL.md`) before step 4.
- Long steps (E2E, release: ~15 min) run in the foreground with a long
  timeout. Never hold `/tmp/openstyle-gpu.lock` by hand.

## When a step fails

| Symptom | Cause | Fix |
| --- | --- | --- |
| `RangeError: Value is too large ...` in server tests | Node 26 | `PATH="/opt/homebrew/opt/node@22/bin:$PATH"` (release script does it itself) |
| branch-ship: `CI Status is FAILURE` | real red | `gh pr checks <pr>`; fix on the branch; rerun step 3–4 |
| auto-merge idles, all green | GitHub quirk (PR #321) | branch-ship merges it by hand after 60 s |
| release preflight: tree not clean | owner notes | stash as above |
| release: push refused | `origin/main` moved | delete local `release/<version>`, restart from main |
| release stopped after the push | publish step failed | `pnpm release:local <version> --publish-only` |
| a macOS dialog appears | keychain / privacy | stop, tell the owner, do not click |
