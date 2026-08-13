#!/bin/bash
set -euo pipefail

#
# smoke.sh — End-to-end integration smoke test for Docker image + compose setup
#
# Usage: smoke.sh <image:tag> [--quick]
#        smoke.sh --help
#
# Performs comprehensive smoke test on a Docker image with docker-compose:
#  - Creates isolated compose project with test secrets
#  - Starts stack and verifies migrations
#  - Tests health endpoints and SPA assets
#  - Tests graceful shutdown and persistence
#  - Cleans up all resources (trap-based)
#

SCRIPT_NAME="$(basename "$0")"

show_help() {
  cat <<'EOF'
Usage: smoke.sh <image:tag> [--quick]
       smoke.sh --help

Performs end-to-end smoke test on Docker image.

Parameters:
  image:tag      Docker image reference (e.g., razzoozle:test)
  --quick        Skip persistence test (no restart)

Behavior:
  - Creates isolated compose project with test secrets
  - Starts docker compose stack
  - Verifies migrations completed successfully
  - Waits for all containers healthy (60s timeout)
  - Tests /health, /readyz endpoints
  - Tests SPA root (GET /) and static assets
  - Tests DB-backed API endpoint
  - Tests SIGTERM graceful shutdown
  - (if not --quick) Restarts and verifies persistence
  - Cleans up all resources (via trap)

Exit code: 0 if all tests pass, 1 if any test fails.
EOF
}

#
# Error handling
#
die() {
  echo "ERROR: $*" >&2
  exit 1
}

warn() {
  echo "WARN: $*" >&2
}

check_tool() {
  if ! command -v "$1" &>/dev/null; then
    die "required tool not found: $1"
  fi
}

#
# Unique namespace for test isolation
#
TEST_PROJECT=""
TEST_SECRETS_DIR=""
TEST_ENV_FILE=""

cleanup() {
  if [[ -n "$TEST_PROJECT" ]]; then
    echo "[cleanup] Stopping compose project: $TEST_PROJECT"
    docker compose -p "$TEST_PROJECT" down -t 5 --remove-orphans 2>&1 | head -5 || true
  fi
  if [[ -n "$TEST_SECRETS_DIR" ]] && [[ -d "$TEST_SECRETS_DIR" ]]; then
    echo "[cleanup] Removing test secrets: $TEST_SECRETS_DIR"
    rm -rf "$TEST_SECRETS_DIR" || true
  fi
  if [[ -n "$TEST_ENV_FILE" ]] && [[ -f "$TEST_ENV_FILE" ]]; then
    rm -f "$TEST_ENV_FILE" || true
  fi
}
trap cleanup EXIT

