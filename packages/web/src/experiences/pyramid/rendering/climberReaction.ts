/**
 * Climber reaction controller — edge-triggered glide + pose-as-moment
 * (Design §5 finding #1 + #2, WP pyrdrama-1).
 *
 * - Position is interpolated, never set: a step climb glides 400ms
 *   ease-out-cubic, the same duration/easing as deep-sea's
 *   `FishReactionController.glideX()` (fishSlot.ts) — the pattern this
 *   borrows, per the design direction's "erst anschliessen" rule.
 *   A step down or sideways takes 200ms ease-out-quad.
 * - A pose is a moment, not a state: `climb`/`cheer`/`rest` hold for a
 *   fixed duration, then the caller reads `currentPose()` back to `idle`.
 *   `ClimberView` itself stays state-machine-free (caller-driven, per its
 *   own docstring) — the moment/timer lives here, one layer up.
 * - `reducedMotion` disables the eased glide, the miss-wobble and every timed
 *   pose: its ticker stands still, so a held pose would never revert. Only the
 *   permanent `final` pose remains.
 * - `celebrate()` (WP pyrfin-1, Design §5 "Ein Schlussmoment") is the one
 *   exception to "a pose is a moment, not a state": the game is over, no
 *   later climb/cheer/miss can ever supersede it, so it holds `final`
 *   permanently instead of on a timer.
 */

import type { ClimberPose, ClimberSlot } from "./climberSlots"

/** Shared P2-6 contract for root glide and ClimberView's climb pose. */
export const CLIMB_ANIMATION_DURATION_MS = 400
/** Backward-compatible name used by existing reaction tests and callers. */
export const CLIMB_GLIDE_DURATION_MS = CLIMB_ANIMATION_DURATION_MS
/** Climb pose is a moment: it holds for exactly the glide, then reverts. */
export const CLIMB_POSE_HOLD_MS = CLIMB_GLIDE_DURATION_MS
/** Cheer marks taking the lead — a beat longer than a plain step climb. */
export const CHEER_POSE_HOLD_MS = 500
/** Miss wobble — Tiefsee's "Zittern, Absinken" equivalent for a scoreless round. */
export const MISS_WOBBLE_DURATION_MS = 260
export const MISS_WOBBLE_AMPLITUDE = 5
export const MISS_WOBBLE_FREQUENCY = 0.05
export const MISS_DIP_AMPLITUDE = 4
export const MISS_POSE_HOLD_MS = 400
/**
 * Winner celebration hold — never expires (Design §5). Every other moment on
 * this controller reverts because a later moment might need the pose back;
 * `game_complete` is terminal, so nothing ever will.
 */
export const CELEBRATION_POSE_HOLD_MS = Number.POSITIVE_INFINITY

export class ClimberReactionController {
  private readonly reducedMotion: boolean
  private glideFromX: number
  private glideFromY: number
  private glideToX: number
  private glideToY: number
  private glideT = 0
  private glideDuration = CLIMB_GLIDE_DURATION_MS
  private cheerAfterLanding = false
  private glideActive = false
  private glideJustLanded = false

  private wobbleT = 0
  private wobbleActive = false

  private heldPose: ClimberPose | undefined
  private poseHoldMs = 0

  constructor(reducedMotion: boolean, initialX: number, initialY: number) {
    this.reducedMotion = reducedMotion
    this.glideFromX = initialX
    this.glideToX = initialX
    this.glideFromY = initialY
    this.glideToY = initialY
  }

  /**
   * Glides to a new place and holds a pose for the glide's duration: `climb` when
   * the team's step increased, `idle` for any other move (`ascent` false).
   */
  climbTo(toX: number, toY: number, ascent = true): void {
    if (this.glideToX === toX && this.glideToY === toY) return
    this.glideDuration = ascent ? CLIMB_GLIDE_DURATION_MS : 200
    this.glideFromX = this.positionX()
    this.glideFromY = this.positionY()
    this.wobbleActive = false
    this.cheerAfterLanding = false
    this.glideToX = toX
    this.glideToY = toY
    this.glideT = 0
    this.glideActive = !this.reducedMotion
    if (!this.reducedMotion) this.holdPose(ascent ? "climb" : "idle", this.glideDuration)
  }

  /** Defensive reposition (roster/backdrop change without a step climb) — snaps, no FX. */
  snapTo(toX: number, toY: number): void {
    this.glideFromX = toX
    this.glideToX = toX
    this.glideFromY = toY
    this.glideToY = toY
    this.glideT = 0
    this.glideActive = false
  }

  get moving(): boolean {
    return this.glideActive
  }

  /** Edge trigger: the team gained a rank this update. During a glide it waits for the landing. */
  cheer(): void {
    if (this.reducedMotion) return
    if (this.glideActive) {
      this.cheerAfterLanding = true
      return
    }
    this.holdPose("cheer", CHEER_POSE_HOLD_MS)
  }

