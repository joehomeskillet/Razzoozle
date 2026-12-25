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

for tool in cargo cargo-nextest cargo-clippy rustfmt node; do
  printf '#!/bin/sh\nexit 0\n' >"$STUBS/$tool"
done

# expect_no_go <case> <docker stub body> <expected reason>
expect_no_go() {
  printf '#!/bin/sh\n%s\n' "$2" >"$STUBS/docker"
  chmod +x "$STUBS"/*
  local out status=0
  out="$(PATH="$STUBS:$PATH" bash "$SCRIPT_DIR/../../rust/gate.sh" 2>&1)" || status=$?
  if [[ "$status" -ne 1 || "$(grep '^NO-GO' <<<"$out")" != "NO-GO: DB ignored-test suite did NOT run — $3"* ]]; then
    printf 'FAIL: %s: exit %s, output:\n%s\n' "$1" "$status" "$out" >&2
    exit 1
  fi
  printf 'PASS: %s fails the gate\n' "$1"
}

expect_no_go 'unreachable Docker' 'exit 1' 'docker or test-postgres-harness.sh unavailable'
expect_no_go 'missing Postgres image' '[ "$1" = info ]' 'postgres:16.4-alpine image unavailable'

# Provided test database, Docker unreachable: cargo logs the DATABASE_URL it receives.
PROVIDED_URL='postgres://gate-test@127.0.0.1:1/provided'
# shellcheck disable=SC2016 # expanded by the stub
printf '#!/bin/sh\nprintf "%%s\\n" "$1" >>"%s/docker-calls"\nexit 1\n' "$STUBS" >"$STUBS/docker"
# expect_provided <case> <expected exit> <expected line> <exit code of "cargo run ... migrate">
expect_provided() {
  # shellcheck disable=SC2016 # expanded by the stub
  printf '#!/bin/sh\necho "$1 $DATABASE_URL" >>"%s/calls"\n[ "$1" != run ] || exit %s\n' "$STUBS" "$4" >"$STUBS/cargo"
  : >"$STUBS/calls"
  : >"$STUBS/docker-calls"
  local out status=0
  out="$(PATH="$STUBS:$PATH" DATABASE_URL=postgres://must-not-be-used RUST_GATE_DATABASE_URL="$PROVIDED_URL" \
    bash "$SCRIPT_DIR/../../rust/gate.sh" 2>&1)" || status=$?
  if [[ "$status" -ne "$2" || -s "$STUBS/docker-calls" ]] ||
    ! grep -qF "$3" <<<"$out" || ! grep -qxF "run $PROVIDED_URL" "$STUBS/calls" ||
    ! grep -qF 'ok: parallel Postgres harness runs (Docker stub)' <<<"$out"; then
    printf 'FAIL: %s: exit %s, output:\n%s\ncargo calls:\n%s\n' "$1" "$status" "$out" "$(cat "$STUBS/calls")" >&2
    exit 1
  fi
  printf 'PASS: %s\n' "$1"
}

expect_provided 'provided database replaces Docker' 0 'ok: DB ignored-test suite green (provided test database)' 0
expect_provided 'unusable provided database fails the gate' 1 'NO-GO: DB ignored-test suite failed (provided test database)' 1
