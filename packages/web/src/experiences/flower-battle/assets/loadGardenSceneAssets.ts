/**
 * Production garden-scene asset loader (WP-19 finisher).
 *
 * Happy path:
 *   1. Fetch each Vite-hashed SVG as text
 *   2. Bake palette / ink colours into the SVG (currentColor + CSS vars do
 *      not resolve when Pixi rasterises standalone SVGs)
 *   3. Load the baked data-URI via PixiJS v8 Assets API
 *   4. Map textures into LayerAssets + plant head map + diagnostics
 *
 * Never throws for partial failures: diagnostics list missing/failed aliases
 * and the host may still build a procedural scene. The happy path expects
 * zero missing required aliases.
 */

import { Texture, TextureSource } from "pixi.js"
import { lightenColor } from "../rendering/gardenPalette"

import type { LayerAssets } from "../rendering/gardenLayers"
import type { GardenPalette } from "../rendering/gardenPalette"
import {
  GARDEN_SCENE_ASSET_URLS,
  GARDEN_SCENE_REQUIRED_ALIASES,
  type GardenSceneAssetAlias,
} from "./garden-scene-asset-urls"

export interface GardenAssetDiagnostics {
  requiredAliases: readonly string[]
  loadedAliases: string[]
  missingAliases: string[]
  failedUrls: string[]
  fallbackAliases: string[]
  usedSpriteAliases: string[]
}

export interface PlantHeadTextures {
  round: Texture
  bell: Texture
  sun: Texture
  tulip: Texture
  faceHappy?: Texture
}

/** Shared body parts for asset-built team flowers (stem / leaf / pot). */
export interface PlantBodyTextures {
  stem?: Texture
  leaf?: Texture
  pot?: Texture
}

/* ------------------------------------------------------------------ */
/* Fluent-derived production plant stages (full source colors preserved) */
/* ------------------------------------------------------------------ */

/** Stable team plant species keys (slot -> species mapping is fixed). */
export type TeamPlantKey = "violet" | "blue" | "orange" | "green"

/** Visual macro growth states supported by the production plant assets. */
export type PlantMacroStage =
  "seedling" | "sprout" | "bud" | "halfBloom" | "fullBloom"

/** All 5 macro stages for a single species. */
export interface PlantStageTextures {
  seedling: Texture
  sprout: Texture
  bud: Texture
  halfBloom: Texture
  fullBloom: Texture
}

/** Complete stage textures for every species whose bundle loaded intact. */
export type PlantVariantTextures = Partial<
  Record<TeamPlantKey, PlantStageTextures>
>

/**
 * Runtime alias lookup for textures created by this loader. Weak keys keep the
 * diagnostics registry from extending texture lifetime beyond scene teardown.
 */
const GARDEN_TEXTURE_ALIASES = new WeakMap<Texture, GardenSceneAssetAlias>()

/** Atmosphere aliases whose resolved URL is printed once in DEV for diagnostics. */
const ATMOSPHERE_DIAG_ALIASES = [
  "env_bird_distant_wings_up",
  "env_bird_distant_wings_down",
  "env_wind_leaf_01",
  "env_wind_leaf_02",
  "env_mote_soft",
  "env_pollen_soft",
  "env_sparkle_soft",
  "env_ring_soft",
] as const satisfies readonly GardenSceneAssetAlias[]

export function registerGardenTextureAlias(
  alias: GardenSceneAssetAlias,
  texture: Texture,
): void {
  GARDEN_TEXTURE_ALIASES.set(texture, alias)
}

export function gardenAssetAliasForTexture(
  texture: Texture,
): GardenSceneAssetAlias | undefined {
  return GARDEN_TEXTURE_ALIASES.get(texture)
}

/**
 * Deterministic team-slot → species mapping.
 * Slot 0 = violet hibiscus, 1 = blue tulip, 2 = orange sunflower, 3 = green blossom.
 */
export const TEAM_PLANT_KEYS: readonly TeamPlantKey[] = [
  "violet",
  "blue",
  "orange",
  "green",
]

/** Map a 0–10 growth stage to its visual macro state. */
export function plantMacroStageForGrowth(growthStage: number): PlantMacroStage {
  const s = Math.max(0, Math.min(10, Math.floor(growthStage)))
  if (s <= 1) return "seedling"
  if (s <= 4) return "sprout"
  if (s <= 6) return "bud"
  if (s <= 8) return "halfBloom"
  return "fullBloom"
}

