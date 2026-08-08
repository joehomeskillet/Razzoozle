/**
 * Production pyramid-scene vendor PNG loader (pyr-p5-c).
 *
 * Happy path:
 *   1. Load each Vite-hashed vendor PNG (already full-color licensed art —
 *      no CORE-5 colour baking needed, unlike the token-driven `--pyramid-*`
 *      SVG set the structural/jungle layers still await, see set 4902462)
 *   2. Measure the decoded raster and size the canvas via the shared CORE-5
 *      ×3-DPR raster budget (`PYRAMID_RASTER_BUDGET`) — measured per alias,
 *      never a guessed constant
 *   3. Wrap the canvas in an uncached Pixi Texture
 *
 * Never throws for partial failures: diagnostics list missing/failed
 * aliases and the caller keeps the fully-procedural scene —
 * `pyramidLayers.ts`'s Sprite-mit-prozeduralem-Fallback-Idiom treats every
 * texture here as optional.
 */

import { Texture, TextureSource } from "pixi.js"

import { PYRAMID_RASTER_BUDGET, targetRasterSize } from "../../_core/svg-bake"
import type { PyramidLayerAssets } from "../rendering/pyramidLayers"
import {
  PYRAMID_SCENE_ASSET_URLS,
  PYRAMID_SCENE_REQUIRED_ALIASES,
  type PyramidSceneAssetAlias,
} from "./pyramid-scene-asset-urls"

export interface PyramidAssetDiagnostics {
  requiredAliases: readonly string[]
  loadedAliases: string[]
  missingAliases: string[]
  failedUrls: string[]
}

/** Vendor dancer-figure textures — loaded here, consumed by the climber wave (pyr-p5-d). */
export interface PyramidFigureTextures {
  climberPose?: Texture
  chiefDancer?: Texture
  rainDancer?: Texture
  mayaClimberIdleRed?: Texture
  mayaClimberIdleBlue?: Texture
  mayaClimberIdleGreen?: Texture
  mayaClimberIdleYellow?: Texture
  mayaClimberClimbRed?: Texture
  mayaClimberClimbBlue?: Texture
  mayaClimberClimbGreen?: Texture
  mayaClimberClimbYellow?: Texture
  mayaClimberCelebrateRed?: Texture
  mayaClimberCelebrateBlue?: Texture
  mayaClimberCelebrateGreen?: Texture
  mayaClimberCelebrateYellow?: Texture
  mayaMaskRed?: Texture
  mayaMaskBlue?: Texture
  mayaMaskGreen?: Texture
  mayaMaskYellow?: Texture
  mayaClimberMaskedIdleRed?: Texture
  mayaClimberMaskedIdleBlue?: Texture
  mayaClimberMaskedIdleGreen?: Texture
  mayaClimberMaskedIdleYellow?: Texture
  mayaClimberMaskedClimbRed?: Texture
  mayaClimberMaskedClimbBlue?: Texture
  mayaClimberMaskedClimbGreen?: Texture
  mayaClimberMaskedClimbYellow?: Texture
  mayaClimberMaskedCelebrateRed?: Texture
  mayaClimberMaskedCelebrateBlue?: Texture
  mayaClimberMaskedCelebrateGreen?: Texture
  mayaClimberMaskedCelebrateYellow?: Texture
}

type PyramidAliasGroup = Partial<Record<PyramidSceneAssetAlias, Texture>>

