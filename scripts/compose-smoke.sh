#!/bin/bash
# Compatibility entry point. Both build-and-smoke and prebuilt-image checks
# use scripts/container/smoke.sh for the actual runtime verification.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ $# -eq 0 ]]; then
  exec bash "$SCRIPT_DIR/container-gate.sh"
fi
exec bash "$SCRIPT_DIR/container/smoke.sh" "$@"
