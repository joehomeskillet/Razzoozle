#!/usr/bin/env bash
# rust/gate.sh — deterministic orchestrator gate for the Rust server.
# Run this on EVERY worker return BEFORE committing. Never trust a worker's
# self-report ("build passes", "pre-existing error") — this is the source of truth.
#
# It fails LOUD (exit 1 + NO-GO) if:
#   - the server crate or its tests do not compile
#   - any shipped-batch FEATURE MARKER disappeared (= a worker reverted prior work)
#   - main.rs shrank below the known-good floor (= wholesale rewrite / mass deletion)
#   - the DB integration tests fail or cannot run (Docker with postgres:16.4-alpine,
#     or a provided test database, see below)
#
# Usage: bash rust/gate.sh   (from repo root or rust/)
#        RUST_GATE_DATABASE_URL=postgres://... bash rust/gate.sh
#          runs the DB tests against testdb or rzz_* on 127.0.0.1 or localhost.
#          Use a PostgreSQL URL without query options.
#          DATABASE_URL is deliberately ignored: it may point to a real database.
# NOTE: -e is deliberately OMITTED — this gate must run ALL checks and accumulate
# `fail`, not abort on the first non-matching grep. -uo pipefail stay on.
set -uo pipefail
cd "$(dirname "$0")" || exit 2  # -> rust/
SRC="server/src"     # whole server crate — markers may live in main.rs OR any src/socket/*.rs
STATE="server/src/state"
REPO_ROOT="$PWD/.."  # Navigate to repo root from rust/
fail=0
say() { printf '%s\n' "$*"; }

# --- 1. compile (bin) + tests -------------------------------------------------
BUILD_ERR=$(cargo build -p razzoozle-server 2>&1 | grep -cE '^error(\[|:)')
[[ "$BUILD_ERR" -ne 0 ]] && { say "NO-GO: cargo build has $BUILD_ERR error(s)"; fail=1; }

# Whole-workspace tests. Prefer cargo-nextest (faster, clearer output) when it is
# installed — same coverage, and it actually RUNS the suite now that the engine
# golden-frames fixture exists. Fall back to `cargo test` (without --no-run) where
# nextest is absent, which will actually execute the full test suite.
#
# CRITICAL: Several test modules hold global state in lazy_static registries
# (Rate-Limiter windows, LRU eviction, Invite-Code index) and flake when run in
# parallel. The affected tests (test_lru_eviction_order, test_within_rate,
# test_load_snapshot_restores_games_by_invite_code) all pass individually and
# collectively when run single-threaded. Serial execution (--test-threads=1) is
# not a fix for test isolation — it's a gate-health measure to keep the check
# usable until module isolation is improved.
if command -v cargo-nextest >/dev/null 2>&1; then
  if cargo nextest run --workspace --no-fail-fast; then say "ok: cargo nextest run (workspace) green"
  else say "NO-GO: cargo nextest run reported failing or uncompilable tests"; fail=1; fi
else
  if cargo test --workspace -- --test-threads=1; then say "ok: cargo test (workspace) green"
  else say "NO-GO: cargo test reported failing or uncompilable tests"; fail=1; fi
fi

# --- 1b. DB integration tests (#[ignore]) via test-postgres-harness.sh --------
# Runs all DB-backed #[ignore] tests against an ephemeral Postgres container
# with migrations applied, keeping deliberately red REL-023 tests separate.
# These tests are mandatory: without RUST_GATE_DATABASE_URL, Docker or the Postgres
# image the gate fails and repeats the reason in the final verdict.
db_missing=""
HARNESS="$REPO_ROOT/scripts/test-postgres-harness.sh"
run_db_ignored_tests() {
  export DATABASE_URL="$TEST_DATABASE_URL"
  cargo run -q -p razzoozle-server -- migrate || return 1
  if command -v cargo-nextest >/dev/null 2>&1; then
    cargo nextest run --workspace --no-fail-fast --test-threads=1 --run-ignored only -E 'not test(health_readiness)' || return 1
  else
    cargo test --workspace -- --ignored --skip health_readiness --test-threads=1 || return 1
  fi
  say "info: deliberately red tests (REL-023: health_readiness) kept separate and non-blocking"
}

