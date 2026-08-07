/**
 * Deep-Sea fish sprite asset definitions and frame clipping (dsassets-1).
 *
 * Provides frame metadata for the fish-01 vendor sprite sheet (1500×1500 SVG,
 * 3×3 grid of clownfish mimics on turquoise background) and frame extraction
 * via `clipSpriteFrame`, following the pyramid jungle-layer pattern
 * (jungleSpriteAssets.ts).
 *
 * Frame clipping is independent of the sprite's internal state (procedural vs.
 * vendor-raster): when a vendor texture is available, fishSlot.ts hydrates
 * sprite fish via buildFishSpriteFromTexture(). This module only provides
 * frame-cutting tooling; state/animation logic stays in fishSlot.ts.
 */

import { Rectangle, Texture } from "pixi.js"

/**
 * Bounding box (x, y, width, height) for a single sprite frame within a
 * sprite sheet, 0-indexed pixel coordinates. Used to extract the frame
 * from the sheet using `new Texture({ frame: Rectangle })`.
 *
 * Mirrors the interface from jungleSpriteAssets.ts for consistency.
 */
export interface SpriteFrame {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Native SVG dimensions for the fish-01 sheet. Loader may downscale the sheet
 * via raster budget (fish_ maxSide 512 in loadDeepSeaSceneAssets.ts);
 * frame coords are in native pixels and must be scaled to the live texture size
 * via `scaleFrameToTexture` — otherwise UVs sample past the texture and create
 * ghost rectangles.
 */
export const FISH_01_SHEET_NATIVE_SIZE = {
  width: 1500,
  height: 1500,
} as const

/**
 * Frame definitions for fish-01.svg (1500×1500): 3×3 grid of clownfish,
 * 500×500px per frame. Each frame corresponds to a distinct mimicry state
 * (correct, incorrect, series, or neutral expressions/poses).
 *
 * Grid layout (0-indexed rows/columns):
 *   r0c0 | r0c1 | r0c2     (top row)
 *   r1c0 | r1c1 | r1c2     (middle row)
 *   r2c0 | r2c1 | r2c2     (bottom row)
 *
 * Each frame is 500px wide × 500px tall.
 * Frames are named by spatial position for clarity during state assignment
 * (future: FishSlot's lastCorrect/answered/streak fields will select frames).
 */
export const FISH_01_FRAMES = {
  r0c0: { x: 0, y: 0, width: 500, height: 500 },
  r0c1: { x: 500, y: 0, width: 500, height: 500 },
  r0c2: { x: 1000, y: 0, width: 500, height: 500 },
  r1c0: { x: 0, y: 500, width: 500, height: 500 },
  r1c1: { x: 500, y: 500, width: 500, height: 500 },
  r1c2: { x: 1000, y: 500, width: 500, height: 500 },
  r2c0: { x: 0, y: 1000, width: 500, height: 500 },
  r2c1: { x: 500, y: 1000, width: 500, height: 500 },
  r2c2: { x: 1000, y: 1000, width: 500, height: 500 },
} as const

/**
 * Map a native-sheet frame (native pixels) onto a possibly downscaled
 * live texture, then clamp so the Rectangle stays inside the source.
 *
 * Mirrors the logic from jungleSpriteAssets.ts scaleFrameToTexture() for
 * consistency across asset categories.
 */
function scaleFrameToTexture(
  frame: SpriteFrame,
  sheetTexture: Texture,
  nativeSize: { readonly width: number; readonly height: number },
): SpriteFrame {
  const texW = Math.max(1, sheetTexture.width)
  const texH = Math.max(1, sheetTexture.height)
  const sx = texW / nativeSize.width
  const sy = texH / nativeSize.height

  let x = frame.x * sx
  let y = frame.y * sy
  let width = frame.width * sx
  let height = frame.height * sy

  // Clamp into [0, texW] × [0, texH] — out-of-bounds frames read as ghost
  // translucent rectangles (the pyfix-4 failure mode).
  x = Math.max(0, Math.min(x, texW - 1))
  y = Math.max(0, Math.min(y, texH - 1))
  width = Math.max(1, Math.min(width, texW - x))
  height = Math.max(1, Math.min(height, texH - y))

  return { x, y, width, height }
}

/**
 * Extract a single frame from the fish sprite sheet, returning a new Texture
 * that aliases the clipped region. Uses Pixi Rectangle framing (no PNG re-crop).
 *
 * `nativeSheetSize` is the SVG size from frame-map.md (1500×1500). When omitted,
 * the frame is applied in texture pixels as-is (test helpers only). Production
 * hydration always passes FISH_01_SHEET_NATIVE_SIZE so raster-budget downscales
 * stay UV-correct.
 *
 * This function is exported for reuse by fishSlot.ts or direct vendor-sprite
 * hydration; it mirrors jungleSpriteAssets.ts clipSpriteFrame() for API consistency.
 */
export function clipSpriteFrame(
  sheetTexture: Texture,
  frame: SpriteFrame,
  nativeSheetSize?: { readonly width: number; readonly height: number },
): Texture {
  const mapped = nativeSheetSize
    ? scaleFrameToTexture(frame, sheetTexture, nativeSheetSize)
    : frame
  return new Texture({
    source: sheetTexture.source,
    frame: new Rectangle(mapped.x, mapped.y, mapped.width, mapped.height),
  })
}
