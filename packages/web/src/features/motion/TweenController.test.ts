import { describe, it, expect, vi } from "vitest"
import {
  createTween,
  TweenController,
  EASING,
  type TweenConfig,
} from "./TweenController"

describe("createTween", () => {
  it("keeps cubic-bezier endpoints exact", () => {
    expect(EASING.pose(0)).toBe(0)
    expect(EASING.pose(1)).toBe(1)
    expect(EASING.pose(0.5)).toBeCloseTo(0.5, 3)
  })

  it("interpolates to from-value at t=0", () => {
    const onUpdate = vi.fn()
    const startMs = 0

    const config: TweenConfig = {
      from: { rotation: 0, scaleX: 1 },
      to: { rotation: -0.2, scaleX: 1.02 },
      durationMs: 300,
      startMs,
      onUpdate,
    }

    const tween = createTween(config)
    tween.update(startMs)

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(0, 0.001),
        scaleX: expect.closeTo(1, 0.001),
      }),
    )
  })

  it("interpolates halfway at t=0.5", () => {
    const onUpdate = vi.fn()
    const startMs = 0

    const config: TweenConfig = {
      from: { rotation: 0, scaleX: 1 },
      to: { rotation: -0.2, scaleX: 1.02 },
      durationMs: 300,
      startMs,
      easing: EASING.linear,
      onUpdate,
    }

    const tween = createTween(config)
    tween.update(startMs + 150)

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(-0.1, 0.001),
        scaleX: expect.closeTo(1.01, 0.001),
      }),
    )
  })

  it("interpolates to to-value at t=1", () => {
    const onUpdate = vi.fn()
    const onComplete = vi.fn()
    const startMs = 0

    const config: TweenConfig = {
      from: { rotation: 0, scaleX: 1 },
      to: { rotation: -0.2, scaleX: 1.02 },
      durationMs: 300,
      startMs,
      onUpdate,
      onComplete,
    }

    const tween = createTween(config)
    const isRunning = tween.update(startMs + 300)

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(-0.2, 0.001),
        scaleX: expect.closeTo(1.02, 0.001),
      }),
    )
    expect(onComplete).toHaveBeenCalled()
    expect(isRunning).toBe(false)
  })

  it("clamps t to [0, 1]", () => {
    const onUpdate = vi.fn()
    const onComplete = vi.fn()
    const startMs = 0

    const config: TweenConfig = {
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      startMs,
      onUpdate,
      onComplete,
    }

    const tween = createTween(config)
    tween.update(startMs + 500)

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(1, 0.001),
      }),
    )
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it("applies easing function", () => {
    const onUpdate = vi.fn()
    const startMs = 0

    const config: TweenConfig = {
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      startMs,
      easing: EASING.easeOutQuad,
      onUpdate,
    }

    const tween = createTween(config)
    tween.update(startMs + 50)

    // At t=0.5, easeOutQuad = 1 - (1 - 0.5)^2 = 1 - 0.25 = 0.75
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(0.75, 0.001),
      }),
    )
  })

  it("handles offsetY interpolation", () => {
    const onUpdate = vi.fn()
    const startMs = 0

    const config: TweenConfig = {
      from: { offsetY: 0 },
      to: { offsetY: 10 },
      durationMs: 100,
      startMs,
      easing: EASING.linear,
      onUpdate,
    }

    const tween = createTween(config)
    tween.update(startMs + 50)

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        offsetY: expect.closeTo(5, 0.001),
      }),
    )
  })

  it("does not fire onComplete before duration", () => {
    const onComplete = vi.fn()
    const startMs = 0
    const tween = createTween({
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      startMs,
      onUpdate: () => {},
      onComplete,
    })

    tween.update(startMs + 50)
    expect(onComplete).not.toHaveBeenCalled()
  })
})

describe("TweenController", () => {
  it("runs multiple tweens simultaneously", () => {
    const onUpdate1 = vi.fn()
    const onUpdate2 = vi.fn()
    const startMs = 0

    const controller = new TweenController()
    controller.start({
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      startMs,
      easing: EASING.linear,
      onUpdate: onUpdate1,
    })
    controller.start({
      from: { scaleX: 1 },
      to: { scaleX: 2 },
      durationMs: 100,
      startMs,
      easing: EASING.linear,
      onUpdate: onUpdate2,
    })

    controller.update(startMs + 50)

    expect(onUpdate1).toHaveBeenCalledWith(
      expect.objectContaining({
        rotation: expect.closeTo(0.5, 0.001),
      }),
    )
    expect(onUpdate2).toHaveBeenCalledWith(
      expect.objectContaining({
        scaleX: expect.closeTo(1.5, 0.001),
      }),
    )
  })

  it("removes completed tweens", () => {
    const onComplete1 = vi.fn()
    const onComplete2 = vi.fn()
    const onUpdate1 = vi.fn()
    const onUpdate2 = vi.fn()
    const startMs = 0

    const controller = new TweenController()
    controller.start({
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      startMs,
      onUpdate: onUpdate1,
      onComplete: onComplete1,
    })
    controller.start({
      from: { scaleX: 1 },
      to: { scaleX: 2 },
      durationMs: 200,
      startMs,
      onUpdate: onUpdate2,
      onComplete: onComplete2,
    })

    // First tween completes
    controller.update(startMs + 100)
    expect(onComplete1).toHaveBeenCalled()
    expect(onComplete2).not.toHaveBeenCalled()

    // Second tween still running
    controller.update(startMs + 150)
    expect(onUpdate2).toHaveBeenCalled()
    expect(onComplete2).not.toHaveBeenCalled()

    // Second tween completes
    controller.update(startMs + 200)
    expect(onComplete2).toHaveBeenCalled()
  })

  it("destroy clears all tweens", () => {
    const onComplete = vi.fn()
    const controller = new TweenController()

    controller.start({
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 100,
      onUpdate: () => {},
      onComplete,
    })

    controller.destroy()
    const startMs = 0
    controller.update(startMs + 50)

    expect(onComplete).not.toHaveBeenCalled()
  })

  it("reports idle when no tween is running", () => {
    const controller = new TweenController()
    expect(controller.isIdle()).toBe(true)
    controller.start({
      from: { rotation: 0 },
      to: { rotation: 1 },
      durationMs: 50,
      startMs: 0,
      onUpdate: () => {},
    })
    expect(controller.isIdle()).toBe(false)
    controller.update(50)
    expect(controller.isIdle()).toBe(true)
  })
})
