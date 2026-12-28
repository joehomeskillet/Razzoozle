/**
 * Procedural PixiJS v8 trench scene (Deep-Sea scene wave 3, Task 4).
 * Asset-hydration support (Task dsw-3).
 *
 * - One stable root Container with the Task-2 layer stack (trenchLayers.ts).
 * - Fixed logical viewport + cover-fit on construction.
 * - Fish slots keyed by playerId, index/identity-reused — updateSnapshot
 *   mutates existing objects, never remounts (pattern: GardenScene.ts).
 * - Edge triggers (progress increase / lastCorrect flank / streak flank /
 *   rank change) fire only on real transitions, never per snapshot.
 * - reducedMotion disables every eased FX (fishSlot.ts / trenchBubbles.ts).
 * - Game-end flank (game_complete) triggers winner celebration sparkles (WP dsfin-1).
 *
 * Pattern sources: flower-battle/rendering/gardenLayers.ts (layer builders),
 * flower-battle/rendering/GardenScene.ts (snapshot diffing, edge-trigger
 * guards, ticker discipline, destroy order).
 */

import { Container, type Texture } from "pixi.js"

import type {
  DeepSeaBackground,
  DeepSeaPlayerState,
} from "@razzoozle/common/types/game/experience"

import { fitLogicalViewport } from "../../_core/viewport"
import { resolveDeepSeaPalette, type DeepSeaPalette } from "./deepSeaPalette"
import {
  buildBioDecorLayer,
  buildFarRockLayer,
  createTrenchLayers,
  TRENCH_LOGICAL_HEIGHT,
  TRENCH_LOGICAL_WIDTH,
  type TrenchLayerSet,
  type TrenchLayerTextures,
} from "./trenchLayers"
import {
  DISPLAY_BOTTOM_HUD,
  DISPLAY_LANE_CLEARANCE,
  fishLanes,
  LANE_BAND_MAX,
  LANE_BAND_MIN,
  START_COLUMN_WIDTH,
  worldXForProgress,
} from "./fishLane"
import {
  applyIdleSway,
  createFishSlot,
  setFishName,
  syncFishTransform,
  thinOutFishNames,
  type FishSlot,
} from "./fishSlot"
import {
  calculateTargetCameraX,
  createTrenchCamera,
  shouldUpdateCameraForPhase,
  type TrenchCamera,
} from "./trenchCamera"
import { SECTION_WIDTH, visibleSectionIndices, worldWidth } from "./trenchWorld"
import {
  createTrenchAtmosphere,
  type TrenchRenderQuality,
} from "./atmosphere"
import type { DeepSeaSceneLoadedAssets } from "../assets/loadDeepSeaSceneAssets"
import { createCelebrationSparklePool, type CelebrationPool } from "./deepsea-celebration-effect"
import { createRoundStartEffectPool, type RoundStartEffectPool } from "./deepsea-roundstart-effect"
import {
  PresenterHud,
  createDeepSeaHudEntries,
  type PresenterHudConfig,
} from "../../_core/presenter-hud"

export type { TrenchRenderQuality } from "./atmosphere"
export { FishReactionController } from "./fishSlot"

/**
 * Wire value of the terminal experience phase — hand-mirrored from
 * `rust/protocol/src/experience.rs`'s `ExperiencePhase::GameComplete`
 * (`#[serde(rename_all = "snake_case")]`, so the JSON value is snake_case,
 * not the enum's PascalCase spelling).
 */
const GAME_COMPLETE_PHASE = "game_complete"
// Fallback for snapshots without a known quiz length.
const DEFAULT_QUESTION_COUNT = 12
/** Half a fish with its sway: the first and the last one keep this distance to the edges. */
const RACE_EDGE_ROOM = 100
/** All four columns of the starting line. */
const START_LINE_WIDTH = 4 * START_COLUMN_WIDTH
/** This far to the side, a fish clears the middle of the name in the next lane. */
const NAME_ROOM = 56
/**
 * Parallax scroll factors (docs/design/deepsea-sidescroll.md §2). Each
 * factor maps `group.x = -cameraX · factor`; higher = faster = closer.
 * `viewport` is the reference frame (factor 0) — pinned to the screen.
 */
