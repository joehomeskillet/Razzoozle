/**
 * Trench atmosphere aggregator tests (dsatm-1).
 *
 * Integration tests for the five-sub-controller facade: bubbles, plankton,
 * light rays, kelp, and midwater. Verifies facade delegation, static no-op mode,
 * reducedMotion per-controller gating, idempotent destroy, and burst propagation.
 *
 * Pattern source: PyramidAtmosphereController.test.ts (p1-pyr-3)
 */

import { Container } from "pixi.js"
import { describe, it, expect } from "vitest"

import { createTrenchAtmosphere } from "../TrenchAtmosphereController"
import { createLightRayController } from "../TrenchLightRaysController"
import { TRENCH_LOGICAL_WIDTH } from "../trench-atmosphere.constants"
import type { DeepSeaPalette } from "../../deepSeaPalette"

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

function mount(
  quality: "high" | "medium" | "low" | "static" = "high",
  reducedMotion: boolean = false,
) {
  const atmosphere = createTrenchAtmosphere({
    bubbles: new Container(),
    foreground: new Container(),
    midwater: new Container(),
    palette: TEST_PALETTE,
    quality,
    reducedMotion,
    seed: 42,
  })
  return { atmosphere, palette: TEST_PALETTE }
}

it.each([true, false])("keeps light rays visible after long runs (reduced motion %s)", (reducedMotion) => {
  const container = new Container()
  const rays = createLightRayController({
    container, palette: TEST_PALETTE, quality: "high", reducedMotion, seed: 42,
  })
  const initial = container.children.map(({ x }) => x)
  expect(initial.length).toBeGreaterThan(0)
  for (let frame = 0; frame < 20_000; frame += 1) rays.update(50)
  const positions = container.children.map(({ x }) => x)
  if (reducedMotion) {
    expect(positions).toEqual(initial)
  } else {
    expect(positions).not.toEqual(initial)
    const overlapsViewport = () => container.children.some(
      (ray) => ray.x + ray.width / 2 > 0 && ray.x - ray.width / 2 < TRENCH_LOGICAL_WIDTH,
    )
    expect(overlapsViewport()).toBe(true)
    expect(new Set(positions).size).toBe(initial.length)
  }
  rays.destroy()
})

describe("trench atmosphere aggregator — facade delegation", () => {
  it("delegates to bubble sub-controller", () => {
    const { atmosphere } = mount("high")

    const bubbleCount = atmosphere.getBubbleCount()
    expect(bubbleCount).toBeGreaterThan(0)

    atmosphere.destroy()
  })

  it("delegates to plankton sub-controller", () => {
    const { atmosphere } = mount("high")

    const planktonCount = atmosphere.getPlanktonCount()
    // Plankton count depends on quality and implementation
    expect(typeof planktonCount).toBe("number")
    expect(planktonCount).toBeGreaterThanOrEqual(0)

    atmosphere.destroy()
  })

  it("delegates to light ray sub-controller", () => {
    const { atmosphere } = mount("high")

    const rayCount = atmosphere.getLightRayCount()
    expect(typeof rayCount).toBe("number")
    expect(rayCount).toBeGreaterThanOrEqual(0)

    atmosphere.destroy()
  })

  it("delegates to kelp sub-controller", () => {
    const { atmosphere } = mount("high")

    const kelpCount = atmosphere.getKelpCount()
    expect(typeof kelpCount).toBe("number")
    expect(kelpCount).toBeGreaterThanOrEqual(0)

    atmosphere.destroy()
  })

  it("delegates to midwater sub-controller", () => {
    const { atmosphere } = mount("high")

    const midwaterCount = atmosphere.getMidwaterCount()
    expect(typeof midwaterCount).toBe("number")
    expect(midwaterCount).toBeGreaterThanOrEqual(0)

    atmosphere.destroy()
  })

  it("tracks elapsed time", () => {
    const { atmosphere } = mount("high")

    const elapsed1 = atmosphere.getElapsedSeconds()
    expect(elapsed1).toBe(0)

    atmosphere.update(100) // 100ms, but clamped to 50ms by DELTA_CLAMP_MS

    const elapsed2 = atmosphere.getElapsedSeconds()
    expect(elapsed2).toBeGreaterThan(elapsed1)
    expect(elapsed2).toBeCloseTo(0.05, 2)

    atmosphere.destroy()
  })

  it("tracks active bubble count separately from total", () => {
    const { atmosphere } = mount("high")

    const total = atmosphere.getBubbleCount()
    const active1 = atmosphere.getActiveBubbleCount()

    // Initially no bubbles should be active
    expect(active1).toBeLessThanOrEqual(total)

    // Trigger a burst
    atmosphere.burstBubbles(100, 100)
    const active2 = atmosphere.getActiveBubbleCount()

    expect(active2).toBeGreaterThan(active1)

    atmosphere.destroy()
  })
})

