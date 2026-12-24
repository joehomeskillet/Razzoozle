#!/usr/bin/env bash
# test-postgres-harness.test.sh — two harness instances must run side by side.
#
# Usage: bash scripts/__tests__/test-postgres-harness.test.sh

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
HARNESS="$SCRIPT_DIR/../test-postgres-harness.sh"

# The inner instance starts while the outer one is still running.
export HARNESS
# shellcheck disable=SC2016 # expanded by the inner bash
urls="$(bash "$HARNESS" wrap bash -c \
  'printf "%s\n" "$TEST_DATABASE_URL"; bash "$HARNESS" wrap printenv TEST_DATABASE_URL')"

if [[ "$(sort -u <<<"$urls" | grep -c '^postgresql://.*:[0-9][0-9]*/')" -ne 2 ]]; then
  printf 'FAIL: expected two distinct database URLs, got:\n%s\n' "$urls" >&2
  exit 1
fi
printf 'PASS: two harness instances ran in parallel\n'
