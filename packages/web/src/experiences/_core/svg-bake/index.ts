/**
 * Generic SVG baking pipeline for experience asset rasterization.
 */

export type { RasterBudgetEntry, SvgViewBox, TokenSubstitutionMap } from "./types"

export {
  bakeSvgForPixi,
  ensureSvgIntrinsicSize,
  hexToCssColor,
  normalizeSvgViewBox,
  parseSvgViewBox,
  targetRasterSize,
  toDataUri,
} from "./svg-bake"

export {
  FLOWER_BATTLE_RASTER_BUDGET,
  FLOWER_BATTLE_TOKEN_MAP,
  PYRAMID_RASTER_BUDGET,
  PYRAMID_TOKEN_MAP,
} from "./configs"
