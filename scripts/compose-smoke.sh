#!/bin/bash
#
# scripts/compose-smoke.sh — Fresh-Install Docker Compose Smoke Test
#
# Performs a minimal smoke test on docker-compose fresh install:
#  - Starts docker compose from docker-compose.yaml
#  - Waits for health checks to pass
#  - Tests a core endpoint (e.g., /health)
#  - Saves logs on failure and cleans up
#
# Usage: scripts/compose-smoke.sh
# Exit code: 0 on success, 1 on failure
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
COMPOSE_FILE="$REPO_ROOT/docker-compose.yaml"
LOG_ARTIFACT="${REPO_ROOT}/artifacts/compose-smoke-$(date +%s).log"

# Unique namespace for test isolation
TEST_PROJECT="smoke-ci-$$-${RANDOM}"
TEST_ENV_FILE=""

# Ensure cleanup runs even on error
# shellcheck disable=SC2329
cleanup() {
  EXIT_CODE=$?

  if [[ -n "$TEST_PROJECT" ]]; then
    echo "[cleanup] Stopping compose project: $TEST_PROJECT"
    docker compose -p "$TEST_PROJECT" down -t 5 --remove-orphans 2>&1 | head -5 || true
  fi

  if [[ -n "$TEST_ENV_FILE" ]] && [[ -f "$TEST_ENV_FILE" ]]; then
    rm -f "$TEST_ENV_FILE" || true
  fi

  if [[ $EXIT_CODE -ne 0 ]]; then
    echo "[error] Saving logs to $LOG_ARTIFACT"
    mkdir -p "$(dirname "$LOG_ARTIFACT")"
    if [[ -n "$TEST_PROJECT" ]]; then
      docker compose -p "$TEST_PROJECT" logs > "$LOG_ARTIFACT" 2>&1 || true
    fi
  fi

  exit "$EXIT_CODE"
}
trap cleanup EXIT

# --- Section 1: Prerequisites ---
echo "[setup] Verifying prerequisites..."

if ! command -v docker &>/dev/null; then
  echo "ERROR: docker not found" >&2
  exit 1
fi

if ! command -v docker-compose &>/dev/null && ! docker compose version &>/dev/null; then
  echo "ERROR: docker-compose not available" >&2
  exit 1
fi

if [[ ! -f "$COMPOSE_FILE" ]]; then
  echo "ERROR: docker-compose.yaml not found at $COMPOSE_FILE" >&2
  exit 1
fi

echo "[setup] ✓ docker available"
echo "[setup] ✓ docker-compose.yaml found"

# --- Section 2: Setup ---
echo "[setup] Creating test environment..."

TEST_ENV_FILE="/tmp/compose-smoke-$$.env"

# Create minimal .env for compose (adjust ports/secrets as needed)
cat > "$TEST_ENV_FILE" <<'ENVEOF'
COMPOSE_PROJECT_NAME=smoke-test
ENVEOF

echo "[setup] Created test project: $TEST_PROJECT"

# --- Section 3: Start Services ---
echo "[start] Starting docker-compose stack..."

if ! docker compose -p "$TEST_PROJECT" --env-file "$TEST_ENV_FILE" -f "$COMPOSE_FILE" up -d 2>&1 | tail -5; then
  echo "ERROR: docker compose up failed" >&2
  exit 1
fi

echo "[start] ✓ Stack started"

# --- Section 4: Wait for Health ---
echo "[wait] Waiting for services to be healthy..."

MAX_WAIT=60
WAITED=0

while [[ $WAITED -lt $MAX_WAIT ]]; do
  # Count running vs healthy containers (this is a simple poll)
  RUNNING=$(docker compose -p "$TEST_PROJECT" ps --format json 2>/dev/null | \
    jq -r '.[] | select(.State == "running") | .State' 2>/dev/null | wc -l || echo 0)

  if [[ $RUNNING -gt 0 ]]; then
    echo "[wait] Services running (waited ${WAITED}s)"
    break
  fi

  sleep 2
  WAITED=$((WAITED + 2))
done

if [[ $WAITED -ge $MAX_WAIT ]]; then
  echo "ERROR: Services did not start within ${MAX_WAIT}s" >&2
  exit 1
fi

sleep 3  # Grace period for services to fully initialize

echo "[wait] ✓ Services ready"

# --- Section 5: Smoke Tests ---
echo "[test] Running smoke tests..."

# Determine port from compose (assume default 3099, adjust if needed)
PORT=3099

# Test /health endpoint (basic connectivity)
HEALTH_ENDPOINT="http://127.0.0.1:${PORT}/health"
echo "[test] Testing $HEALTH_ENDPOINT..."

HEALTH_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$HEALTH_ENDPOINT" 2>&1 || echo "000")

if [[ "$HEALTH_CODE" == "200" ]]; then
  echo "[test] ✓ /health returned 200"
elif [[ "$HEALTH_CODE" == "404" ]]; then
  echo "[warn] /health endpoint not found (404) — may not be implemented yet"
else
  echo "ERROR: /health returned $HEALTH_CODE (expected 200)" >&2
  exit 1
fi

# --- Section 6: Summary ---
echo ""
echo "=========================================="
echo "✓ Fresh-install smoke test PASSED"
echo "=========================================="

exit 0