if [[ -n "${RUST_GATE_DATABASE_URL:-}" ]]; then
  # URL options can override the host or database that appears in the path.
  local_test_db_url='^postgres(ql)?://([[:alnum:]_.~%+-]+(:[[:alnum:]_.~%+-]*)?@)?(127\.0\.0\.1|localhost)(:[0-9]+)?/(testdb|rzz_[a-zA-Z0-9_]+)$'
  if [[ ! "$RUST_GATE_DATABASE_URL" =~ $local_test_db_url ]]; then
    say "NO-GO: RUST_GATE_DATABASE_URL must target a local testdb or rzz_* database without URL options"; fail=1
  elif ( TEST_DATABASE_URL="$RUST_GATE_DATABASE_URL" run_db_ignored_tests ); then
    say "ok: DB ignored-test suite green (provided test database)"
  else
    say "NO-GO: DB ignored-test suite failed (provided test database)"; fail=1
  fi
elif [[ -f "$HARNESS" ]] && command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  if docker image inspect postgres:16.4-alpine >/dev/null 2>&1 || docker pull -q postgres:16.4-alpine >/dev/null 2>&1; then
    if ( source "$HARNESS" && with_test_db run_db_ignored_tests ); then
      say "ok: DB ignored-test suite green (ephemeral Postgres)"
    else
      say "NO-GO: DB ignored-test suite failed"; fail=1
    fi
  else
    db_missing="postgres:16.4-alpine image unavailable (offline/no pull)"
  fi
else
  db_missing="docker or test-postgres-harness.sh unavailable"
fi

if bash "$REPO_ROOT/scripts/__tests__/test-postgres-harness.test.sh"; then say "ok: parallel Postgres harness runs (Docker stub)"
else say "NO-GO: parallel Postgres harness runs failed"; fail=1; fi

# --- 2. anti-regression feature markers (each shipped batch leaves a fingerprint)
# min counts are floors; a drop means a batch was reverted/deleted.
check() { # <path> <pattern> <min> <label> — recursive count across the whole tree
  local n; n=$(grep -rE "$2" "$1" 2>/dev/null | wc -l); n=${n:-0}
  if [[ "$n" -lt "$3" ]]; then say "NO-GO: marker '$4' = $n (< $3 in $1) — a batch was reverted"; fail=1
  else say "ok: $4 = $n"; fi
}
# Counts across the whole server crate (main.rs OR src/socket/*.rs — survives
# modularization). A DROP below the floor = a batch/handler was reverted/deleted.
check "$SRC"   'answer_keys|answer_text|AnswerInput' 12 "B2 answer-types"
check "$SRC"   'evaluate_answer'                 2  "B2 eval wiring"
check "$SRC"   'REMOVE_PLAYER|remove_player'     2  "B3 player-lifecycle"
check "$STATE" 'load_quizzes'                    2  "B4 quiz-from-disk"
check "$SRC"   'handle_get_quizzes'              2  "B4 HTTP routes"
check "$SRC"   'require_user|require_admin' 30 "B5 auth gate (session)"
check "$SRC"   'session_user' 2 "B5 session auth"
check "$SRC"   'next_or_finish'                  1  "round-loop advance"

# --- 3. total-source floor (code moves between files during modularization but is
# never mass-deleted; the SUM of server/src lines only grows). Guards wholesale loss.
LINES=$(find "$SRC" -name '*.rs' -exec cat {} + | wc -l)
FLOOR=2400
[[ "$LINES" -lt "$FLOOR" ]] && { say "NO-GO: total $SRC = $LINES lines (< floor $FLOOR) — mass deletion"; fail=1; } || say "ok: total $SRC = $LINES lines"

# --- 4. rustfmt (BLOCKING) + clippy (BLOCKING via baseline ratchet) ----------
say "--- formatting + linting ---"

# 4a. rustfmt: any diff means the checked-in code no longer matches `cargo fmt
# --all` output — block, same severity as a compile error.
if command -v rustfmt >/dev/null 2>&1; then
  if cargo fmt --all --check >/dev/null 2>&1; then say "ok: rustfmt clean"
  else say "NO-GO: cargo fmt --all --check failed — run 'cargo fmt --all' to fix"; fail=1; fi
else
  say "warning: rustfmt not found (skip format check)"
fi

