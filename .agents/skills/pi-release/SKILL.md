---
name: pi-release
description: pi-only. Gate-by-gate release runbook for a main pi session - Node gate, dry-run with pass criteria, owner go-ahead via ask_user, real release, verify, close-out. Use when asked to cut, verify or confirm an Openstyle release.
---

# Release Openstyle — pi runbook

pi-only skill (`.agents/skills/`, not loaded by Claude Code). Start from
`.agents/skills/pi-ship-flow/SKILL.md` for the whole flow.

The gate checklist for shipping a release. The authoritative mechanics live
in `.claude/skills/release/SKILL.md` ("Local release" section); this skill is
the gate checklist, not a replacement.

`gh` commands: prefix with `GH_TOKEN="$(gh auth token -u Maheidem)"`.

## Who may do what

**A main pi session** is a coordinator, exactly like the main Claude Code
session: same duties and rights: it runs the
dry-run, and it runs the real release **when the owner said so in this
session** ("full release", "ship it to dev"). No standing approval: a go-ahead
covers one version, it is never written into a skill and never reused.

**A pi child or subagent** never runs the real release, never pushes and never
holds a go-ahead. It may run the dry-run when its brief says so, then reports.

`pnpm release:local` picks the Node from `.node-version` by itself since
2026-12-02 (it switches to `/opt/homebrew/opt/node@22/bin` or stops), so the
PATH prefix below is a belt-and-braces habit, not a must.

## Step 0 — Preflight before anything runs

1. **Node 22 on PATH — hard gate.** This machine ships Node 26 as default;
   `.node-version` pins 22; and the local release dies in step 3 ("Checks")
   on Node 26: the search tests fail with `RangeError: Value is too large to
   be represented as a JavaScript number` (node:sqlite behavior change,
   verified 2026-12-02). The script only prints a `WARN` and continues — do
   not let it fail at the test step.
   `PATH="/opt/homebrew/opt/node@22/bin:$PATH" node --version` → expect v22.x.
2. Merged main: `git fetch origin && git status -sb` → `## main...origin/main`.
3. Clean tree: `git status --porcelain` empty. If the owner has uncommitted
   work (notes, scratch notes), `git stash push -u -m "..." -- <files>` before
   the release and `git stash pop` after — never commit someone else's
   uncommitted work. Pop the stash on every exit path, or ask the owner first.
4. Explicit version: greater than `apps/electron/package.json`, greater than
   the last tag; the Dev form is the next Stable version plus `-alpha.N`
   (N from 1). Never `auto` while a Dev series runs. Never a version already
   tagged.
5. Preflight needs (the script dies on any of these): macOS arm64; the Test
   Runner app in `~/Applications`; a valid `Developer ID Application`
   identity; the notarytool keychain profile `openstyle-notary`; no existing
   tag, release or `release/<version>` branch for the version.
6. No GPU lock held by hand (`/tmp/openstyle-gpu.lock` is the script's; a
   second holder deadlocks the E2E step, 2026-11-05).
7. Foreground, long timeout. A full dry run takes ~14 min with warm caches;
   do not background it.

## Step 1 — Dry-run (always first)

```bash
PATH="/opt/homebrew/opt/node@22/bin:$PATH" pnpm release:local <version> --dry-run
```

Steps 1–5 of `scripts/release-local.sh`: preflight → version bump + changelog
commit (local) → checks → quiet-mode E2E (minus the privacy-dialog specs) →
build/sign/notarize. No push, no tag, no upload. On failure it returns to the
branch it started on (not main) and deletes the local `release/<version>`
branch — nothing leaves the machine. `--no-notarize` is allowed ONLY with
`--dry-run`.

Done means, and only then does the owner get a report:
- `ls dist/release-<version>/` shows 6 assets (dmg, arm64 zip, zip blockmap,
  latest-mac.yml, dmg blockmap, mlx_asr_worker tarball) plus the tree stamp;