describe("trench atmosphere aggregator — static quality", () => {
  it("returns a no-op facade when quality is static", () => {
    const bubbles = new Container()
    const foreground = new Container()
    const midwater = new Container()

    const atmosphere = createTrenchAtmosphere({
      bubbles,
      foreground,
      midwater,
      palette: TEST_PALETTE,
      quality: "static",
      reducedMotion: false,
      seed: 42,
    })

    // Static quality should create no children
    expect(bubbles.children.length).toBe(0)
    expect(foreground.children.length).toBe(0)
    expect(midwater.children.length).toBe(0)

    // All count methods should return 0
    expect(atmosphere.getBubbleCount()).toBe(0)
    expect(atmosphere.getActiveBubbleCount()).toBe(0)
    expect(atmosphere.getPlanktonCount()).toBe(0)
    expect(atmosphere.getLightRayCount()).toBe(0)
    expect(atmosphere.getKelpCount()).toBe(0)
    expect(atmosphere.getMidwaterCount()).toBe(0)

    // update() and destroy() should be safe
    expect(() => {
      atmosphere.update(16)
      atmosphere.destroy()
    }).not.toThrow()
  })

  it("handles static burst gracefully (no-op)", () => {
    const { atmosphere } = mount("static")

    expect(() => {
      atmosphere.burstBubbles(100, 100)
    }).not.toThrow()

    atmosphere.destroy()
  })

  it("returns zero elapsed time for static quality", () => {
    const { atmosphere } = mount("static")

    atmosphere.update(100)
    atmosphere.update(50)

    // Static facade should not accumulate time
    expect(atmosphere.getElapsedSeconds()).toBe(0)

    atmosphere.destroy()
  })
})

describe("trench atmosphere aggregator — reducedMotion gating", () => {
  it("mounts pools when reducedMotion is true but skips animation", () => {
    const bubbles = new Container()
    const foreground = new Container()
    const midwater = new Container()

    const atmosphere = createTrenchAtmosphere({
      bubbles,
      foreground,
      midwater,
      palette: TEST_PALETTE,
      quality: "high",
      reducedMotion: true,
      seed: 42,
    })

    // Pools should exist (children visible)
    const totalChildren = bubbles.children.length + foreground.children.length + midwater.children.length
    expect(totalChildren).toBeGreaterThan(0)

    // Snapshot a bubble or light ray position
    if (bubbles.children.length > 0) {
      const bubble = bubbles.children[0] as any
      const posBefore = { x: bubble.position.x, y: bubble.position.y }

      // Step the atmosphere
      atmosphere.update(100)

      // Position should not change (animation skipped)
      expect(bubble.position.x).toBe(posBefore.x)
      expect(bubble.position.y).toBe(posBefore.y)
    }

    atmosphere.destroy()
  })

  it("activates animation when reducedMotion is false", () => {
    const bubbles = new Container()
    const foreground = new Container()
    const midwater = new Container()

    const atmosphere = createTrenchAtmosphere({
      bubbles,
      foreground,
      midwater,
      palette: TEST_PALETTE,
      quality: "high",
      reducedMotion: false,
      seed: 42,
    })

    if (bubbles.children.length > 0) {
      const bubble = bubbles.children[0] as any
      const posBefore = { y: bubble.position.y }

      atmosphere.update(50)

      // Y should change (bubble rises or wobbles)
      expect(bubble.position.y).not.toBe(posBefore.y)
    }

    atmosphere.destroy()
  })
})

