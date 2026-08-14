#!/bin/bash
#
# scripts/container-gate.sh — Container Build and Smoke Test Gate
#
# Orchestrates the full container lifecycle for CI:
#  1. Builds rust/Dockerfile to a test image
#  2. Runs compose-smoke.sh to verify stack health and endpoints
#  3. Saves build/compose logs on failure, cleans up resources
#
# Usage: scripts/container-gate.sh
# Exit code: 0 on success, 1 on failure
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Build configuration
IMAGE_TAG="razzoozle-app:dck09-hardened"
IMAGE_BUILD_LOG="${REPO_ROOT}/artifacts/container-gate-build-$(date +%s).log"

# Cleanup and error handling
# shellcheck disable=SC2329
cleanup() {
  EXIT_CODE=$?

  if [[ $EXIT_CODE -ne 0 ]]; then
    echo "[error] Gate failed with exit code $EXIT_CODE"
    if [[ -f "$IMAGE_BUILD_LOG" ]]; then
      echo "[error] Last 30 lines of build log ($IMAGE_BUILD_LOG):"
      tail -30 "$IMAGE_BUILD_LOG" || true
    fi
  fi

  exit "$EXIT_CODE"
}
trap cleanup EXIT

# ---- Section 1: Build Image ----
echo "[build] Building Dockerfile: rust/Dockerfile → $IMAGE_TAG"
mkdir -p "$(dirname "$IMAGE_BUILD_LOG")"

if docker build \
  -f "$REPO_ROOT/rust/Dockerfile" \
  -t "$IMAGE_TAG" \
  "$REPO_ROOT" > "$IMAGE_BUILD_LOG" 2>&1; then
  echo "[build] ✓ Successfully built $IMAGE_TAG"
else
  echo "[build] ✗ Failed to build image"
  exit 1
fi

# ---- Section 2: Run Compose Smoke Test ----
echo "[smoke] Running compose-smoke.sh..."

if bash "$REPO_ROOT/scripts/compose-smoke.sh"; then
  echo "[smoke] ✓ Smoke test passed"
else
  echo "[smoke] ✗ Smoke test failed"
  exit 1
fi

# ---- Section 3: Summary ----
echo ""
echo "=========================================="
echo "✓ Container gate PASSED"
echo "  - Image built: $IMAGE_TAG"
echo "  - Health/smoke tests: OK"
echo "=========================================="

exit 0
