/**
 * Experience-specific SVG bake configurations (token maps + raster budgets).
 * Extracted from hardcoded values in flower-battle/assets/loadGardenSceneAssets.ts
 */

import type { RasterBudgetEntry, TokenSubstitutionMap } from "./types"

/**
 * Flower Battle token map (from original contract + loadGardenSceneAssets.ts:227–252)
 */
export const FLOWER_BATTLE_TOKEN_MAP: TokenSubstitutionMap = {
  // Longer patterns first to avoid partial matches
  "--flower-battle-sky": "#c9eaef", // Sky base
  "--flower-battle-cloud": "#fefbf2", // Cloud white
  "--flower-battle-hill-back": "#d5d962", // Hill background
  "--flower-battle-hill-mid": "#80a72d", // Hill middle
  "--flower-battle-bush": "#59832c", // Bush green
  "--flower-battle-fence": "#fefbf2", // Fence wood
  "--flower-battle-grass": "#d5d962", // Grass green
  "--flower-battle-soil": "#7e4f2c", // Soil brown
  "--flower-battle-foreground": "#59832c", // Foreground dark
  "--flower-battle-primary": "#0C3149", // Primary accent
  "--flower-battle-sun": "#f9b20b", // Sun yellow
  "--flower-battle-ink": "#242236", // Ink dark brown
  "--flower-battle-cream": "#fefbf2", // Cream beige
  "--sky-color-": "#c9eaef", // Sky color fallback
  "--status-pending-bg": "#fef3c7", // Status pending
  "--status-online-text": "#166534", // Status online
  "--line": "#D0DBDF", // Generic line stroke
}

/**
 * Pyramid token map (from contract/pyramid-maya-design.md §3 + client-contract.md §1)
 */
export const PYRAMID_TOKEN_MAP: TokenSubstitutionMap = {
  // Longer patterns first
  "--pyramid-sky-horizon": "#cfe8b5", // Sky horizon gradient
  "--pyramid-jungle-far": "#2e6f4e", // Jungle far layer
  "--pyramid-jungle-mid": "#3f8a5a", // Jungle mid layer
  "--pyramid-jungle-near": "#256242", // Jungle near layer
  "--pyramid-stone-deep": "#8a5527", // Pyramid stone deep
  "--pyramid-stone-shade": "#b0763a", // Pyramid stone shade
  "--pyramid-stone": "#d9a15b", // Pyramid stone main
  "--pyramid-glyph": "#7a4a2b", // Glyph overlay
  "--pyramid-torch": "#ff7b3d", // Torch accent
  "--pyramid-gold": "#e9b949", // Gold accent
  "--pyramid-jade": "#57c4a3", // Jade accent
  "--pyramid-sun": "#ffd166", // Sun
  "--pyramid-sky": "#7fd4c5", // Sky main
  "--pyramid-ink": "#2b1a12", // Ink dark
}

/**
 * Flower Battle raster budget (scale-to-fit heuristic: ×3 DPR, capped at 2048)
 * Rules tested in order of specificity (longest/most-specific first).
 */
export const FLOWER_BATTLE_RASTER_BUDGET: readonly RasterBudgetEntry[] = [
  // Plant parts: fixed minimal resolutions
  { aliasPattern: "plant_stem_01", fixedSize: { width: 256, height: 512 } },
  { aliasPattern: "plant_pot_01", fixedSize: { width: 256, height: 512 } },

  // Fluent-derived production plants: max-side 1024
  {
    aliasPattern: (alias) => /^plant_\w+_0[1-5]$/.test(alias),
    maxSide: 1024,
  },

  // Plant heads: fixed 512×512
  {
    aliasPattern: (alias) =>
      alias.startsWith("plant_head_") || alias.startsWith("face_"),
    fixedSize: { width: 512, height: 512 },
  },

  // Plant leaf: 256–512 range
  {
    aliasPattern: "plant_leaf_01",
    maxSide: 512, // Max side of viewBox scaled
  },

  // Background trees: ×3 DPR on ~280 display px, capped at 2048
  { aliasPattern: "bg_tree_", maxSide: Math.min(280 * 3, 2048) },

  // Vendor grass (premium 6× budget for specific aliases)
  {
    aliasPattern: (alias) =>
      alias === "env_grass_detail_04" ||
      alias === "env_grass_detail_05" ||
      alias === "env_grass_detail_06",
    maxSide: Math.min(73 * 6, 2048),
  },

  // Grass tufts: ×3 DPR on ~73 display px
  { aliasPattern: "env_grass_detail_", maxSide: Math.min(73 * 3, 2048) },

  // Mushrooms: ×3 DPR on ~60 display px
  { aliasPattern: "env_mushroom_", maxSide: Math.min(60 * 3, 2048) },

  // Sun: ×3 DPR on 160 display px
  { aliasPattern: "bg_sun_glow", maxSide: Math.min(160 * 3, 2048) },

  // Clouds: capped at 768 (soft background, don't need full sharpness)
  { aliasPattern: "bg_cloud_", maxSide: 768 },

  // Particle effects (fallback)
  { aliasPattern: "env_", maxSide: Math.min(100 * 3, 2048) },

  // Fallback: conservative default
  { aliasPattern: "", maxSide: 512 },
]

/**
 * Pyramid raster budget (scale-based on asset role and frame-map coordinates).
 * Figure assets (figure_*) are preserved at native 768×768 to match frame-map
 * bounding boxes defined in climber-figure-aliases.ts. Other assets scaled per role.
 */
export const PYRAMID_RASTER_BUDGET: readonly RasterBudgetEntry[] = [
  // Vendor figure sheets (768×768 native, frame-mapped regions).
  // Preserve native size so frame coordinates in climber-figure-aliases.ts remain valid.
  { aliasPattern: "figure_", fixedSize: { width: 768, height: 768 } },

  // Full-bleed vendor scene backdrop (pyramid-scene-bg.png, 1920×1080 native).
  // Preserve native size — the 512px fallback below would blur/downscale the
  // whole logical canvas (same class of bug the figure_ rule above guards
  // against, see WP pyfix-5).
  { aliasPattern: "structure_", fixedSize: { width: 1920, height: 1080 } },

  // Pyramid layers + decorations
  { aliasPattern: "pyramid_", maxSide: Math.min(512 * 3, 2048) },
  { aliasPattern: "glyph_", maxSide: Math.min(256 * 3, 2048) },
  { aliasPattern: "jungle_", maxSide: Math.min(300 * 3, 2048) },
  { aliasPattern: "", maxSide: 512 }, // Fallback
]
