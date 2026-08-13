#!/bin/bash

# ActionFooter pattern gate for manager package configuration tabs (AF07/AF-compact).
# Enforces ActionFooterCompact usage and prevents sticky-footer hacks in Manager-Config-Tabs.
# Usage: check-manager-action-footer.sh [path]
# Defaults to packages/web/src/features/manager/components/configurations if no path
# given. Passing an explicit path scans only that single root (unchanged
# override behavior).
#
# Violations caught:
# - AF1: Using old ActionFooter (non-compact) in config tabs → must use ActionFooterCompact
# - AF2: Sticky/bottom-0 footer patterns in config tab content (hacks forbidden)
# - AF3: Multiple ActionFooter instances in same tab (only one per tab allowed)
#
# Allowed exceptions (NOT violations):
# - pb-20 class on inner columns (documented scroll-clearance, see ConfigTheme.tsx:362)
# - token-ok: comments to mark exclusions
#
# Performance: grep-based single-pass (~30ms full tree).
# Output: file:line:TAG 'full-match' format. Matches counted, not lines.
# Lines with token-ok: comments skip entirely (exclusion-list pre-filter).

set -euo pipefail

if [[ $# -ge 1 ]]; then
  SCAN_ROOTS=("$1")
else
  SCAN_ROOTS=(
    "packages/web/src/features/manager/components/configurations"
  )
fi

for root in "${SCAN_ROOTS[@]}"; do
  if [[ ! -d "$root" ]]; then
    echo "Error: scan root '$root' does not exist" >&2
    exit 1
  fi
done

TMPFILE=$(mktemp)
EXCLUDE=$(mktemp)
trap "rm -f '$TMPFILE' '$EXCLUDE'" EXIT

for SCAN_ROOT in "${SCAN_ROOTS[@]}"; do

# Build exclusion list: file:line pairs with token-ok: comments.
grep -rn 'token-ok:' --include='*.tsx' --include='*.ts' "$SCAN_ROOT" 2>/dev/null | \
  cut -d: -f1,2 | sed 's/$/:/' > "$EXCLUDE" || true

# AF1: Detect old ActionFooter imports in Config*.tsx files (should use ActionFooterCompact instead).
# This catches: import { ActionFooter ... }, import ActionFooter from ...
# But ALLOWS ActionFooterCompact (which is OK), test files, and token-ok: comments.
grep -rnoE 'import.*\bActionFooter\b' \
  --include='Config*.tsx' "$SCAN_ROOT" 2>/dev/null | \
  grep -v 'ActionFooterCompact' | \
  grep -v '.test.tsx' | \
  grep -vF -f "$EXCLUDE" | \
  sed "s/\([^:]*:[^:]*:\)\(.*\)/\1AF1 using old ActionFooter import '\2' (must use ActionFooterCompact for config tabs)/" >>"$TMPFILE" || true

# AF2: Detect sticky or bottom-0 positioned footer patterns in Config*.tsx files.
# Only scan className attributes to avoid false positives in comments.
# Matches: className="..." with sticky or bottom-0 inside.
# NOT fixed inset-0 (those are dialogs) and NOT pb-20 (allowed scroll-clearance).
grep -rnoE 'className="[^"]*\b(sticky|bottom-0|bottom-1|sticky-top|fixed-bottom)\b' \
  --include='Config*.tsx' "$SCAN_ROOT" 2>/dev/null | \
  grep -v 'pb-20' | \
  grep -vF -f "$EXCLUDE" | \
  sed "s/\([^:]*:[^:]*:\)\(.*\)/\1AF2 sticky footer hack '\2' (use ActionFooterCompact portal pattern instead)/" >>"$TMPFILE" || true

# AF3: Detect multiple ActionFooterCompact instances in the same Config file
# (only one per tab allowed; multiple suggests incorrectly split logic).
# This is a per-file count > 1 check.
for file in $(find "$SCAN_ROOT" -name 'Config*.tsx' -type f 2>/dev/null); do
  count=$(grep -c '<ActionFooterCompact' "$file" 2>/dev/null || echo "0")
  # Trim whitespace from count in case grep adds extra output
  count="${count%% *}"
  if [[ "$count" =~ ^[0-9]+$ ]] && [[ $count -gt 1 ]]; then
    line=$(grep -n '<ActionFooterCompact' "$file" | head -1 | cut -d: -f1)
    echo "$file:$line:AF3 multiple ActionFooterCompact instances ($count) in single tab (only one per tab allowed)" >>"$TMPFILE"
  fi
done

done

# Output findings. Each line is one match (matches counted, not lines).
# Lines with token-ok: comments in source are excluded via pre-filter list.
FINDINGS=$(wc -l < "$TMPFILE")

if [[ -s "$TMPFILE" ]]; then
  sort "$TMPFILE"
fi

echo ""
echo "Total findings: $FINDINGS"

if [[ $FINDINGS -gt 0 ]]; then
  exit 1
else
  exit 0
fi
