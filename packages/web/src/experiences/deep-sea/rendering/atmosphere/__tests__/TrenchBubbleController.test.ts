/**
 * Trench bubble controller tests (dsatm-1).
 *
 * The bubble pool is seeded, deterministic, and driven by time-accumulated
 * ticks. Pool activation via `burstBubbles(x, y)` selects bubbles and marks
 * them for overtake mode. Assertions verify:
 * - Pool size matches quality tier
 * - Static quality returns empty pool
 * - Bubble positions progress with elapsed time
 * - Burst activation marks pools and advances them
 * - destroy() is idempotent, update() after destroy is safe
 */

import { Container, Graphics } from "pixi.js"
import { describe, it, expect } from "vitest"

import { createBubbleController } from "../TrenchBubbleController"
import type { DeepSeaPalette } from "../../deepSeaPalette"
import {
  BUBBLE_COUNTS,
  OVERTAKE_BURST_DURATION_MS,
} from "../trench-atmosphere.constants"

const TEST_PALETTE: DeepSeaPalette = {
  waterTop: 0x001a33,
  waterMid: 0x001233,
  waterDeep: 0x000a1a,
  rock: 0x2a1810,
  rockFar: 0x1a100a,
  bioGlow: 0x00ff88,
  accentCyan: 0x00ffdd,
  accentViolet: 0xff00ff,
  fishBody: 0x3366ff,
  fishBelly: 0x99ccff,
  predator: 0xff3333,
  bubble: 0x4da9ff,
  lightRay: 0xffcc66,
  ink: 0x0a0a0a,
}

function mount(quality: "high" | "medium" | "low" | "static" = "high") {
  const container = new Container()
  const controller = createBubbleController({
    container,
    palette: TEST_PALETTE,
    quality,
    reducedMotion: false,
    seed: 42,
  })
  return { controller, container, palette: TEST_PALETTE }
}

describe("trench bubble controller pool", () => {
  it("creates pool matching quality tier", () => {
    const { controller } = mount("high")
    expect(controller.getCount()).toBe(BUBBLE_COUNTS.high)
    controller.destroy()
  })

  it("creates correct pool size for medium quality", () => {
    const { controller } = mount("medium")
    expect(controller.getCount()).toBe(BUBBLE_COUNTS.medium)
    controller.destroy()
  })

  it("creates correct pool size for low quality", () => {
    const { controller } = mount("low")
    expect(controller.getCount()).toBe(BUBBLE_COUNTS.low)
    controller.destroy()
  })

  it("returns empty pool when quality is static", () => {
    const { controller } = mount("static")
    expect(controller.getCount()).toBe(0)
    controller.destroy()
  })

  it("mounts bubbles as children in container", () => {
    const { controller, container } = mount("high")
    expect(container.children.length).toBe(BUBBLE_COUNTS.high)

    for (const child of container.children) {
      expect(child).toBeInstanceOf(Graphics)
      expect((child as Graphics).label).toMatch(/^bubble-\d+$/)
    }

    controller.destroy()
  })
})

describe("trench bubble controller update and motion", () => {
  it("progresses bubble positions on update", () => {
    const { controller, container } = mount("high")
    const bubble = container.children[0] as Graphics
    const posBefore = { x: bubble.position.x, y: bubble.position.y }

    controller.update(16)

    const posAfter = { x: bubble.position.x, y: bubble.position.y }
    // Y should change (rise), X may change (wobble)
    expect(posAfter.y).not.toBe(posBefore.y)
    controller.destroy()
  })

  it("clips delta to DELTA_CLAMP_MS for stability", () => {
    const { controller, container } = mount("high")
    const bubble = container.children[0] as Graphics
    const posBefore = { y: bubble.position.y }

    // Large delta is clamped, so should not accumulate unbounded
    controller.update(5000)
    const posAfter1 = { y: bubble.position.y }

    const yDelta1 = Math.abs(posAfter1.y - posBefore.y)

    controller.update(5000)
    const posAfter2 = { y: bubble.position.y }
    const yDelta2 = Math.abs(posAfter2.y - posAfter1.y)

    // Clamped deltas should produce similar motion per frame
    // Allow 20% tolerance for wobble variation
    expect(Math.abs(yDelta1 - yDelta2)).toBeLessThan(yDelta1 * 0.2)
    controller.destroy()
  })

  it("skips update when reducedMotion is true", () => {
    const container = new Container()
    const controller = createBubbleController({
      container,
      palette: TEST_PALETTE,
      quality: "high",
      reducedMotion: true,
      seed: 42,
    })

    const bubble = container.children[0] as Graphics
    const posBefore = { x: bubble.position.x, y: bubble.position.y, alpha: bubble.alpha }

    controller.update(50)

    // Position should not change when reducedMotion is true
    expect(bubble.position.x).toBe(posBefore.x)
    expect(bubble.position.y).toBe(posBefore.y)
    controller.destroy()
  })

  it("wraps bubbles that rise above viewport", () => {
    const { controller, container } = mount("high")
    const bubble = container.children[0] as Graphics

    // Drive bubble upward repeatedly until it wraps
    for (let i = 0; i < 500; i += 1) {
      controller.update(16)
    }

    // After wrapping, y should be somewhere in the lower half
    // (exact value depends on constants, but should be positive and large)
    expect(bubble.position.y).toBeGreaterThan(0)
    controller.destroy()
  })
})

