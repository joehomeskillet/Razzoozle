#!/usr/bin/env bash
# test-postgres-harness.test.sh — harness instances must run side by side and each
# must remove only its own container.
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

SYNC="$(mktemp -d)"
trap 'rm -rf -- "$SYNC"' EXIT

wait_for() { # <file> — at most 60 s
  local i
  for ((i = 0; i < 120; i++)); do
    [[ -e "$1" ]] && return 0
    sleep 0.5
  done
  printf 'FAIL: timed out waiting for %s\n' "${1##*/}" >&2
  return 1
}
first() {
  touch "$SYNC/first-up"
  wait_for "$SYNC/second-up"
  wait_for "$SYNC/second-done"
  # The second run has cleaned up; this container must have survived that.
  docker exec "$CONTAINER_ID" pg_isready -q -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"
}
second() {
  touch "$SYNC/second-up"
  wait_for "$SYNC/first-up"
}

# Two background subshells of this shell source the harness: both share $$.
# shellcheck source=scripts/test-postgres-harness.sh
( source "$HARNESS"; with_test_db first ) &
first_pid=$!
# shellcheck source=scripts/test-postgres-harness.sh
( source "$HARNESS"; with_test_db second; touch "$SYNC/second-done" ) &
second_pid=$!
status=0
wait "$second_pid" || status=1
wait "$first_pid" || status=1
if ((status != 0)); then
  printf 'FAIL: parallel subshells that source the harness disturbed each other\n' >&2
  exit 1
fi
printf 'PASS: parallel subshells sourcing the harness kept their own containers\n'

# A failed start must not remove anything: the container is not ours.
printf '#!/bin/sh\necho "$1" >>"%s/docker-calls"\nexit 1\n' "$SYNC" >"$SYNC/docker"
chmod +x "$SYNC/docker"
status=0
PATH="$SYNC:$PATH" bash "$HARNESS" wrap true 2>/dev/null || status=$?
if [[ "$status" -eq 0 || "$(cat "$SYNC/docker-calls")" != run ]]; then
  printf 'FAIL: failed start: exit %s, docker calls:\n%s\n' "$status" "$(cat "$SYNC/docker-calls")" >&2
  exit 1
fi
printf 'PASS: a failed start fails the run and removes no container\n'