# 4b. clippy: count via UNIQUE FINDINGS LOCATIONS (to eliminate cache-dependency).
# Changed 2026-07-29 from counting raw lines ('^warning|^error') which
# suffered from cache-dependent output formats (~400–600 vs ~17 count variance).
# New method counts unique file:line locations from the '-->' markers.
# This gives cache-invariant results while maintaining full-workspace coverage.
#
# CLIPPY_BASELINE freezes today's pre-existing debt (post cargo-fmt run) —
# the gate blocks on a REGRESSION (new findings) only, not on retroactively
# cleaning up the whole codebase in one PR.
if command -v cargo-clippy >/dev/null 2>&1; then
  CLIPPY_OUT=$(RUSTC_WRAPPER="" CARGO_TARGET_DIR="target/clippy" cargo clippy --workspace --all-targets -- --cap-lints=warn 2>&1)
  CLIPPY_EXIT=$?
  if [[ $CLIPPY_EXIT -ne 0 ]]; then
    say "NO-GO: clippy sweep failed (exit $CLIPPY_EXIT) — cargo compilation error, not lint debt"
    say "$(printf '%s\n' "$CLIPPY_OUT" | tail -10)"
    fail=1
  else
    CLIPPY_N=$(printf '%s\n' "$CLIPPY_OUT" | grep -E '^\s*-->' | sed 's/^\s*--> //' | sort -u | wc -l)
    CLIPPY_BASELINE=83
    # 2026-08-05: 83 auf nacktem main doppelt verifiziert (stash-Vergleich, zwei unabhängige WPs)
    if [[ "$CLIPPY_N" -gt "$CLIPPY_BASELINE" ]]; then
      say "NO-GO: clippy findings ($CLIPPY_N) exceed baseline ($CLIPPY_BASELINE) — new lint debt introduced"
      fail=1
    else
      say "ok: clippy findings ($CLIPPY_N) within baseline ($CLIPPY_BASELINE)"
    fi
  fi
else
  say "warning: cargo-clippy not found (skip clippy check)"
fi
# --- 5. locale JSON validity (BLOCKING) — every web locale namespace must parse.
# Added 2026-07-14 after a worker committed invalid zh/game.json and a textual
# auto-merge mangled fr/it (see scripts/check-locales.sh header). Cheap (~1s),
# python3-only, works in bare worktrees without node_modules.
LOCALE_CHECK="$REPO_ROOT/scripts/check-locales.sh"
if [[ -x "$LOCALE_CHECK" ]] || [[ -f "$LOCALE_CHECK" ]]; then
  if bash "$LOCALE_CHECK" | tail -5; then say "ok: locale JSONs valid"
  else say "NO-GO: invalid locale JSON (see above)"; fail=1; fi
fi

# --- 6. question type consistency (BLOCKING) — QUESTION_TYPES must be present at
# all five touchpoints (constants, validators, editor, answers, rust engine).
# Anti-wildwuchs gate ensuring bindings stay fresh and no types slip through the cracks
# (see scripts/check-question-types.sh header).
QTYPE_CHECK="$REPO_ROOT/scripts/check-question-types.sh"
if [[ -x "$QTYPE_CHECK" ]] || [[ -f "$QTYPE_CHECK" ]]; then
  if bash "$QTYPE_CHECK" | tail -10; then say "ok: question types valid"
  else say "NO-GO: question type consistency failed (see above)"; fail=1; fi
fi

# --- 7. Unified Design System Gate (BLOCKING) --------------------------------
# Runs the FULL token verification chain: lint, AST, WASM, morph, neural,
# AI-audit, daemon, and agent rule sync — in one deterministic pipeline.
GATE_SCRIPT="$REPO_ROOT/scripts/design-gate.mjs"
if [[ -f "$GATE_SCRIPT" ]]; then
  if node "$GATE_SCRIPT" >/dev/null 2>&1; then
    say "ok: unified design system gate passed"
  else
    say "NO-GO: unified design system gate failed (run 'pnpm tokens:gate' for details)"; fail=1
  fi
fi

# --- verdict ------------------------------------------------------------------
[[ -n "$db_missing" ]] && { say "NO-GO: DB ignored-test suite did NOT run — $db_missing"; fail=1; }
if [[ "$fail" -eq 0 ]]; then say "GO ✅ (build+tests run, all batch markers intact)"; exit 0
else say "GATE FAILED ❌ — DISCARD worker output (drop the worktree, or git checkout HEAD -- rust/server/src)"; exit 1; fi
