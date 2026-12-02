#!/usr/bin/env bash
# Ship a PR the policy way and wait until it is on main:
# ready -> squash auto-merge -> wait for CI -> (merge by hand if auto-merge
# idles on a CLEAN PR, PR #321) -> scripts/branch-closeout.sh -> branch-status.
# Fails loudly on red CI; never force-merges a PR whose checks are not green.
# Usage: scripts/branch-ship.sh <pr-number> [timeout-minutes, default 60]
set -euo pipefail
pr="${1:?usage: branch-ship.sh <pr-number> [timeout-minutes]}"
limit=$(( ${2:-60} * 60 ))
REPO="${BRANCH_STATUS_REPO:-Maheidem/openstyle}"
: "${GH_TOKEN:=$(gh auth token -u Maheidem)}"; export GH_TOKEN
cd "$(git rev-parse --show-toplevel)"
view() { gh pr view "$pr" --repo "$REPO" --json "$1" --jq "$2"; }

[ "$(view state .state)" = OPEN ] || { echo "PR #$pr is not open"; exit 1; }
branch=$(view headRefName .headRefName)
if git show-ref -q --verify "refs/heads/$branch"; then
  ahead=$(git rev-list --count "origin/$branch..$branch" 2>/dev/null || echo 0)
  [ "$ahead" = 0 ] || { echo "local $branch has $ahead unpushed commit(s): push first"; exit 1; }
fi
[ "$(view isDraft .isDraft)" = true ] && gh pr ready "$pr" --repo "$REPO"
gh pr merge "$pr" --repo "$REPO" --squash --auto || true

start=$SECONDS
while :; do
  state=$(view state .state)
  [ "$state" = MERGED ] && break
  [ "$state" = OPEN ] || { echo "PR #$pr is $state"; exit 1; }
  # An empty conclusion (run queued or in progress) reads as PENDING too.
  status=$(view statusCheckRollup '[.statusCheckRollup[]|select(.name=="CI Status")|.conclusion|select(. != null and . != "")][0] // "PENDING"')
  merge_state=$(view mergeStateStatus .mergeStateStatus)
  if [ "$(view statusCheckRollup '[.statusCheckRollup[]|select(.name=="CI Status")]|length')" = 0 ]; then
    echo "$(date +%H:%M) no CI run for head $(view headRefOid .headRefOid | cut -c1-8) yet"
  fi
  echo "$(date +%H:%M) CI Status=$status mergeState=$merge_state"
  case "$status" in
    FAILURE|CANCELLED|TIMED_OUT)
      echo "!! CI Status is $status. Read the failing job: gh pr checks $pr --repo $REPO"; exit 1 ;;
    SUCCESS)
      # Auto-merge can idle on a green CLEAN PR after a job rerun (PR #321).
      [ "$merge_state" = CLEAN ] && sleep 60 && [ "$(view state .state)" = OPEN ] &&
        gh pr merge "$pr" --repo "$REPO" --squash --delete-branch ;;
  esac
  [ $((SECONDS - start)) -lt "$limit" ] || { echo "!! timeout; PR #$pr still $state"; exit 1; }
  sleep 30
done
echo "PR #$pr merged"
git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1 && git push -q origin --delete "$branch" || true
if git show-ref -q --verify "refs/heads/$branch"; then
  bash scripts/branch-closeout.sh "$pr"
else
  git fetch -q --prune origin
  [ "$(git branch --show-current)" = main ] && git merge -q --ff-only origin/main || true
fi
bash scripts/branch-status.sh
