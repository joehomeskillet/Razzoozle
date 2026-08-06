/**
 * Deep-sea trench scene palette bound to project theme tokens
 * (scene wave 3 / design: tiefsee-fischrennen-design.md §3).
 * No hardcoded production colors — every channel is a CssTokenName.
 *
 * FLB lesson (gardenPalette.ts:77-87, "Grün-Token-Falle"): never reuse a fill
 * channel for outline/contour work — two visuals sharing a token means an
 * edit to one silently redraws the other as the wrong color. `ink` is kept as
 * its own dedicated `--deep-sea-ink` channel, never aliased to `rock` or any
 * other fill token, so contours stay controllable independent of fills.
 */

import type { CssTokenName } from "@razzoozle/common/theme-tokens"

import {
  resolveThemeTokenColor,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"

export interface DeepSeaPalette {
  waterTop: number
  waterMid: number
  waterDeep: number
  rock: number
  rockFar: number
  bioGlow: number
  accentCyan: number
  accentViolet: number
  fishBody: number
  fishBelly: number
  predator: number
  bubble: number
  lightRay: number
  /** Dedicated contour/outline channel — never reuse a fill token here. */
  ink: number
}

/** Semantic token map for the procedural deep-sea trench scene. */
export const DEEP_SEA_PALETTE_TOKENS = {
  waterTop: "--deep-sea-water-top",
  waterMid: "--deep-sea-water-mid",
  waterDeep: "--deep-sea-water-deep",
  rock: "--deep-sea-rock",
  rockFar: "--deep-sea-rock-far",
  bioGlow: "--deep-sea-bio-glow",
  accentCyan: "--deep-sea-accent-cyan",
  accentViolet: "--deep-sea-accent-violet",
  fishBody: "--deep-sea-fish-body",
  fishBelly: "--deep-sea-fish-belly",
  predator: "--deep-sea-predator",
  bubble: "--deep-sea-bubble",
  lightRay: "--deep-sea-light-ray",
  ink: "--deep-sea-ink",
} as const satisfies Record<keyof DeepSeaPalette, CssTokenName>

export function resolveDeepSeaPalette(
  resolveColor: ThemeColorResolver = resolveThemeTokenColor,
): DeepSeaPalette {
  const entries = Object.entries(DEEP_SEA_PALETTE_TOKENS) as Array<
    [keyof DeepSeaPalette, CssTokenName]
  >
  const palette = {} as DeepSeaPalette
  for (const [key, token] of entries) {
    palette[key] = resolveColor(token)
  }
  return palette
}
