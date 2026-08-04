/**
 * High-quality production team plant view (Fluent-derived stage textures).
 *
 * One instance per team slot. Keeps a single stable root Container; stage
 * changes swap textures on a single Sprite — no root recreation, no per-
 * snapshot refetch. Full-color source assets are never team-tinted
 * (`sprite.tint = 0xffffff`).
 *
 * Growth mapping (0–10):
 *   0       → soil only (no plant sprite)
 *   1       → seedling
 *   2–4     → sprout  (progressive scale)
 *   5–6     → bud
 *   7–8     → halfBloom
 *   9–10    → fullBloom
 *
 * Motion: every tick applies a deterministic idle sway (borrowed from the
 * puppet-rig math core, never reimplemented here) plus, on a macro-stage
 * change, a spring-overshoot scale pop crossfaded between the outgoing and
 * incoming textures. `reducedMotion` disables all of it for an instant,
 * static swap.
 */

import { Container, Sprite, type Texture } from "pixi.js"

import {
  plantMacroStageForGrowth,
  type PlantMacroStage,
  type PlantStageTextures,
} from "../assets/loadGardenSceneAssets"
import {
  computeFlowerRigIdleSway,
  FLOWER_RIG_IDLE_SWAY,
} from "../rig/flower-rig-math"

const MAX_GROWTH = 10

/** Total plant height in logical px at full bloom (matches §10 target ~335). */
const FULL_HEIGHT_PX = 335

const PLANT_VIEWBOX_SIZE = 32
const PLANT_STEM_BASE_Y = 30
const POT_VISIBLE_WIDTH_PX = 112
const POT_OPENING_FROM_BOTTOM_PX = 70
const POT_STEM_INSERTION_PX = 4
const PLANT_STEM_TARGET_Y = -POT_OPENING_FROM_BOTTOM_PX + POT_STEM_INSERTION_PX

/** Per-stage scale factors relative to full bloom. */
const STAGE_SCALE: Record<PlantMacroStage, number> = {
  seedling: 0.22,
  sprout: 0.42,
  bud: 0.6,
  halfBloom: 0.8,
  fullBloom: 1,
}

/** Growth-stage ranges for intermediate scale within a macro band. */
function stageScale(growthStage: number, macro: PlantMacroStage): number {
  const base = STAGE_SCALE[macro]
  if (macro === "sprout") {
    // 2–4 → 0.42 … 0.52 (subtle growth within the sprout band)
    const t = (growthStage - 2) / 2
    return base + t * 0.1
  }
  if (macro === "bud") {
    const t = (growthStage - 5) / 1
    return base + t * 0.05
  }
  if (macro === "halfBloom") {
    const t = (growthStage - 7) / 1
    return base + t * 0.05
  }
  return base
}

// --- Motion tuning (frozen contract) ---------------------------------------

/**
 * PixiJS ticker `deltaTime` baseline: the shared `ticker.deltaTime` this
 * view is driven with (see GardenScene's per-tick loop) is ~1 per frame at
 * the 60fps target, not milliseconds or seconds. All duration/period tuning
 * below converts through this baseline.
 */
const TICKER_BASELINE_FPS = 60

/** Macro-stage transition duration (spring pop + crossfade), ~520ms. */
const TRANSITION_DURATION_MS = 520
const TRANSITION_RATE_PER_TICK =
  1 / (TRANSITION_DURATION_MS * (TICKER_BASELINE_FPS / 1000))

/** Classic Penner easeOutBack constant; overshoot then hard-capped below. */
const TRANSITION_BACK_C1 = 1.70158
/** Overshoot cap on the transition ease value itself (contract: ≤ 1.06). */
const TRANSITION_OVERSHOOT_MAX = 1.06

/** Overshoot-ease with a hard cap — the "spring" stage-change curve. */
function easeOutBackClamped(t: number): number {
  const u = Math.min(1, Math.max(0, t))
  const c3 = TRANSITION_BACK_C1 + 1
  const x = u - 1
  const eased = 1 + c3 * x * x * x + TRANSITION_BACK_C1 * x * x
  return Math.min(TRANSITION_OVERSHOOT_MAX, eased)
}

