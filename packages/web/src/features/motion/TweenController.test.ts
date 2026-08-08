import { describe, it, expect, vi } from 'vitest';
import { Tween, TweenController, EASING, type TweenConfig } from './TweenController';

describe('Tween', () => {
  it('interpolates to from-value at t=0', () => {
    const onUpdate = vi.fn();
    const startTime = performance.now();

    const config: TweenConfig = {
      from: { rotation: 0, scaleX: 1 },
      to: { rotation: -0.2, scaleX: 1.02 },
      durationMs: 300,
      onUpdate,
    };

    const tween = new Tween(config);
    tween.update(startTime);

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(0, 0.001),
        scaleX: expect.closeTo(1, 0.001),
      })
    );
  });

  it('interpolates halfway at t=0.5', () => {
    const onUpdate = vi.fn();
    const startTime = performance.now();

    const config: TweenConfig = {
      from: { rotation: 0, scaleX: 1 },
      to: { rotation: -0.2, scaleX: 1.02 },
      durationMs: 300,
      easing: EASING.linear,
      onUpdate,
    };

    const tween = new Tween(config);
    tween.update(startTime + 150);

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(-0.1, 0.001),
        scaleX: expect.closeTo(1.01, 0.001),
      })
    );
  });

  it('interpolates to to-value at t=1', () => {
    const onUpdate = vi.fn();
    const onComplete = vi.fn();
    const startTime = performance.now();

    const config: TweenConfig = {
      from: { rotation: 0, scaleX: 1 },
      to: { rotation: -0.2, scaleX: 1.02 },
      durationMs: 300,
      onUpdate,
      onComplete,
    };

    const tween = new Tween(config);
    const isRunning = tween.update(startTime + 300);

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(-0.2, 0.001),
        scaleX: expect.closeTo(1.02, 0.001),
      })
    );
    expect(onComplete).toHaveBeenCalled();
    expect(isRunning).toBe(false);
  });

  it('clamps t to [0, 1]', () => {
    const onUpdate = vi.fn();
    const onComplete = vi.fn();
    const startTime = performance.now();

    const config: TweenConfig = {
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      onUpdate,
      onComplete,
    };

    const tween = new Tween(config);
    tween.update(startTime + 500);

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(1, 0.001),
      })
    );
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('applies easing function', () => {
    const onUpdate = vi.fn();
    const startTime = performance.now();

    const config: TweenConfig = {
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      easing: EASING.easeOutQuad,
      onUpdate,
    };

    const tween = new Tween(config);
    tween.update(startTime + 50);

    // At t=0.5, easeOutQuad = 1 - (1 - 0.5)^2 = 1 - 0.25 = 0.75
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(0.75, 0.001),
      })
    );
  });

  it('handles offsetY interpolation', () => {
    const onUpdate = vi.fn();
    const startTime = performance.now();

    const config: TweenConfig = {
      from: { offsetY: 0 },
      to: { offsetY: 10 },
      durationMs: 100,
      easing: EASING.linear,
      onUpdate,
    };

    const tween = new Tween(config);
    tween.update(startTime + 50);

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        offsetY: expect.closeTo(5, 0.001),
      })
    );
  });
});

describe('TweenController', () => {
  it('runs multiple tweens simultaneously', () => {
    const onUpdate1 = vi.fn();
    const onUpdate2 = vi.fn();
    const startTime = performance.now();

    const controller = new TweenController();
    controller.start({
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      easing: EASING.linear,
      onUpdate: onUpdate1,
    });
    controller.start({
      from: { scaleX: 1 },
      to: { scaleX: 2 },
      durationMs: 100,
      easing: EASING.linear,
      onUpdate: onUpdate2,
    });

    controller.update(startTime + 50);

    expect(onUpdate1).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(0.5, 0.001),
      })
    );
    expect(onUpdate2).toHaveBeenCalledWith(
      expect.objectContaining({
        scaleX: expect.closeTo(1.5, 0.001),
      })
    );
  });

  it('removes completed tweens', () => {
    const onComplete1 = vi.fn();
    const onComplete2 = vi.fn();
    const onUpdate1 = vi.fn();
    const onUpdate2 = vi.fn();
    const startTime = performance.now();

    const controller = new TweenController();
    controller.start({
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      onUpdate: onUpdate1,
      onComplete: onComplete1,
    });
    controller.start({
      from: { scaleX: 1 },
      to: { scaleX: 2 },
      durationMs: 200,
      onUpdate: onUpdate2,
      onComplete: onComplete2,
    });

    // First tween completes
    controller.update(startTime + 100);
    expect(onComplete1).toHaveBeenCalled();
    expect(onComplete2).not.toHaveBeenCalled();

    // Second tween still running
    controller.update(startTime + 150);
    expect(onUpdate2).toHaveBeenCalled();
    expect(onComplete2).not.toHaveBeenCalled();

    // Second tween completes
    controller.update(startTime + 200);
    expect(onComplete2).toHaveBeenCalled();
  });

  it('destroy clears all tweens', () => {
    const onComplete = vi.fn();
    const controller = new TweenController();

    controller.start({
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      onUpdate: () => {},
      onComplete,
    });

    controller.destroy();
    const startTime = performance.now();
    controller.update(startTime + 50);

    expect(onComplete).not.toHaveBeenCalled();
  });
});
