/**
 * createFlowerPuppetRig.ts — Factory for stateless rig instances (WP-PIX-04B;
 * ADR-013 procedural puppet rig; Issue #971).
 *
 * Pure TypeScript wrapper composing the core flower-rig math functions into
 * instance-bound wrappers. No pixi.js, no motion, no React, no colors — render
 * layers own all visual styling.
 *
 * `FlowerPuppetRig.evaluate()` is a pure function of (stage, timeMs,
 * reducedMotion) using the instance-bound idleSwayConfig (not the module
 * default). This allows per-puppet sway customization without modifying the
 * shared core math.
 */

import {
  computeFlowerRigIdleSway,
  FLOWER_RIG_IDLE_SWAY,
  sampleFlowerRigPose,
  solveFlowerRigFk,
} from "./flower-rig-math"
import {
  type FlowerRigIdleSwayConfig,
  type FlowerRigPoints,
  type FlowerRigVec2,
} from "./flower-rig.types"

export interface FlowerPuppetRigOptions {
  readonly idleSwayConfig?: FlowerRigIdleSwayConfig
  readonly root?: FlowerRigVec2
}

export interface FlowerPuppetRig {
  readonly idleSwayConfig: FlowerRigIdleSwayConfig
  readonly root: FlowerRigVec2
  evaluate(stage: number, timeMs: number, reducedMotion: boolean): FlowerRigPoints
}

/**
 * Factory: creates a stateless rig instance bound to an optional idleSwayConfig
 * and root offset. The evaluate method uses the instance config instead of the
 * module-level default, enabling per-puppet customization.
 */
export function createFlowerPuppetRig(
  options?: FlowerPuppetRigOptions,
): FlowerPuppetRig {
  const idleSwayConfig = options?.idleSwayConfig ?? FLOWER_RIG_IDLE_SWAY
  const root = options?.root ?? { x: 0, y: 0 }

  return {
    idleSwayConfig,
    root,
    evaluate(stage: number, timeMs: number, reducedMotion: boolean): FlowerRigPoints {
      const pose = sampleFlowerRigPose(stage)
      if (Object.is(reducedMotion, true)) {
        return solveFlowerRigFk(pose, root)
      }
      // Single source: undefined/nullish → 0; any non-finite number → 0.
      const rawTimeMs = timeMs
      const normalizedTimeMs = Number.isFinite(rawTimeMs) ? rawTimeMs : 0
      const sway = computeFlowerRigIdleSway(normalizedTimeMs, idleSwayConfig)
      const swayedPose: typeof pose = {
        ...pose,
        localAngles: [
          pose.localAngles[0] + sway[0],
          pose.localAngles[1] + sway[1],
          pose.localAngles[2] + sway[2],
          pose.localAngles[3] + sway[3],
        ],
      }
      return solveFlowerRigFk(swayedPose, root)
    },
  }
}
