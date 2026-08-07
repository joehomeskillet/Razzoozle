/**
 * Jungle sprite asset definitions and hydration (pyr-p5-pysprite-1).
 *
 * Provides frame metadata for vendor Jungle sprite sheets (palm trees, bushes,
 * monstera leaves, lianas) and sprite-placement logic that composes these
 * vendor assets into the pyramid's jungle layers with deterministic seeded RNG
 * for reproducible depth layering.
 *
 * Sprite placement respects the existing composition contract: image center
 * (pyramid footprint) stays clear, vegetation concentrates at left/right edges
 * with density thinning toward the middle. Depth effect (far layers smaller/
 * lighter; near layers larger/richer) is applied via scale & tint.
 */

import { Container, Rectangle, Sprite, Texture } from "pixi.js"
import { createSeededRandom } from "../../_core/random"

/**
 * Bounding box (x, y, width, height) for a single sprite frame within a
 * sprite sheet, 0-indexed pixel coordinates. Used to extract the frame
 * from the sheet using `new Texture({ frame: Rectangle })`.
 */
export interface SpriteFrame {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Native PNG dimensions from frame-map.md. Loader may downscale sheets via
 * PYRAMID_RASTER_BUDGET (jungle_ maxSide 900); frame coords are always in
 * these native pixels and must be scaled to the live texture size in
 * `clipSpriteFrame` — otherwise UVs sample past the texture → ghost rects.
 */
export const SHEET_NATIVE_SIZE = {
  palm: { width: 2375, height: 952 },
  bush: { width: 2276, height: 1215 },
  treeGrass: { width: 2176, height: 1152 },
  monstera: { width: 2431, height: 406 },
  liana: { width: 1024, height: 547 },
} as const

/** Frame definitions for palm-trees-01.png (2375×952): 3 palms, ascending size. */
export const PALM_FRAMES = {
  small: { x: 0, y: 0, width: 792, height: 952 },
  medium: { x: 792, y: 0, width: 792, height: 952 },
  large: { x: 1584, y: 0, width: 791, height: 952 },
} as const

/** Frame definitions for bushes-01.png (2276×1215): 5×3 grid, 15 bushes. */
export const BUSH_FRAMES = {
  r0c0: { x: 0, y: 0, width: 455, height: 405 },
  r0c1: { x: 455, y: 0, width: 455, height: 405 },
  r0c2: { x: 910, y: 0, width: 455, height: 405 },
  r0c3: { x: 1365, y: 0, width: 455, height: 405 },
  r0c4: { x: 1821, y: 0, width: 455, height: 405 },
  r1c0: { x: 0, y: 405, width: 455, height: 405 },
  r1c1: { x: 455, y: 405, width: 455, height: 405 },
  r1c2: { x: 910, y: 405, width: 455, height: 405 },
  r1c3: { x: 1365, y: 405, width: 455, height: 405 },
  r1c4: { x: 1821, y: 405, width: 455, height: 405 },
  r2c0: { x: 0, y: 810, width: 455, height: 405 },
  r2c1: { x: 455, y: 810, width: 455, height: 405 },
  r2c2: { x: 910, y: 810, width: 455, height: 405 },
  r2c3: { x: 1365, y: 810, width: 455, height: 405 },
  r2c4: { x: 1821, y: 810, width: 455, height: 405 },
} as const

/** Frame definitions for trees-grass-01.png (2176×1152): 3×2 grid. */
export const TREE_GRASS_FRAMES = {
  r0c0: { x: 0, y: 0, width: 725, height: 576 }, // Tree crown light
  r0c1: { x: 725, y: 0, width: 725, height: 576 }, // Tree crown dark
  r0c2: { x: 1450, y: 0, width: 725, height: 576 }, // Cloud bush
  r1c0: { x: 0, y: 576, width: 725, height: 576 }, // Grass tall
  r1c1: { x: 725, y: 576, width: 725, height: 576 }, // Grass wide
  r1c2: { x: 1450, y: 576, width: 725, height: 576 }, // Bush small
} as const

/** Frame definitions for monstera-leaves-01.png (2431×406): 5 leaves. */
export const MONSTERA_FRAMES = {
  leaf1: { x: 0, y: 0, width: 486, height: 406 }, // Light green
  leaf2: { x: 486, y: 0, width: 486, height: 406 }, // Grass green
  leaf3: { x: 972, y: 0, width: 486, height: 406 }, // Forest green
  leaf4: { x: 1458, y: 0, width: 486, height: 406 }, // Dark evergreen
  leaf5: { x: 1944, y: 0, width: 487, height: 406 }, // Turquoise green
} as const

/** Frame definitions for liana-curtain-01.png (1024×547): single full-width motif. */
export const LIANA_FRAMES = {
  main: { x: 0, y: 0, width: 1024, height: 547 },
} as const

/**
 * Map a native-sheet frame (frame-map.md pixels) onto a possibly downscaled
 * live texture, then clamp so the Rectangle stays inside the source.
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
 * Extract a single frame from a sprite sheet, returning a new Texture
 * that aliases the clipped region. Uses Pixi Rectangle framing (no PNG re-crop).
 *
 * `nativeSheetSize` is the PNG size from frame-map.md. When omitted, the
 * frame is applied in texture pixels as-is (legacy / test helpers). Production
 * jungle hydration always passes the matching `SHEET_NATIVE_SIZE` entry so
 * raster-budget downscales stay UV-correct.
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

/**
 * Lighten a Pixi 0xRRGGBB color by blending toward white.
 * Mirrors the local helpers in buildJungleLayers.ts (no shared util yet).
 */
function lightenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor)
  const green = Math.round(((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor)
  const blue = Math.round((color & 0xff) + (255 - (color & 0xff)) * factor)
  return (red << 16) | (green << 8) | blue
}

/**
 * Darken a Pixi 0xRRGGBB color by scaling channels toward black.
 */
function darkenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) * factor)
  const green = Math.round(((color >> 8) & 0xff) * factor)
  const blue = Math.round((color & 0xff) * factor)
  return (red << 16) | (green << 8) | blue
}