/** Target idle-sway period (~3.5s), derived from the rig's fundamental Hz. */
const IDLE_SWAY_TARGET_PERIOD_SECONDS = 3.5
const IDLE_SWAY_TIME_SCALE =
  1 /
  (FLOWER_RIG_IDLE_SWAY.components[0].frequencyHz *
    IDLE_SWAY_TARGET_PERIOD_SECONDS)

const ROTATION_SWAY_MAX_RAD = 0.045
const SKEW_SWAY_MAX_RAD = 0.02

/** Idle-sway amplitude ramps 40% (seedling) -> 100% (fullBloom), linearly. */
const SWAY_AMPLITUDE_BY_MACRO: Record<PlantMacroStage, number> = {
  seedling: 0.4,
  sprout: 0.55,
  bud: 0.7,
  halfBloom: 0.85,
  fullBloom: 1,
}

const OUTGOING_SPRITE_LABEL = "plant-sprite-outgoing"

export interface AssetPlantViewOptions {
  label?: string
  /** Complete stage texture set for this team slot's species. */
  stages: PlantStageTextures
  /** Optional shared full-colour pot texture for the production composition. */
  potTexture?: Texture
  /**
   * When true, disables idle sway, the spring overshoot and the crossfade
   * on stage change (prefers-reduced-motion): instant swap, alpha 1,
   * rotation 0, skew 0. Default false.
   */
  reducedMotion?: boolean
  /**
   * Idle-sway phase offset in seconds (default 0). Give each team slot a
   * different value so beds don't sway in lockstep.
   */
  swayPhase?: number
}

export class AssetPlantView {
  readonly root: Container
  private readonly pot?: Sprite
  private readonly sprite: Sprite
  /**
   * Reused crossfade partner for the outgoing texture on macro change.
   * Never created when `reducedMotion` is on: it is a readonly constructor
   * option, so the no-crossfade case has nothing to keep alive.
   */
  private readonly spriteOut?: Sprite
  private readonly stages: PlantStageTextures
  private readonly reducedMotion: boolean
  private readonly swayPhase: number
  private growthStage = 0
  private macro: PlantMacroStage = "seedling"
  /** Transition progress 0→1 on macro change (1 = settled). */
  private transitionT = 1
  /** Idle-sway clock in seconds; keeps advancing even while invisible. */
  private elapsed = 0
  /** Texture natural size (square, contain-fit). */
  private textureSize: number

  constructor(options: AssetPlantViewOptions) {
    this.stages = options.stages
    this.reducedMotion = options.reducedMotion ?? false
    this.swayPhase = options.swayPhase ?? 0
    this.root = new Container()
    this.root.label = options.label ?? "asset-plant"

    if (options.potTexture) {
      this.pot = new Sprite(options.potTexture)
      this.pot.label = "plant-pot-sprite"
      this.pot.anchor.set(0.5, 1)
      this.pot.tint = 0xffffff
      const potScale =
        POT_VISIBLE_WIDTH_PX / Math.max(1, options.potTexture.width)
      this.pot.scale.set(potScale)
      this.pot.visible = false
      this.root.addChild(this.pot)
    }

    if (!this.reducedMotion) {
      this.spriteOut = new Sprite(this.stages.seedling)
      this.spriteOut.label = OUTGOING_SPRITE_LABEL
      this.spriteOut.anchor.set(0.5, 1)
      this.spriteOut.tint = 0xffffff
      this.spriteOut.visible = false
      this.root.addChild(this.spriteOut)
    }

    this.sprite = new Sprite(this.stages.seedling)
    this.sprite.label = "plant-sprite"
    this.sprite.anchor.set(0.5, 1)
    this.sprite.tint = 0xffffff
    this.sprite.visible = false
    this.root.addChild(this.sprite)

    this.textureSize = Math.max(
      1,
      Math.min(this.stages.fullBloom.width, this.stages.fullBloom.height),
    )
    this.applyStage(0, true)
  }

  getGrowthStage(): number {
    return this.growthStage
  }

  getMacroStage(): PlantMacroStage {
    return this.macro
  }

  /** Per-frame update: idle sway + the stage transition. Call every tick. */
  update(deltaTime: number): void {
    this.elapsed += deltaTime / TICKER_BASELINE_FPS
    if (this.transitionT < 1) {
      this.transitionT = this.reducedMotion
        ? 1
        : Math.min(1, this.transitionT + deltaTime * TRANSITION_RATE_PER_TICK)
    }
    this.applyVisual()
  }