  /** Edge trigger: a round landed without progress or a correct answer (Design finding #3). */
  miss(): void {
    if (this.reducedMotion || this.heldPose === "climb") return
    this.wobbleT = 0
    this.wobbleActive = !this.reducedMotion
    this.holdPose("rest", MISS_POSE_HOLD_MS)
  }

  /**
   * Edge trigger: this team won the game (Design §5, WP pyrfin-1). Holds
   * `final` permanently — unlike every other moment here, `reducedMotion`
   * does not skip it: the pose swap itself is not a tween (only the
   * caller's sparkle burst is motion, and that's gated separately).
   */
  celebrate(): void {
    this.snapTo(this.glideToX, this.glideToY)
    this.cheerAfterLanding = false
    this.wobbleActive = false
    this.holdPose("final", CELEBRATION_POSE_HOLD_MS)
  }

  private holdPose(pose: ClimberPose, durationMs: number): void {
    this.heldPose = pose
    this.poseHoldMs = durationMs
  }

  update(deltaMs: number): void {
    if (this.glideActive) {
      this.glideT = Math.min(this.glideDuration, this.glideT + deltaMs)
      if (this.glideT >= this.glideDuration) {
        this.glideActive = false
        this.glideJustLanded = this.glideDuration === CLIMB_GLIDE_DURATION_MS
      }
    }
    if (this.wobbleActive) {
      this.wobbleT = Math.min(MISS_WOBBLE_DURATION_MS, this.wobbleT + deltaMs)
      if (this.wobbleT >= MISS_WOBBLE_DURATION_MS) this.wobbleActive = false
    }
    if (this.heldPose !== undefined) {
      // Keep the pose through the terminal ticker update. The following frame
      // releases it, after root glide and view tween both rendered their end.
      this.poseHoldMs -= deltaMs
      if (this.poseHoldMs <= 0) this.heldPose = undefined
    }
    if (this.cheerAfterLanding && !this.glideActive) {
      this.cheerAfterLanding = false
      this.cheer()
    }
  }

  /** True exactly once, the tick the climb glide reaches its target — "a foot lands". Consumes the flag. */
  consumeLanded(): boolean {
    if (this.glideJustLanded) {
      this.glideJustLanded = false
      return true
    }
    return false
  }

  glideX(): number {
    if (!this.glideActive) return this.glideToX
    const eased = 1 - (1 - this.glideT / this.glideDuration) ** (this.glideDuration === 200 ? 2 : 3)
    return this.glideFromX + (this.glideToX - this.glideFromX) * eased
  }

  glideY(): number {
    if (!this.glideActive) return this.glideToY
    const eased = 1 - (1 - this.glideT / this.glideDuration) ** (this.glideDuration === 200 ? 2 : 3)
    return this.glideFromY + (this.glideToY - this.glideFromY) * eased
  }

  private wobbleOffsetX(): number {
    if (!this.wobbleActive) return 0
    const decay = 1 - this.wobbleT / MISS_WOBBLE_DURATION_MS
    return (
      Math.sin(this.wobbleT * MISS_WOBBLE_FREQUENCY) *
      MISS_WOBBLE_AMPLITUDE *
      decay
    )
  }

  private dipOffsetY(): number {
    if (!this.wobbleActive) return 0
    const lin = this.wobbleT / MISS_WOBBLE_DURATION_MS
    return Math.sin(lin * Math.PI) * MISS_DIP_AMPLITUDE
  }

  /** Final on-screen X — the glide target plus the miss-wobble jitter. */
  positionX(): number {
    return this.glideX() + this.wobbleOffsetX()
  }

  /** Final on-screen Y — the glide target plus the miss-dip flinch. */
  positionY(): number {
    return this.glideY() + this.dipOffsetY()
  }

  /** The pose the caller should apply this frame — the held moment, or `idle` once it elapses. */
  currentPose(): ClimberPose {
    return this.heldPose ?? "idle"
  }

  /**
   * True once every eased/held effect has finished. `celebrate()` is a
   * deliberate exception — `heldPose` never clears afterwards, so this stays
   * `false` for the rest of the controller's life. No current caller polls
   * settlement post-game-end (the E2E helper watches snapshot revision
   * stability instead, `e2e/helpers/pyramid.ts`), so that's an accepted
   * trade-off, not an oversight.
   */
  isSettled(): boolean {
    return (
      !this.glideActive && !this.wobbleActive && this.heldPose === undefined
    )
  }
}

/** Applies the reaction controller's current eased position + held pose to the slot — same idiom as deep-sea's `syncFishTransform` (fishSlot.ts). */
export function syncClimberTransform(
  slot: ClimberSlot,
  reaction: ClimberReactionController,
): void {
  slot.setPosition(reaction.positionX(), reaction.positionY())
  slot.setPose(reaction.currentPose())
}
