/**
 * Fish slot — per-player Graphics ensemble + edge-triggered reaction FX
 * (Deep-Sea scene wave 3, Task 4). Procedural placeholder: ellipse body,
 * belly, tail triangle, ink outline, plain-Text name label with an ink
 * stroke (no BitmapText, no sprites/assets this wave).
 *
 * `FishReactionController` is exported so tests can spy on its trigger
 * methods (pattern: `GardenGrowthPuffController.prototype.spawn` spy in
 * GardenScene.test.ts).
 */

import { Container, Graphics, Text } from "pixi.js"
import type { TextStyleOptions } from "pixi.js"

import type { DeepSeaPalette } from "./deepSeaPalette"
import { laneSeed, laneYForPlayer } from "./fishLane"
import { TRENCH_LOGICAL_HEIGHT } from "./trenchLayers"

/* ─────────────────────────────────────────────────────────────────────────
 * Reaction FX — boost glide / shake / label bump.
 * ────────────────────────────────────────────────────────────────────── */
const BOOST_DURATION_MS = 300
const SHAKE_DURATION_MS = 260
const SHAKE_AMPLITUDE = 6
const SHAKE_FREQUENCY = 0.045
const BUMP_DURATION_MS = 250
const BUMP_AMPLITUDE = 10

/**
 * Per-slot edge-triggered boost glide / shake / label bump. One instance
 * per player slot (index-reuse, pattern: GardenScene's per-plant
 * growth-puff controllers). reducedMotion disables every animation —
 * triggers still fire (state updates), but the eased getters snap
 * straight to their target ("reducedMotion ⇒ snap + static-visible").
 */
export class FishReactionController {
  private readonly reducedMotion: boolean
  private glideFromX: number
  private glideToX: number
  private glideT = 0
  private glideActive = false
  private shakeT = 0
  private shakeActive = false
  private bumpT = 0
  private bumpActive = false

  constructor(reducedMotion: boolean, initialX: number) {
    this.reducedMotion = reducedMotion
    this.glideFromX = initialX
    this.glideToX = initialX
  }

  /** Edge trigger: progress increased. 300ms ease-out glide toward `toX`. */
  boost(fromX: number, toX: number): void {
    this.glideFromX = fromX
    this.glideToX = toX
    this.glideT = 0
    this.glideActive = !this.reducedMotion
  }

  /** Non-increase progress change (defensive) — reposition without FX. */
  snapTo(toX: number): void {
    this.glideFromX = toX
    this.glideToX = toX
    this.glideT = 0
    this.glideActive = false
  }

  /** Edge trigger: lastCorrect flank to false. Brief horizontal shake. */
  shake(): void {
    this.shakeT = 0
    this.shakeActive = !this.reducedMotion
  }

  /** Edge trigger: rank changed. Brief upward pop of the name label. */
  bumpLabel(): void {
    this.bumpT = 0
    this.bumpActive = !this.reducedMotion
  }

  update(deltaMs: number): void {
    if (this.glideActive) {
      this.glideT = Math.min(BOOST_DURATION_MS, this.glideT + deltaMs)
      if (this.glideT >= BOOST_DURATION_MS) this.glideActive = false
    }
    if (this.shakeActive) {
      this.shakeT = Math.min(SHAKE_DURATION_MS, this.shakeT + deltaMs)
      if (this.shakeT >= SHAKE_DURATION_MS) this.shakeActive = false
    }
    if (this.bumpActive) {
      this.bumpT = Math.min(BUMP_DURATION_MS, this.bumpT + deltaMs)
      if (this.bumpT >= BUMP_DURATION_MS) this.bumpActive = false
    }
  }

  /** Current eased X — the target immediately when idle/reducedMotion. */
  glideX(): number {
    if (!this.glideActive) return this.glideToX
    const lin = this.glideT / BOOST_DURATION_MS
    const eased = 1 - (1 - lin) ** 3
    return this.glideFromX + (this.glideToX - this.glideFromX) * eased
  }

  /** Current shake X offset — 0 when idle/reducedMotion/settled. */
  shakeOffsetX(): number {
    if (!this.shakeActive) return 0
    const lin = this.shakeT / SHAKE_DURATION_MS
    const decay = 1 - lin
    return Math.sin(this.shakeT * SHAKE_FREQUENCY) * SHAKE_AMPLITUDE * decay
  }

  /** Current label pop offset (px, upward) — 0 when idle/reducedMotion/settled. */
  bumpOffset(): number {
    if (!this.bumpActive) return 0
    const lin = this.bumpT / BUMP_DURATION_MS
    return Math.sin(lin * Math.PI) * BUMP_AMPLITUDE
  }

  isSettled(): boolean {
    return !this.glideActive && !this.shakeActive && !this.bumpActive
  }
}

