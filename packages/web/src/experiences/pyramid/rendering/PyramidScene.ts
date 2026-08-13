/**
 * Procedural PixiJS v8 pyramid scene (Pyramid Maya scene, Task C2).
 *
 * - One stable root Container with the layer stack (pyramidLayers.ts).
 * - Fixed logical viewport + cover-fit on construction.
 * - Team climber slots keyed by teamId, index/identity-reused — updateSnapshot
 *   mutates existing objects, never remounts (pattern: TrenchScene.ts).
 * - Edge triggers (step increase / rank change / pose flank) fire only on real
 *   transitions, never per snapshot.
 * - reducedMotion disables every eased FX.
 *
 * Pattern sources: deep-sea/rendering/TrenchScene.ts (snapshot diffing,
 * edge-trigger guards, ticker discipline, destroy order).
 */

import { Container } from "pixi.js"
import type { Texture } from "pixi.js"

import type {
  PyramidBackground,
  PyramidTeamState,
} from "@razzoozle/common/types/game/experience"
import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"

import { fitLogicalViewport } from "../../_core/viewport"
import {
  resolveThemeTokenColor,
  type ThemeColorResolver,
} from "../../_core/color/resolveThemeColor"
import { resolvePyramidPalette, type PyramidPalette } from "./pyramidPalette"
import {
  createPyramidLayers,
  PYRAMID_LOGICAL_HEIGHT,
  PYRAMID_LOGICAL_WIDTH,
  PYRAMID_LAYER_LABELS,
  type PyramidLayerSet,
} from "./pyramidLayers"
import { createClimberSlots, type ClimberPose } from "./climberSlots"
import type { ClimberFigureMode } from "./ClimberView"
import {
  ClimberReactionController,
  syncClimberTransform,
} from "./climberReaction"
import { createClimbDustPool, type DustPool } from "./climberDustEffect"
import {
  createCelebrationSparklePool,
  type CelebrationPool,
} from "./climberCelebrationEffect"
import {
  terraceYForStep,
  terraceYForProportionalStep,
  laneXForTeamSlot,
  backdropTerraceYForStep,
  backdropTerraceYForProportionalStep,
  backdropLaneXForStep,
  backdropLaneXForProportionalStep,
} from "./stepMath"
import type {
  PyramidSceneLoadedAssets,
  PyramidFigureTextures,
} from "../assets/loadPyramidSceneAssets"
import type { PyramidFigureAssetAlias } from "../assets/climber-figure-aliases"
import type { AtmosphereQuality } from "../../_core/atmosphere"
import {
  createPyramidAtmosphere,
  type BoundPyramidAtmosphere,
} from "./atmosphere/PyramidAtmosphereController"

import {
  createPickupsController,
  type PyramidPickupsController,
} from "./pyramid-pickups.controller"
import { createSeededRandom } from "../../_core/random"
import {
  PresenterHud,
  createPyramidHudEntries,
} from "../../_core/presenter-hud"
export type { ClimberPose } from "./climberSlots"

/**
 * Wire value of the terminal experience phase — hand-mirrored from
 * `rust/protocol/src/experience.rs`'s `ExperiencePhase::GameComplete`
 * (`#[serde(rename_all = "snake_case")]`, so the JSON value is snake_case,
 * not the enum's PascalCase spelling). The pyramid's one game-end moment
 * (Design §5, WP pyrfin-1) — `phase` was never read here before.
 */
const GAME_COMPLETE_PHASE = "game_complete"

/**
 * Translate PyramidFigureTextures (loader output) to PyramidFigureAssetAlias map
 * for ClimberView consumption. Maps loader field names to asset alias keys.
 */
