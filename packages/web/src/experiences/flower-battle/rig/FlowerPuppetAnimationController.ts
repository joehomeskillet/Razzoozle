/**
 * FlowerPuppetAnimationController.ts — Stateful animation controller for
 * puppet rigs (WP-PIX-04B; ADR-013 procedural puppet rig; Issue #971).
 *
 * Encapsulates a FlowerPuppetRig instance with mutable stage/elapsedMs/
 * reducedMotion state. update(deltaMs) accumulates time and re-evaluates
 * the rig. setStage() and setReducedMotion() change behavior without
 * resetting the clock (R6).
 *
 * PoC scope: no pixi.js container ownership, no external resource binding,
 * no React. This wrapper is pure state management around the core rig math.
 * Render layers own all visual styling and container lifecycle.
 *
 * Vorbild: GardenAtmosphereController (update/destroy facade), modified for
 * the PoC constraint of no Pixi container binding.
 */

import {
  createFlowerPuppetRig,
  type FlowerPuppetRig,
  type FlowerPuppetRigOptions,
} from "./createFlowerPuppetRig"
import type { FlowerRigPoints } from "./flower-rig.types"

export interface FlowerPuppetAnimationControllerOptions {
  readonly rig?: FlowerPuppetRig
  readonly initialStage?: number
  readonly reducedMotion?: boolean
}

/**
 * Stateful animation controller for a puppet rig. Manages mutable stage,
 * elapsedMs, and reducedMotion state. update(deltaMs) accumulates time and
 * returns the re-evaluated points. setStage() and setReducedMotion() change
 * behavior without resetting the clock.
 */
export class FlowerPuppetAnimationController {
  private rig: FlowerPuppetRig
  private stage: number
  private elapsedMs: number
  private reducedMotion: boolean
  private lastPoints: FlowerRigPoints

  constructor(options?: FlowerPuppetAnimationControllerOptions) {
    this.rig = options?.rig ?? createFlowerPuppetRig()
    this.stage = options?.initialStage ?? 0
    this.reducedMotion = options?.reducedMotion ?? false
    this.elapsedMs = 0
    this.lastPoints = this.rig.evaluate(this.stage, this.elapsedMs, this.reducedMotion)
  }

  /**
   * Change the growth stage without resetting the clock. The stage affects
   * which baked keyframe is sampled; the clock (elapsedMs) continues from
   * its current value.
   */
  setStage(stage: number): void {
    this.stage = stage
    this.lastPoints = this.rig.evaluate(this.stage, this.elapsedMs, this.reducedMotion)
  }

  /**
   * Toggle reduced motion. When true, the rig returns the exact baked pose
   * with no sway. When false, sway is computed from the clock. The clock
   * continues from its current value (not reset).
   */
  setReducedMotion(reducedMotion: boolean): void {
    this.reducedMotion = reducedMotion
    this.lastPoints = this.rig.evaluate(this.stage, this.elapsedMs, this.reducedMotion)
  }

  /**
   * Advance the animation by deltaMs milliseconds and return the newly
   * evaluated points. Accumulates elapsedMs additively — successive calls
   * accumulate time rather than replacing it.
   */
  update(deltaMs: number): FlowerRigPoints {
    this.elapsedMs += deltaMs
    this.lastPoints = this.rig.evaluate(this.stage, this.elapsedMs, this.reducedMotion)
    return this.lastPoints
  }

  /**
   * Return the last evaluated points without advancing the clock. Called
   * between update() calls to read the current state without side effects.
   */
  getPoints(): FlowerRigPoints {
    return this.lastPoints
  }

  /**
   * Reset internal state. This PoC holds no external resources (no Pixi
   * containers, no timers, no async handles), so destroy() is a pure reset
   * of stage/elapsedMs/reducedMotion to defaults. Idempotent: calling twice
   * is safe (no-op on the second call).
   */
  destroy(): void {
    this.stage = 0
    this.elapsedMs = 0
    this.reducedMotion = false
    this.lastPoints = this.rig.evaluate(this.stage, this.elapsedMs, this.reducedMotion)
  }
}
