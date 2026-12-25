#!/usr/bin/env bash
# rust-gate-requires-db.test.sh — rust/gate.sh must exit non-zero when the DB tests
# cannot run. cargo, node and docker are stubbed, so nothing is built and the missing
# database is the only reason to fail. With RUST_GATE_DATABASE_URL the gate must use
# exactly that database and need no Docker.
#
# Usage: bash scripts/__tests__/rust-gate-requires-db.test.sh

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
STUBS="$(mktemp -d)"
trap 'rm -rf -- "$STUBS"' EXIT
unset RUST_GATE_DATABASE_URL

# Restrict PATH so the Cargo fallback runs even on hosts with nextest installed.
for tool in awk bash cat chmod dirname find grep mkdir mktemp paste rm rmdir sed sleep sort tail touch tr wc; do
  ln -s "$(command -v "$tool")" "$STUBS/$tool"
done
for tool in cargo cargo-clippy rustfmt node python3; do
  printf '#!/bin/sh\nexit 0\n' >"$STUBS/$tool"
done

# expect_no_go <case> <docker stub body> <expected reason>
expect_no_go() {
  printf '#!/bin/sh\n%s\n' "$2" >"$STUBS/docker"
  chmod +x "$STUBS"/{cargo,cargo-clippy,rustfmt,node,python3,docker}
  local out status=0
  out="$(PATH="$STUBS" bash "$SCRIPT_DIR/../../rust/gate.sh" 2>&1)" || status=$?
  if [[ "$status" -ne 1 || "$(grep '^NO-GO' <<<"$out")" != "NO-GO: DB ignored-test suite did NOT run — $3"* ]]; then
    printf 'FAIL: %s: exit %s, output:\n%s\n' "$1" "$status" "$out" >&2
    exit 1
  fi
  printf 'PASS: %s fails the gate\n' "$1"
}

expect_no_go 'unreachable Docker' 'exit 1' 'docker or test-postgres-harness.sh unavailable'
expect_no_go 'missing Postgres image' '[ "$1" = info ]' 'postgres:16.4-alpine image unavailable'

# Provided test database, Docker unreachable: cargo logs its arguments and DATABASE_URL.
PROVIDED_URL='postgres://gate-test@127.0.0.1:1/rzz_gate'
export CARGO_CALLS="$STUBS/calls"
# shellcheck disable=SC2016 # expanded by the stub
printf '#!/bin/sh\nprintf "%%s\\n" "$1" >>"%s/docker-calls"\nexit 1\n' "$STUBS" >"$STUBS/docker"
cat >"$STUBS/cargo" <<'CARGO'
#!/bin/sh
printf '%s %s\n' "$*" "$DATABASE_URL" >>"$CARGO_CALLS"
case "$1" in
  run) exit "$MIGRATE_EXIT" ;;
  test|nextest)
    if [ "$DATABASE_URL" = "$RUST_GATE_DATABASE_URL" ]; then
      exit "$IGNORED_EXIT"
    fi
    ;;
esac
exit 0
CARGO

# expect_provided <case> <url> <exit> <output> <migrate exit> <ignored exit> [expected DB calls...]
expect_provided() {
  : >"$STUBS/calls"
  : >"$STUBS/docker-calls"
  local out status=0 db_calls expected_calls="" call
  for call in "${@:7}"; do
    expected_calls+="$call $2"$'\n'
  done
  out="$(PATH="$STUBS" DATABASE_URL=postgres://must-not-be-used RUST_GATE_DATABASE_URL="$2" \
    MIGRATE_EXIT="$5" IGNORED_EXIT="$6" \
    bash "$SCRIPT_DIR/../../rust/gate.sh" 2>&1)" || status=$?
  db_calls="$(awk -v url="$2" '$1 == "run" || $NF == url || / --(run-)?ignored /' "$STUBS/calls")"
  if [[ "$status" -ne "$3" || -s "$STUBS/docker-calls" || "$db_calls" != "${expected_calls%$'\n'}" ]] ||
    ! grep -qxF "$4" <<<"$out" ||
    ! grep -qF 'ok: parallel Postgres harness runs (Docker stub)' <<<"$out"; then
    printf 'FAIL: %s: exit %s, output:\n%s\ncargo calls:\n%s\n' "$1" "$status" "$out" "$(cat "$STUBS/calls")" >&2
    exit 1
  fi
  printf 'PASS: %s\n' "$1"
}

MIGRATE='run -q -p razzoozle-server -- migrate'
CARGO_IGNORED='test --workspace -- --ignored --skip health_readiness --test-threads=1'
NEXTEST_IGNORED='nextest run --workspace --no-fail-fast --test-threads=1 --run-ignored only -E not test(health_readiness)'
DB_OK='ok: DB ignored-test suite green (provided test database)'
DB_FAILED='NO-GO: DB ignored-test suite failed (provided test database)'
DB_REFUSED='NO-GO: RUST_GATE_DATABASE_URL must target a local testdb or rzz_* database without URL options'

expect_provided 'provided database uses the Cargo ignored tests' "$PROVIDED_URL" 0 "$DB_OK" 0 0 "$MIGRATE" "$CARGO_IGNORED"
expect_provided 'migration failure stops before the ignored tests' "$PROVIDED_URL" 1 "$DB_FAILED" 1 0 "$MIGRATE"
expect_provided 'Cargo ignored test failure fails the gate' "$PROVIDED_URL" 1 "$DB_FAILED" 0 1 "$MIGRATE" "$CARGO_IGNORED"

ln -s cargo "$STUBS/cargo-nextest"
expect_provided 'provided database uses the nextest ignored tests' 'postgresql://gate-test@localhost:1/testdb' 0 "$DB_OK" 0 0 "$MIGRATE" "$NEXTEST_IGNORED"
expect_provided 'nextest ignored test failure fails the gate' "$PROVIDED_URL" 1 "$DB_FAILED" 0 1 "$MIGRATE" "$NEXTEST_IGNORED"

expect_provided 'non-test database is refused before migration' 'postgres://127.0.0.1:1/razzoozle' 1 "$DB_REFUSED" 0 0
expect_provided 'remote test database is refused before migration' 'postgres://example.invalid/rzz_gate' 1 "$DB_REFUSED" 0 0
expect_provided 'host override is refused before migration' "${PROVIDED_URL}?host=example.invalid" 1 "$DB_REFUSED" 0 0