/**
 * Compose a sprite sheet with horizontal/vertical margins and edge distribution.
 * Deterministically positions sprites (using seeded RNG for jitter), concentrates
 * at left/right margins, thins toward center to keep the pyramid visible.
 */
export function placeEdgeSpriteRow(
  container: Container,
  spriteTexture: Texture,
  count: number,
  yFrac: number,
  depthScale: number, // 1.0 = full size (near), 0.4 = small (far)
  depthTint: number, // 0xRRGGBB for tinting
  depthAlpha: number, // 0.0–1.0
  seed: number,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const rng = createSeededRandom(seed)
  const y = canvasHeight * yFrac
  const edgeMargin = canvasWidth * 0.08 // 8% from edge

  for (let i = 0; i < count; i += 1) {
    // Randomly choose left (0) or right (1) side
    const side = i % 2
    const baseX =
      side === 0
        ? edgeMargin + rng.range(0, edgeMargin * 0.8)
        : canvasWidth - edgeMargin - rng.range(0, edgeMargin * 0.8)

    const sprite = new Sprite(spriteTexture)
    sprite.anchor.set(0.5, 0.5)
    sprite.scale.set(depthScale)
    sprite.tint = depthTint
    sprite.alpha = depthAlpha
    sprite.position.set(baseX + rng.range(-20, 20), y + rng.range(-30, 30))
    container.addChild(sprite)
  }
}

/**
 * Mount individual sprites layered with deterministic depth effect
 * onto a jungle layer. Works in tandem with the procedural silhouette
 * layer already in the Container — Sprite overlays are addChild'd,
 * never replacing the original Graphics.
 */
export function hydrateJungleFarSpriteLayer(
  layer: Container,
  palmTexture?: Texture,
  treeTexture?: Texture,
): void {
  if ((!palmTexture || palmTexture.width <= 0) && (!treeTexture || treeTexture.width <= 0)) {
    return // Fallback: procedural layer stays untouched
  }

  const w = 1920 // PYRAMID_LOGICAL_WIDTH
  const h = 1080 // PYRAMID_LOGICAL_HEIGHT

  // Far layer: small, light, muted (distance effect)
  const farTint = lightenColor(0x2e6f4e, 0.18) // jungleFar lightened
  const farAlpha = 0.6

  if (palmTexture && palmTexture.width > 0) {
    const palmSmall = clipSpriteFrame(
      palmTexture,
      PALM_FRAMES.small,
      SHEET_NATIVE_SIZE.palm,
    )
    placeEdgeSpriteRow(
      layer,
      palmSmall,
      3,
      0.45, // Higher (background)
      0.35,
      farTint,
      farAlpha,
      0x4a52,
      w,
      h,
    )
  }

  if (treeTexture && treeTexture.width > 0) {
    const treeLight = clipSpriteFrame(
      treeTexture,
      TREE_GRASS_FRAMES.r0c0,
      SHEET_NATIVE_SIZE.treeGrass,
    )
    placeEdgeSpriteRow(
      layer,
      treeLight,
      2,
      0.5,
      0.4,
      farTint,
      farAlpha,
      0x4a53,
      w,
      h,
    )
  }
}