function translateFigureTextures(
  figures: PyramidFigureTextures | undefined,
): Partial<Record<PyramidFigureAssetAlias, Texture>> | undefined {
  if (!figures) return undefined

  const result: Partial<Record<PyramidFigureAssetAlias, Texture>> = {}

  if (figures.climberPose) result.figur_climber_pose = figures.climberPose
  if (figures.chiefDancer) result.figur_chief_dancer = figures.chiefDancer
  if (figures.rainDancer) result.figur_rain_dancer = figures.rainDancer
  if (figures.mayaClimberIdleRed)
    result.maya_climber_idle_red = figures.mayaClimberIdleRed
  if (figures.mayaClimberIdleBlue)
    result.maya_climber_idle_blue = figures.mayaClimberIdleBlue
  if (figures.mayaClimberIdleGreen)
    result.maya_climber_idle_green = figures.mayaClimberIdleGreen
  if (figures.mayaClimberIdleYellow)
    result.maya_climber_idle_yellow = figures.mayaClimberIdleYellow
  if (figures.mayaClimberClimbRed)
    result.maya_climber_climb_red = figures.mayaClimberClimbRed
  if (figures.mayaClimberClimbBlue)
    result.maya_climber_climb_blue = figures.mayaClimberClimbBlue
  if (figures.mayaClimberClimbGreen)
    result.maya_climber_climb_green = figures.mayaClimberClimbGreen
  if (figures.mayaClimberClimbYellow)
    result.maya_climber_climb_yellow = figures.mayaClimberClimbYellow
  if (figures.mayaClimberCelebrateRed)
    result.maya_climber_celebrate_red = figures.mayaClimberCelebrateRed
  if (figures.mayaClimberCelebrateBlue)
    result.maya_climber_celebrate_blue = figures.mayaClimberCelebrateBlue
  if (figures.mayaClimberCelebrateGreen)
    result.maya_climber_celebrate_green = figures.mayaClimberCelebrateGreen
  if (figures.mayaClimberCelebrateYellow)
    result.maya_climber_celebrate_yellow = figures.mayaClimberCelebrateYellow
  if (figures.mayaMaskRed) result.maya_mask_red = figures.mayaMaskRed
  if (figures.mayaMaskBlue) result.maya_mask_blue = figures.mayaMaskBlue
  if (figures.mayaMaskGreen) result.maya_mask_green = figures.mayaMaskGreen
  if (figures.mayaMaskYellow) result.maya_mask_yellow = figures.mayaMaskYellow
  if (figures.mayaClimberMaskedIdleRed)
    result.maya_climber_masked_idle_red = figures.mayaClimberMaskedIdleRed
  if (figures.mayaClimberMaskedIdleBlue)
    result.maya_climber_masked_idle_blue = figures.mayaClimberMaskedIdleBlue
  if (figures.mayaClimberMaskedIdleGreen)
    result.maya_climber_masked_idle_green = figures.mayaClimberMaskedIdleGreen
  if (figures.mayaClimberMaskedIdleYellow)
    result.maya_climber_masked_idle_yellow = figures.mayaClimberMaskedIdleYellow
  if (figures.mayaClimberMaskedClimbRed)
    result.maya_climber_masked_climb_red = figures.mayaClimberMaskedClimbRed
  if (figures.mayaClimberMaskedClimbBlue)
    result.maya_climber_masked_climb_blue = figures.mayaClimberMaskedClimbBlue
  if (figures.mayaClimberMaskedClimbGreen)
    result.maya_climber_masked_climb_green = figures.mayaClimberMaskedClimbGreen
  if (figures.mayaClimberMaskedClimbYellow)
    result.maya_climber_masked_climb_yellow =
      figures.mayaClimberMaskedClimbYellow
  if (figures.mayaClimberMaskedCelebrateRed)
    result.maya_climber_masked_celebrate_red =
      figures.mayaClimberMaskedCelebrateRed
  if (figures.mayaClimberMaskedCelebrateBlue)
    result.maya_climber_masked_celebrate_blue =
      figures.mayaClimberMaskedCelebrateBlue
  if (figures.mayaClimberMaskedCelebrateGreen)
    result.maya_climber_masked_celebrate_green =
      figures.mayaClimberMaskedCelebrateGreen
  if (figures.mayaClimberMaskedCelebrateYellow)
    result.maya_climber_masked_celebrate_yellow =
      figures.mayaClimberMaskedCelebrateYellow

  return Object.keys(result).length > 0 ? result : undefined
}

export interface CreatePyramidSceneOptions {
  /** Inject a fully resolved palette (tests); defaults to live theme tokens. */
  palette?: PyramidPalette
  resolveColor?: ThemeColorResolver
  reducedMotion?: boolean
  /** Atmosphere pool tier forwarded to createPyramidAtmosphere. Omitted defaults to 'high'. */
  quality?: AtmosphereQuality
  /** Inject preloaded vendor assets; without it, scene renders procedurally. */
  assets?: PyramidSceneLoadedAssets
  /**
   * Climber figure render mode forwarded to ClimberView via climberSlots.
    * Defaults to 'masked' (mayamask-2 production). 'sprite' uses pose-
   * dependent whole-body sprites (mayafig-3). 'vector' forces the closed-shape
   * fallback regardless of available sprite sheets. Frozen at construction;
   * the stepCount-triggered rebuild reuses the same value.
   */
  figureMode?: ClimberFigureMode
}

