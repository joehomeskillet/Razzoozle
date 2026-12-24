#!/usr/bin/env bash
# rust-gate-requires-db.test.sh — rust/gate.sh must exit non-zero when the DB tests
# cannot run. cargo, node and docker are stubbed, so nothing is built and the missing
# database is the only reason to fail.
#
# Usage: bash scripts/__tests__/rust-gate-requires-db.test.sh

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
STUBS="$(mktemp -d)"
trap 'rm -rf -- "$STUBS"' EXIT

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
