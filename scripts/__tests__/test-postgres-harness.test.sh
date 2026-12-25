#!/usr/bin/env bash
# test-postgres-harness.test.sh — harness instances must run side by side and each
# must remove only its own container. Stub Docker to test without a daemon.
#
# Usage: bash scripts/__tests__/test-postgres-harness.test.sh

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
HARNESS="$SCRIPT_DIR/../test-postgres-harness.sh"

SYNC="$(mktemp -d)"
trap 'rm -rf -- "$SYNC"' EXIT
export SYNC
export PATH="$SYNC:$PATH"

# Freeze the clock and random suffix so the test specifically exercises subshell identity.
printf '#!/bin/sh\nprintf "%%s\\n" fixed-time\n' >"$SYNC/date"
printf '#!/bin/sh\nprintf "%%s\\n" fixed-suffix\n' >"$SYNC/mktemp"
cat >"$SYNC/docker" <<'DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$1" >>"$SYNC/docker-calls"
case "$1" in
  run)
    if [[ -e "$SYNC/fail-start" ]]; then
      printf 'foreign-id\n'
      exit 1
    fi
    name=""
    port=""
    while (($# > 1)); do
      case "$1" in
        --name) name="$2" ;;
        -p) port="$2" ;;
      esac
      shift
    done
    [[ -n "$name" && "$port" == 127.0.0.1::5432 ]]
    mkdir -- "$SYNC/name-$name"
    printf '%s\n' "$name" >"$SYNC/id-$BASHPID"
    printf 'id-%s\n' "$BASHPID"
    ;;
  port)
    [[ -f "$SYNC/$2" && "$3" == 5432/tcp ]]
    printf '127.0.0.1:49152\n'
    ;;
  exec) [[ -f "$SYNC/$2" ]] ;;
  rm)
    [[ "$2" == -f && "$3" == id-* ]]
    name="$(cat "$SYNC/$3")"
    rmdir -- "$SYNC/name-$name"
    rm -- "$SYNC/$3"
    ;;
  *) exit 1 ;;
esac
DOCKER
chmod +x "$SYNC/docker" "$SYNC/date" "$SYNC/mktemp"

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
  [[ "$TEST_DATABASE_URL" == *:49152/testdb ]]
  touch "$SYNC/first-up"
  wait_for "$SYNC/second-up"
  wait_for "$SYNC/second-done"
  # The second run has cleaned up; this container must have survived that.
  docker exec "$CONTAINER_ID" pg_isready -q -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"
}
second() {
  [[ "$TEST_DATABASE_URL" == *:49152/testdb ]]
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
if ((status != 0)) || compgen -G "$SYNC/id-*" >/dev/null; then
  printf 'FAIL: parallel subshells that source the harness disturbed each other\n' >&2
  exit 1
fi
printf 'PASS: parallel subshells sourcing the harness kept their own containers\n'

# A failed start must not remove anything: the container is not ours.
touch "$SYNC/fail-start"
: >"$SYNC/docker-calls"
status=0
bash "$HARNESS" wrap true 2>/dev/null || status=$?
if [[ "$status" -eq 0 || "$(cat "$SYNC/docker-calls")" != run ]]; then
  printf 'FAIL: failed start: exit %s, docker calls:\n%s\n' "$status" "$(cat "$SYNC/docker-calls")" >&2
  exit 1
fi
printf 'PASS: a failed start fails the run and removes no container\n'
