/**
 * TweenController — minimal, Pixi-Ticker-compatible tween infrastructure
 * for transform animations (rotation, scale, position). Stateless per-frame
 * updates driven by performance.now(), not Frame-relative time.
 *
 * Usage:
 * ```ts
 * const controller = new TweenController();
 * controller.start({
 *   from: { rotation: 0, scaleX: 1 },
 *   to: { rotation: -0.2, scaleX: 1.02 },
 *   durationMs: 300,
 *   easing: EASING.easeOutQuad,
 *   onUpdate: (current) => {
 *     figure.rotation = current.rotation ?? 0;
 *     figure.scale.set(current.scaleX ?? 1, current.scaleY ?? 1);
 *   },
 *   onComplete: () => console.log('done'),
 * });
 *
 * // Each frame, call update with current time:
 * controller.update(performance.now());
 * ```
 */

export type EasingFunction = (t: number) => number;

export const EASING = {
  linear: (t: number) => t,
  easeInQuad: (t: number) => t * t,
  easeOutQuad: (t: number) => 1 - (1 - t) * (1 - t),
  easeInOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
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
  onUpdate: (current: TweenTarget) => void;
  onComplete?: () => void;
}

/**
 * Stateless tween runner. Called once per frame via update(nowMs).
 * Returns true if tween is still running; false if complete.
 */
export class Tween {
  private startTime: number;
  private config: TweenConfig;

  constructor(config: TweenConfig) {
    this.config = config;
    this.startTime = performance.now();
  }

  update(nowMs: number): boolean {
    const elapsed = nowMs - this.startTime;
    const t = Math.min(elapsed / this.config.durationMs, 1);
    const easedT = (this.config.easing ?? EASING.easeOutQuad)(t);

    // Interpolate each property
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

    if (t >= 1) {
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
   */
  start(config: TweenConfig): void {
    this.activeTweens.push(new Tween(config));
  }

  /**
   * Update all active tweens. Call once per frame from Pixi ticker.
   * @param nowMs current time (performance.now())
   */
  update(nowMs: number): void {
    this.activeTweens = this.activeTweens.filter((tween) =>
      tween.update(nowMs)
    );
  }

  /**
   * Stop all tweens and reset.
   */
  destroy(): void {
    this.activeTweens = [];
  }
}