export interface PyramidSceneLoadedAssets {
  /** Sprite-hydration map for `pyramidLayers.ts` (glyph-decor emblem + full-bleed scene backdrop + jungle overlays). */
  layers: PyramidLayerAssets
  figures: PyramidFigureTextures
  /** Jungle vegetation and foliage (`jungle_*`). */
  jungle: PyramidAliasGroup
  /** Stone elements and architectural ornaments (`stone_*`). */
  stone: PyramidAliasGroup
  /** Cloud and sky elements (`clouds_*`). */
  clouds: PyramidAliasGroup
  /** Fauna and animal sprites (`fauna_*`). */
  fauna: PyramidAliasGroup
  texturesByAlias: Partial<Record<PyramidSceneAssetAlias, Texture>>
  diagnostics: PyramidAssetDiagnostics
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
 * shared CORE-5 ×3-DPR raster budget (`PYRAMID_RASTER_BUDGET`, keyed by
 * alias prefix `glyph_`/`pyramid_`/`jungle_`, falling back to a 512
 * max-side default for aliases outside that set), measured against the
 * decoded source — never a guessed constant.
 */
export async function loadPyramidRasterTexture(
  url: string,
  alias: PyramidSceneAssetAlias,
): Promise<Texture> {
  const img = await loadHtmlImage(url)
  const iw = Math.max(1, img.naturalWidth || 1)
  const ih = Math.max(1, img.naturalHeight || 1)
  const target = targetRasterSize(
    alias,
    { minX: 0, minY: 0, width: iw, height: ih },
    PYRAMID_RASTER_BUDGET,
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

function createPyramidAssetRelease(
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
  texturesByAlias: PyramidAliasGroup,
  predicate: (alias: PyramidSceneAssetAlias) => boolean,
): PyramidAliasGroup {
  const group: PyramidAliasGroup = {}
  for (const [alias, texture] of Object.entries(texturesByAlias) as Array<
    [PyramidSceneAssetAlias, Texture]
  >) {
    if (predicate(alias)) group[alias] = texture
  }
  return group
}

/**
 * Load every licensed Pyramid vendor PNG. Safe to call once per attach;
 * concurrent callers should share externally (garden loader precedent).
 */
export async function loadPyramidSceneAssets(): Promise<PyramidSceneLoadedAssets> {
  const aliases = Object.keys(
    PYRAMID_SCENE_ASSET_URLS,
  ) as PyramidSceneAssetAlias[]

  const texturesByAlias: Partial<Record<PyramidSceneAssetAlias, Texture>> = {}
  const ownedTextures = new Set<Texture>()
  const loadedAliases: string[] = []
  const missingAliases: string[] = []
  const failedUrls: string[] = []

  for (const alias of aliases) {
    const url = PYRAMID_SCENE_ASSET_URLS[alias]
    try {
      const texture = await loadPyramidRasterTexture(url, alias)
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

  const requiredMissing = PYRAMID_SCENE_REQUIRED_ALIASES.filter(
    (alias) => !loadedAliases.includes(alias),
  )

  return {
    layers: {
      glyphMotif: texturesByAlias.glyph_quetzalcoatl_symbol_01,
      sceneBackdrop: texturesByAlias.structure_scene_bg_01,
      palmTrees: texturesByAlias.jungle_palm_trees_01,
      bushes: texturesByAlias.jungle_bushes_01,
      treesGrass: texturesByAlias.jungle_trees_grass_01,
      monsteraLeaves: texturesByAlias.jungle_monstera_leaves_01,
      lianaCurtain: texturesByAlias.jungle_liana_curtain_01,
    },
    figures: {
      climberPose: texturesByAlias.figure_climber_pose_01,
      chiefDancer: texturesByAlias.figure_chief_dancer_01,
      rainDancer: texturesByAlias.figure_rain_dancer_01,
      mayaClimberIdleRed: texturesByAlias.maya_climber_idle_red,
      mayaClimberIdleBlue: texturesByAlias.maya_climber_idle_blue,
      mayaClimberIdleGreen: texturesByAlias.maya_climber_idle_green,
      mayaClimberIdleYellow: texturesByAlias.maya_climber_idle_yellow,
      mayaClimberClimbRed: texturesByAlias.maya_climber_climb_red,
      mayaClimberClimbBlue: texturesByAlias.maya_climber_climb_blue,
      mayaClimberClimbGreen: texturesByAlias.maya_climber_climb_green,
      mayaClimberClimbYellow: texturesByAlias.maya_climber_climb_yellow,
      mayaClimberCelebrateRed: texturesByAlias.maya_climber_celebrate_red,
      mayaClimberCelebrateBlue: texturesByAlias.maya_climber_celebrate_blue,
      mayaClimberCelebrateGreen: texturesByAlias.maya_climber_celebrate_green,
      mayaClimberCelebrateYellow: texturesByAlias.maya_climber_celebrate_yellow,
      mayaMaskRed: texturesByAlias.maya_mask_red,
      mayaMaskBlue: texturesByAlias.maya_mask_blue,
      mayaMaskGreen: texturesByAlias.maya_mask_green,
      mayaMaskYellow: texturesByAlias.maya_mask_yellow,
      mayaClimberMaskedIdleRed: texturesByAlias.maya_climber_masked_idle_red,
      mayaClimberMaskedIdleBlue: texturesByAlias.maya_climber_masked_idle_blue,
      mayaClimberMaskedIdleGreen: texturesByAlias.maya_climber_masked_idle_green,
      mayaClimberMaskedIdleYellow: texturesByAlias.maya_climber_masked_idle_yellow,
      mayaClimberMaskedClimbRed: texturesByAlias.maya_climber_masked_climb_red,
      mayaClimberMaskedClimbBlue: texturesByAlias.maya_climber_masked_climb_blue,
      mayaClimberMaskedClimbGreen: texturesByAlias.maya_climber_masked_climb_green,
      mayaClimberMaskedClimbYellow: texturesByAlias.maya_climber_masked_climb_yellow,
      mayaClimberMaskedCelebrateRed: texturesByAlias.maya_climber_masked_celebrate_red,
      mayaClimberMaskedCelebrateBlue: texturesByAlias.maya_climber_masked_celebrate_blue,
      mayaClimberMaskedCelebrateGreen: texturesByAlias.maya_climber_masked_celebrate_green,
      mayaClimberMaskedCelebrateYellow: texturesByAlias.maya_climber_masked_celebrate_yellow,
    },
    jungle: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("jungle_"),
    ),
    stone: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("stone_"),
    ),
    clouds: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("clouds_"),
    ),
    fauna: pickAliasGroup(texturesByAlias, (alias) =>
      alias.startsWith("fauna_"),
    ),
    texturesByAlias,
    diagnostics: {
      requiredAliases: [...PYRAMID_SCENE_REQUIRED_ALIASES],
      loadedAliases,
      missingAliases:
        requiredMissing.length > 0 ? requiredMissing : missingAliases,
      failedUrls,
    },
    complete: requiredMissing.length === 0,
    release: createPyramidAssetRelease(ownedTextures),
  }
}