export function hydrateJungleMidSpriteLayer(
  layer: Container,
  palmTexture?: Texture,
  treeTexture?: Texture,
  bushTexture?: Texture,
): void {
  if (
    (!palmTexture || palmTexture.width <= 0) &&
    (!treeTexture || treeTexture.width <= 0) &&
    (!bushTexture || bushTexture.width <= 0)
  ) {
    return // Fallback: procedural layer stays untouched
  }

  const w = 1920
  const h = 1080

  // Mid layer: medium scale, richer tone
  const midTint = 0x3f8a5a // jungleMid base
  const midAlpha = 0.75

  if (palmTexture && palmTexture.width > 0) {
    const palmMedium = clipSpriteFrame(
      palmTexture,
      PALM_FRAMES.medium,
      SHEET_NATIVE_SIZE.palm,
    )
    placeEdgeSpriteRow(layer, palmMedium, 2, 0.55, 0.55, midTint, midAlpha, 0x6d1f, w, h)
  }

  if (treeTexture && treeTexture.width > 0) {
    const treeDark = clipSpriteFrame(
      treeTexture,
      TREE_GRASS_FRAMES.r0c1,
      SHEET_NATIVE_SIZE.treeGrass,
    )
    placeEdgeSpriteRow(
      layer,
      treeDark,
      2,
      0.6,
      0.58,
      darkenColor(midTint, 0.92),
      midAlpha,
      0x6d20,
      w,
      h,
    )
  }

  if (bushTexture && bushTexture.width > 0) {
    const bush = clipSpriteFrame(
      bushTexture,
      BUSH_FRAMES.r0c2,
      SHEET_NATIVE_SIZE.bush,
    )
    placeEdgeSpriteRow(layer, bush, 2, 0.68, 0.5, midTint, 0.6, 0x6d21, w, h)
  }
}

export function hydrateJungleForegroundSpriteLayer(
  layer: Container,
  bushTexture?: Texture,
  monsteraTexture?: Texture,
  lianaTexture?: Texture,
): void {
  if (
    (!bushTexture || bushTexture.width <= 0) &&
    (!monsteraTexture || monsteraTexture.width <= 0) &&
    (!lianaTexture || lianaTexture.width <= 0)
  ) {
    return // Fallback: procedural layer stays untouched
  }

  const w = 1920
  const h = 1080
  const rng = createSeededRandom(0x78ab)

  // Foreground: largest, darkest, most saturated
  const foreTint = 0x256242 // jungleNear
  const foreAlpha = 0.88

  if (bushTexture && bushTexture.width > 0) {
    // Bottom foreground bushes (several variants)
    const bushVariants = [BUSH_FRAMES.r0c0, BUSH_FRAMES.r1c2, BUSH_FRAMES.r2c0] as const
    for (let i = 0; i < 4; i += 1) {
      const bushFrame = bushVariants[i % bushVariants.length]!
      const bushTex = clipSpriteFrame(
        bushTexture,
        bushFrame,
        SHEET_NATIVE_SIZE.bush,
      )
      placeEdgeSpriteRow(
        layer,
        bushTex,
        2,
        0.82 + rng.range(-0.02, 0.02),
        0.7,
        foreTint,
        foreAlpha,
        0x78ac + i,
        w,
        h,
      )
    }
  }

  if (monsteraTexture && monsteraTexture.width > 0) {
    // Monstera leaves as canopy overlay (large foreground)
    const leafVariants = [
      MONSTERA_FRAMES.leaf1,
      MONSTERA_FRAMES.leaf3,
      MONSTERA_FRAMES.leaf5,
    ] as const
    for (let i = 0; i < 3; i += 1) {
      const leafFrame = leafVariants[i % leafVariants.length]!
      const leafTex = clipSpriteFrame(
        monsteraTexture,
        leafFrame,
        SHEET_NATIVE_SIZE.monstera,
      )
      placeEdgeSpriteRow(
        layer,
        leafTex,
        1,
        0.35 + rng.range(0, 0.15),
        0.65,
        foreTint,
        0.72,
        0x78ad + i,
        w,
        h,
      )
    }
  }

  if (lianaTexture && lianaTexture.width > 0) {
    // Liana framing at left/right edges only — never across pyramid apex.
    // frame-map: "Rahmen-Deko oben/seitlich"; centered curtain was pyfix-4 bug 1.
    const lianaTex = clipSpriteFrame(
      lianaTexture,
      LIANA_FRAMES.main,
      SHEET_NATIVE_SIZE.liana,
    )
    const edgeInset = w * 0.02
    const lianaScale = 0.32
    const lianaAlpha = 0.5
    const lianaY = h * 0.0

    const left = new Sprite(lianaTex)
    left.anchor.set(0, 0)
    left.scale.set(lianaScale)
    left.alpha = lianaAlpha
    left.position.set(edgeInset, lianaY)
    layer.addChild(left)

    const right = new Sprite(lianaTex)
    right.anchor.set(1, 0)
    right.scale.set(lianaScale)
    right.alpha = lianaAlpha
    right.position.set(w - edgeInset, lianaY)
    layer.addChild(right)
  }
}
