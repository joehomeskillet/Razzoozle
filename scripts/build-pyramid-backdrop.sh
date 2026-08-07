#!/usr/bin/env bash
# build-pyramid-backdrop.sh — Deterministic rebuild of the Pyramid scene backdrop
#
# Renders vendor/../211685_maya-pyramids.svg at native 1:1 aspect (1920x1920),
# then crops the lower band to 1920x1080. This produces a seamless 16:9 backdrop
# straight from the source vector — no canvas widening / edge-stitching needed.
# See LICENSE-SOURCES.md §"Pyramid-Scene-Background" for the full rationale.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PYRAMID_SOURCE_DIR="$REPO_ROOT/packages/web/src/assets/experiences/pyramid/source"
SVG_SOURCE="$PYRAMID_SOURCE_DIR/211685_maya-pyramids.svg"
OUTPUT_PNG="$PYRAMID_SOURCE_DIR/vendor/structure/pyramid-scene-bg.png"

# Render + crop parameters (do not change without re-measuring frame-map.md)
RENDER_SIZE=1920
CROP_TOP=700
CROP_WIDTH=1920
CROP_HEIGHT=1080

if ! command -v rsvg-convert >/dev/null 2>&1; then
  echo "Error: rsvg-convert not found. Install librsvg2-bin (apt) or librsvg (brew)." >&2
  exit 1
fi

if [[ ! -f "$SVG_SOURCE" ]]; then
  echo "Error: source SVG not found: $SVG_SOURCE" >&2
  exit 1
fi

TMP_RENDER="$(mktemp -t pyramid-backdrop-render-XXXXXX.png)"
trap 'rm -f "$TMP_RENDER"' EXIT

rsvg-convert -w "$RENDER_SIZE" -h "$RENDER_SIZE" "$SVG_SOURCE" -o "$TMP_RENDER"

python3 - "$TMP_RENDER" "$OUTPUT_PNG" "$CROP_TOP" "$CROP_WIDTH" "$CROP_HEIGHT" <<'PYEOF'
import sys
from PIL import Image

render_path, output_path, crop_top, crop_width, crop_height = sys.argv[1:6]
crop_top, crop_width, crop_height = int(crop_top), int(crop_width), int(crop_height)

im = Image.open(render_path)
box = (0, crop_top, crop_width, crop_top + crop_height)
im.crop(box).save(output_path)
PYEOF

echo "Wrote $OUTPUT_PNG (${CROP_WIDTH}x${CROP_HEIGHT}, cropped from ${RENDER_SIZE}x${RENDER_SIZE} render, y=${CROP_TOP}..$((CROP_TOP + CROP_HEIGHT)))"