const PARALLAX_FACTOR_VIEWPORT = 0
const PARALLAX_FACTOR_FERN = 0.15
const PARALLAX_FACTOR_MIDWATER = 0.25
const PARALLAX_FACTOR_MITTEL = 0.45
const PARALLAX_FACTOR_SPIELFELD = 1

export interface CreateTrenchSceneOptions {
  /** Inject a fully resolved palette (tests); defaults to live theme tokens. */
  palette?: DeepSeaPalette
  reducedMotion?: boolean
  quality?: TrenchRenderQuality
  /** Inject preloaded vendor assets; without it, scene renders procedurally. */
  assets?: DeepSeaSceneLoadedAssets
  /** Beamer or TV: names are larger and stand beside their fish. */
  display?: boolean
}

export interface TrenchSceneSnapshot {
  players: DeepSeaPlayerState[]
  background: DeepSeaBackground
  /** Optional phase label for tests / future HUD — does not move lanes. Drives the game-end celebration (WP dsfin-1) — never moves fish itself. */
  phase?: string
  /** Optional question count for world-scaled camera positioning (WP-DS-B3). When absent, the camera uses a fixed default world width and fish use the legacy race-x formula. */
  questionCount?: number
}

export interface TrenchSceneE2EIdentity {
  /** Monotonic counter incremented on every applied `updateSnapshot`. */
  revision: number
  /** Player ids in snapshot order (parallel to the fish slot roster). */
  playerIds: readonly string[]
  /** Layer container labels in z-order (mirrors TRENCH_LAYER_LABELS). */
  layerLabels: readonly string[]
  /** Current parallax camera X in world coordinates (WP-DS-B3 §4 point 6 — sight-proof/e2e). */
  cameraX: number
}

export interface TrenchScene {
  readonly root: Container
  updateSnapshot(snapshot: TrenchSceneSnapshot): void
  getE2EIdentity(): TrenchSceneE2EIdentity
  /** True when every fish slot's edge-triggered FX has settled. */
  arePlayersSettled(): boolean
  destroy(): void
}

/**
 * Minimal Pixi Application surface this scene depends on. Structural
 * subset so tests can inject a lightweight fake (same idiom as
 * GardenScene's `GardenPixiApplicationHandle`, kept local here so
 * deep-sea stays decoupled from flower-battle).
 */
