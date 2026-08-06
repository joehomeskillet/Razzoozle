/**
 * Generic SVG baking for Pixi asset rasterization.
 * Extracts token-map + raster-budget from flower-battle specifics.
 */

import type { RasterBudgetEntry, SvgViewBox, TokenSubstitutionMap } from "./types"

/** Convert 0xRRGGBB to #rrggbb for SVG attribute injection. */
export function hexToCssColor(value: number): string {
  const n = Math.max(0, Math.min(0xffffff, value | 0))
  return `#${n.toString(16).padStart(6, "0")}`
}

/**
 * Bake monochrome / token-driven SVGs so Pixi rasterisation sees concrete
 * colours. Replaces CSS custom properties + currentColor with injected values.
 *
 * @param raw SVG text
 * @param colors Fill, ink, optional accent
 * @param tokenMap Token → hex substitution table (var(--x) → #hhh). Longer patterns first.
 */
export function bakeSvgForPixi(
  raw: string,
  colors: { fill: string; ink: string; accent?: string },
  tokenMap?: TokenSubstitutionMap,
): string {
  let out = raw

  // Strip HTML comments (non-ASCII em-dash breaks some SVG parsers)
  out = out.replace(/<!--[\s\S]*?-->/g, "")

  // Normalize viewBox (positive origin for Pixi rasterisation)
  out = normalizeSvgViewBox(out)

  // Token substitution (longest patterns first to avoid partial matches)
  if (tokenMap) {
    const entries = Object.entries(tokenMap)
      .sort(([a], [b]) => b.length - a.length) // Longest first
    for (const [varName, hexColor] of entries) {
      // Match CSS var() with optional fallback: var(--x) or var(--x, fallback)
      const pattern = new RegExp(
        `var\\(${varName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:,[^)]*)?\\)`,
        "gi"
      )
      out = out.replace(pattern, hexColor)
    }
  }

  // Fallback currentColor → fill (if no token map covered it)
  out = out.replace(/currentColor/g, colors.fill)

  return out
}

/**
 * Parse the root SVG viewBox; returns null if missing/invalid.
 */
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
 * Choose canvas pixel size for an asset from its viewBox, using a budget table.
 * Returns fixed size if applicable, else scales longest side to max budget.
 *
 * @param alias Asset alias
 * @param vb ViewBox dimensions
 * @param budget Raster budget rules (tested in order)
 */
export function targetRasterSize(
  alias: string,
  vb: SvgViewBox,
  budget: readonly RasterBudgetEntry[],
): { width: number; height: number } {
  // Find first matching budget rule
  for (const entry of budget) {
    const matches =
      typeof entry.aliasPattern === "function"
        ? entry.aliasPattern(alias)
        : alias === entry.aliasPattern || alias.startsWith(entry.aliasPattern)

    if (matches) {
      // Discriminated union: check which variant we have
      if ("fixedSize" in entry) {
        return entry.fixedSize
      }

      // Must be maxSide variant
      const maxSide = entry.maxSide
      const scale = maxSide / Math.max(vb.width, vb.height)
      return {
        width: Math.round(vb.width * scale),
        height: Math.round(vb.height * scale),
      }
    }
  }

  // Fallback: no rule matched (shouldn't happen with well-defined budgets)
  const maxSide = 512 // Conservative default
  const scale = maxSide / Math.max(vb.width, vb.height)
  return {
    width: Math.round(vb.width * scale),
    height: Math.round(vb.height * scale),
  }
}

export function toDataUri(svgText: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`
}