export interface PyramidSceneSnapshot {
  teamSteps: PyramidTeamState[]
  stepCount: number
  background: PyramidBackground
  /** Experience phase (wire values: `rust/protocol/src/experience.rs`'s `ExperiencePhase`, snake_case). Drives the game-end celebration (Design §5, WP pyrfin-1) — never moves climbers itself. */
  phase?: string
}

export interface PyramidSceneE2EIdentity {
  /** Monotonic counter incremented on every applied `updateSnapshot`. */
  revision: number
  /** Team ids in snapshot order (parallel to the climber slot roster). */
  teamIds: readonly string[]
  /** Layer container labels in z-order (mirrors PYRAMID_LAYER_LABELS). */
  layerLabels: readonly string[]
}

export interface PyramidScene {
  readonly root: Container
  updateSnapshot(snapshot: PyramidSceneSnapshot): void
  getE2EIdentity(): PyramidSceneE2EIdentity
  /** True when every climber slot's edge-triggered FX has settled. */
  areClimbersSettled(): boolean
  destroy(): void
}

/**
 * Minimal Pixi Application surface this scene depends on. Structural
 * subset so tests can inject a lightweight fake (same idiom as
 * TrenchScene's `TrenchPixiApplicationHandle`, kept local here so
 * pyramid stays decoupled from other experiences).
 */
export interface PyramidPixiApplicationHandle {
  readonly renderer?: {
    readonly width: number
    readonly height: number
  }
  readonly stage?: {
    addChild: (child: Container) => unknown
  }
  readonly ticker?: {
    add?: (fn: (ticker: { deltaTime: number }) => void) => void
    remove?: (fn: (ticker: { deltaTime: number }) => void) => void
  }
}

/** Mirrors `pyramidLayers.ts`'s `hasUsableTexture` — kept local, no shared export exists yet. */
function isUsableTexture(texture: Texture | undefined): boolean {
  return texture != null && texture.width > 0 && texture.height > 0
}