export interface GardenSceneLoadedAssets {
  layers: LayerAssets
  plantHeads: Partial<PlantHeadTextures>
  plantBody: PlantBodyTextures
  /**
   * Full-color Fluent production plant stage textures per species.
   * `null` when no species has a complete bundle. Missing species are omitted
   * so only their slots use the procedural fallback.
   */
  plantVariants: PlantVariantTextures | null
  /**
   * Atmosphere (Task 3) — bird wings / gust leaves / motes, decoded from the
   * dedicated `env_*` atmosphere aliases. Null fields are tolerated by every
   * atmosphere controller (each pool falls back to an empty pool on null).
   */
  atmosphere: GardenAtmosphereTextures
  texturesByAlias: Record<string, Texture>
  diagnostics: GardenAssetDiagnostics
  /** True when every required alias loaded a usable Texture. */
  complete: boolean
  /**
   * Idempotently releases only resources created by this loader invocation.
   * Optional for compatibility with injected test/static asset maps.
   */
  release?: () => void
}

/**
 * Decoded atmosphere textures (Task 3). The shape mirrors the input the
 * atmosphere controllers (`GardenBirdController` / `GardenParticleController`)
 * accept directly: bird pair, gust leaves, motes.
 *
 * - `birdUp` / `birdDown`     — wings-up / wings-down bird frames; controllers
 *                                short-circuit to an empty pool when either is null.
 * - `windLeaves`              — gust-leaf sprites; non-empty enables leaf bursts.
 * - `mote`                    — soft mote sprite for the ambient pool; null = no motes.
 *
 * The brief labels `pollen` / `sparkle` / `ring` separately; today no
 * controller consumes them so they remain observation-only diagnostics.
 */
export interface GardenAtmosphereTextures {
  birdUp: Texture | null
  birdDown: Texture | null
  windLeaves: Texture[]
  mote: Texture | null
  pollen: Texture | null
  sparkle: Texture | null
  ring: Texture | null
}

/**
 * Pull the eight atmosphere textures out of the flat alias → texture map.
 * Pure helper (no side effects, no I/O) — exposed for tests so they can
 * assert the loader's expected output shape without standing up an Image
 * stub or a Pixi TextureSource.
 *
 * Missing entries resolve to `null` (or empty arrays) so callers can still
 * drive the controllers with partial bundles; the controllers themselves
 * downgrade to empty pools on null.
 */
export function buildAtmosphereTextures(
  texturesByAlias: Readonly<Record<string, Texture>>,
): GardenAtmosphereTextures {
  const windLeaves: Texture[] = []
  const w1 = texturesByAlias.env_wind_leaf_01
  const w2 = texturesByAlias.env_wind_leaf_02
  if (w1) windLeaves.push(w1)
  if (w2) windLeaves.push(w2)
  return {
    birdUp: texturesByAlias.env_bird_distant_wings_up ?? null,
    birdDown: texturesByAlias.env_bird_distant_wings_down ?? null,
    windLeaves,
    mote: texturesByAlias.env_mote_soft ?? null,
    pollen: texturesByAlias.env_pollen_soft ?? null,
    sparkle: texturesByAlias.env_sparkle_soft ?? null,
    ring: texturesByAlias.env_ring_soft ?? null,
  }
}

/** Convert 0xRRGGBB to #rrggbb for SVG attribute injection. */
export function hexToCssColor(value: number): string {
  const n = Math.max(0, Math.min(0xffffff, value >>> 0))
  return `#${n.toString(16).padStart(6, "0")}`
}

/**
 * Bake monochrome / token-driven SVGs so Pixi rasterisation sees concrete
 * colours. `fill` becomes currentColor; `ink` covers face/line strokes.
 */
export function bakeSvgForPixi(
  raw: string,
  colors: { fill: string; ink: string; accent?: string },
): string {
  const accent = colors.accent ?? colors.fill
  // HTML comments can contain non-ASCII (em dash) that breaks some SVG parsers.
  let out = raw.replace(/<!--[\s\S]*?-->/g, "")
  // Positive viewBox + translate so HTMLImageElement / Pixi rasterise flower
  // heads that were authored with origin-centred (negative) viewBoxes.
  out = normalizeSvgViewBox(out)
  // CSS custom properties first (longer patterns before short currentColor).
  out = out.replace(/var\(--flower-battle-sky(?:,[^)]*)?\)/gi, colors.fill)
  out = out.replace(/var\(--flower-battle-sun(?:,[^)]*)?\)/gi, accent)
  out = out.replace(/var\(--flower-battle-cloud(?:,[^)]*)?\)/gi, colors.fill)
  out = out.replace(
    /var\(--flower-battle-hill-back(?:,[^)]*)?\)/gi,
    colors.fill,
  )
  out = out.replace(/var\(--flower-battle-hill-mid(?:,[^)]*)?\)/gi, colors.fill)
  out = out.replace(/var\(--flower-battle-bush(?:,[^)]*)?\)/gi, colors.fill)
  out = out.replace(/var\(--flower-battle-fence(?:,[^)]*)?\)/gi, colors.fill)
  out = out.replace(/var\(--flower-battle-grass(?:,[^)]*)?\)/gi, colors.fill)
  out = out.replace(
    /var\(--flower-battle-soil(?:,[^)]*)?\)/gi,
    colors.accent ?? colors.fill,
  )
  out = out.replace(
    /var\(--flower-battle-foreground(?:,[^)]*)?\)/gi,
    colors.fill,
  )
  out = out.replace(/var\(--flower-battle-primary(?:,[^)]*)?\)/gi, accent)
  out = out.replace(/var\(--flower-battle-ink(?:,[^)]*)?\)/gi, colors.ink)
  out = out.replace(/var\(--flower-battle-cream(?:,[^)]*)?\)/gi, colors.fill)
  out = out.replace(/var\(--sky-color-[^,)]+(?:,[^)]*)?\)/gi, colors.fill)
  out = out.replace(/var\(--status-pending-bg(?:,[^)]*)?\)/gi, accent)
  out = out.replace(/var\(--status-online-text(?:,[^)]*)?\)/gi, colors.ink)
  out = out.replace(/var\(--line(?:,[^)]*)?\)/gi, colors.ink)
  out = out.replace(/currentColor/g, colors.fill)
  return out
}

