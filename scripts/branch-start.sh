#!/usr/bin/env bash
# Start a deliverable the policy way (.claude/skills/branch-lifecycle):
# checks the WIP limit and a clean, current main, creates <type/topic> from
# origin/main, pushes it and opens the draft PR with Goal/Spec/Owner/Done when.
# Usage: scripts/branch-start.sh <type/topic> <issue|-> "<goal>" ["<spec path#section>"] ["<owner>"]
set -euo pipefail
branch="${1:?usage: branch-start.sh <type/topic> <issue|-> \"<goal>\" [spec] [owner]}"
issue="${2:?issue number, or - for none}"
goal="${3:?goal text}"
spec="${4:-none (docs/chore)}"
owner="${5:-${PI_SESSION_NAME:-coordinator session}}"
REPO="${BRANCH_STATUS_REPO:-Maheidem/openstyle}"
: "${GH_TOKEN:=$(gh auth token -u Maheidem)}"; export GH_TOKEN
cd "$(git rev-parse --show-toplevel)"
die() { echo "branch-start: $*" >&2; exit 1; }

[[ "$branch" =~ ^(feat|fix|chore|docs|test|refactor|perf)/[a-z0-9._-]+$ ]] || die "name must be type/short-topic (feat|fix|chore|docs|test|refactor|perf)"
open=$(gh pr list --repo "$REPO" --state open --author @me --json number --jq length)
[ "$open" -lt 2 ] || die "WIP limit: $open open PRs. Finish or close one first (bash scripts/branch-status.sh)."
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "tracked changes in the tree. Commit them on their own branch or ask the owner."
git fetch -q --prune origin
git show-ref -q --verify "refs/heads/$branch" && die "local branch $branch exists"
git ls-remote --exit-code --heads origin "$branch" >/dev/null && die "remote branch $branch exists"

git switch -q -c "$branch" origin/main
git commit -q --allow-empty -m "chore: start $branch"
git push -q -u origin "$branch"
link="Refs: none"; [ "$issue" = "-" ] || link="Closes #$issue"
body="## Goal
$goal

## Spec
$spec

## Owner
$owner

## Done when
- [ ] change implemented, tests added or updated
- [ ] \`pnpm biome check .\` and the touched package tests pass locally
- [ ] \`CI Status\` green

$link"
gh pr create --repo "$REPO" --draft --base main --head "$branch" --title "$branch" --body "$body"
echo "next: commit on $branch, push, then: bash scripts/branch-ship.sh <pr>"
