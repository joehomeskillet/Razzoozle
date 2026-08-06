/**
 * Pyramid Maya scene palette bound to project theme tokens
 * (design: pyramid-maya-design.md §3).
 * No hardcoded production colors — every channel is a CssTokenName.
 *
 * FLB lesson (gardenPalette.ts:77-87, "Grün-Token-Falle"): never reuse a fill
 * channel for outline/contour work — two visuals sharing a token means an
 * edit to one silently redraws the other as the wrong color. `ink` is kept as
 * its own dedicated `--pyramid-ink` channel, never aliased to `stone` or any
 * other fill token, so contours stay controllable independent of fills.
 */

import type { CssTokenName } from "@razzoozle/common/theme-tokens"

import {
  resolveThemeTokenColor,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"

export interface PyramidPalette {
  sky: number
  skyHorizon: number
  sun: number
  stone: number
  stoneShade: number
  stoneDeep: number
  jungleFar: number
  jungleMid: number
  jungleNear: number
  gold: number
  jade: number
  torch: number
  glyph: number
  /** Dedicated contour/outline channel — never reuse a fill token here. */
  ink: number
}

/** Semantic token map for the procedural pyramid Maya scene. */
export const PYRAMID_PALETTE_TOKENS = {
  sky: "--pyramid-sky",
  skyHorizon: "--pyramid-sky-horizon",
  sun: "--pyramid-sun",
  stone: "--pyramid-stone",
  stoneShade: "--pyramid-stone-shade",
  stoneDeep: "--pyramid-stone-deep",
  jungleFar: "--pyramid-jungle-far",
  jungleMid: "--pyramid-jungle-mid",
  jungleNear: "--pyramid-jungle-near",
  gold: "--pyramid-gold",
  jade: "--pyramid-jade",
  torch: "--pyramid-torch",
  glyph: "--pyramid-glyph",
  ink: "--pyramid-ink",
} as const satisfies Record<keyof PyramidPalette, CssTokenName>

export function resolvePyramidPalette(
  resolveColor: ThemeColorResolver = resolveThemeTokenColor,
): PyramidPalette {
  const entries = Object.entries(PYRAMID_PALETTE_TOKENS) as Array<
    [keyof PyramidPalette, CssTokenName]
  >
  const palette = {} as PyramidPalette
  for (const [key, token] of entries) {
    palette[key] = resolveColor(token)
  }
  return palette
}
