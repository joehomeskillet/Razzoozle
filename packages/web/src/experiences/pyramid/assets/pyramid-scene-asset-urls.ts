/**
 * Vite-resolved URLs for licensed Pyramid vendor PNG assets (Vecteezy
 * figures + glyphs — see
 * packages/web/src/assets/experiences/pyramid/source/LICENSE-SOURCES.md).
 *
 * Paths are hashed by the bundler; never hard-code public absolute URLs.
 */

import glyphQuetzalcoatlSymbol01Url from "../../../assets/experiences/pyramid/source/vendor/glyphs/quetzalcoatl-symbol-01.png?url"
import glyphQuetzalcoatlSymbols01Url from "../../../assets/experiences/pyramid/source/vendor/glyphs/quetzalcoatl-symbols-01.png?url"
import figureClimberPose01Url from "../../../assets/experiences/pyramid/source/vendor/figures/climber-pose-01.png?url"
import figureChiefDancer01Url from "../../../assets/experiences/pyramid/source/vendor/figures/chief-dancer-01.png?url"
import figureRainDancer01Url from "../../../assets/experiences/pyramid/source/vendor/figures/rain-dancer-01.png?url"

/** Stable Pixi / diagnostics alias -> Vite-hashed asset URL. */
export const PYRAMID_SCENE_ASSET_URLS = {
  glyph_quetzalcoatl_symbol_01: glyphQuetzalcoatlSymbol01Url,
  glyph_quetzalcoatl_symbols_01: glyphQuetzalcoatlSymbols01Url,
  figure_climber_pose_01: figureClimberPose01Url,
  figure_chief_dancer_01: figureChiefDancer01Url,
  figure_rain_dancer_01: figureRainDancer01Url,
} as const

export type PyramidSceneAssetAlias = keyof typeof PYRAMID_SCENE_ASSET_URLS

/**
 * Aliases the happy-path scene actually hydrates today (glyph-decor emblem,
 * client-contract.md §3). Figure aliases stay loaded-but-unconsumed here —
 * reserved for the climber-figure wave (pyr-p5-d, rendering/ClimberView.ts)
 * so that wave does not need to re-import the same vendor PNGs from scratch.
 */
export const PYRAMID_SCENE_REQUIRED_ALIASES = [
  "glyph_quetzalcoatl_symbol_01",
] as const satisfies readonly PyramidSceneAssetAlias[]
