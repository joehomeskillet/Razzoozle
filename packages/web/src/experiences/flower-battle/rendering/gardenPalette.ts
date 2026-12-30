/**
 * Garden scene palette bound to project theme tokens (WP-PIX-05A).
 * No hardcoded production colors — every channel is a CssTokenName.
 *
 * WP-PRESENTER-3: extended with the atmospheric layer roles so the new
 * 13-layer scene graph (sky → distant hills → distant bushes → mid trees →
 * fence → grass → soil → flower teams → weather → powerup → ambient →
 * presenter hud → event banner) can resolve per-layer colors via the same
 * single token-source / theme-token resolver pipeline.
 *
 * All tokens are existing CssTokenName entries — no new design tokens are
 * introduced here. New semantic keys map to the closest existing palette
 * channel (e.g. cloud → surface, sun → accent, fence → field-cream).
 */

import { FLOWER_BATTLE_TOKEN_MAP } from "../../_core/svg-bake/configs"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"

import {
  resolveThemeTokenColor,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"

export interface GardenPalette {
  // Backdrop / sky
  sky: number
  /** Finale-Nacht deep navy (WP-SEASON-1B / SDD §14). */
  skyNight: number
  sun: number
  /** Finale-Nacht moon disc (WP-SEASON-1B / SDD §14). */
  moon: number
  cloud: number
  // Distant hills
  hillBack: number
  hillMid: number
  // Distant bushes + mid trees
  bushBack: number
  bushMid: number
  midground: number
  // Fence
  fence: number
  // Grass + soil
  grass: number
  soil: number
  soilEdge: number
  // Foreground frame
  foreground: number
  /**
   * Dedicated dark-ink contour color (WP-SEASON-1B lightning-bolt fix).
   * `foreground` resolves to the SAME green as the bush/stem tokens
   * (`--flower-battle-foreground` === `--flower-battle-bush`), so anything
   * drawn with `foreground` reads as plant-colored, not ink-colored. `ink`
   * is the dedicated `--flower-battle-ink` token -- use it for outlines/
   * strokes that must read as dark contour ink (e.g. the thunderstorm bolt).
   */
  ink: number
  // Plant visuals
  plantStem: number
  plantLeaf: number
  plantPetal: number
  // Reused compatibility aliases (preserve existing public field names)
  hillsFar: number
  hillsNear: number
  clouds: number
  // Team-meter frame on the soil lip
  teamMeterFrame: number
}

/** Semantic token map for the procedural garden (WP-PRESENTER-3 extended). */
export const GARDEN_PALETTE_TOKENS = {
  sky: "--flower-battle-sky",
  skyNight: "--flower-battle-sky-night",
  sun: "--flower-battle-sun",
  moon: "--flower-battle-moon",
  cloud: "--flower-battle-cloud",
  hillBack: "--flower-battle-hill-back",
  hillMid: "--flower-battle-hill-mid",
  bushBack: "--flower-battle-bush",
  bushMid: "--flower-battle-bush",
  midground: "--flower-battle-bush",
  fence: "--flower-battle-fence",
  grass: "--flower-battle-grass",
  soil: "--flower-battle-soil",
  soilEdge: "--flower-battle-soil",
  foreground: "--flower-battle-foreground",
  ink: "--flower-battle-ink",
  plantStem: "--flower-battle-bush",
  plantLeaf: "--flower-battle-bush",
  plantPetal: "--flower-battle-primary",
  hillsFar: "--flower-battle-hill-back",
  hillsNear: "--flower-battle-hill-mid",
  clouds: "--flower-battle-cloud",
  teamMeterFrame: "--flower-battle-ink",
} as const satisfies Record<keyof GardenPalette, CssTokenName>

/** Static palette for art prepared without a document or active theme. */
export const GARDEN_FALLBACK = {
  ink: Number.parseInt(FLOWER_BATTLE_TOKEN_MAP["--flower-battle-ink"]!.slice(1), 16),
  sun: Number.parseInt(FLOWER_BATTLE_TOKEN_MAP["--flower-battle-sun"]!.slice(1), 16),
  cloud: Number.parseInt(FLOWER_BATTLE_TOKEN_MAP["--flower-battle-cloud"]!.slice(1), 16),
  leaf: Number.parseInt(FLOWER_BATTLE_TOKEN_MAP["--flower-battle-bush"]!.slice(1), 16),
  neutralTeam: 0x808080,
  leafPeach: 0xf4a261,
  leafCoral: 0xe76f51,
  windLine: 0xfff5d1,
}

/** Blend an RGB tint toward paper white without depending on color-mix(). */
export function lightenColor(color: number, white: number): number {
  const channel = (shift: number) => Math.round(((color >> shift) & 255) * (1 - white) + 255 * white)
  return (channel(16) << 16) | (channel(8) << 8) | channel(0)
}

/** Stable team order for plot tinting (matches TEAMS / presenter slots). */
export const TEAM_PLOT_COLOR_TOKENS = [
  "--flower-battle-petal-red",
  "--flower-battle-petal-blue",
  "--flower-battle-petal-green",
  "--flower-battle-petal-yellow",
] as const satisfies readonly CssTokenName[]

export function resolveGardenPalette(
  resolveColor: ThemeColorResolver = resolveThemeTokenColor,
): GardenPalette {
  const entries = Object.entries(GARDEN_PALETTE_TOKENS) as Array<
    [keyof GardenPalette, CssTokenName]
  >
  const palette = {} as GardenPalette
  for (const [key, token] of entries) {
    palette[key] = resolveColor(token)
  }
  return palette
}

export function resolveTeamPlotColors(
  teamCount: number,
  resolveColor: ThemeColorResolver = resolveThemeTokenColor,
): number[] {
  const colors: number[] = []
  const n = Math.min(teamCount, TEAM_PLOT_COLOR_TOKENS.length)
  for (let i = 0; i < n; i += 1) {
    colors.push(resolveColor(TEAM_PLOT_COLOR_TOKENS[i]!))
  }
  return colors
}
