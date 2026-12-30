import {
  ExperienceLayer,
  ExperienceSafeArea,
  ExperienceStage,
  ExperienceViewport,
} from "../shared/stage"
import { createSeededRandom } from "../shared/random"
import { GardenBackgroundLayer } from "./GardenBackgroundLayer"
import { FlowerPlant } from "./FlowerPlant"
import { FlowerPowerupEffects } from "./FlowerPowerupEffects"
import { gardenTeamKey, plantTeamCardPropsFromTeam, PlantTeamCard } from "./PlantTeamCard"
import type { FlowerVariant } from "./flower-plant.constants"
import {
  GARDEN_SCENE_BACKGROUND_ZONE_END_PERCENT,
  GARDEN_SCENE_HUD_ZONE_END_PERCENT,
  GARDEN_SCENE_HUD_ZONE_WIDTH_PERCENT,
} from "./garden-scene-safe-zones"
import {
  getTeamSlotLayout,
  TEAM_SLOT_MAX_TEAMS,
  type TeamSlotViewport,
} from "./garden-team-slot-layout"
import type { FlowerBattleTeamState } from "./flower-battle-scene.types"

const FLOWER_VARIANTS: FlowerVariant[] = ["round", "tulip", "sun", "bell"]
export const MAX_TEAMS = 4
export const MIN_TEAMS = 2
/**
 * Hard upper cap mirrors `garden-team-slot-layout.TEAM_SLOT_MAX_TEAMS`.
 * The DOM scene renders ALL teams from the wire (per SDD §20.3 grid
 * fallback); this constant is kept as the public-contract constant other
 * modules import and as the same defensive ceiling the layout function uses.
 */
export const TEAM_SLOT_HARD_CAP = TEAM_SLOT_MAX_TEAMS

export interface FlowerGardenSceneProps {
  /** Wire seed is a String (server CSPRNG, WP-939A) — number kept for legacy callers. */
  seed: number | string
  /** Wire recipeVersion is a number; string kept for legacy callers. */
  recipeVersion: number | string
  teams: FlowerBattleTeamState[]
  className?: string
  /** Optional explicit viewport override (tests). Defaults to a sane non-zero fallback. */
  staticMode?: boolean
  viewport?: TeamSlotViewport
}

const variantForTeam = (seed: number | string, index: number): FlowerVariant => {
  const rng = createSeededRandom(`${seed}-plant-${index}`)
  const variantIndex = Math.floor(rng() * FLOWER_VARIANTS.length)
  return FLOWER_VARIANTS[variantIndex] ?? "round"
}

const DEFAULT_VIEWPORT: TeamSlotViewport = { width: 1024, height: 768 }

/**
 * FlowerGardenScene — deterministic garden stage for Flower Battle presenter
 * display (WP-937). It stands in when Pixi cannot start. Composes Experience Kit
 * stage layers with vertical safe zones: hud (0–16 %), background (down to
 * 64 %), actors (from the hud to the bottom: plants reach into the sky).
 * Every layer fills the scene, so the percentages have a height to refer to.
 *
 * WP-958D: a single opaque full-scene fill sits behind all zones so the scene
 * is opaque edge to edge. It is the meadow below the scenery of
 * GardenBackgroundLayer.
 *
 * WP-D-1 (SDD §20.3): team slots are positioned by
 * `getTeamSlotLayout(teamCount, viewport)` — 2 teams = two large slots,
 * 3 teams = three equal slots, 4 teams = one row, 5+ = deterministic grid
 * fallback, 0 teams = empty. Positions are stable for equal teamCount so
 * React reuses existing DOM nodes across re-renders.
 *
 * SDD §30 (probe-v3): each slot div carries test-only `data-team-id` +
 * `data-plant-stage` attributes so DOM-based probes can cross-check the
 * rendered plant against the normalized state without inspecting the SVG
 * internals. `data-team-id` mirrors `team.name` (the wire team identifier)
 * for forward compatibility if the type ever gains a separate id field.
 */
