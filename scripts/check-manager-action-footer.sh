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
# - AF4: Empty shell footer must collapse (empty:hidden, AF-14)
# - AF5: Compact primary action keeps a visible label at 390px; secondary stays w-11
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
  # A tab that returns early (empty list) may render its footer there; mark that line token-ok:.
  count=$(grep '<ActionFooterCompact' "$file" 2>/dev/null | grep -vc 'token-ok:' || echo "0")
  # Trim whitespace from count in case grep adds extra output
  count="${count%% *}"
  if [[ "$count" =~ ^[0-9]+$ ]] && [[ $count -gt 1 ]]; then
    line=$(grep -n '<ActionFooterCompact' "$file" | head -1 | cut -d: -f1)
    echo "$file:$line:AF3 multiple ActionFooterCompact instances ($count) in single tab (only one per tab allowed)" >>"$TMPFILE"
  fi
done

done

# AF4/AF5 read the real attributes. Comments are stripped first, and a class on
# the next line of the same tag still counts. A comment that only mentions
# empty:hidden or data-footer-label is not a pass.
HOST_SLOT="packages/web/src/features/manager/contexts/action-footer-host-context.tsx"
PRIMITIVES="packages/web/src/components/ui/ActionFooter.primitives.tsx"
HOST_SLOT="$HOST_SLOT" PRIMITIVES="$PRIMITIVES" node --input-type=module - >>"$TMPFILE" <<'EOF' || echo "scripts/check-manager-action-footer.sh:1:AF footer attribute check failed" >>"$TMPFILE"
import { readFileSync } from "node:fs"

function stripComments(src) {
  let out = ""
  let i = 0
  let mode = "code"
  while (i < src.length) {
    const c = src[i]
    const n = src[i + 1]
    if (mode === "code") {
      if (c === "/" && n === "/") { mode = "line"; i += 2; continue }
      if (c === "/" && n === "*") { mode = "block"; i += 2; continue }
      if (c === "'") mode = "sq"
      else if (c === '"') mode = "dq"
      else if (c === "`") mode = "tmpl"
      out += c
      i += 1
      continue
    }
    if (mode === "line") {
      if (c === "\n") { mode = "code"; out += c }
      i += 1
      continue
    }
    if (mode === "block") {
      if (c === "*" && n === "/") { mode = "code"; i += 2; continue }
      if (c === "\n") out += "\n"
      i += 1
      continue
    }
    out += c
    if (c === "\\" && i + 1 < src.length) { out += src[i + 1]; i += 2; continue }
    if ((mode === "sq" && c === "'") || (mode === "dq" && c === '"') || (mode === "tmpl" && c === "`")) {
      mode = "code"
    }
    i += 1
  }
  return out
}

function lineOf(src, needle) {
  const at = src.indexOf(needle)
  if (at < 0) return 1
  return src.slice(0, at).split("\n").length
}

const hostPath = process.env.HOST_SLOT
const primitivesPath = process.env.PRIMITIVES
const hostRaw = readFileSync(hostPath, "utf8")
const host = stripComments(hostRaw)
const hostTag = host.match(/<footer\b[\s\S]*?\/>/)
const hostClasses = hostTag ? [...hostTag[0].matchAll(/"([^"]*)"/g)].map((m) => m[1]).join(" ") : ""
const hostHasEmptyHidden = hostTag
  && hostTag[0].includes('data-testid="console-action-footer-host"')
  && hostClasses.split(/\s+/).includes("empty:hidden")
if (!hostHasEmptyHidden) {
  const line = lineOf(hostRaw, 'data-testid="console-action-footer-host"')
  console.log(`${hostPath}:${line}:AF4 empty ActionFooter host must set empty:hidden on the host element, not only in a comment`)
}

const primRaw = readFileSync(primitivesPath, "utf8")
const prim = stripComments(primRaw)
const labelTag = [...prim.matchAll(/<span\b[\s\S]*?>/g)].find((m) =>
  /data-footer-label\s*=\s*"true"/.test(m[0]),
)
const hide = /\bsr-only\b|\bsm:hidden\b|\bmax-sm:hidden\b|max-\[390px\]/
const labelClass = labelTag
  ? (labelTag[0].match(/className="([^"]*)"/)?.[1]
    ?? labelTag[0].match(/className=\{([\s\S]*?)\}/)?.[1]
    ?? "")
  : ""
if (!labelTag || hide.test(labelClass)) {
  const line = lineOf(primRaw, "data-footer-label")
  console.log(`${primitivesPath}:${line}:AF5 primary ActionFooter label must stay visible at 390px (className on the label element, not a comment or the attribute line only)`)
}
const width = prim.match(/intent === "primary" \? "([^"]*)" : "([^"]*)"/)
const secondary = width?.[2]?.split(/\s+/) ?? []
if (!width || width[1] !== "w-auto min-w-11 gap-2 px-3" || !secondary.includes("w-11") || secondary.includes("w-auto")) {
  console.log(`${primitivesPath}:1:AF5 primary action must use w-auto with a visible label; secondary actions must stay w-11`)
}
EOF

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