export function createPyramidScene(
  app: PyramidPixiApplicationHandle,
  options: CreatePyramidSceneOptions = {},
): PyramidScene {
  const palette = options.palette ?? resolvePyramidPalette()
  const resolveColor = options.resolveColor ?? resolveThemeTokenColor
  const reducedMotion = options.reducedMotion ?? false
  const quality: AtmosphereQuality = options.quality ?? "high"
  const figureMode: ClimberFigureMode = options.figureMode ?? "masked"
  // Fixed for the scene's lifetime (assets never change after construction,
  // pyr-p5-c precedent) — when the scene backdrop is active, climbers snap
  // to its painted stair edges (stepMath.ts backdrop* pair) instead of the
  // procedural pyramid's own terrace positions (WP pybg-2).
  const useBackdropStepMath = isUsableTexture(
    options.assets?.layers.sceneBackdrop,
  )

  const root = new Container()
  root.label = "pyramid-root"

  // Build layer stack with stepCount = 0 initially; will rebuild on first snapshot.
  let layers: PyramidLayerSet = createPyramidLayers(
    palette,
    0,
    options.assets?.layers,
  )
  for (const layer of layers.ordered) {
    root.addChild(layer)
  }
  // Presenter standings strip (WP #1380) — remounted after stepCount rebuilds.
  const hud = new PresenterHud({
    sceneName: "pyramid",
    width: PYRAMID_LOGICAL_WIDTH,
    height: PYRAMID_LOGICAL_HEIGHT,
    bgColor: palette.skyHorizon,
    // Hierarchy (WP-15 / #1380): jade is the readable primary on light
    // horizon chips; gold is border accent only (brighter, not body text).
    textColor: palette.jade,
    accentColor: palette.gold,
    valueFormat: "Step %d",
  })
  hud.mount(layers.presenterHud)
  app.stage?.addChild(root)

  const rendererWidth = app.renderer?.width ?? PYRAMID_LOGICAL_WIDTH
  const rendererHeight = app.renderer?.height ?? PYRAMID_LOGICAL_HEIGHT
  const letterbox = fitLogicalViewport(
    rendererWidth,
    rendererHeight,
    PYRAMID_LOGICAL_WIDTH,
    PYRAMID_LOGICAL_HEIGHT,
  )
  root.scale.set(letterbox.scale)
  root.position.set(letterbox.offsetX, letterbox.offsetY)

  // Climber slot manager
  let climberManager = createClimberSlots(
    layers.teamClimbers,
    palette,
    resolveColor,
    translateFigureTextures(options.assets?.figures),
    figureMode,
    reducedMotion,
  )

  // Atmosphere controller
  let atmosphere: BoundPyramidAtmosphere = createPyramidAtmosphere({
    sky: layers.sky,
    pyramid: layers.pyramid,
    glyphDecor: layers.glyphDecor,
    jungleForeground: layers.jungleForeground,
    palette,
    quality,
    reducedMotion,
    stepCount: 0, // will be updated on first snapshot
    useBackdropStepMath,
  })


  // ─────────────────────────────────────────────────────────────────────────
  // Particles layer content (pyr-p3-a2-Politur: torch/treasure z-order finalized)
  //
  // The layer-particles container holds three child pools, each with fixed
  // z-order (creation order = draw order in Pixi). From back to front:
  //
  // 1. dustPool: Ambient foot-landing dust puffs
  //    - Triggered on climber landing (reaction.consumeLanded() edge).
  //    - Small, rapid fade-out particles.
  //    - Should appear behind celebration effects + pickups.
  //
  // 2. celebrationPool: Winner sparkle burst (game-end accent, pyr-fin-1)
  //    - Only fires when phase flips to GAME_COMPLETE_PHASE + rank === 1.
  //    - Medium-lifetime celebratory burst.
  //    - Overlays dust but sits behind interactive pickups.
  //
  // 3. pickups: Collectable item sprites on fixed terraces (pyr-items-render)
  //    - Deterministic positions (seeded).
  //    - Interactive (collected on proximity).
  //    - Front-most for occlusion of particles.
  //
  // Rationale: Ambient < celebratory < interactive maintains visual hierarchy
  // and touch/click target clarity.
  // ─────────────────────────────────────────────────────────────────────────

  // Foot-landing dust puff pool (Design finding #4 — layer-particles was
  // mounted but never fed a child).
  let dustPool: DustPool = createClimbDustPool(
    layers.particles,
    palette,
    quality,
  )

  // Winner sparkle burst pool — the finale accent (Design §5, WP pyrfin-1),
  // same lifecycle/parent layer as dustPool.
  let celebrationPool: CelebrationPool = createCelebrationSparklePool(
    layers.particles,
    palette,
    quality,
  )

  // Item pickups on fixed terraces (WP items-render)
  let pickups: PyramidPickupsController = createPickupsController({
    container: layers.particles,
    palette,
    reducedMotion,
    random: createSeededRandom(Date.now()),
  })

  let lastTeamIds: string[] = []
  let latestTeamSteps: PyramidTeamState[] = []
  let destroyed = false
  let revision = 0
  let animationNowMs = 0
  let lastStepCount = 0
  // Edge-triggered game-end detection (Design §5 Prinzip 2 — flanked, never
  // per-frame). `undefined` until the first snapshot lands.
  let lastPhase: string | undefined

  // Track last state per team for edge triggers
  const lastTeamStates = new Map<
    string,
    {
      step: number
      rank: number
      pose: ClimberPose
      lastRatio: number | undefined
    }
  >()
  // Glide + pose-moment + miss-wobble per team (Design §5 finding #1/#2/#3).
  // Pure numeric state (no Pixi refs) — survives a stepCount-triggered
  // climberManager rebuild untouched, unlike the Pixi-backed pools above.
  const teamReactions = new Map<string, ClimberReactionController>()

  const onTick = (ticker: { deltaTime: number }): void => {
    if (destroyed) return
    const deltaMs = Math.min(50, Math.max(0, ticker.deltaTime * (1000 / 60)))
    animationNowMs += deltaMs

    atmosphere.update(deltaMs)

    for (const [teamId, reaction] of teamReactions) {
      reaction.update(deltaMs)
      const slot = climberManager.get(teamId)
      if (slot) {
        syncClimberTransform(slot, reaction)
        slot.view.updateTweens(animationNowMs)
      }
      if (reaction.consumeLanded() && !reducedMotion) {
        dustPool.burst(reaction.positionX(), reaction.positionY())
      }
    }
    dustPool.update(deltaMs)
    celebrationPool.update(deltaMs)

    // Update item pickups on fixed terraces
    pickups.update({
      deltaMs,
      teamStates: latestTeamSteps,
      stepCount: lastStepCount,
      useBackdropStepMath,
    })
  }
  app.ticker?.add?.(onTick)

  const scene: PyramidScene = {
    get root() {
      return root
    },

    updateSnapshot(snapshot: PyramidSceneSnapshot): void {
      if (destroyed) return

      const teamSteps = snapshot.teamSteps
      const stepCount = snapshot.stepCount

      // Game-end flank (Design §5, WP pyrfin-1) — fires exactly once, the
      // update the phase first reads `game_complete`. Ranks are dense
      // (pyramid_display.rs `rank: idx + 1`), so exactly one team has rank 1.
      const isGameCompleteEdge =
        snapshot.phase === GAME_COMPLETE_PHASE &&
        lastPhase !== GAME_COMPLETE_PHASE
      if (isGameCompleteEdge) {
        fireFeedback("game-win")
      }

      // Rebuild layer stack if stepCount changed
      if (stepCount !== lastStepCount && stepCount > 0) {
        const oldLayers = layers
        layers = createPyramidLayers(palette, stepCount, options.assets?.layers)

        // Re-parent climbers to new layer stack
        climberManager.destroy()

        // Destroy old atmosphere (it holds graphics in old layers)
        atmosphere.destroy()

        // Destroy old dust pool (its Graphics live in the old particles layer)
        dustPool.destroy()

        // Destroy old celebration pool (same reason — old particles layer)
        celebrationPool.destroy()

        // Destroy old pickups
        pickups.destroy()

        // Remove old layers and add new ones
        for (const layer of oldLayers.ordered) {
          if (layer.parent === root) {
            root.removeChild(layer)
          }
        }

        for (const layer of layers.ordered) {
          root.addChild(layer)
        }

        // Reinstantiate climber manager with new layers
        climberManager = createClimberSlots(
          layers.teamClimbers,
          palette,
          resolveColor,
          translateFigureTextures(options.assets?.figures),
          figureMode,
          reducedMotion,
        )

        // Reinstantiate atmosphere with new layers
        atmosphere = createPyramidAtmosphere({
          sky: layers.sky,
          pyramid: layers.pyramid,
          glyphDecor: layers.glyphDecor,
          jungleForeground: layers.jungleForeground,
          palette,
          quality,
          reducedMotion,
          stepCount,
          useBackdropStepMath,
        })

        // Reinstantiate dust pool against the new particles layer
        dustPool = createClimbDustPool(layers.particles, palette, quality)

        // Reinstantiate celebration pool against the new particles layer
        celebrationPool = createCelebrationSparklePool(
          layers.particles,
          palette,
          quality,
        )

        // Reinstantiate pickups against the new particles layer
        pickups = createPickupsController({
          container: layers.particles,
          palette,
          reducedMotion,
          random: createSeededRandom(Date.now()),
        })

        // Reparent HUD graphics onto the rebuilt presenter-hud layer.
        hud.mount(layers.presenterHud)

        lastStepCount = stepCount
      }

      // Reconcile team roster
      climberManager.reconcile(
        teamSteps.map((t) => ({ teamId: t.teamId, name: t.name })),
      )

      // Update climber positions, poses, and trigger edge effects
      for (let slotIndex = 0; slotIndex < teamSteps.length; slotIndex++) {
        const team = teamSteps[slotIndex]!
        const slot = climberManager.get(team.teamId)
        if (!slot) continue

        const y = useBackdropStepMath
          ? team.proportionalStep !== undefined
            ? backdropTerraceYForProportionalStep(
                team.proportionalStep,
                stepCount,
              )
            : backdropTerraceYForStep(team.step, stepCount)
          : team.proportionalStep !== undefined
            ? terraceYForProportionalStep(team.proportionalStep, stepCount)
            : terraceYForStep(team.step, stepCount)

        const x = useBackdropStepMath
          ? team.proportionalStep !== undefined
            ? backdropLaneXForProportionalStep(
                team.proportionalStep,
                stepCount,
                slotIndex,
                teamSteps.length,
              )
            : backdropLaneXForStep(
                team.step,
                stepCount,
                slotIndex,
                teamSteps.length,
              )
          : laneXForTeamSlot(slotIndex, teamSteps.length)

        const lastState = lastTeamStates.get(team.teamId)
        let reaction = teamReactions.get(team.teamId)

        if (lastState) {
          // Existing team — reaction was created below on its first snapshot.
          reaction ??= new ClimberReactionController(reducedMotion, x, y)
          teamReactions.set(team.teamId, reaction)

          if (team.step > lastState.step) {
            // Step increased: glide to the new terrace, "climb" is a moment
            // (Design finding #1 + #2) — the dust puff fires on landing (onTick).
            reaction.climbTo(x, y)
          } else {
            // No climb this update — still track roster/backdrop repositioning.
            reaction.snapTo(x, y)

            // A round landed (lastRatio flanked) with zero step progress:
            // the Tiefsee-equivalent "wrong answer" quittance (Design finding
            // #3) — a brief wobble + slump, no teleport-to-nothing silence.
            if (
              team.lastRatio !== undefined &&
              team.lastRatio !== lastState.lastRatio
            ) {
              reaction.miss()
            }
          }

          // Rank change: trigger marker visibility + celebration
          if (team.rank !== lastState.rank) {
            slot.setMarkerVisible(team.rank === 1)
            if (team.delta > 0) {
              reaction.cheer()
            }
          }
        } else {
          // First snapshot: place directly, no eased FX (pattern: deep-sea's
          // createFishSlot seeding its reaction controller already-at-target).
          // The leader marker still needs an initial value — without this a
          // team that opens in rank 1 stays unmarked until the next rank
          // change flank (never fires an edge trigger of its own).
          reaction = new ClimberReactionController(reducedMotion, x, y)
          teamReactions.set(team.teamId, reaction)
          slot.setMarkerVisible(team.rank === 1)
        }

        // Winner celebration (Design §5) — the pose swap always applies
        // (Prinzip 9: reduced-motion degrades, it doesn't silence); the
        // sparkle burst is the moving part, so only that is gated.
        if (isGameCompleteEdge && team.rank === 1) {
          reaction.celebrate()
          if (!reducedMotion) {
            celebrationPool.burst(x, y)
          }
        }

        syncClimberTransform(slot, reaction)
        slot.setLastRatio(team.lastRatio)

        // Always update persisted state
        lastTeamStates.set(team.teamId, {
          step: team.step,
          rank: team.rank,
          pose: lastState?.pose ?? "idle",
          lastRatio: team.lastRatio,
        })
      }

      // Drop reactions for teams no longer on the roster (mirrors climberManager.reconcile).
      const rosterIds = new Set(teamSteps.map((t) => t.teamId))
      for (const teamId of teamReactions.keys()) {
        if (!rosterIds.has(teamId)) teamReactions.delete(teamId)
      }

      lastTeamIds = teamSteps.map((t) => t.teamId)
      latestTeamSteps = teamSteps.slice()
      lastPhase = snapshot.phase
      revision += 1
      hud.update(
        createPyramidHudEntries(
          teamSteps.map((t) => ({ name: t.name, stepsClimbed: t.step })),
          stepCount,
        ),
      )
    },

    getE2EIdentity(): PyramidSceneE2EIdentity {
      return {
        revision,
        teamIds: lastTeamIds.slice(),
        layerLabels: PYRAMID_LAYER_LABELS.slice(),
      }
    },

    areClimbersSettled(): boolean {
      // The one real "not settled" window before any FX existed was before
      // the FIRST snapshot ever landed: the roster is empty and nothing is
      // on the steps yet — an E2E gate waiting on this should not see `true`
      // for a scene with no climbers. Once climbers exist, also guard the
      // mid-rebuild reconcile window (stepCount change destroys+recreates
      // the climber manager) by requiring every current team to actually
      // resolve to a slot — and now (Design finding #1/#2/#3) that every
      // team's glide/pose-moment/miss-wobble reaction has settled too.
      if (revision === 0) return false
      return lastTeamIds.every((teamId) => {
        if (climberManager.get(teamId) === undefined) return false
        const reaction = teamReactions.get(teamId)
        return reaction === undefined || reaction.isSettled()
      })
    },

    destroy(): void {
      if (destroyed) return
      destroyed = true
      app.ticker?.remove?.(onTick)
      atmosphere.destroy()
      dustPool.destroy()
      celebrationPool.destroy()

      // Destroy old pickups
      pickups.destroy()
      climberManager.destroy()
      lastTeamStates.clear()
      teamReactions.clear()
      hud.destroy()
      if (root.parent) {
        root.parent.removeChild(root)
      }
      root.destroy({ children: true })
    },
  }

  return scene
}
