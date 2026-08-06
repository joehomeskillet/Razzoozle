/**
 * Shared types for SVG baking pipeline (generic cross-experience).
 */

export interface SvgViewBox {
  minX: number
  minY: number
  width: number
  height: number
}

/**
 * Token substitution map: CSS variable name → palette color.
 * e.g. { "--flower-battle-sky": "#7fd4c5", "--pyramid-sky": "#7fd4c5" }
 */
export type TokenSubstitutionMap = Record<string, string>

/**
 * Raster budget table: asset alias → max canvas size (×3 DPR heuristic, capped).
 * Longer aliases matched first (prefix + specific checks).
 */
export type RasterBudgetEntry =
  | {
      /** Alias pattern or exact name. */
      aliasPattern: string | ((alias: string) => boolean)
      /** Fixed width/height (takes precedence over maxSide). */
      fixedSize: { width: number; height: number }
    }
  | {
      /** Alias pattern or exact name. */
      aliasPattern: string | ((alias: string) => boolean)
      /** Max canvas pixel dimension (applies to longest side). */
      maxSide: number
    }

export interface SvgBakePipeline {
  /** e.g. "flower-battle" or "pyramid" for diagnostics. */
  experienceName: string
  /** Token map: var(--x) → hex color. Longer patterns first. */
  tokenMap: TokenSubstitutionMap
  /** Raster budget rules in order of specificity (longest first). */
  rasterBudget: readonly RasterBudgetEntry[]
}
