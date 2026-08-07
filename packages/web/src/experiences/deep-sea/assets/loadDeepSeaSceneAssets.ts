/**
 * Production deep-sea-scene vendor PNG loader (dsw-2).
 *
 * Happy path:
 *   1. Load each Vite-hashed vendor PNG (licensed art — shark poses/variants,
 *      fish, coral/kelp flora, rock terrain, shell/starfish decor)
 *   2. Measure the decoded raster and size the canvas via the shared CORE-5
 *      ×3-DPR raster budget (`DEEP_SEA_RASTER_BUDGET`) — measured per alias,
 *      never a guessed constant
 *   3. Wrap the canvas in an uncached Pixi Texture
 *
 * Never throws for partial failures: diagnostics list missing/failed
 * aliases and the caller keeps the fully-procedural scene —
 * `trenchLayers.ts`'s procedural rendering acts as a fallback when any
 * texture is absent.
 *
 * Note: DEEP_SEA_RASTER_BUDGET will be added to svg-bake/configs.ts
 * by parallel WP (dsw-1). Import will resolve once available.
 */

import { Texture, TextureSource } from "pixi.js"

import type { RasterBudgetEntry } from "../../_core/svg-bake"
import { targetRasterSize } from "../../_core/svg-bake"
import {
  DEEP_SEA_SCENE_ASSET_URLS,
  DEEP_SEA_SCENE_REQUIRED_ALIASES,
  type DeepSeaSceneAssetAlias,
} from "./deep-sea-scene-asset-urls"

/**
 * Fallback raster budget (will be replaced by svg-bake/configs.ts export).
 * Maps alias patterns to max canvas dimension for 3× DPR rendering.
 * Defined locally until dsw-1 integrates DEEP_SEA_RASTER_BUDGET into svg-bake/configs.ts.
 */
const DEEP_SEA_RASTER_BUDGET: readonly RasterBudgetEntry[] = [
  { aliasPattern: (alias) => alias.startsWith("shark_"), maxSide: 1024 },
  { aliasPattern: (alias) => alias.startsWith("fish_"), maxSide: 512 },
  {
    aliasPattern: (alias) =>
      alias.startsWith("coral_") || alias.startsWith("kelp_"),
    maxSide: 512,
  },
  { aliasPattern: (alias) => alias.startsWith("rock_"), maxSide: 768 },
  { aliasPattern: (alias) => alias.startsWith("decor_"), maxSide: 384 },
]

export interface DeepSeaAssetDiagnostics {
  requiredAliases: readonly string[]
  loadedAliases: string[]
  missingAliases: string[]
  failedUrls: string[]
}

type DeepSeaAliasGroup = Partial<Record<DeepSeaSceneAssetAlias, Texture>>

export interface DeepSeaSceneLoadedAssets {
  /** Fish textures (`fish_*`). */
  fish: DeepSeaAliasGroup
  /** Shark poses, variants and reference sheets (`shark_*`). */
  sharks: DeepSeaAliasGroup
  /** Coral flora (`coral_*`). */
  coral: DeepSeaAliasGroup
  /** Kelp flora (`kelp_*`). */
  kelp: DeepSeaAliasGroup
  /** Rock/floor terrain (`rock_*`). */
  terrain: DeepSeaAliasGroup
  /** Shells, starfish and bubble-cluster decor (`decor_*`). */
  decor: DeepSeaAliasGroup
  texturesByAlias: DeepSeaAliasGroup
  diagnostics: DeepSeaAssetDiagnostics
  /** True when every required alias loaded a usable Texture. */
  complete: boolean
  /**
   * Idempotently releases only resources created by this loader invocation.
   * Optional for compatibility with injected test/static asset maps.
   */
  release?: () => void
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
 * evict a newer cache replacement for the same resource (FLB precedent,
 * flower-battle/assets/loadGardenSceneAssets.ts).
 */
function createUncachedTexture(
  resource: HTMLCanvasElement | HTMLImageElement,
): Texture {
  return new Texture({ source: TextureSource.from(resource) })
}

/**
 * Load one vendor PNG into a Pixi Texture. Canvas size comes from the
 * shared CORE-5 ×3-DPR raster budget (`DEEP_SEA_RASTER_BUDGET`, keyed by
 * asset category, falling back to a 512 max-side default for aliases
 * outside that set), measured against the decoded source — never a guessed
 * constant.
 */
export async function loadDeepSeaRasterTexture(
  url: string,
  alias: DeepSeaSceneAssetAlias,
): Promise<Texture> {
  const img = await loadHtmlImage(url)
  const iw = Math.max(1, img.naturalWidth || 1)
  const ih = Math.max(1, img.naturalHeight || 1)
  const target = targetRasterSize(
    alias,
    { minX: 0, minY: 0, width: iw, height: ih },
    DEEP_SEA_RASTER_BUDGET,
  )
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, target.width)
  canvas.height = Math.max(1, target.height)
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
    // Older texture sources may not expose scaleMode — ignore.
  }
  return texture
}