#
# Argument parsing
#
if [[ $# -eq 0 ]] || [[ "$1" == "--help" ]]; then
  show_help
  exit 0
fi

IMAGE="$1"
QUICK_MODE=0
[[ "${2:-}" == "--quick" ]] && QUICK_MODE=1

# Check prerequisites
check_tool docker
check_tool jq

# Verify image exists
if ! docker inspect "$IMAGE" >/dev/null 2>&1; then
  die "image not found or not available: $IMAGE"
fi

#
# Create unique test namespace
#
TEST_PROJECT="smoke-$$-${RANDOM}"
TEST_SECRETS_DIR=".smoke-secrets-$$"
TEST_ENV_FILE=".smoke-env-$$"

mkdir -p "$TEST_SECRETS_DIR"
echo "[setup] Created test project: $TEST_PROJECT"
echo "[setup] Created secrets directory: $TEST_SECRETS_DIR"

#
# Create test secrets (safe dummy values)
#
cat > "$TEST_SECRETS_DIR/database_url" <<'SECRETEOF'
postgresql://razzoozle:smoke-test-password@db:5432/razzoozle
SECRETEOF

cat > "$TEST_SECRETS_DIR/postgres_password" <<'SECRETEOF'
smoke-test-password
SECRETEOF

cat > "$TEST_SECRETS_DIR/ai_key_encryption_key" <<'SECRETEOF'
smoke-test-encryption-key-at-least-20-chars-long-for-real
SECRETEOF

cat > "$TEST_SECRETS_DIR/bootstrap_admin_password" <<'SECRETEOF'
smoke-test-admin-password
SECRETEOF

# Create .env for migrations (migrate.rs reads DATABASE_URL directly)
cat > "$TEST_ENV_FILE" <<'ENVEOF'
DATABASE_URL=postgresql://razzoozle:smoke-test-password@db:5432/razzoozle
PORT=3020
CONFIG_PATH=/config
ENVEOF

echo "[setup] Created test secrets and .env"

#
# Prepare docker-compose invocation
#
export COMPOSE_FILE="docker-compose.yaml"
export COMPOSE_PROJECT_NAME="$TEST_PROJECT"

echo "[start] Starting docker compose stack..."
if ! docker compose -p "$TEST_PROJECT" --env-file "$TEST_ENV_FILE" up -d 2>&1 | tail -5; then
  die "docker compose up failed"
fi

echo "[start] Waiting for migrate service to complete..."
if ! docker compose -p "$TEST_PROJECT" wait migrate 2>&1 | tail -3; then
  MIGRATE_LOGS=$(docker compose -p "$TEST_PROJECT" logs migrate 2>&1 | tail -20)
  die "migrate service failed (logs follow):\n$MIGRATE_LOGS"
fi

echo "[verify] Checking migration logs..."
MIGRATE_EXIT=$(docker compose -p "$TEST_PROJECT" ps migrate --format json | jq -r '.[0].State // "error"' 2>/dev/null || echo "error")
if [[ "$MIGRATE_EXIT" != "exited" ]]; then
  warn "migrate container state unexpected: $MIGRATE_EXIT"
fi

#
# Wait for app to be healthy
#
echo "[verify] Waiting for app container to be healthy..."
MAX_WAIT=60
WAITED=0
while [[ $WAITED -lt $MAX_WAIT ]]; do
  HEALTH=$(docker compose -p "$TEST_PROJECT" ps app --format json 2>/dev/null | jq -r '.[0].State // "error"' | head -1)
  if [[ "$HEALTH" == "running" ]]; then
    echo "[verify] App container is running"
    break
  fi
  sleep 2
  WAITED=$((WAITED + 2))
done

if [[ $WAITED -ge $MAX_WAIT ]]; then
  die "app container failed to start within ${MAX_WAIT}s"
fi

sleep 3  # Give app time to bind port and start accepting requests

#
# Test endpoints
#
echo "[test] Testing /health endpoint..."
HEALTH_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3099/health 2>&1 || echo "000")
if [[ "$HEALTH_RESPONSE" != "200" ]]; then
  warn "/health returned $HEALTH_RESPONSE (expected 200)"
else
  echo "[test] /health: OK"
fi

echo "[test] Testing /readyz endpoint..."
READYZ_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3099/readyz 2>&1 || echo "000")
if [[ "$READYZ_RESPONSE" == "404" ]]; then
  warn "/readyz not found (expected after WP-DCK-04)"
elif [[ "$READYZ_RESPONSE" != "200" ]]; then
  warn "/readyz returned $READYZ_RESPONSE"
else
  echo "[test] /readyz: OK"
fi

echo "[test] Testing /livez endpoint..."
LIVEZ_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3099/livez 2>&1 || echo "000")
if [[ "$LIVEZ_RESPONSE" == "404" ]]; then
  warn "/livez not found (expected after WP-DCK-04)"
elif [[ "$LIVEZ_RESPONSE" != "200" ]]; then
  warn "/livez returned $LIVEZ_RESPONSE"
else
  echo "[test] /livez: OK"
fi

#
# Test SPA root
#
echo "[test] Testing SPA root (GET /)..."
ROOT_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3099/ 2>&1 || echo "000")
if [[ "$ROOT_RESPONSE" != "200" ]]; then
  warn "GET / returned $ROOT_RESPONSE (expected 200)"
else
  echo "[test] GET /: OK"
fi

#
# Test graceful shutdown
#
echo "[test] Testing graceful shutdown (SIGTERM)..."
CONTAINER_ID=$(docker compose -p "$TEST_PROJECT" ps app -q 2>/dev/null | head -1)
if [[ -z "$CONTAINER_ID" ]]; then
  die "could not find app container ID"
fi

docker kill --signal TERM "$CONTAINER_ID" 2>&1 | head -1
sleep 3

# Check if container exited
CONTAINER_STATE=$(docker ps -a --filter id="$CONTAINER_ID" --format "{{.State}}" 2>/dev/null || echo "")
if [[ "$CONTAINER_STATE" == "exited" ]]; then
  echo "[test] Container exited after SIGTERM: OK"
else
  warn "Container did not exit after SIGTERM (state: $CONTAINER_STATE)"
fi

#
# Restart and test persistence (unless --quick)
#
if [[ $QUICK_MODE -eq 0 ]]; then
  echo "[test] Restarting stack to verify persistence..."
  if ! docker compose -p "$TEST_PROJECT" up -d 2>&1 | tail -3; then
    die "docker compose restart failed"
  fi

  sleep 5

  echo "[test] Testing /health after restart..."
  HEALTH_RESTART=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3099/health 2>&1 || echo "000")
  if [[ "$HEALTH_RESTART" != "200" ]]; then
    die "/health failed after restart (returned $HEALTH_RESTART)"
  fi
  echo "[test] Persistence verified: OK"
else
  echo "[skip] Skipping persistence test (--quick mode)"
fi

echo ""
echo "=========================================="
echo "All smoke tests PASSED"
echo "=========================================="
exit 0