- the app signs (`codesign --verify --deep --strict --verbose=2`) and is
  accepted by `spctl -a -vv -t exec` and stapled by `xcrun stapler validate`.
- on failure, do not retry blindly: report what failed and ask Claude
  (`timeout 300 claude -p "<question>"`) before retrying or re-planning.

A dialog (notarytool keychain, codesign "Always Allow", any Privacy prompt)
means a human is needed: stop, do not click or guess, tell the owner.

## Step 2 — Real release (coordinator, with the owner's go-ahead)

Without an explicit go-ahead in this session: report the dry-run evidence
and ask with `ask_user` (options: release now / stop). Run the `bash` tool
with `timeout` >= 2400. With it, keep the dry-run's version and run:

```bash
PATH="/opt/homebrew/opt/node@22/bin:$PATH" pnpm release:local <version>
```

Steps: craft prepare → checks → E2E → build/sign/notarize → push the release
commit to main → GitHub release (prerelease for Dev) → `release-verify.sh`.
If the push is refused because `origin/main` moved, delete the local
`release/<version>` branch and start again from the current main. If it stops
after the push, resume with
`pnpm release:local <version> --publish-only`.

## Step 3 — Verify and confirm users see it

```bash
bash scripts/release-verify.sh <version>        # RESULT: PASS (checks draft, assets, latest-mac.yml version + sha512/size, signature)
gh api repos/Maheidem/openstyle/releases/tags/<version> --jq .prerelease   # true for Dev
gh api repos/Maheidem/openstyle/releases/latest --jq .tag_name             # still the last Stable
```

What the user then sees: Dev users with auto-update on get the download in
the background and then a Restart & Update prompt; users who turn auto-update
off poll only when they press Check for Updates; and a Stable-channel user
never sees a Dev prerelease (the channel gates it). A Dev release must NOT
change the `latest` Stable release.

Close-out, or report the gap honestly:
- release commit on `origin/main` (`git fetch origin && git log origin/main -1`)
- `git branch --list release/<version>` empty (local and remote)
- tree clean, stash restored — no owner work left stashed
- `gh release view <version> --json isDraft` → false

## Guardrails

- Real release / push to main / tag / upload / publish: a coordinator
  session (Claude Code or pi) with the owner's go-ahead in this session.
- A pi child (subagent) never pushes or releases. pi children do not load
  skills: a brief for a dry-run names this file and the canonical one. Do not manually hold
  `/tmp/openstyle-gpu.lock` in a child or a main session — the script takes it.
- Don't delete or re-run stale release-train artifacts (`release/<version>`
  branch, publish issue) without the owner's explicit go-ahead. The local
  release's preflight reports them — stop and ask.
- Don't force-push, delete tags, or bypass the train's release-blocking issue
  check without the owner's approval.
- Do not run the E2E specs that open Privacy dialogs (`E2E_EXCLUDE`:
  `meeting-cancel-transcribe`, `meeting-import`, `permission-flow`,
  `hotkey-supervisor`) — those stay CI-only. If the owner needs them, only a
  manual `build.yml` run (`package=false`) covers them.

## Traps

- Node 26 → `RangeError` in search tests (see Step 0).
- `release-verify.sh` needs `gh`, `jq` and ~300 MB `/tmp`; the worker-aligner
  check prints SKIPPED when the model is absent — expected, not a failure.
- `actions/setup-node` post-step cache warning fails `release.yml` even on a
  successful train release. Train traps live in the canonical release skill
  ("Known requirements/traps").

## Where things live

- `.claude/skills/release/SKILL.md` — the authoritative mechanics runbook
  (preflight, local release, Craft train, manual fallback, signing, channels);
  read its "Local release" and "Channels" sections. For a Stable promote,
  read its "Stable release notes after a Dev series" section and check the
  promote diff against the last alpha first.
- `scripts/release-local.sh` — the local release; its header lists the steps.
- `scripts/release-verify.sh` — the post-release verification.
- `apps/electron/src/main/updater.ts` — how the app finds and installs updates.