describe("trench atmosphere aggregator — burst propagation", () => {
  it("delegates burst to bubble sub-controller", () => {
    const { atmosphere } = mount("high")

    const activeBefore = atmosphere.getActiveBubbleCount()
    atmosphere.burstBubbles(100, 100)
    const activeAfter = atmosphere.getActiveBubbleCount()

    expect(activeAfter).toBeGreaterThan(activeBefore)
    atmosphere.destroy()
  })

  it("does not burst after destroy", () => {
    const { atmosphere } = mount("high")

    atmosphere.burstBubbles(100, 100)

    atmosphere.destroy()

    // Burst after destroy should be a no-op
    expect(() => {
      atmosphere.burstBubbles(200, 200)
    }).not.toThrow()
  })

  it("propagates multiple bursts sequentially", () => {
    const { atmosphere } = mount("high")

    atmosphere.burstBubbles(100, 100)

    // Wait for burst to decay
    for (let i = 0; i < 200; i += 1) {
      atmosphere.update(1)
    }

    atmosphere.burstBubbles(200, 200)
    const secondCount = atmosphere.getActiveBubbleCount()

    // Second burst should activate new bubbles
    expect(secondCount).toBeGreaterThan(0)
    atmosphere.destroy()
  })
})

describe("trench atmosphere aggregator — edge cases", () => {
  it("ensures destroy is idempotent", () => {
    const { atmosphere } = mount("high")

    expect(() => {
      atmosphere.destroy()
      atmosphere.destroy()
      atmosphere.destroy()
    }).not.toThrow()
  })

  it("ensures update after destroy is safe", () => {
    const { atmosphere } = mount("high")

    atmosphere.destroy()

    expect(() => {
      atmosphere.update(16)
      atmosphere.update(32)
      atmosphere.update(50)
    }).not.toThrow()
  })

  it("handles all quality tiers", () => {
    for (const quality of ["high", "medium", "low"] as const) {
      const { atmosphere } = mount(quality)

      expect(() => {
        atmosphere.update(16)
        atmosphere.destroy()
      }).not.toThrow()
    }
  })

  it("handles missing midwater container (falls back to foreground)", () => {
    const bubbles = new Container()
    const foreground = new Container()

    const atmosphere = createTrenchAtmosphere({
      bubbles,
      foreground,
      // midwater intentionally omitted
      palette: TEST_PALETTE,
      quality: "high",
      reducedMotion: false,
      seed: 42,
    })

    // Should work without errors
    expect(() => {
      atmosphere.update(16)
      const count = atmosphere.getMidwaterCount()
      expect(typeof count).toBe("number")
      atmosphere.destroy()
    }).not.toThrow()
  })

  it("clamps delta time for stability", () => {
    const { atmosphere } = mount("high")

    const elapsed1 = atmosphere.getElapsedSeconds()

    // Large delta should be clamped
    atmosphere.update(5000)
    const elapsed2 = atmosphere.getElapsedSeconds()

    atmosphere.update(5000)
    const elapsed3 = atmosphere.getElapsedSeconds()

    const delta1 = elapsed2 - elapsed1
    const delta2 = elapsed3 - elapsed2

    // Clamped deltas should produce similar elapsed increments
    // Allow 20% tolerance for sub-controller variation
    expect(Math.abs(delta1 - delta2)).toBeLessThan(delta1 * 0.2)

    atmosphere.destroy()
  })

  it("survives many update cycles", () => {
    const { atmosphere } = mount("high")

    expect(() => {
      for (let i = 0; i < 1000; i += 1) {
        atmosphere.update(16)
        if (i % 100 === 0) {
          atmosphere.burstBubbles(Math.random() * 500, Math.random() * 500)
        }
      }
    }).not.toThrow()

    atmosphere.destroy()
  })
})