  setGrowthStage(stage: number): void {
    const next = Math.min(MAX_GROWTH, Math.max(0, Math.floor(stage)))
    if (next === this.growthStage) return
    this.growthStage = next
    const nextMacro = plantMacroStageForGrowth(next)
    if (nextMacro !== this.macro) {
      const outgoingTexture = this.sprite.visible
        ? this.sprite.texture
        : undefined
      this.macro = nextMacro
      this.transitionT = this.reducedMotion ? 1 : 0
      this.applyStage(next, false, outgoingTexture)
    } else {
      this.applyStage(next, false)
    }
  }

  destroy(): void {
    this.root.destroy({ children: true })
  }

  /** Swap texture + visibility for the current stage; scale applied in applyVisual. */
  private applyStage(
    stage: number,
    immediate: boolean,
    outgoingTexture?: Texture,
  ): void {
    if (stage === 0) {
      if (this.pot) this.pot.visible = false
      this.sprite.visible = false
      if (this.spriteOut) this.spriteOut.visible = false
      return
    }
    if (this.pot) this.pot.visible = true
    const tex = this.stages[this.macro]
    if (this.sprite.texture !== tex) {
      this.sprite.texture = tex
    }
    this.sprite.visible = true
    if (this.spriteOut) {
      if (outgoingTexture && outgoingTexture !== tex) {
        this.spriteOut.texture = outgoingTexture
        this.spriteOut.visible = true
        this.spriteOut.alpha = 1
      } else {
        this.spriteOut.visible = false
      }
    }
    if (immediate || this.reducedMotion) {
      this.transitionT = 1
    }
    this.applyVisual()
  }

  private applyVisual(): void {
    if (!this.sprite.visible) return
    const scaleFactor = stageScale(this.growthStage, this.macro)
    const trans = this.transitionT
    // Overshoot-ease spring pop (contract §2); ease(1) === 1, so the
    // settled scale is unchanged from the pre-motion baseline.
    const ease = easeOutBackClamped(trans)
    const s =
      (FULL_HEIGHT_PX / this.textureSize) * scaleFactor * (0.85 + 0.15 * ease)
    const frameSize = this.textureSize * s
    const y =
      PLANT_STEM_TARGET_Y +
      (PLANT_VIEWBOX_SIZE - PLANT_STEM_BASE_Y) * (frameSize / PLANT_VIEWBOX_SIZE)

    let rotation = 0
    let skewX = 0
    if (!this.reducedMotion) {
      const swayTimeMs =
        (this.elapsed + this.swayPhase) * 1000 * IDLE_SWAY_TIME_SCALE
      const sway = computeFlowerRigIdleSway(swayTimeMs)
      // Recover the shared, bounded [-1, 1] base signal from the rig's most
      // pronounced (head) bone, then re-scale it to this view's own caps.
      const headSwayMax =
        FLOWER_RIG_IDLE_SWAY.boneAmplitudes[3] *
        FLOWER_RIG_IDLE_SWAY.segmentDamping[3]
      const rawSignal = headSwayMax > 0 ? sway[3] / headSwayMax : 0
      const signal = Math.max(-1, Math.min(1, rawSignal))
      const amplitudeFactor = SWAY_AMPLITUDE_BY_MACRO[this.macro]
      rotation = signal * ROTATION_SWAY_MAX_RAD * amplitudeFactor
      skewX = signal * SKEW_SWAY_MAX_RAD * amplitudeFactor
    }

    // Outgoing + incoming sprites share position, scale and sway; only
    // alpha differs (crossfade), never a hard pop from half transparency.
    const sprites = this.spriteOut ? [this.spriteOut, this.sprite] : [this.sprite]
    for (const sprite of sprites) {
      if (!sprite.visible) continue
      sprite.scale.set(s, s)
      sprite.y = y
      sprite.rotation = rotation
      sprite.skew.x = skewX
    }
    this.sprite.alpha = trans
    if (this.spriteOut && this.spriteOut.visible) {
      this.spriteOut.alpha = 1 - trans
      if (trans >= 1) this.spriteOut.visible = false
    }
  }
}
