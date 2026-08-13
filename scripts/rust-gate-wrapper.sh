#!/usr/bin/env bash
# scripts/rust-gate-wrapper.sh — thin wrapper delegating to rust/gate.sh
# Ensures consistent repo-root resolution and unified exit handling.
#
# Usage: bash scripts/rust-gate-wrapper.sh [args...]

set -euo pipefail
cd "$(dirname "$0")/.." || exit 2  # -> repo root
exec bash rust/gate.sh "$@"
