/**
 * Flower Battle procedural rendering core (WP-PIX-05A).
 * Public surface for host injection via attachOptions.createScene.
 */

export {
  createGardenScene,
  LAYER_LABELS,
  type CreateGardenSceneOptions,
  type GardenSceneSnapshot,
  type GardenSceneTeamSnapshot,
  type ProceduralGardenScene,
} from "./GardenScene"

export {
  fitLogicalViewport,
  GARDEN_LOGICAL_HEIGHT,
  GARDEN_LOGICAL_WIDTH,
  type LetterboxTransform,
} from "./gardenViewport"

export {
  computePlotAnchors,
  MAX_PLOT_TEAMS,
  MIN_PLOT_TEAMS,
  normalizePlotTeamCount,
  type PlotAnchor,
} from "./plotAnchors"

export {
  GARDEN_PALETTE_TOKENS,
  resolveGardenPalette,
  resolveTeamPlotColors,
  TEAM_PLOT_COLOR_TOKENS,
  type GardenPalette,
} from "./gardenPalette"

export {
  cssColorToPixiNumber,
  resolveThemeTokenColor,
  THEME_TOKEN_COLOR_ERROR,
  ThemeTokenColorError,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"

export { DummyPlantView } from "./DummyPlantView"

export {
  createTeamFlower,
  updateTeamFlower,
  TEAM_COLOR_TOKENS,
  TEAM_FLOWER_TEAM_IDS,
  TEAM_FLOWER_GROWTH_STAGES,
  type ActivePlantEffect,
  type CreateTeamFlowerOptions,
  type GrowthStage,
  type PlantFace,
  type TeamColorToken,
  type TeamFlowerInstance,
  type TeamFlowerViewport,
  type TeamId,
} from "./teamFlowerFactory"

export {
  FLOWER_HEAD_BASE_DIAMETER_PX,
  STAGE_HEAD_RATIO,
  STAGE_HEIGHT_FACTOR,
  STAGE_LEAF_COUNT,
} from "./flowerHeads"

export {
  TeamPlantPlot,
  useTeamPlantPlot,
  type TeamPlantPlotHandle,
  type TeamPlantPlotProps,
  type TeamPlantSlotSpec,
} from "./TeamPlantPlot"

export {
  POWERUP_EFFECT_ASSET_PATHS,
  POWERUP_EFFECT_KINDS,
  POWERUP_EFFECT_PALETTE_TOKENS,
  POWERUP_EFFECT_TEST_PALETTE,
  GardenPowerupEffectController,
  PowerupEffectController,
  isPowerupEffectKind,
  resolvePowerupEffectPalette,
  type PowerupEffectKind,
  type PowerupEffectPalette,
  type GardenPowerupEffectControllerOptions,
  type PowerupEffectControllerOptions,
} from "./PowerupEffectController"
