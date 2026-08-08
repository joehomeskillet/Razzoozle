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

export type EasingFunction = (t: number) => number;

export const EASING = {
  linear: (t: number) => t,
  easeInQuad: (t: number) => t * t,
  easeOutQuad: (t: number) => 1 - (1 - t) * (1 - t),
  easeInOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  /** Smooth ease-in-out for rest breathing (1.0 ↔ 1.02 over 1.6s). */
  easeInOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
} as const;

export interface TweenTarget {
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  offsetY?: number;
}

export interface TweenConfig {
  from: TweenTarget;
  to: TweenTarget;
  durationMs: number;
  easing?: EasingFunction;
  /**
   * Explicit tween epoch. When omitted, the first `update(nowMs)` call
   * latches `nowMs` as the start — never rely on constructor-time
   * `performance.now()` for the completion gate.
   */
  startMs?: number;
  onUpdate: (current: TweenTarget) => void;
  onComplete?: () => void;
}

/**
 * Stateless tween runner. Called once per frame via update(nowMs).
 * Returns true if tween is still running; false if complete.
 */
export class Tween {
  private startTime: number | undefined;
  private config: TweenConfig;
  private completed = false;

  constructor(config: TweenConfig) {
    this.config = config;
    this.startTime = config.startMs;
  }

  /**
   * Advance the tween. Fires `onUpdate` every call; fires `onComplete`
   * exactly once when `elapsed >= durationMs`, then drops the tween
   * from the controller (P2-6 completion fix).
   */
  update(nowMs: number): boolean {
    if (this.completed) return false;
    if (this.startTime === undefined) {
      this.startTime = nowMs;
    }
    const elapsed = nowMs - this.startTime;
    const duration = Math.max(this.config.durationMs, 0);
    const t =
      duration === 0 ? 1 : Math.min(Math.max(elapsed / duration, 0), 1);
    const easedT = (this.config.easing ?? EASING.easeOutQuad)(t);

    const current: TweenTarget = {};
    if (
      this.config.from.rotation !== undefined &&
      this.config.to.rotation !== undefined
    ) {
      current.rotation =
        this.config.from.rotation +
        (this.config.to.rotation - this.config.from.rotation) * easedT;
    }
    if (
      this.config.from.scaleX !== undefined &&
      this.config.to.scaleX !== undefined
    ) {
      current.scaleX =
        this.config.from.scaleX +
        (this.config.to.scaleX - this.config.from.scaleX) * easedT;
    }
    if (
      this.config.from.scaleY !== undefined &&
      this.config.to.scaleY !== undefined
    ) {
      current.scaleY =
        this.config.from.scaleY +
        (this.config.to.scaleY - this.config.from.scaleY) * easedT;
    }
    if (
      this.config.from.offsetY !== undefined &&
      this.config.to.offsetY !== undefined
    ) {
      current.offsetY =
        this.config.from.offsetY +
        (this.config.to.offsetY - this.config.from.offsetY) * easedT;
    }

    this.config.onUpdate(current);

    if (elapsed >= duration) {
      this.completed = true;
      this.config.onComplete?.();
      return false;
    }
    return true;
  }
}

export class TweenController {
  private activeTweens: Tween[] = [];

  /**
   * Start a new tween. Caller is responsible for calling update() every frame.
   * If another tween is already running on this controller, both advance
   * independently — they are popped only when their own completion gate fires.
   */
  start(config: TweenConfig): void {
    this.activeTweens.push(new Tween(config));
  }

  /**
   * Update all active tweens. Call once per frame from Pixi ticker.
   * @param nowMs current time (explicit / injected clock)
   */
  update(nowMs: number): void {
    this.activeTweens = this.activeTweens.filter((tween) =>
      tween.update(nowMs),
    );
  }

  /** True when no tween is currently running on this controller. */
  isIdle(): boolean {
    return this.activeTweens.length === 0;
  }

  /**
   * Stop all tweens and reset. `onComplete` is NOT fired for tweens
   * cancelled this way (destroy during a still-running climb is tear-down,
   * not a settle).
   */
  destroy(): void {
    this.activeTweens = [];
  }
}