/* ─────────────────────────────────────────────────────────────────────────
 * Fish ensemble — procedural Graphics placeholder.
 * ────────────────────────────────────────────────────────────────────── */
const FISH_BODY_WIDTH = 64
const FISH_BODY_HEIGHT = 34
const FISH_TAIL_LENGTH = 26
const FISH_OUTLINE_WIDTH = 4
const FISH_AURA_RADIUS = 46
const FISH_LABEL_BASE_Y = -(FISH_BODY_HEIGHT / 2) - 8
const FISH_SWAY_SPEED = 1.6
const FISH_SWAY_AMPLITUDE = 0.06

function buildFishEnsemble(palette: DeepSeaPalette): {
  root: Container
  aura: Graphics
  nameLabel: Text
} {
  const root = new Container()

  const aura = new Graphics()
  aura.label = "bioGlow"
  aura.circle(0, 0, FISH_AURA_RADIUS)
  aura.fill({ color: palette.bioGlow, alpha: 0.35 })
  aura.visible = false
  root.addChild(aura)

  const tail = new Graphics()
  tail.label = "fishTail"
  tail.moveTo(-FISH_BODY_WIDTH / 2, 0)
  tail.lineTo(-FISH_BODY_WIDTH / 2 - FISH_TAIL_LENGTH, -14)
  tail.lineTo(-FISH_BODY_WIDTH / 2 - FISH_TAIL_LENGTH, 14)
  tail.closePath()
  tail.fill({ color: palette.fishBody })
  tail.stroke({ color: palette.ink, width: FISH_OUTLINE_WIDTH })
  root.addChild(tail)

  const body = new Graphics()
  body.label = "fishBody"
  body.ellipse(0, 0, FISH_BODY_WIDTH / 2, FISH_BODY_HEIGHT / 2)
  body.fill({ color: palette.fishBody })
  body.stroke({ color: palette.ink, width: FISH_OUTLINE_WIDTH })
  root.addChild(body)

  const belly = new Graphics()
  belly.label = "fishBelly"
  belly.ellipse(2, FISH_BODY_HEIGHT * 0.18, FISH_BODY_WIDTH * 0.3, FISH_BODY_HEIGHT * 0.28)
  belly.fill({ color: palette.fishBelly })
  root.addChild(belly)

  const nameLabel = new Text({
    text: "",
    style: {
      fontFamily: "inherit",
      fontSize: 18,
      fontWeight: "600",
      fill: palette.accentCyan,
      stroke: { color: palette.ink, width: 3 },
      align: "center",
    } satisfies TextStyleOptions,
  })
  nameLabel.label = "fishNameLabel"
  nameLabel.anchor.set(0.5, 1)
  nameLabel.position.set(0, FISH_LABEL_BASE_Y)
  root.addChild(nameLabel)

  return { root, aura, nameLabel }
}

export interface FishSlot {
  playerId: string
  root: Container
  aura: Graphics
  nameLabel: Text
  /** Fixed logical Y (px) — never changes; lanes are stable by design. */
  laneY: number
  swayPhase: number
  reaction: FishReactionController
  lastProgress: number
  lastCorrect: boolean | undefined
  lastStreakActive: boolean
  lastRank: number
}

/** Builds a new fish slot at its deterministic lane, seeded from playerId. */
export function createFishSlot(
  palette: DeepSeaPalette,
  reducedMotion: boolean,
  playerId: string,
  initialTargetX: number,
): FishSlot {
  const laneY = laneYForPlayer(playerId) * TRENCH_LOGICAL_HEIGHT
  const swayPhase = ((laneSeed(playerId) % 1000) / 1000) * Math.PI * 2
  const ensemble = buildFishEnsemble(palette)
  ensemble.root.label = `fish-${playerId}`
  return {
    playerId,
    root: ensemble.root,
    aura: ensemble.aura,
    nameLabel: ensemble.nameLabel,
    laneY,
    swayPhase,
    reaction: new FishReactionController(reducedMotion, initialTargetX),
    lastProgress: 0,
    lastCorrect: undefined,
    lastStreakActive: false,
    lastRank: 0,
  }
}

/** Applies the reaction controller's current eased state to the ensemble. */
export function syncFishTransform(slot: FishSlot): void {
  slot.root.position.set(
    slot.reaction.glideX() + slot.reaction.shakeOffsetX(),
    slot.laneY,
  )
  slot.nameLabel.position.y = FISH_LABEL_BASE_Y - slot.reaction.bumpOffset()
}

/** Subtle idle sway (rotation only — never touches lane/glide position). */
export function applyIdleSway(
  slot: FishSlot,
  globalTimeSec: number,
  reducedMotion: boolean,
): void {
  slot.root.rotation = reducedMotion
    ? 0
    : Math.sin((globalTimeSec + slot.swayPhase) * FISH_SWAY_SPEED) *
      FISH_SWAY_AMPLITUDE
}