function createDeepSeaAssetRelease(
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

/** Filter a loaded texture map down to the aliases matching `predicate`. */
function pickAliasGroup(
  texturesByAlias: DeepSeaAliasGroup,
  predicate: (alias: DeepSeaSceneAssetAlias) => boolean,
): DeepSeaAliasGroup {
  const group: DeepSeaAliasGroup = {}
  for (const [alias, texture] of Object.entries(texturesByAlias) as Array<
    [DeepSeaSceneAssetAlias, Texture]
  >) {
    if (predicate(alias)) group[alias] = texture
  }
  return group
}

/**
 * Load every licensed deep-sea vendor PNG. Safe to call once per attach;
 * concurrent callers should share externally (garden loader precedent).
 */
export async function loadDeepSeaSceneAssets(): Promise<DeepSeaSceneLoadedAssets> {
  const aliases = Object.keys(
    DEEP_SEA_SCENE_ASSET_URLS,
  ) as DeepSeaSceneAssetAlias[]

  const texturesByAlias: Partial<Record<DeepSeaSceneAssetAlias, Texture>> = {}
  const ownedTextures = new Set<Texture>()
  const loadedAliases: string[] = []
  const missingAliases: string[] = []
  const failedUrls: string[] = []

  for (const alias of aliases) {
    const url = DEEP_SEA_SCENE_ASSET_URLS[alias]
    try {
      const texture = await loadDeepSeaRasterTexture(url, alias)
      ownedTextures.add(texture)
      if (!isTexture(texture)) {
        missingAliases.push(alias)
        failedUrls.push(url)
        continue
      }
      texturesByAlias[alias] = texture
      loadedAliases.push(alias)
    } catch {
      missingAliases.push(alias)
      failedUrls.push(url)
    }
  }

  const requiredMissing = DEEP_SEA_SCENE_REQUIRED_ALIASES.filter(
    (alias) => !loadedAliases.includes(alias),
  )

  return {
    fish: pickAliasGroup(texturesByAlias, (alias) => alias.startsWith("fish_")),
    sharks: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("shark_"),
    ),
    coral: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("coral_"),
    ),
    kelp: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("kelp_"),
    ),
    terrain: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("rock_"),
    ),
    decor: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("decor_"),
    ),
    texturesByAlias,
    diagnostics: {
      requiredAliases: [...DEEP_SEA_SCENE_REQUIRED_ALIASES],
      loadedAliases,
      // Every alias that did not load, required or not. `complete` below is
      // what narrows this down to the required ones — conflating the two here
      // meant a total load failure reported only the required subset and hid
      // the rest.
      missingAliases,
      failedUrls,
    },
    complete: requiredMissing.length === 0,
    release: createDeepSeaAssetRelease(ownedTextures),
  }
}
