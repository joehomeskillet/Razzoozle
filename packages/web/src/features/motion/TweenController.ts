/**
 * TweenController — minimal, Pixi-Ticker-compatible tween infrastructure
 * for transform animations (rotation, scale, position). Per-frame updates
 * are driven by an explicit `nowMs` so the controller stays testable
 * without owning its own clock; the scene's Pixi ticker is the canonical
 * producer (PyramidScene.onTick computes `nowMs` and calls
 * `controller.update(nowMs)` / `view.updateTweens(nowMs)` once per
 * frame — never setTimeout, per R25).
 *
 * Completion contract (P2-6): the FIRST update where
 * `elapsed >= durationMs` fires `onComplete` exactly once and removes
 * the tween. Prefer an explicit `startMs` (injected by the caller on the
 * first ticker frame) so tests and production share the same clock and
 * avoid `performance.now()` skew between construction and update.
 */

export type EasingFunction = (t: number) => number

/** CSS-compatible cubic-bezier easing, solved by its x coordinate. */
export function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): EasingFunction {
  const coordinate = (t: number, first: number, second: number): number => {
    const inverse = 1 - t
    return (
      3 * inverse * inverse * t * first +
      3 * inverse * t * t * second +
      t * t * t
    )
  }

  return (input: number): number => {
    const x = Math.min(1, Math.max(0, input))
    if (x === 0 || x === 1) return x
    let low = 0
    let high = 1
    let parameter = x
    for (let iteration = 0; iteration < 12; iteration += 1) {
      parameter = (low + high) / 2
      if (coordinate(parameter, x1, x2) < x) low = parameter
      else high = parameter
    }
    return coordinate(parameter, y1, y2)
  }
}

export const EASING = {
  linear: (t: number) => t,
  easeInQuad: (t: number) => t * t,
  easeOutQuad: (t: number) => 1 - (1 - t) * (1 - t),
  easeInOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  /** Standard CSS ease-in-out cubic-bezier for normal pose transitions. */
  pose: cubicBezier(0.42, 0, 0.58, 1),
  /** Smooth ease-in-out for rest breathing (1.0 ↔ 1.02 over 1.6s). */
  easeInOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
} as const

export interface TweenTarget {
  rotation?: number
  scaleX?: number
  scaleY?: number
  offsetY?: number
}

export interface TweenConfig {
  from: TweenTarget
  to: TweenTarget
  durationMs: number
  easing?: EasingFunction
  /**
   * Explicit tween epoch. When omitted, the first `update(nowMs)` call
   * latches `nowMs` as the start — never rely on constructor-time
   * `performance.now()` for the completion gate.
   */
  startMs?: number
  onUpdate: (current: TweenTarget) => void
  onComplete?: () => void
}

export function createTween(config: TweenConfig): {
  update(nowMs: number): boolean
} {
  let startTime = config.startMs
  let completed = false

  return {
    update(nowMs: number): boolean {
      if (completed) return false
      if (startTime === undefined) {
        startTime = nowMs
      }
      const elapsed = nowMs - startTime
      const duration = Math.max(config.durationMs, 0)
      const t =
        duration === 0 ? 1 : Math.min(Math.max(elapsed / duration, 0), 1)
      const easedT = (config.easing ?? EASING.pose)(t)

      const current: TweenTarget = {}
      if (
        config.from.rotation !== undefined &&
        config.to.rotation !== undefined
      ) {
        current.rotation =
          config.from.rotation +
          (config.to.rotation - config.from.rotation) * easedT
      }
      if (config.from.scaleX !== undefined && config.to.scaleX !== undefined) {
        current.scaleX =
          config.from.scaleX + (config.to.scaleX - config.from.scaleX) * easedT
      }
      if (config.from.scaleY !== undefined && config.to.scaleY !== undefined) {
        current.scaleY =
          config.from.scaleY + (config.to.scaleY - config.from.scaleY) * easedT
      }
      if (
        config.from.offsetY !== undefined &&
        config.to.offsetY !== undefined
      ) {
        current.offsetY =
          config.from.offsetY +
          (config.to.offsetY - config.from.offsetY) * easedT
      }

      config.onUpdate(current)

      if (elapsed >= duration) {
        completed = true
        config.onComplete?.()
        return false
      }
      return true
    },
  }
}

export class TweenController {
  private activeTweens: Array<ReturnType<typeof createTween>> = []

  /**
   * Start a new tween. Caller is responsible for calling update() every frame.
   * If another tween is already running on this controller, both advance
   * independently — they are popped only when their own completion gate fires.
   */
  start(config: TweenConfig): void {
    this.activeTweens.push(createTween(config))
  }

  /**
   * Update all active tweens. Call once per frame from Pixi ticker.
   * @param nowMs current time (explicit / injected clock)
   */
  update(nowMs: number): void {
    this.activeTweens = this.activeTweens.filter((tween) => tween.update(nowMs))
  }

  /** True when no tween is currently running on this controller. */
  isIdle(): boolean {
    return this.activeTweens.length === 0
  }

  /**
   * Stop all tweens and reset. `onComplete` is NOT fired for tweens
   * cancelled this way (destroy during a still-running climb is tear-down,
   * not a settle).
   */
  destroy(): void {
    this.activeTweens = []
  }
}
