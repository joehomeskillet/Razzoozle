import type { CSSProperties } from "react"
import { useMemo } from "react"

import {
  createGardenBackgroundRecipe,
  CURRENT_GARDEN_RECIPE_VERSION,
  type GardenBackgroundRecipe,
} from "./background"
import { GARDEN_EDGE_FOLIAGE_BAND_WIDTH_PERCENT } from "./background/garden-safe-zones"
import type {
  GardenCloudPlacement,
  GardenEdgeFoliagePlacement,
} from "./background/garden-background.types"

export interface GardenBackgroundLayerProps {
  seed: number | string
  recipeVersion: number | string
}

const parseRecipeVersion = (version: number | string): number => {
  if (typeof version === "number" && Number.isFinite(version)) {
    return version
  }
  const parsed = Number.parseInt(String(version), 10)
  return Number.isFinite(parsed) ? parsed : CURRENT_GARDEN_RECIPE_VERSION
}

// Vertical bands (percent of the background-zone box), farthest first.
const CLOUD_BAND_TOP_PERCENT = 26 // below the presenter HUD row
const CLOUD_WIDTH_PERCENT = 16
const CLOUD_HEIGHT_PERCENT = 14

const DISTANT_FEATURE_TOP_PERCENT = 50
const DISTANT_FEATURE_LEFT_PERCENT = 58
const DISTANT_FEATURE_WIDTH_PERCENT = 8
const DISTANT_FEATURE_HEIGHT_PERCENT = 24
/** The outline of a small house. */
const DISTANT_FEATURE_OUTLINE = "polygon(50% 0, 100% 40%, 88% 40%, 88% 100%, 12% 100%, 12% 40%, 0 40%)"

const HORIZON_BOTTOM_PERCENT = 12
const HORIZON_HEIGHT_PERCENT = 26

/** A ridge: flat at the bottom, falling to both sides. */
const HORIZON_RADIUS = "50% 50% 0 0 / 70% 70% 0 0"

const BOUNDARY_HEIGHT_PERCENT = 12
const PICKETS = "repeating-linear-gradient(90deg, transparent 0 0.6vw, var(--flower-battle-fence) 0.6vw 2vw, transparent 2vw 2.6vw)"

const EDGE_FOLIAGE_HEIGHT_PERCENT = 26

const CatalogPlaceholder = ({
  catalogId,
  layer,
  mirrored,
  side,
  className = "",
  style,
}: {
  catalogId: string
  layer: string
  mirrored?: boolean
  side?: string
  className?: string
  style?: CSSProperties
}) => (
  <div
    data-testid={`garden-catalog-${catalogId}`}
    data-catalog-id={catalogId}
    data-layer={layer}
    data-mirrored={mirrored ? "true" : "false"}
    data-side={side}
    className={`absolute ${mirrored ? "-scale-x-100" : ""} ${className}`.trim()}
    style={style}
    aria-hidden="true"
  />
)

/**
 * Composes the recipe into opaque, absolutely-positioned zone layers (sky →
 * distant → clouds → horizon → boundary → edge-foliage, back to front via
 * DOM order). Plain shapes in the garden colours, not the artwork of the
 * PixiJS scene this stands in for. The sky is fully opaque so the app-wide
 * backdrop never shows through (WP-958B).
 */
