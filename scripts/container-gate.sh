#!/bin/bash
#
# scripts/container-gate.sh — Container Build and Smoke Test Gate
#
# Orchestrates the full container lifecycle for CI:
#  1. Builds rust/Dockerfile with the current revision and a run-specific tag
#  2. Passes that image ID and revision to the single Compose smoke test
#  3. Records build and smoke logs under artifacts/
#
# Usage: bash scripts/container-gate.sh
# Exit code: 0 on success, 1 on failure
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

mkdir -p "$REPO_ROOT/artifacts"
RUN_DIR=$(mktemp -d "$REPO_ROOT/artifacts/container-gate-XXXXXXXX")
RUN_NAME=${RUN_DIR##*/}
IMAGE_TAG="razzoozle-app:${RUN_NAME,,}"
IMAGE_BUILD_LOG="$RUN_DIR/build.log"
BUILD_SHA=$(git -C "$REPO_ROOT" rev-parse HEAD)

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
if docker build \
  -f "$REPO_ROOT/rust/Dockerfile" \
  --build-arg "RAZZOOZLE_BUILD_SHA=$BUILD_SHA" \
  -t "$IMAGE_TAG" \
  "$REPO_ROOT" > "$IMAGE_BUILD_LOG" 2>&1; then
  echo "[build] ✓ Successfully built $IMAGE_TAG"
else
  echo "[build] ✗ Failed to build image"
  exit 1
fi

# ---- Section 2: Run Compose Smoke Test ----
# Inspect the run-specific tag in the engine that will create the containers.
BUILT_IMAGE_ID=$(docker image inspect --format '{{.Id}}' "$IMAGE_TAG")
printf '%s\n' "$BUILT_IMAGE_ID" >"$RUN_DIR/image-id"
echo "[smoke] Checking $IMAGE_TAG at $BUILD_SHA..."

if RAZZOOZLE_EXPECTED_IMAGE_ID="$BUILT_IMAGE_ID" \
   RAZZOOZLE_EXPECTED_SHA="$BUILD_SHA" \
   bash "$REPO_ROOT/scripts/container/smoke.sh" "$IMAGE_TAG"; then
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
