---
name: release-end-to-end
description: How to release Openstyle end to end — from a merged feature on main to users seeing the update available. Default path (since 2026-10-27): the local release on the owner's Mac (pnpm release:local <version>). GitHub Craft train and manual publish are fallbacks. Use when asked to cut, verify or confirm a release.
---

# Release Openstyle end to end

This skill is the clear, gate-by-gate runbook for shipping a release. It is
written for the agent that executes it. The authoritative source for the
mechanics of each step is `.claude/skills/release/SKILL.md` — read it before
anything non-trivial; this skill is the map, it is not a replacement.

Replace `<version>` with the bare semver, e.g. `3.1.0-alpha.5` (no `v`).

## The 5 gates

### Gate 0 — How the user sees it

Know this before you start: the installed app checks the update feed every
5 minutes (`apps/electron/src/main/updater.ts`, `UPDATE_CHECK_INTERVAL_MS`).
With "Automatic updates" on it downloads in the background; otherwise an
"Update available" banner with a "Download Update" button appears. Dev users
must opt into the Dev channel under Settings → Application → Advanced mode →
Update channel.

A release "works" when the release exists on GitHub with the assets, and the
feed (`latest-mac.yml`) matches them. A Dev release must NOT change the
`latest` Stable release: `gh api repos/Maheidem/openstyle/releases/latest --jq .tag_name`
still prints the last Stable.

### Gate 1 — Merged code on main

- The feature PR is squash-merged with green CI; `main` == `origin/main`.
- A clean tree. No work in progress on any branch.
- `git status --porcelain` empty.

### Gate 2 — Version and channel (explicit, never `auto` while a Dev series runs)

|Channel|Version form|Who gets it|GitHub release|
|---|---|---|---|
|Dev|`X.Y.Z-alpha.N` (next Stable + N)|Dev channel users only|prerelease|
|Stable|`X.Y.Z`|All users|normal, "latest"|

- Always give an explicit version. `auto` after a prerelease is unverified.
- A promotion is a rebuild: never copy assets of an alpha into a Stable.

✅ Checkpoint: one concrete version string.

### Gate 3 — Dry-run (agent may run this)

```bash
pnpm release:local <version> --dry-run
```

Steps 1-5 of `scripts/release-local.sh`: preflight, version bump + changelog
commit (local, no push), CI-equivalent checks, quiet-mode E2E (minus the
privacy-dialog specs), build/sign/notarize. No push, no tag, no upload, then
cleans up.

- `--no-notarize` is allowed ONLY with `--dry-run` (the app is signed but
  Gatekeeper rejects it — never use it for a real release).
- This is the agent-allowed mode. A real run is **owner-only**.

✅ Checkpoint: dry-run ends without failure.

### Gate 4 — Real release (owner or main session only)

```bash
pnpm release:local <version>
```

Steps: preflight → craft prepare (local commit on `release/<version>`) →
checks → E2E → build/sign/notarize → push the release commit to `main`
(fast-forward, bypass actor) → GitHub release at the release commit
(prerelease for Dev; `--latest=true` only for the newest Stable) →
`scripts/release-verify.sh <version>`.

If it stops after step 6 (push), resume with:
`pnpm release:local <version> --publish-only`

Guardrails (hard):
- An agent NEVER runs the real release. Only the owner or the main session.
- The guard hook (rule h) blocks any `git push origin <main>` from an agent.
  The push inside `release-local.sh` is not parsed by the hook — that is why a
  real run must never be started by an agent.
- If the local path is unavailable, fall back to the Craft train
  (`gh workflow run release.yml --repo Maheidem/openstyle -f version=<version>`)
  or the manual publish (`.claude/skills/release/SKILL.md`, "Fallback: manual publish").
  The train creates `release/<version>` + a publish issue; see the traps below.

✅ Checkpoint: the script ends with `RESULT: PASS`.

### Gate 5 — Verify and confirm visibility

```bash
bash scripts/release-verify.sh <version>        # RESULT: PASS
git log main -1                                 # release commit on main
gh api repos/Maheidem/openstyle/releases/tags/<version> --jq .prerelease   # true for Dev
gh api repos/Maheidem/openstyle/releases/latest --jq .tag_name             # still the last Stable
git branch --list release/<version>              # gone after publish
```

What the user then sees: the app checks the feed every 5 minutes; Dev users
with auto-update on get the download in the background, then a Restart &
Update prompt; everyone else gets a banner. Confirm `isDraft: false` on the
release and that the 6 assets are present (the script checks this).

## Agent guardrails (hard)

- Real release / push to main / tag / upload / publish: owner or main session
  only. Agent runs `--dry-run` only.
- Do NOT delete or re-run stale release-train artifacts on your own (e.g. a
  `release/<version>` branch or publish issue from a prior failed attempt).
  Ask first; the owner may want them kept as a record. Deleting them only
  happens on the owner's explicit go-ahead (or before a local release if the
  stale branch trips the preflight, which the owner should be told about).
- Do NOT force-push, delete tags, or bypass the killswitch on the Craft train
  without the owner's explicit approval.
- `gh`: always prefix with `GH_TOKEN="$(gh auth token -u Maheidem)"`.

## Traps seen live (2026-12-02, 3.1.0-alpha.6)

- The GitHub Craft train (`release.yml`) is NOT the default. Since
  2026-10-27 the default is the local release; the train stays as a fallback.
  Dispatching it for 3.1.0-alpha.6 created a stale `release/3.1.0-alpha.6`
  branch, an open publish issue (#452) and a cancelled Build & Test run —
  none of which the local path needs. Cleaning them up is an owner decision.
- The train's `release.yml` job fails with conclusion "failure" even on a
  successful release: the only red step is the `actions/setup-node` post-step
  cache-path warning ("no cache is being saved"). The release machinery
  (Craft: branch, version bump, publish issue) completes and is fine. Do not
  read a failed train as a failed release without checking the craft
  sub-actions.
- A cancelled `Build (macOS)` job in a train Build & Test run (infra-level;
  no repo concurrency cancels it) makes `CI Status` red for reasons that are
  not code. Do not proceed past a red train until green or the owner says
  otherwise — but the local path does not depend on it.
- `gh run view --log` output is noisy (test stdout, source echo). Filter for
  `##[error]` and `end-action id=...` lines, or read the jobs API.
- `release-verify.sh` needs `gh`, `jq` and ~300 MB `/tmp`; the worker-aligner
  check prints SKIPPED when the model is absent.

## Where things live

- `.claude/skills/release/SKILL.md` — the authoritative mechanical runbook
  (preflight, local release, Craft train, manual fallback, signing, channels).
- `scripts/release-local.sh` — the local release; its header lists the steps.
- `scripts/release-verify.sh` — the post-release verification.
- `apps/electron/src/main/updater.ts` — how the app finds and installs updates.
- `.craft.yml` — Craft target config (GitHub train only).
