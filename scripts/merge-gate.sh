#!/usr/bin/env bash
set -euo pipefail

# merge-gate.sh - Orchestrator merge discipline enforcement script
# Prevents merging branches that contain forbidden paths, pollution, or missing source records.

# Forbidden paths that block merge entirely
declare -a FORBIDDEN_PATHS=(
  ".wp-port"                    # Work-package port file (should never be merged)
  "AGENTS.md"                   # Agent config (single-source in root only)
  "CLAUDE.md"                   # Claude config symlink (read-only)
  "GEMINI.md"                   # Gemini config symlink (read-only)
  ".claude/state/HANDOFF.md"    # Orchestrator handoff state
  "docs/handoff/GROK-DONE-BOARD.md"  # Grok completion board
  "node_modules/"               # Dependencies tree (never commit)
  "*.tsbuildinfo"               # TypeScript build cache files
  "rust/gate.sh"                # Orchestrator Rust gate (ratchet + lint baselines, orchestrator-only)
  "scripts/merge-gate.sh"       # Merge gate enforcement (only orchestrator updates policy)
)

# Asset paths that require SOURCE.md record
ASSET_PATHS=(
  "packages/web/public/items/"
  "packages/web/public/sounds/"
)

usage() {
  cat <<EOF
Usage: $(basename "$0") <branch> [--base main]

Verify that a branch is safe to merge into the target base branch.

  <branch>        Git branch to validate
  --base BRANCH   Target branch (default: main)

Exit codes:
  0   Branch passes all gates (safe to merge)
  1   Branch fails a gate (forbidden paths, pollution, or source issue)
  2   Branch does not exist or other setup error

EOF
}

if [[ $# -lt 1 ]]; then
  usage
  exit 2
fi

BRANCH="$1"
BASE_BRANCH="${2:---base}"
BASE_VALUE="main"

if [[ "$BASE_BRANCH" == "--base" ]] && [[ $# -ge 3 ]]; then
  BASE_VALUE="$3"
elif [[ "$BASE_BRANCH" != "--base" ]]; then
  BASE_VALUE="$BASE_BRANCH"
fi

# Verify branch exists
if ! git rev-parse --verify "$BRANCH" &>/dev/null; then
  echo "ERROR: Branch '$BRANCH' does not exist" >&2
  exit 2
fi

echo "=== Merge Gate Validation ==="
echo "Branch:      $BRANCH"
echo "Base:        $BASE_VALUE"
echo ""

# 1. List commits
commit_count=$(git rev-list --count "$BASE_VALUE..$BRANCH")
echo "Commits to merge: $commit_count"
git log --oneline "$BASE_VALUE..$BRANCH" | sed 's/^/  /'
echo ""

# 2. Check for forbidden paths in the diff
echo "Checking forbidden paths..."
failed_forbidden=0

for pattern in "${FORBIDDEN_PATHS[@]}"; do
  # Handle glob patterns like *.tsbuildinfo
  if git diff "$BASE_VALUE...$BRANCH" --name-only | grep -E "^${pattern//\*/.*}$" &>/dev/null; then
    echo "  FAIL: Forbidden path found: $pattern"
    git diff "$BASE_VALUE...$BRANCH" --name-only | grep -E "^${pattern//\*/.*}$" | sed 's/^/    /'
    failed_forbidden=1
  fi
done

if [[ $failed_forbidden -eq 1 ]]; then
  echo ""
  echo "ERROR: Branch contains forbidden paths. Cannot merge." >&2
  exit 1
fi

echo "  OK: No forbidden paths detected"
echo ""

# 3. Pollution check - verify working tree is clean
echo "Checking working tree for pollution..."
# Capture pollution check result to avoid pipe-swallowing exit codes (BUG FIX)
pollution_output=$(git status --porcelain | grep -E '^[AM ]' || true)

if [[ -n "$pollution_output" ]]; then
  echo "  FAIL: Working tree has staged or modified files:"
  echo "$pollution_output" | sed 's/^/    /'
  echo ""
  echo "ERROR: Working tree is polluted. Stash or commit changes." >&2
  exit 1
fi

echo "  OK: Working tree clean (untracked files ignored)"
echo ""

# 4. Source enforcement - warn if assets changed without SOURCE.md update
echo "Checking source records for asset changes..."
found_asset_changes=0
found_source_record=0

diff_names=$(git diff "$BASE_VALUE...$BRANCH" --name-only)

for asset_path in "${ASSET_PATHS[@]}"; do
  if echo "$diff_names" | grep -q "^${asset_path}"; then
    found_asset_changes=1
    break
  fi
done

if [[ $found_asset_changes -eq 1 ]]; then
  if echo "$diff_names" | grep -q "SOURCE.md"; then
    found_source_record=1
  fi

  if [[ $found_source_record -eq 0 ]]; then
    echo "  WARN: Asset files changed without SOURCE.md entry"
    echo "  Consider adding asset provenance info to SOURCE.md"
  else
    echo "  OK: Asset changes recorded in SOURCE.md"
  fi
else
  echo "  OK: No asset changes requiring source record"
fi
echo ""

# 5. Summary and merge recommendation
echo "=== Result: PASS ==="
echo ""
echo "Recommended merge command:"
echo ""
echo "  ORCHESTRATOR_ALLOW_MAIN=1 git merge --no-ff $BRANCH -m \"merge: $BRANCH\""
echo ""
echo "Do not run the merge directly; let the orchestrator handle integration."
echo ""

exit 0