export interface TrenchPixiApplicationHandle {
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

/**
 * Convert a Partial<Record<Alias, Texture>> (from loader) into a stable
 * Texture[] (expected by renderer). Alias-sorting is deterministic so
 * texture assignments remain reproducible across renders.
 */
function toTextureList(group: Partial<Record<string, Texture>>): Texture[] {
  const aliases = Object.keys(group).sort()
  return aliases.map((alias) => group[alias]).filter((t) => t !== undefined) as Texture[]
}

/**
 * Select a fish texture deterministically from the available pool,
 * seeded by playerId so the same player always gets the same variant.
 */
function selectFishTextureForPlayer(
  fishTextures: Texture[],
  playerId: string,
): Texture | undefined {
  if (fishTextures.length === 0) return undefined
  const hash = playerId
    .split("")
    .reduce((acc, char) => acc + char.charCodeAt(0), 0)
  return fishTextures[hash % fishTextures.length]
}

export function createTrenchScene(
  app: TrenchPixiApplicationHandle,
  options: CreateTrenchSceneOptions = {},
): TrenchScene {
  const palette = options.palette ?? resolveDeepSeaPalette()
  const reducedMotion = options.reducedMotion ?? false
  const quality = options.quality ?? "high"
  const display = options.display ?? false

  const root = new Container()
  root.label = "trench-root"

  const assets = options.assets

  // Hydrate layer textures if assets are available.
  const layerTextures: TrenchLayerTextures | undefined = assets
    ? {
        coral: toTextureList(assets.coral),
        kelp: toTextureList(assets.kelp),
        terrain: toTextureList(assets.terrain),
        decor: toTextureList(assets.decor),
      }
    : undefined

  const layers: TrenchLayerSet = createTrenchLayers(palette, layerTextures)

  // Parallax container hierarchy (WP-DS-B3, docs/design/deepsea-sidescroll.md §2).
  // Five groups give distinct scroll speeds for depth perception; worldRoot
  // is the single child of `root` so `root` stays the positionable letterbox.
  const worldRoot = new Container()
  worldRoot.label = "trench-world-root"

  const groupViewport = new Container()
  groupViewport.label = "parallax-viewport"
  const groupFern = new Container()
  groupFern.label = "parallax-fern"
  const groupMidwater = new Container()
  groupMidwater.label = "parallax-midwater"
  const groupMittel = new Container()
  groupMittel.label = "parallax-mittel"
  const groupSpielfeld = new Container()
  groupSpielfeld.label = "parallax-spielfeld"

  // Layer parenting per design spec §2 (only-file constraint keeps builders
  // intact; Steine/Kelp ride with their parent layer):
  //   viewport (0.0):  waterGradient, lightRays, bubbles (ambient FX, see below)
  //   fern (0.15):     farRock — section-managed below, not parented here
  //   midwater (0.25): foreground (foreground haze; midwater controller reuses)
  //   mittel (0.45):   bioDecor — section-managed below, not parented here
  //   spielfeld (1.0): predators, playerFish, particles (playfield)
  groupViewport.addChild(layers.waterGradient)
  groupViewport.addChild(layers.lightRays)
  // Presenter standings strip (WP #1380) — viewport-fixed rank chips.
  const hudConfig: PresenterHudConfig = {
    sceneName: "deepSea",
    width: TRENCH_LOGICAL_WIDTH,
    height: TRENCH_LOGICAL_HEIGHT,
    bgColor: palette.waterMid,
    // Hierarchy (WP-15 / #1380): primary = brightest readable on dark water
    // (accentCyan #3ddad7); secondary = one step darker (lightRay #2e6f8e).
    // Border keeps the bright cyan stroke.
    textColor: palette.accentCyan,
    accentColor: palette.accentCyan,
    secondaryTextColor: palette.lightRay,
    valueFormat: "Rank %d",
  }
  const hud = new PresenterHud(hudConfig)
  hud.mount(layers.presenterHud)
  // ponytail: ambient bubbles sample their base position from the fixed
  // 1920×1080 logical viewport (trenchBubbles.ts:48, `rng.range(0,
  // TRENCH_LOGICAL_WIDTH)`) — screen-space, not world-space. Parenting them
  // under the world-scrolling spielfeld group (factor 1.0) would scroll them
  // off-screen as the camera pans; pin them to the viewport-fixed group
  // (factor 0) instead (WP-DS-B3 §4 point 3). `particles` stays below in
  // spielfeld: the winner sparkle burst positions itself at the fish's
  // WORLD x (deepsea-celebration-effect.ts, `celebrationPool.burst(targetX,
  // …)` below uses `worldXForProgress`), so it must scroll with the world.
  groupViewport.addChild(layers.bubbles)
  groupMidwater.addChild(layers.foreground)
  // ponytail: WP-DS-C1 — Midwater silhouettes container parallel to foreground.
  // Parallax factor 0.25 wird durch groupMidwater angewendet.
  const midwaterSilhouettes = new Container()
  midwaterSilhouettes.label = "midwater-silhouettes"
  groupMidwater.addChild(midwaterSilhouettes)
  groupSpielfeld.addChild(layers.predators)
  groupSpielfeld.addChild(layers.playerFish)
  groupSpielfeld.addChild(layers.particles)

  // Back-to-front cross-group z-order for natural depth.
  worldRoot.addChild(groupViewport)
  worldRoot.addChild(groupFern)
  worldRoot.addChild(groupMidwater)
  worldRoot.addChild(groupMittel)
  worldRoot.addChild(groupSpielfeld)
  // Standings stay fixed above every parallax group, including fish and particles.
  worldRoot.addChild(layers.presenterHud)

  root.addChild(worldRoot)
  app.stage?.addChild(root)

  const rendererWidth = app.renderer?.width ?? TRENCH_LOGICAL_WIDTH
  const rendererHeight = app.renderer?.height ?? TRENCH_LOGICAL_HEIGHT
  const letterbox = fitLogicalViewport(
    rendererWidth,
    rendererHeight,
    TRENCH_LOGICAL_WIDTH,
    TRENCH_LOGICAL_HEIGHT,
  )
  root.scale.set(letterbox.scale)
  root.position.set(letterbox.offsetX, letterbox.offsetY)

  const cameraFor = (count: number): TrenchCamera => createTrenchCamera({
    viewportWidth: TRENCH_LOGICAL_WIDTH,
    worldWidth: worldWidth(count),
    reducedMotion,
  })
  let camera = cameraFor(DEFAULT_QUESTION_COUNT)

  // Section manager (WP-DS-B3 §4 point 1) — one far-rock/bio-decor
  // container pair per section index currently inside the camera window,
  // keyed so repeat calls with an unchanged window are no-ops. The world
  // used to exist only as the single section-0 instance baked into
  // `layers.farRock`/`layers.bioDecor` at scene creation (issue #1371); this
  // replaces that legacy single field with real per-section instances.
  const fernSections = new Map<number, Container>()
  const mittelSections = new Map<number, Container>()

  /**
   * Mounts/unmounts far-rock (fern group) and bio-decor (mittel group)
   * containers so exactly the sections visible from `cameraX` are present.
   * Builders already bake `sectionBaseX(sectionIndex)` into their world-space
   * geometry (trenchLayers.ts `buildFarRockLayer`/`buildBioDecorLayer`), so a
   * newly built container needs no extra positioning — only mount/unmount.
   * `visibleSectionIndices` caps the window at MAX_VISIBLE_SECTIONS (3), so
   * the culling budget is enforced by construction, not just by convention.
   */
  function syncSectionGroup(
    group: Container,
    mounted: Map<number, Container>,
    layerCameraX: number,
    questionCount: number,
    build: (index: number) => Container,
  ): void {
    const wanted = new Set(visibleSectionIndices(layerCameraX, questionCount))
    for (const [index, container] of mounted) {
      if (wanted.has(index)) continue
      group.removeChild(container)
      container.destroy({ children: true })
      mounted.delete(index)
    }
    for (const index of wanted) {
      if (mounted.has(index)) continue
      const container = build(index)
      group.addChild(container)
      mounted.set(index, container)
    }
  }

  function updateVisibleSections(cameraX: number, questionCount: number): void {
    // Jede Parallax-Ebene hat ihre EIGENE Kamera-Position (cameraX · factor).
    // Die Builder backen sectionBaseX in Weltkoordinaten ein, die Gruppe wird
    // aber nur um `-cameraX · factor` verschoben — ohne diese Skalierung
    // driftet die Deko aus dem Bild (Befund #1371: leere Welt trotz korrekt
    // folgender Kamera).
    syncSectionGroup(
      groupFern,
      fernSections,
      cameraX * PARALLAX_FACTOR_FERN,
      questionCount,
      (index) =>
        buildFarRockLayer(
          palette,
          index,
          SECTION_WIDTH,
          layerTextures?.terrain,
          layerTextures?.decor,
        ),
    )
    syncSectionGroup(
      groupMittel,
      mittelSections,
      cameraX * PARALLAX_FACTOR_MITTEL,
      questionCount,
      (index) =>
        buildBioDecorLayer(
          palette,
          index,
          SECTION_WIDTH,
          layerTextures?.coral,
          layerTextures?.kelp,
        ),
    )
  }

  // Initial population at cameraX=0 so the world isn't empty before the
  // first ticker frame lands (R7 — a screenshot taken pre-tick must still
  // show terrain, not a blank fern/mittel group).
  updateVisibleSections(0, DEFAULT_QUESTION_COUNT)

  const atmosphere = createTrenchAtmosphere({
    bubbles: layers.bubbles,
    foreground: layers.foreground,
    midwater: midwaterSilhouettes,
    palette,
    quality,
    reducedMotion,
  })

  // Winner sparkle burst pool — the finale accent (WP dsfin-1),
  // same lifecycle/parent layer as atmosphere.
  const effectQuality = quality === "medium" ? "low" : quality
  const celebrationPool: CelebrationPool = createCelebrationSparklePool(
    layers.particles,
    palette,
    effectQuality,
  )
  const roundStartPool: RoundStartEffectPool = createRoundStartEffectPool(
    layers.particles,
    palette,
    effectQuality,
  )

  const slots = new Map<string, FishSlot>()
  let lanes = fishLanes(new Set())
  let laneBand: [min: number, max: number] = [LANE_BAND_MIN, LANE_BAND_MAX]
  const maxColumns = display ? 3 : 4
  let namesStale = false
  const onNameFont = (): void => { namesStale = true }
  let lastPlayerIds: string[] = []
  let leaderProgress = 0
  let leaderWorldX = 0
  let scores: number[] = []
  let cutX = 0
  let destroyed = false
  let revision = 0
  let fadeMs = 120
  let drawnCameraX = -1
  let globalTimeSec = 0
  // Latest known question count (WP-DS-B3) — read by onTick's section-manager
  // call, updated whenever a snapshot supplies one.
  let currentQuestionCount = DEFAULT_QUESTION_COUNT
  // Edge-triggered game-end detection (WP dsfin-1 — flanked, never per-frame).
  // `undefined` until the first snapshot lands.
  let lastPhase: string | undefined

  // Pre-compute fish texture list for deterministic selection.
  const fishTextures = assets ? toTextureList(assets.fish) : []

  /**
   * World X of a fish. Before the first score the class waits at the start. Then
   * it shares the water between the left edge and the leader, whom the camera
   * follows: the world grows with the quiz, so its own scale would leave most
   * fish behind the screen. An upright window also cuts off the leader's place,
   * so both ends keep to the part in view. On the host, equal leaders spread out
   * in front of the others: the room for that is set aside before anyone is placed.
   */
  const raceX = (progress: number, startOffset: number): number => {
    const left = camera.getTargetX() + cutX + RACE_EDGE_ROOM
    const right = camera.getTargetX() + TRENCH_LOGICAL_WIDTH - cutX - RACE_EDGE_ROOM
    if (leaderProgress === 0) {
      const startX = Math.max(left, leaderWorldX)
      return startX + startOffset * Math.min(1, (right - startX) / START_LINE_WIDTH)
    }
    const isShared = (score: number) => !display && scores.filter((other) => other === score).length > 1
    const columns = 1 + Math.max(...[...lanes.values()].map((lane) => lane.startOffset)) / START_COLUMN_WIDTH
    const front = isShared(leaderProgress) ? Math.min((columns - 1) * NAME_ROOM, (right - left) / 3) : 0
    const headX = Math.min(right - front, leaderWorldX)
    const tailX = Math.min(left, headX)
    const at = (score: number) => tailX + (headX - tailX) * (score / leaderProgress)
    const x = at(progress)
    // The host has the names above the fish. Equal scores spread out a little there,
    // so they do not cover each other, but never as far as the next better one.
    if (startOffset === 0 || !isShared(progress)) return x
    const better = scores.filter((score) => score > progress)
    const step = better.length > 0 ? (at(Math.min(...better)) - x) / columns : (right - x) / (columns - 1)
    return x + (startOffset / START_COLUMN_WIDTH) * Math.min(START_COLUMN_WIDTH / 2, step)
  }

  let nameEdges: [left: number, right: number] = [0, 0]
  // Per rendered frame, because a resize moves the edges without a tick.
  // Registered after the standings, which therefore have their new place here.
  layers.playerFish.onRender = () => {
    const scale = root.scale.x
    const cut = Math.max(0, -root.x / scale)
    if (cut !== cutX) {
      cutX = cut
      for (const [id, slot] of slots) {
        slot.reaction.snapTo(raceX(slot.lastProgress, lanes.get(id)!.startOffset))
        syncFishTransform(slot)
      }
      namesStale = true
    }
    if (display) {
      // A display wider than 16:9 cuts off the top and bottom of the stage.
      const cutY = Math.max(0, -root.y / scale)
      // The HTML at the bottom grows like useDisplayTypeScale.
      const rem = Math.max(1, scale * Math.min(
        1 - 2 * cutX / TRENCH_LOGICAL_WIDTH,
        1 - 2 * cutY / TRENCH_LOGICAL_HEIGHT,
      ))
      const floor = TRENCH_LOGICAL_HEIGHT - cutY - DISPLAY_BOTTOM_HUD * rem / scale
      const bandMin = (hud.bottom() + DISPLAY_LANE_CLEARANCE) / TRENCH_LOGICAL_HEIGHT
      const bandMax = Math.min(LANE_BAND_MAX, (floor - DISPLAY_LANE_CLEARANCE) / TRENCH_LOGICAL_HEIGHT)
      if (Math.abs(bandMin - laneBand[0]) > 0.0005 || Math.abs(bandMax - laneBand[1]) > 0.0005) {
        laneBand = [bandMin, bandMax]
        lanes = fishLanes(new Set(lanes.keys()), ...laneBand, maxColumns)
        for (const [id, slot] of slots) slot.laneY = lanes.get(id)!.y * TRENCH_LOGICAL_HEIGHT
        namesStale = true
      }
      const left = camera.getTargetX() + cutX
      const right = camera.getTargetX() + TRENCH_LOGICAL_WIDTH - cutX
      if (!namesStale && left === nameEdges[0] && right === nameEdges[1]) return
      namesStale = false
      nameEdges = [left, right]
      thinOutFishNames([...slots.values()], left, right)
    }
  }

  const onTick = (ticker: { deltaTime: number }): void => {
    if (destroyed) return
    const deltaMs = Math.max(0, ticker.deltaTime * (1000 / 60))
    fadeMs = Math.min(120, fadeMs + deltaMs)
    worldRoot.alpha = fadeMs / 120
    globalTimeSec += deltaMs / 1000

    // WP-DS-B3: parallax advance (camera.tick runs first so the leader's
    // lerped X is fresh when we translate the groups this frame).
    camera.tick(deltaMs)
    const camX = camera.getCameraX()
    if (drawnCameraX !== camX) {
      updateVisibleSections(camX, currentQuestionCount)
      drawnCameraX = camX
    }
    groupViewport.x = -camX * PARALLAX_FACTOR_VIEWPORT
    groupFern.x = -camX * PARALLAX_FACTOR_FERN
    groupMidwater.x = -camX * PARALLAX_FACTOR_MIDWATER
    groupMidwater.visible = groupMidwater.x > -TRENCH_LOGICAL_WIDTH
    groupMittel.x = -camX * PARALLAX_FACTOR_MITTEL
    groupSpielfeld.x = -camX * PARALLAX_FACTOR_SPIELFELD

    atmosphere.update(deltaMs)
    celebrationPool.update(deltaMs)
    roundStartPool.update(deltaMs)

    for (const slot of slots.values()) {
      slot.reaction.update(deltaMs)
      const screenX = slot.reaction.glideX() - camX
      slot.root.visible = screenX >= -100 && screenX <= TRENCH_LOGICAL_WIDTH + 100
      if (!slot.root.visible) continue
      syncFishTransform(slot)
      applyIdleSway(slot, globalTimeSec, reducedMotion)
    }
  }
  app.ticker?.add?.(onTick)

  const scene: TrenchScene = {
    get root() {
      return root
    },

    updateSnapshot(snapshot: TrenchSceneSnapshot): void {
      if (destroyed) return
      const players = snapshot.players

      // Camera target (WP-DS-B3) — leader = max progress across the roster,
      // world-scaled by questionCount so the camera tracks the actual race
      // position rather than the legacy 1920-px race field.
      const questionCount = snapshot.questionCount ?? DEFAULT_QUESTION_COUNT
      const resized = currentQuestionCount !== questionCount
      currentQuestionCount = questionCount
      if (resized) drawnCameraX = -1
      let leader = players[0]
      for (const p of players) {
        if (!leader || p.progress > leader.progress) leader = p
      }
      leaderProgress = leader?.progress ?? 0
      leaderWorldX = worldXForProgress(leaderProgress, questionCount)
      scores = players.map((p) => p.progress)
      const previousX = camera.getCameraX()
      const startX = leader && slots.get(leader.playerId)?.reaction.glideX()
      const leaderJump = startX != null && Math.abs(leaderWorldX - startX) > TRENCH_LOGICAL_WIDTH
      if (resized || leaderJump) camera = cameraFor(questionCount)
      camera.updateTarget(calculateTargetCameraX(leaderWorldX, TRENCH_LOGICAL_WIDTH))
      const phase = snapshot.phase ?? ""
      camera.updatePhase(phase)
      const camX = camera.getCameraX()
      const jump = leaderJump || Math.abs(camX - previousX) > TRENCH_LOGICAL_WIDTH
      const snap = jump || resized || reducedMotion || !shouldUpdateCameraForPhase(phase)
      if (jump && !reducedMotion && lastPhase != null && phase !== GAME_COMPLETE_PHASE) fadeMs = 0
      if (phase === GAME_COMPLETE_PHASE) fadeMs = 120

      // Game-end flank (WP dsfin-1) — fires exactly once, the
      // update the phase first reads `game_complete`. The leading fish (rank 1)
      // gets the celebration burst.
      const isGameCompleteEdge =
        snapshot.phase === GAME_COMPLETE_PHASE && lastPhase !== GAME_COMPLETE_PHASE
      const isRoundStartEdge = snapshot.phase === "question" && lastPhase !== undefined && snapshot.phase !== lastPhase

      const nextIds = new Set(players.map((p) => p.playerId))
      const rosterChanged = lanes.size !== nextIds.size || players.some((p) => !lanes.has(p.playerId))
      if (rosterChanged) lanes = fishLanes(nextIds, ...laneBand, maxColumns)
      for (const [id, slot] of slots) {
        if (!nextIds.has(id)) {
          layers.playerFish.removeChild(slot.root)
          slot.root.destroy({ children: true })
          slots.delete(id)
        }
      }

      for (const player of players) {
        const lane = lanes.get(player.playerId)!
        const laneY = lane.y * TRENCH_LOGICAL_HEIGHT
        const targetX = raceX(player.progress, lane.startOffset)
        let slot = slots.get(player.playerId)
        if (!slot) {
          // Deterministically select fish texture for this player.
          const fishTexture = selectFishTextureForPlayer(fishTextures, player.playerId)
          slot = createFishSlot(
            palette,
            reducedMotion,
            player.playerId,
            targetX,
            laneY,
            fishTexture,
            display,
          )
          slots.set(player.playerId, slot)
          layers.playerFish.addChild(slot.root)
          slot.lastProgress = player.progress
          slot.lastCorrect = player.lastCorrect
          slot.lastAnswered = player.answered
          slot.lastStreakActive = player.streak >= 3
          slot.aura.visible = slot.lastStreakActive
          slot.lastRank = player.rank
        } else {
          const startX = slot.reaction.glideX()
          slot.laneY = laneY
          if (snap || rosterChanged || Math.abs(targetX - startX) > TRENCH_LOGICAL_WIDTH) {
            slot.reaction.snapTo(targetX)
          } else if (targetX !== slot.reaction.targetX()) {
            // Retarget from the visible position, including interrupted glides.
            slot.reaction.boost(startX, targetX, player.progress > slot.lastProgress)
          }
          slot.lastProgress = player.progress

          if (player.lastCorrect === false && slot.lastCorrect !== false) {
            slot.reaction.shake()
          }
          slot.lastCorrect = player.lastCorrect
          slot.lastAnswered = player.answered

          const streakActive = player.streak >= 3
          if (streakActive !== slot.lastStreakActive) {
            slot.aura.visible = streakActive
            if (streakActive) {
              slot.reaction.pulseAura()
            }
            slot.lastStreakActive = streakActive
          }

          if (player.rank !== slot.lastRank) {
            slot.reaction.bumpLabel()
            // Dramaturgie: Bubble-Burst beim Rangaufstieg (Überholmanöver)
            if (!reducedMotion && player.rank < slot.lastRank) {
              const x = slot.reaction.glideX() - camX
              if (x >= 0 && x <= TRENCH_LOGICAL_WIDTH) atmosphere.burstBubbles(x, slot.laneY)
            }
            slot.lastRank = player.rank
          }
        }

        // Winner celebration (WP dsfin-1) — sparkle burst at the leading fish.
        if (isGameCompleteEdge && player.rank === 1) {
          // The camera is there already; a glide still pending would start off-screen.
          slot.reaction.snapTo(targetX)
          if (!reducedMotion) {
            celebrationPool.burst(targetX, slot.laneY)
          }
        }

        setFishName(slot.nameLabel, player.name, onNameFont)
        syncFishTransform(slot)
      }
      namesStale = true

      if (isRoundStartEdge && !reducedMotion) {
        const visible = [...slots.values()].filter(slot => {
          const x = slot.reaction.glideX() - camX
          return x >= 0 && x <= TRENCH_LOGICAL_WIDTH
        }).sort((a, b) => a.lastRank - b.lastRank || a.playerId.localeCompare(b.playerId))
        visible.forEach((slot, i) => roundStartPool.burst(slot.reaction.glideX(), slot.laneY, i, visible.length))
      }
      onTick({ deltaTime: 0 })
      lastPlayerIds = players.map((p) => p.playerId)
      lastPhase = snapshot.phase
      revision += 1
      // Map wire `playerId` → factory `id` (PresenterHud / R4 payload→store).
      hud.update(
        createDeepSeaHudEntries(
          players.map((p) => ({
            id: p.playerId,
            name: p.name,
            rank: p.rank,
            progress: p.progress,
            score: p.score,
          })),
        ),
      )
    },

    getE2EIdentity(): TrenchSceneE2EIdentity {
      return {
        revision,
        playerIds: lastPlayerIds.slice(),
        layerLabels: layers.ordered.map((l) => String(l.label)),
        cameraX: camera.getCameraX(),
      }
    },

    arePlayersSettled(): boolean {
      for (const slot of slots.values()) {
        if (!slot.reaction.isSettled()) return false
      }
      return true
    },

    destroy(): void {
      if (destroyed) return
      destroyed = true
      atmosphere.destroy()
      celebrationPool.destroy()
      roundStartPool.destroy()
      app.ticker?.remove?.(onTick)
      slots.clear()
      fernSections.clear()
      mittelSections.clear()
      // The section manager mounts its own instances, so root does not own these.
      layers.farRock.destroy({ children: true })
      layers.bioDecor.destroy({ children: true })
      hud.destroy()
      if (root.parent) {
        root.parent.removeChild(root)
      }
      root.destroy({ children: true })
    },
  }

  return scene
}
