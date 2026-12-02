---
name: release-end-to-end
description: How to release Openstyle end to end — from a merged feature on main to users seeing the update available. Default path (since 2026-10-27): the local release on the owner's Mac (pnpm release:local <version>). GitHub Craft train and manual publish are fallbacks. Use when asked to cut, verify or confirm a release.
---

# Release Openstyle end to end — pi runbook

This is the pi-specific map for shipping a release. The authoritative source
for the mechanics of each step is `.claude/skills/release/SKILL.md` — read it
before anything non-trivial; this skill is the checklist, not a replacement.

Replace `<version>` with the bare semver, e.g. `3.1.0-alpha.6` (no `v`).

**Before anything runs: the Node version is a hard gate.** This machine
ships Node 26 as `/opt/homebrew/bin/node`, but the repo pins Node 22
(`.node-version`), and the local release dies in step 3 ("Checks") on
Node 26: the search tests fail with
`RangeError: Value is too large to be represented as a JavaScript number`
(node:sqlite behavior change). The script only prints a `WARN` and keeps
going — do not let it fail at the test step. Use the pinned Node on PATH:

```bash
PATH="/opt/homebrew/opt/node@22/bin:$PATH" pnpm release:local <version>
```

Verify with `PATH=... node --version` (expect `v22.x`) before starting.

## Step 0 — Confirm the gates

1. Feature PR squash-merged with green `CI Status`; `main` == `origin/main`
   (`git fetch origin && git status -sb` → `## main...origin/main`).
2. Working tree clean: `git status --porcelain` empty. If the owner has
   uncommitted notes/work, `git stash push -u -m "..." -- <files>` before
   the release and `git stash pop` after — do NOT commit someone else's
   uncommitted work.
3. The version is explicit and greater than `apps/electron/package.json`
   (e.g. `3.1.0-alpha.6` > `3.1.0-alpha.4`). Dev form `X.Y.Z-alpha.N` for Dev
   users, Stable form `X.Y.Z` for all users. Never `auto` while a Dev
   series runs.

## Step 1 — Dry-run (agent-allowed)

```bash
PATH="/opt/homebrew/opt/node@22/bin:$PATH" pnpm release:local <version> --dry-run
```

Steps 1–5 of `scripts/release-local.sh`: preflight, version bump + changelog
commit (local), checks, quiet-mode E2E, build/sign/notarize. No push, no tag,
no upload. On failure it goes back to main and deletes the local
`release/<version>` branch. A dry run or a failure before step 6 is safe.
`--no-notarize` is allowed ONLY with `--dry-run`.

## Step 2 — Full release (owner or their explicit go-ahead)

The real run pushes to `main` and publishes a GitHub release — owner or
main session only. The owner must explicitly authorize it in this session.
The owner's 2026-12-02 instruction: "merge, dry-run, then full release
cycle to dev stream".

```bash
PATH="/opt/homebrew/opt/node@22/bin:$PATH" pnpm release:local <version>
```

Steps: preflight → craft prepare → checks → E2E → build/sign/notarize →
push the release commit to `main` (fast-forward, bypass actor) → GitHub
release (prerelease for Dev) → `scripts/release-verify.sh`.
If it stops after step 6 (push), resume with
`pnpm release:local <version> --publish-only`.

## Step 3 — Verify and confirm users see it

```bash
bash scripts/release-verify.sh <version>        # RESULT: PASS
gh api repos/Maheidem/openstyle/releases/tags/<version> --jq .prerelease   # true for Dev
gh api repos/Maheidem/openstyle/releases/latest --jq .tag_name             # still the last Stable
```

`gh`: always prefix with `GH_TOKEN="$(gh auth token -u Maheidem)"`.

What the user then sees: the app checks the feed every 5 minutes
(`apps/electron/src/main/updater.ts`); Dev users with auto-update on get the
download in the background, then a Restart & Update prompt; everyone else
gets a banner. A Dev release must NOT change the `latest` Stable release.

## Guardrails (hard)

- Real release / push to `main` / tag / upload / publish: owner or main
  session only. An agent runs `--dry-run` only.
- Don't delete or re-run stale release-train artifacts (a `release/<version>`
  branch or publish issue from a prior failed attempt) without the owner's
  explicit go-ahead. Cleaning them up is needed before a local release so
  the preflight passes.
- Don't force-push, delete tags, or bypass the train's killswitch without
  the owner's approval.
- If something unexpected happens: ask Claude (`claude -p "<question>"`)
  before retrying or re-planning. Do not guess through a failure.

## Traps seen live (2026-12-02, 3.1.0-alpha.6)

- Node 26 → `RangeError` in search tests. Use Node 22 on PATH (above).
- `actions/setup-node` post-step cache warning fails `release.yml` even on a
  successful train release — don't read train failure as release failure
  without checking the craft sub-actions.
- A cancelled `Build (macOS)` job in a train Build & Test run makes
  `CI Status` red for reasons that are not code.
- `gh run view --log` output is noisy (test stdout, source echo). Filter for
  `##[error]` and `end-action id=...` lines or read the jobs API.
- `release-verify.sh` needs `gh`, `jq` and ~300 MB `/tmp`; the worker-aligner
  check prints SKIPPED when the model is absent — that is expected, not a
  failure.

## Where things live

- `.claude/skills/release/SKILL.md` — the authoritative mechanical runbook.
- `scripts/release-local.sh` — the local release; its header lists steps.
- `scripts/release-verify.sh` — the post-release verification.
- `apps/electron/src/main/updater.ts` — how the app finds and installs updates.