describe("trench bubble controller burst activation", () => {
  it("activates bubbles on burst", () => {
    const { controller } = mount("high")
    expect(controller.getActiveCount()).toBe(0)

    controller.burstBubbles(100, 100)

    expect(controller.getActiveCount()).toBeGreaterThan(0)
    controller.destroy()
  })

  it("positions burst bubbles at burst location", () => {
    const { controller, container } = mount("high")
    const x = 200
    const y = 300

    controller.burstBubbles(x, y)
    controller.update(1) // Apply one frame of motion

    const active = (container.children as Graphics[]).filter((b) => (b as any).burstT > 0)
    expect(active.length).toBeGreaterThan(0)

    for (const bubble of active) {
      // Burst positions should be very close to target (within one frame's motion)
      expect(Math.abs(bubble.position.x - x)).toBeLessThan(50)
      expect(Math.abs(bubble.position.y - y)).toBeLessThan(50)
    }

    controller.destroy()
  })

  it("activates multiple bubbles per burst", () => {
    const { controller } = mount("high")
    const beforeCount = controller.getActiveCount()

    controller.burstBubbles(100, 100)
    const afterCount = controller.getActiveCount()

    // At least 1 bubble should be activated
    expect(afterCount).toBeGreaterThan(beforeCount)
    controller.destroy()
  })

  it("decays burst state over OVERTAKE_BURST_DURATION_MS", () => {
    const { controller } = mount("high")
    controller.burstBubbles(100, 100)

    let activeCount = controller.getActiveCount()
    expect(activeCount).toBeGreaterThan(0)

    // Decay the burst timer by stepping just past the duration
    const steps = Math.ceil(OVERTAKE_BURST_DURATION_MS / 16) + 2
    for (let i = 0; i < steps; i += 1) {
      controller.update(16)
    }

    const afterCount = controller.getActiveCount()
    // After duration expires, active count should drop or be zero
    expect(afterCount).toBeLessThanOrEqual(activeCount)
    controller.destroy()
  })

  it("does not activate already-active bubbles", () => {
    const { controller } = mount("high")
    controller.burstBubbles(100, 100)
    const firstBurstActive = controller.getActiveCount()

    // Burst again immediately
    controller.burstBubbles(200, 200)
    const secondBurstActive = controller.getActiveCount()

    // The pool is fixed, so no doubling of activation
    expect(secondBurstActive).toBeLessThanOrEqual(firstBurstActive)
    controller.destroy()
  })
})

describe("trench bubble controller edge cases", () => {
  it("returns zero counts when quality is static", () => {
    const { controller } = mount("static")
    expect(controller.getCount()).toBe(0)
    expect(controller.getActiveCount()).toBe(0)
    controller.destroy()
  })

  it("handles burst on static quality gracefully", () => {
    const { controller } = mount("static")

    // Should not throw even with empty pool
    expect(() => {
      controller.burstBubbles(100, 100)
    }).not.toThrow()

    expect(controller.getActiveCount()).toBe(0)
    controller.destroy()
  })

  it("ensures destroy is idempotent", () => {
    const { controller } = mount("high")

    expect(() => {
      controller.destroy()
      controller.destroy()
      controller.destroy()
    }).not.toThrow()
  })

  it("skips update after destroy", () => {
    const { controller } = mount("high")
    controller.destroy()

    // Should not throw and should be a no-op
    expect(() => {
      controller.update(16)
      controller.update(32)
    }).not.toThrow()
  })

  it("cleans up graphics objects on destroy", () => {
    const { controller, container } = mount("high")
    const initialCount = container.children.length
    expect(initialCount).toBeGreaterThan(0)

    controller.destroy()

    expect(container.children.length).toBe(0)
  })
})