export const FlowerGardenScene = ({
  seed,
  recipeVersion,
  teams,
  className = "",
  viewport,
  staticMode = false,
}: FlowerGardenSceneProps) => {
  // Per SDD §20.3: render ALL teams in a grid fallback for unexpected
  // counts. The cap-at-4 behaviour of WP-937 is replaced by the layout
  // function's defensive ceiling.
  const visibleTeams = teams
  // WP-958D: a sparse game (0–1 teams, i.e. below the normal MIN_TEAMS
  // minimum) gives a single flex-1 slot almost the full row width, and the
  // plant's aspect-preserving svg scaling then grows to fill it (~55 % of the
  // screen live). Sparse slots get a responsive container-relative max width
  // (~the per-slot width of a normal 3-team game) so a lone plant renders at
  // intentional, multi-team-comparable scale. Normal 2–4 team layouts keep
  // their uncapped flex-1 sizing — the cap must not shrink them.
  const isSparseTeamLayout = visibleTeams.length < MIN_TEAMS
  const slots = getTeamSlotLayout(
    visibleTeams.length,
    viewport ?? DEFAULT_VIEWPORT,
  )

  return (
    <ExperienceViewport
      className={`@container min-h-0 w-full ${className}`.trim()}
    >
      <ExperienceStage className="relative h-full w-full">
        <div
          data-testid="flower-garden-scene"
          data-seed={seed}
          data-recipe-version={recipeVersion}
          data-team-count={visibleTeams.length}
          className="relative h-full w-full"
        >
          <div
            data-testid="garden-scene-backdrop"
            className="absolute inset-0 bg-[var(--flower-battle-grass)]"
            aria-hidden="true"
          />
          <ExperienceSafeArea className="relative h-full w-full">
            <ExperienceLayer name="hud" className="pointer-events-none absolute inset-0">
              <div
                data-testid="garden-zone-hud"
                className="w-full"
                style={{ height: `${GARDEN_SCENE_HUD_ZONE_WIDTH_PERCENT}%` }}
                aria-hidden="true"
              />
            </ExperienceLayer>

            <ExperienceLayer name="background" className="absolute inset-0">
              <div
                data-testid="garden-zone-background"
                className="w-full overflow-hidden"
                style={{ height: `${GARDEN_SCENE_BACKGROUND_ZONE_END_PERCENT}%` }}
              >
                <GardenBackgroundLayer seed={seed} recipeVersion={recipeVersion} />
              </div>
            </ExperienceLayer>

            <ExperienceLayer name="actors" className="absolute inset-0">
              <div
                data-testid="garden-zone-actors"
                data-slot-count={slots.length}
                className="absolute inset-x-0 bottom-0"
                style={{ top: `${GARDEN_SCENE_HUD_ZONE_END_PERCENT}%` }}
              >
                {slots.map((slot) => {
                  const team = visibleTeams[slot.index]
                  if (!team) return null
                  const cardProps = plantTeamCardPropsFromTeam(
                    team,
                    slot.index,
                  )
                  return (
                    <div
                      key={team.name}
                      data-testid={`garden-team-slot-${slot.index}`}
                      data-team-name={team.name}
                      // SDD §30 probe-v3: test-only attributes expose the
                      // normalized state (teamId + growthStage) on the
                      // rendered slot so DOM probes can cross-check
                      // getTeamSlotLayout output against the live roster.
                      data-team-id={team.name}
                      data-plant-stage={team.growthStage}
                      data-slot-x={slot.xPercent}
                      data-slot-y={slot.yPercent}
                      data-slot-w={slot.widthPercent}
                      data-slot-h={slot.heightPercent}
                      className={`plant-team-slot absolute isolate flex flex-col items-center justify-end ${
                        isSparseTeamLayout ? "max-w-[26cqw]" : ""
                      }`.trim()}
                      style={{
                        left: `${slot.xPercent}%`,
                        top: `${slot.yPercent}%`,
                        width: `${slot.widthPercent}%`,
                        height: `${slot.heightPercent}%`,
                      }}
                    >
                      <div
                        data-testid={`garden-plant-stage-${slot.index}`}
                        className="plant-stage relative flex min-h-0 w-full flex-1 items-end justify-center"
                      >
                        <FlowerPlant
                          staticMode={staticMode}
                          variant={variantForTeam(seed, slot.index)}
                          teamColor={gardenTeamKey(team.name, slot.index)}
                          growthStage={team.growthStage}
                        />
                        <FlowerPowerupEffects staticMode={staticMode} activeEffects={team.effects} />
                      </div>
                      <div
                        data-testid={`garden-plant-team-card-wrap-${slot.index}`}
                        className="plant-team-card-wrap mt-2 w-full max-w-[clamp(10.5rem,22vw,30rem)]"
                      >
                        <PlantTeamCard {...cardProps} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </ExperienceLayer>
          </ExperienceSafeArea>
        </div>
      </ExperienceStage>
    </ExperienceViewport>
  )
}