function toDataUri(svgText: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`
}

export interface SvgViewBox {
  minX: number
  minY: number
  width: number
  height: number
}

/** Parse the root SVG viewBox; returns null if missing/invalid. */
export function parseSvgViewBox(svg: string): SvgViewBox | null {
  const re =
    /viewBox\s*=\s*["']\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*["']/i
  const match = re.exec(svg)
  if (!match) return null
  const minX = Number(match[1])
  const minY = Number(match[2])
  const width = Number(match[3])
  const height = Number(match[4])
  if (
    ![minX, minY, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  ) {
    return null
  }
  return { minX, minY, width, height }
}

/**
 * Rewrite `viewBox="minX minY w h"` with negative minX/minY into a positive
 * box and wrap children in a compensating translate. Negative-origin SVGs
 * often decode as blank/black bitmaps in Chromium Image + Pixi paths.
 */
export function normalizeSvgViewBox(svg: string): string {
  const vb = parseSvgViewBox(svg)
  if (!vb) return svg
  if (vb.minX >= 0 && vb.minY >= 0) return svg

  let out = svg.replace(
    /viewBox\s*=\s*["'][^"']*["']/i,
    `viewBox="0 0 ${vb.width} ${vb.height}"`,
  )
  out = out.replace(
    /(<svg\b[^>]*>)/i,
    `$1<g transform="translate(${-vb.minX} ${-vb.minY})">`,
  )
  out = out.replace(/<\/svg>\s*$/i, "</g></svg>")
  return out
}

/**
 * Force explicit width/height on the root <svg>. Without them, Chromium
 * often decodes SVGs as the 300×150 default → massive upscale + pixelation.
 */
export function ensureSvgIntrinsicSize(
  svg: string,
  width: number,
  height: number,
): string {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  return svg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const next = attrs
      .replace(/\swidth\s*=\s*["'][^"']*["']/gi, "")
      .replace(/\sheight\s*=\s*["'][^"']*["']/gi, "")
    return `<svg${next} width="${w}" height="${h}">`
  })
}

/**
 * Choose canvas pixel size for an alias from its viewBox.
 * Full-width layers stay at design resolution; small props are 2× supersampled.
 */
export function targetRasterSize(
  alias: GardenSceneAssetAlias,
  vb: SvgViewBox,
): { width: number; height: number } {
  // Stems + pots: high-DPI rasters at minimum 256×512 (WP-7). Slight aspect
  // stretch is acceptable — the source SVG is vector and the rasterization
  // runs at full canvas pixel resolution. Checked before the Fluent-plant
  // branch below: plant_pot_01 is also Fluent-derived (full-color bake +
  // contain-fit rasterization) but must keep this dedicated 256×512 floor,
  // not the Fluent branch's 1024 max-side.
  if (alias === "plant_stem_01" || alias === "plant_pot_01") {
    return { width: 256, height: 512 }
  }

  // Fluent-derived production plants: max-side 1024 while preserving aspect.
  if (isFluentPlantAlias(alias)) {
    const scale = 1024 / Math.max(vb.width, vb.height)
    return {
      width: Math.round(vb.width * scale),
      height: Math.round(vb.height * scale),
    }
  }

  const isHead = alias.startsWith("plant_head_") || alias.startsWith("face_")
  if (isHead) {
    return { width: 512, height: 512 }
  }
  if (alias === "plant_leaf_01") {
    const minShortSide = 256
    const maxLongSide = 512
    const targetWidth = Math.min(maxLongSide, Math.max(minShortSide, vb.width))
    const targetHeight = Math.round((vb.height / vb.width) * targetWidth)
    if (targetHeight > maxLongSide) {
      return { width: minShortSide, height: minShortSide }
    }
    return {
      width: targetWidth,
      height: Math.max(targetHeight, 1),
    }
  }

  // Mid-ground trees (vector, WP-SHARP): known max display height ~280
  // logical px at up to 3x DPR budget, capped at 2048 to bound canvas memory
  // (shared cap with every other WP-SHARP branch below, see WP-SHARP-2).
  // Preserve viewBox aspect ratio (scale-to-fit-longest-side).
  if (alias.startsWith("bg_tree_")) {
    const maxSide = Math.min(280 * 3, 2048)
    const scale = maxSide / Math.max(vb.width, vb.height)
    return {
      width: Math.round(vb.width * scale),
      height: Math.round(vb.height * scale),
    }
  }

  // Vendor grass tufts (vector, WP-DECOR-1 fix-round): same display formula
  // as the Kenney tufts below (h = 52 * sc, max ~73 logical px), but a
  // doubled 6x DPR budget — owner feedback (2026-08-05) flagged these as
  // "pixelig" at the standard 3x tuft budget, so give them extra headroom.
  // Checked BEFORE the generic env_grass_detail_ prefix match below.
  if (
    alias === "env_grass_detail_04" ||
    alias === "env_grass_detail_05" ||
    alias === "env_grass_detail_06"
  ) {
    const maxSide = Math.min(73 * 6, 2048)
    const scale = maxSide / Math.max(vb.width, vb.height)
    return {
      width: Math.round(vb.width * scale),
      height: Math.round(vb.height * scale),
    }
  }

  // Grass tufts (vector, WP-SHARP): gardenLayers.ts draws h = 52 * sc with sc
  // up to 1.4, so known max display height ~73 logical px at up to 3x DPR
  // budget, capped at 2048. Preserve viewBox aspect ratio (scale-to-fit-longest-side).
  if (alias.startsWith("env_grass_detail_")) {
    const maxSide = Math.min(73 * 3, 2048)
    const scale = maxSide / Math.max(vb.width, vb.height)
    return {
      width: Math.round(vb.width * scale),
      height: Math.round(vb.height * scale),
    }
  }

  // Vendor mushroom decor (vector, WP-DECOR-1): gardenLayers.ts draws a fixed
  // ~40-60 logical px display height, so known max display height ~60 at up
  // to 3x DPR budget, capped at 2048. Preserve viewBox aspect ratio.
  if (alias.startsWith("env_mushroom_")) {
    const maxSide = Math.min(60 * 3, 2048)
    const scale = maxSide / Math.max(vb.width, vb.height)
    return {
      width: Math.round(vb.width * scale),
      height: Math.round(vb.height * scale),
    }
  }

  // Sun disc (vector, WP-SHARP-2): gardenLayers.ts draws it at a fixed
  // target = 160 logical px, so known max display size ~160 at up to 3x DPR
  // budget, capped at 2048. Preserve viewBox aspect ratio.
  if (alias === "bg_sun_glow") {
    const maxSide = Math.min(160 * 3, 2048)
    const scale = maxSide / Math.max(vb.width, vb.height)
    return {
      width: Math.round(vb.width * scale),
      height: Math.round(vb.height * scale),
    }
  }

  // Clouds (vector, WP-SHARP-2): gardenLayers.ts draws baseW = 300 * scale
  // with scale up to ~1.35, so known max display width ~405 logical px.
  // Capped at 768, not the full 3x DPR budget: clouds are soft, partially
  // transparent background shapes (alpha 0.68-0.95) that don't need
  // foreground-asset sharpness. Preserve viewBox aspect ratio.
  if (alias.startsWith("bg_cloud_")) {
    const maxSide = 768
    const scale = maxSide / Math.max(vb.width, vb.height)
    return {
      width: Math.round(vb.width * scale),
      height: Math.round(vb.height * scale),
    }
  }

  // Wide stage strips (sky/hills/fence/lawn/trees): keep design pixels.
  if (vb.width >= 960) {
    const maxSide = 2048
    if (vb.width <= maxSide && vb.height <= maxSide) {
      return { width: Math.round(vb.width), height: Math.round(vb.height) }
    }
    const s = maxSide / Math.max(vb.width, vb.height)
    return {
      width: Math.round(vb.width * s),
      height: Math.round(vb.height * s),
    }
  }

  // Tufts, soil mounds, leaves: 2× supersample for crisp scale-up.
  const scale = 2
  return {
    width: Math.round(vb.width * scale),
    height: Math.round(vb.height * scale),
  }
}

function isTexture(value: unknown): value is Texture {
  return (
    value != null &&
    typeof value === "object" &&
    "width" in value &&
    "height" in value &&
    Number((value as Texture).width) > 0 &&
    Number((value as Texture).height) > 0
  )
}

async function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.decoding = "async"
  img.crossOrigin = "anonymous"
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error("Image decode failed"))
    img.src = src
  })
  return img
}

/**
 * Build a correctly auto-detected Pixi source without entering global Cache.
 * `Texture.from(resource, true)` still installs a destroy listener that may
 * evict a newer cache replacement for the same resource.
 */
function createUncachedTexture(
  resource: HTMLCanvasElement | HTMLImageElement,
): Texture {
  return new Texture({ source: TextureSource.from(resource) })
}

function createGardenAssetRelease(
  ownedTextures: ReadonlySet<Texture>,
): () => void {
  const textures = [...ownedTextures]
  const sources = [...new Set(textures.map((texture) => texture.source))]
  let releasing = false
  let released = false

  return () => {
    if (released || releasing) return
    releasing = true
    try {
      for (const texture of textures) {
        try {
          if (!texture.destroyed) texture.destroy(false)
        } catch {
          // Best-effort: every remaining texture/source must still be tried.
        }
      }
      for (const source of sources) {
        try {
          if (!source.destroyed) source.destroy()
        } catch {
          // Best-effort: one failing source must not retain the rest.
        }
      }
    } finally {
      released = true
      releasing = false
    }
  }
}

/**
 * True for PNG/JPEG sources — including Vite-inlined `data:image/png;base64,…`
 * URLs. The old `\.png($|?)` check missed data-URIs, so production builds
 * (which inline small Kenney props) treated rasters as SVG text, bake failed,
 * and sun/clouds/trees were reported missing while SVGs still loaded.
 */
export function isRasterUrl(url: string): boolean {
  if (/^data:image\/(png|jpe?g)\b/i.test(url)) return true
  return /\.png(\?|#|$)/i.test(url) || /\.jpe?g(\?|#|$)/i.test(url)
}

/**
 * Expected max on-screen size (logical px, longest side) for raster aliases
 * whose display footprint is known and verified against the sprite code that
 * places them. Only aliases listed here get a target-size-aware upscale
 * decision (see `rasterUpscaleFactor`); every other raster alias keeps the
 * original flat "source below 512px -> 2x" rule so untouched props never
 * regress.
 */
const RASTER_MAX_DISPLAY_SIZE: Partial<Record<GardenSceneAssetAlias, number>> = {
  // Distant flock birds render at BIRD_SCALE_RANGE [0.14, 0.21] of the
  // 259x146 source (~36-54 logical px, garden-atmosphere.constants.ts) --
  // well under the source resolution even at 2x DPR, so upscaling only
  // wastes canvas memory without any visible sharpness gain.
  env_bird_distant_wings_up: 54,
  env_bird_distant_wings_down: 54,
}

/** Typical device pixel ratio budgeted for target-size-aware upscaling. */
const TYPICAL_DPR = 2

/**
 * Decide the canvas upscale factor for a raster source.
 * - Alias has a known `RASTER_MAX_DISPLAY_SIZE` entry: upscale only if the
 *   display size at `TYPICAL_DPR` would exceed the source's longest side.
 * - No entry (fallback, keeps prior behavior for all untouched props):
 *   upscale tiny sources 2x so mid-ground props (Kenney trees ~128px) stay
 *   soft rather than blocky; large sample plates (1024) are left as-is.
 */
export function rasterUpscaleFactor(
  alias: GardenSceneAssetAlias,
  maxSide: number,
): 1 | 2 {
  const expectedDisplaySize = RASTER_MAX_DISPLAY_SIZE[alias]
  if (expectedDisplaySize != null) {
    return expectedDisplaySize * TYPICAL_DPR > maxSide ? 2 : 1
  }
  return maxSide < 512 ? 2 : 1
}

/**
 * Load a PNG/JPEG URL into a Pixi Texture. Upscales small sources 2x so
 * mid-ground props (Kenney trees ~128px) stay soft rather than blocky, unless
 * the alias has a known small display footprint (see `rasterUpscaleFactor`).
 */
export async function loadRasterTexture(
  url: string,
  alias: GardenSceneAssetAlias,
): Promise<Texture> {
  const img = await loadHtmlImage(url)
  const iw = Math.max(1, img.naturalWidth || 64)
  const ih = Math.max(1, img.naturalHeight || 64)
  const maxSide = Math.max(iw, ih)
  const upscale = rasterUpscaleFactor(alias, maxSide)
  const canvas = document.createElement("canvas")
  canvas.width = iw * upscale
  canvas.height = ih * upscale
  const ctx = canvas.getContext("2d")
  if (!ctx) return createUncachedTexture(img)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const texture = createUncachedTexture(canvas)
  try {
    texture.source.scaleMode = "linear"
  } catch {
    // ignore
  }
  return texture
}

/**
 * High-quality SVG → Canvas2D → Pixi Texture path used for every garden
 * asset. Always preserves aspect ratio and uses viewBox-sized pixels so
 * stage strips are sharp at 1920 logical width (no 300×150 default).
 */
export async function rasterizeSvgToTexture(
  bakedSvg: string,
  alias: GardenSceneAssetAlias,
): Promise<Texture> {
  const vb =
    parseSvgViewBox(bakedSvg) ??
    ({ minX: 0, minY: 0, width: 256, height: 256 } satisfies SvgViewBox)
  const target = targetRasterSize(alias, vb)
  // Tell the browser the intrinsic pixel size before decode.
  const sized = ensureSvgIntrinsicSize(bakedSvg, target.width, target.height)
  const dataUri = toDataUri(sized)
  const img = await loadHtmlImage(dataUri)

  const canvas = document.createElement("canvas")
  canvas.width = target.width
  canvas.height = target.height
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    const fallback = createUncachedTexture(img)
    return fallback
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  ctx.clearRect(0, 0, target.width, target.height)

  // Heads: contain-fit into square. Fluent plants use aspect-preserving targets.
  // Everything else: stretch to target (target already matches aspect of viewBox).
  if (
    alias.startsWith("plant_head_") ||
    alias.startsWith("face_") ||
    isFluentPlantAlias(alias)
  ) {
    const iw = img.naturalWidth || target.width
    const ih = img.naturalHeight || target.height
    const s = Math.min(target.width / iw, target.height / ih)
    const dw = iw * s
    const dh = ih * s
    ctx.drawImage(
      img,
      (target.width - dw) / 2,
      (target.height - dh) / 2,
      dw,
      dh,
    )
  } else {
    ctx.drawImage(img, 0, 0, target.width, target.height)
  }

  const texture = createUncachedTexture(canvas)
  // Prefer smooth filtering when the sprite is scaled on screen.
  try {
    texture.source.scaleMode = "linear"
  } catch {
    // Older pixi texture sources may not expose scaleMode — ignore.
  }
  return texture
}

function isFluentPlantAlias(alias: GardenSceneAssetAlias): boolean {
  return (
    alias === "plant_pot_01" ||
    alias === "plant_shared_seedling" ||
    alias === "plant_shared_sprout" ||
    alias.startsWith("plant_violet_") ||
    alias.startsWith("plant_blue_") ||
    alias.startsWith("plant_orange_") ||
    alias.startsWith("plant_green_")
  )
}

/**
 * Build the typed per-species stage map from the flat alias texture map.
 * Shared seedling/sprout are mandatory for every species. Once present, each
 * complete species is retained independently; an incomplete species is simply
 * omitted so only that slot falls back to DummyPlantView.
 */
export function buildPlantVariants(
  texturesByAlias: Record<string, Texture>,
): PlantVariantTextures | null {
  const seedling = texturesByAlias.plant_shared_seedling
  const sprout = texturesByAlias.plant_shared_sprout
  if (!seedling || !sprout) return null

  const stages = (
    bud?: Texture,
    half?: Texture,
    full?: Texture,
  ): PlantStageTextures | null => {
    if (!bud || !half || !full) return null
    return { seedling, sprout, bud, halfBloom: half, fullBloom: full }
  }

  const variants: PlantVariantTextures = {}
  for (const key of TEAM_PLANT_KEYS) {
    const variant = stages(
      texturesByAlias[`plant_${key}_bud`],
      texturesByAlias[`plant_${key}_half`],
      texturesByAlias[`plant_${key}_full`],
    )
    if (variant) variants[key] = variant
  }
  return Object.keys(variants).length > 0 ? variants : null
}

function paletteFillForAlias(
  alias: GardenSceneAssetAlias,
  palette: GardenPalette,
): { fill: string; ink: string; accent: string } {
  const ink = hexToCssColor(palette.plantStem)
  const accent = hexToCssColor(palette.sun)

  // Plant heads are team-tinted via Pixi Sprite.tint (multiply). Bake:
  //   fill   = white petals (currentColor)
  //   accent = soft cream centre (was sun yellow via --status-pending-bg)
  //   ink    = dark face lines (eyes/smile)
  // Never bake the sun colour into heads — it washed every team to yellow.
  if (alias.startsWith("plant_head_") || alias.startsWith("face_")) {
    // Lighten the sun token so the centre multiplies cleanly with each team tint.
    return {
      fill: hexToCssColor(0xffffff),
      ink: hexToCssColor(palette.teamMeterFrame),
      accent: hexToCssColor(lightenColor(palette.sun, 0.86)),
    }
  }
  // Legacy stem / leaf: white body for runtime team tint.
  if (alias === "plant_stem_01" || alias === "plant_leaf_01") {
    return {
      fill: hexToCssColor(0xffffff),
      ink: hexToCssColor(palette.teamMeterFrame),
      accent: hexToCssColor(palette.soil),
    }
  }

  // Fluent-derived full-color plant stages: keep original source colors.
  if (isFluentPlantAlias(alias)) {
    return {
      fill: hexToCssColor(0xffffff),
      ink: hexToCssColor(palette.teamMeterFrame),
      accent: hexToCssColor(0xffffff),
    }
  }

  const map: Record<GardenSceneAssetAlias, number> = {
    bg_sky_day: palette.sky,
    bg_sun_glow: palette.sun,
    bg_cloud_01: palette.cloud,
    bg_cloud_02: palette.cloud,
    bg_cloud_03: palette.cloud,
    bg_cloud_04: palette.cloud,
    bg_hill_back_01: palette.hillBack,
    bg_bush_back_01: palette.bushBack,
    bg_tree_mid_01: palette.midground,
    bg_tree_02: palette.midground,
    bg_tree_03: palette.foreground,
    bg_tree_04: palette.midground,
    bg_tree_05: palette.foreground,
    bg_tree_06: palette.midground,
    env_fence_white: palette.fence,
    env_grass_base: palette.grass,
    env_grass_detail_01: palette.foreground,
    env_grass_detail_02: palette.foreground,
    env_grass_detail_03: palette.foreground,
    env_grass_detail_04: palette.foreground,
    env_grass_detail_05: palette.foreground,
    env_grass_detail_06: palette.foreground,
    env_soil_plot_01: palette.soil,
    env_foreground_leaf_left: palette.foreground,
    env_foreground_leaf_right: palette.foreground,
    env_foreground_bush_01: palette.bushMid,
    // Vendor mushroom decor (WP-DECOR-1): hardcoded hex fills, no
    // currentColor tokens to bake — value here is unreachable/unused,
    // mirrors the full-color-asset placeholder pattern below.
    env_mushroom_01: 0xffffff,
    // Unreachable for plant/face aliases (early return above) — kept for exhaustiveness.
    plant_head_round: 0xffffff,
    plant_head_bell: 0xffffff,
    plant_head_sun: 0xffffff,
    plant_head_tulip: 0xffffff,
    face_emote_happy: 0xffffff,
    plant_stem_01: 0xffffff,
    plant_leaf_01: 0xffffff,
    plant_pot_01: 0xffffff,
    // Fluent-derived full-color plant stages (unreachable: early return above).
    plant_shared_seedling: 0xffffff,
    plant_shared_sprout: 0xffffff,
    plant_violet_bud: 0xffffff,
    plant_violet_half: 0xffffff,
    plant_violet_full: 0xffffff,
    plant_blue_bud: 0xffffff,
    plant_blue_half: 0xffffff,
    plant_blue_full: 0xffffff,
    plant_orange_bud: 0xffffff,
    plant_orange_half: 0xffffff,
    plant_orange_full: 0xffffff,
    plant_green_bud: 0xffffff,
    plant_green_half: 0xffffff,
    plant_green_full: 0xffffff,
    // Atmosphere (Task 3) — wind leaves keep their baked white fill so Pixi
    // can tint at runtime (the particle controller does not tint them today,
    // but the alias contract leaves room for future controllers). PNG aliases
    // (bird / mote / pollen / sparkle / ring) are unreachable for SVG baking
    // because `isRasterUrl()` routes them through `loadRasterTexture` first.
    env_bird_distant_wings_up: 0xffffff,
    env_bird_distant_wings_down: 0xffffff,
    env_wind_leaf_01: 0xffffff,
    env_wind_leaf_02: 0xffffff,
    env_mote_soft: 0xffffff,
    env_pollen_soft: 0xffffff,
    env_sparkle_soft: 0xffffff,
    env_ring_soft: 0xffffff,
  }
  return {
    fill: hexToCssColor(map[alias]),
    ink,
    accent,
  }
}

/**
 * Load every garden-scene production SVG, bake colours, return typed maps.
 * Safe to call once per attach; concurrent callers should share externally.
 */
export async function loadGardenSceneAssets(
  palette: GardenPalette,
): Promise<GardenSceneLoadedAssets> {
  const aliases = Object.keys(
    GARDEN_SCENE_ASSET_URLS,
  ) as GardenSceneAssetAlias[]

  if (import.meta.env.DEV) {
    for (const alias of ATMOSPHERE_DIAG_ALIASES) {
      const url = GARDEN_SCENE_ASSET_URLS[alias]
      if (url) {
        console.info(`[garden] ${alias} -> ${url}`)
      }
    }
  }

  // Sequential load keeps memory + main-thread rasterisation predictable.
  const texturesByAlias: Record<string, Texture> = {}
  const ownedTextures = new Set<Texture>()
  const loadedAliases: string[] = []
  const missingAliases: string[] = []
  const failedUrls: string[] = []
  const fallbackAliases: string[] = []

  for (const alias of aliases) {
    const url = GARDEN_SCENE_ASSET_URLS[alias]
    try {
      let texture: Texture
      if (isRasterUrl(url)) {
        texture = await loadRasterTexture(url, alias)
      } else {
        const response = await fetch(url)
        if (!response.ok) {
          missingAliases.push(alias)
          failedUrls.push(url)
          fallbackAliases.push(alias)
          continue
        }
        const raw = await response.text()
        const baked = bakeSvgForPixi(raw, paletteFillForAlias(alias, palette))
        texture = await rasterizeSvgToTexture(baked, alias)
      }
      ownedTextures.add(texture)
      if (!isTexture(texture)) {
        missingAliases.push(alias)
        failedUrls.push(url)
        fallbackAliases.push(alias)
        continue
      }
      texturesByAlias[alias] = texture
      registerGardenTextureAlias(alias, texture)
      loadedAliases.push(alias)
    } catch {
      missingAliases.push(alias)
      failedUrls.push(url)
      fallbackAliases.push(alias)
    }
  }

  const trees = [
    texturesByAlias.bg_tree_mid_01,
    texturesByAlias.bg_tree_02,
    texturesByAlias.bg_tree_03,
    texturesByAlias.bg_tree_04,
    texturesByAlias.bg_tree_05,
    texturesByAlias.bg_tree_06,
  ].filter((t): t is Texture => t != null)

  const grassDetails = [
    texturesByAlias.env_grass_detail_01,
    texturesByAlias.env_grass_detail_02,
    texturesByAlias.env_grass_detail_03,
    texturesByAlias.env_grass_detail_04,
    texturesByAlias.env_grass_detail_05,
    texturesByAlias.env_grass_detail_06,
  ].filter((t): t is Texture => t != null)

  const mushrooms = [texturesByAlias.env_mushroom_01].filter(
    (t): t is Texture => t != null,
  )

  const layers: LayerAssets = {
    sky: texturesByAlias.bg_sky_day,
    sun: texturesByAlias.bg_sun_glow,
    cloud01: texturesByAlias.bg_cloud_01,
    cloud02: texturesByAlias.bg_cloud_02,
    cloud03: texturesByAlias.bg_cloud_03,
    cloud04: texturesByAlias.bg_cloud_04,
    distantHills: texturesByAlias.bg_hill_back_01,
    distantBushes: texturesByAlias.bg_bush_back_01,
    midTrees: texturesByAlias.bg_tree_mid_01,
    trees,
    fence: texturesByAlias.env_fence_white,
    grass: texturesByAlias.env_grass_base,
    grassDetail: texturesByAlias.env_grass_detail_01,
    grassDetails,
    soilPlots: texturesByAlias.env_soil_plot_01,
    foregroundLeafLeft: texturesByAlias.env_foreground_leaf_left,
    foregroundLeafRight: texturesByAlias.env_foreground_leaf_right,
    foregroundBush: texturesByAlias.env_foreground_bush_01,
    mushrooms,
  }

  const plantHeads: Partial<PlantHeadTextures> = {
    round: texturesByAlias.plant_head_round,
    bell: texturesByAlias.plant_head_bell,
    sun: texturesByAlias.plant_head_sun,
    tulip: texturesByAlias.plant_head_tulip,
    faceHappy: texturesByAlias.face_emote_happy,
  }

  const plantBody: PlantBodyTextures = {
    stem: texturesByAlias.plant_stem_01,
    leaf: texturesByAlias.plant_leaf_01,
    pot: texturesByAlias.plant_pot_01,
  }

  const atmosphere = buildAtmosphereTextures(texturesByAlias)

  const requiredMissing = GARDEN_SCENE_REQUIRED_ALIASES.filter(
    (a) => !loadedAliases.includes(a),
  )

  const diagnostics: GardenAssetDiagnostics = {
    requiredAliases: [...GARDEN_SCENE_REQUIRED_ALIASES],
    loadedAliases,
    missingAliases:
      requiredMissing.length > 0 ? requiredMissing : missingAliases,
    failedUrls,
    fallbackAliases,
    // Scene construction records only textures that are actually selected by
    // visible Sprites. Loaded/available assets stay separately observable via
    // loadedAliases.
    usedSpriteAliases: [],
  }

  return {
    layers,
    plantHeads,
    plantBody,
    plantVariants: buildPlantVariants(texturesByAlias),
    atmosphere,
    texturesByAlias,
    diagnostics,
    complete: requiredMissing.length === 0,
    release: createGardenAssetRelease(ownedTextures),
  }
}

/** Publish diagnostics for E2E / console probe (`gardenE2EProbe=1`). */
export function publishGardenAssetDiagnostics(
  diagnostics: GardenAssetDiagnostics,
): void {
  if (typeof window === "undefined") return
  try {
    Object.defineProperty(window, "__razzoozleGardenAssets", {
      configurable: true,
      enumerable: false,
      writable: true,
      value: diagnostics,
    })
  } catch {
    // Non-configurable window in some test fakes.
    ;(
      window as Window & { __razzoozleGardenAssets?: GardenAssetDiagnostics }
    ).__razzoozleGardenAssets = diagnostics
  }
}

export function clearGardenAssetDiagnostics(): void {
  if (typeof window === "undefined") return
  try {
    delete (window as Window & { __razzoozleGardenAssets?: unknown })
      .__razzoozleGardenAssets
  } catch {
    // ignore
  }
}