const renderRecipe = (recipe: GardenBackgroundRecipe) => {
  const cloudSlotPercent = 100 / (recipe.clouds.length + 1)
  const leftFoliage = recipe.edgeFoliage.filter((item) => item.side === "left")
  const rightFoliage = recipe.edgeFoliage.filter((item) => item.side === "right")

  return (
    <div
      data-testid="garden-background-layer"
      data-recipe-version={recipe.recipeVersion}
      data-sky={recipe.sky}
      className="relative h-full w-full overflow-hidden"
    >
      <CatalogPlaceholder
        catalogId={recipe.sky}
        layer="sky"
        className="inset-0 bg-[var(--flower-battle-sky)]"
      />

      {recipe.distantFeature ? (
        <CatalogPlaceholder
          catalogId={recipe.distantFeature}
          layer="distant-feature"
          className="bg-[var(--flower-battle-soil)]"
          style={{
            clipPath: DISTANT_FEATURE_OUTLINE,
            top: `${DISTANT_FEATURE_TOP_PERCENT}%`,
            left: `${DISTANT_FEATURE_LEFT_PERCENT}%`,
            width: `${DISTANT_FEATURE_WIDTH_PERCENT}%`,
            height: `${DISTANT_FEATURE_HEIGHT_PERCENT}%`,
          }}
        />
      ) : null}

      {recipe.clouds.map((cloud: GardenCloudPlacement, index) => (
        <CatalogPlaceholder
          key={`cloud-${cloud.id}-${index}`}
          catalogId={cloud.id}
          layer="cloud"
          mirrored={cloud.mirrored}
          className="rounded-full bg-[var(--flower-battle-cloud)]"
          style={{
            top: `${CLOUD_BAND_TOP_PERCENT}%`,
            left: `${cloudSlotPercent * (index + 1) - CLOUD_WIDTH_PERCENT / 2}%`,
            width: `${CLOUD_WIDTH_PERCENT}%`,
            height: `${CLOUD_HEIGHT_PERCENT}%`,
          }}
        />
      ))}

      <CatalogPlaceholder
        catalogId={recipe.horizon}
        layer="horizon"
        className="inset-x-0 bg-[var(--flower-battle-hill-mid)]"
        style={{
          borderRadius: HORIZON_RADIUS,
          bottom: `${HORIZON_BOTTOM_PERCENT}%`,
          height: `${HORIZON_HEIGHT_PERCENT}%`,
        }}
      />

      <CatalogPlaceholder
        catalogId={recipe.boundary}
        layer="boundary"
        className="inset-x-0 bottom-0 bg-[var(--flower-battle-grass)]"
        style={{ height: `${BOUNDARY_HEIGHT_PERCENT}%`, backgroundImage: PICKETS }}
      />

      {leftFoliage.map((foliage: GardenEdgeFoliagePlacement, index) => (
        <CatalogPlaceholder
          key={`foliage-${foliage.id}-${index}`}
          catalogId={foliage.id}
          layer="edge-foliage"
          mirrored={foliage.mirrored}
          side={foliage.side}
          className="left-0 rounded-t-full bg-[var(--flower-battle-bush)]"
          style={{
            bottom: `${index * EDGE_FOLIAGE_HEIGHT_PERCENT}%`,
            width: `${GARDEN_EDGE_FOLIAGE_BAND_WIDTH_PERCENT}%`,
            height: `${EDGE_FOLIAGE_HEIGHT_PERCENT}%`,
          }}
        />
      ))}
      {rightFoliage.map((foliage: GardenEdgeFoliagePlacement, index) => (
        <CatalogPlaceholder
          key={`foliage-${foliage.id}-${index}`}
          catalogId={foliage.id}
          layer="edge-foliage"
          mirrored={foliage.mirrored}
          side={foliage.side}
          className="right-0 rounded-t-full bg-[var(--flower-battle-bush)]"
          style={{
            bottom: `${index * EDGE_FOLIAGE_HEIGHT_PERCENT}%`,
            width: `${GARDEN_EDGE_FOLIAGE_BAND_WIDTH_PERCENT}%`,
            height: `${EDGE_FOLIAGE_HEIGHT_PERCENT}%`,
          }}
        />
      ))}
    </div>
  )
}

/**
 * Renders a {@link GardenBackgroundRecipe} as opaque zone layers (W0 →
 * foundation fix WP-958B). Deterministic for a given seed + recipeVersion
 * pair.
 */
export const GardenBackgroundLayer = ({
  seed,
  recipeVersion,
}: GardenBackgroundLayerProps) => {
  const recipe = useMemo(
    () => createGardenBackgroundRecipe(String(seed), parseRecipeVersion(recipeVersion)),
    [seed, recipeVersion],
  )

  return renderRecipe(recipe)
}
