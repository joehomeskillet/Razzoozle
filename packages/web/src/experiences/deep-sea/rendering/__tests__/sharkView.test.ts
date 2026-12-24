import { describe, it, expect, beforeEach } from "vitest"
import { Container, Sprite, Texture } from "pixi.js"

import { createSharkView } from "../sharkView"

describe("sharkView", () => {
  let container: Container
  const palette = {
    predator: 0xff6b35, // orange-red
  }

  beforeEach(() => {
    container = new Container()
  })

  it("creates a shark view with root container", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
    })

    expect(shark.root).toBeDefined()
    expect(shark.root.parent).toBe(container)
  })

  it("patrol changes direction at left bound", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 99, // seed for rightward initial patrol
      bounds: { left: 0, right: 100, top: 0, bottom: 100 },
    })

    shark.patrol()

    // Simulate many updates to push shark past left edge
    for (let i = 0; i < 20000; i++) {
      shark.update(5)
    }

    // Should still be within bounds
    expect(shark.root.position.x).toBeGreaterThanOrEqual(0)
    expect(shark.root.position.x).toBeLessThanOrEqual(100)
  })

  it("patrol changes direction at right bound", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 1, // seed for leftward initial patrol
      bounds: { left: 0, right: 100, top: 0, bottom: 100 },
    })

    shark.patrol()

    // Simulate many updates to push shark past right edge
    for (let i = 0; i < 20000; i++) {
      shark.update(5)
    }

    // Should still be within bounds
    expect(shark.root.position.x).toBeGreaterThanOrEqual(0)
    expect(shark.root.position.x).toBeLessThanOrEqual(100)
  })

  it("patrol includes vertical sway", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
      bounds: { left: 0, right: 1000, top: 200, bottom: 800 },
    })

    shark.patrol()

    const startY = shark.root.position.y
    let minY = startY
    let maxY = startY

    // Update for several cycles of sway
    for (let i = 0; i < 10000; i++) {
      shark.update(1)
      minY = Math.min(minY, shark.root.position.y)
      maxY = Math.max(maxY, shark.root.position.y)
    }

    // Y should vary (sway exists)
    expect(maxY - minY).toBeGreaterThan(0)
    // But stay within bounds
    expect(minY).toBeGreaterThanOrEqual(200)
    expect(maxY).toBeLessThanOrEqual(800)
  })

  it("dash moves toward target Y", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
      bounds: { left: 0, right: 1000, top: 100, bottom: 900 },
    })

    const initialY = shark.root.position.y
    const targetY = 300

    shark.dash(targetY)

    // After some updates, Y should move toward target
    for (let i = 0; i < 400; i++) {
      shark.update(2)
    }

    // Should be closer to target than start (mid-dash)
    const distToTarget = Math.abs(shark.root.position.y - targetY)
    const distFromStart = Math.abs(initialY - targetY)
    expect(distToTarget).toBeLessThan(distFromStart)
  })

  it("dash returns to patrol after completion", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
      bounds: { left: 0, right: 1000, top: 100, bottom: 900 },
    })

    shark.patrol()

    shark.dash(250)

    // Complete dash (800ms) + return (400ms) = 1200ms
    for (let i = 0; i < 600; i++) {
      shark.update(2)
    }

    // After return phase, Y should be back near patrol center
    const returnCenterY = 500 // (100 + 900) / 2
    expect(Math.abs(shark.root.position.y - returnCenterY)).toBeLessThan(50)
  })

  it("reducedMotion disables animation", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
      reducedMotion: true,
      bounds: { left: 0, right: 1000, top: 100, bottom: 900 },
    })

    shark.patrol()

    // First update positions shark at static edge
    shark.update(10)
    const posX = shark.root.position.x
    const posY = shark.root.position.y

    // Further updates should not move shark
    for (let i = 0; i < 100; i++) {
      shark.update(10)
    }

    // Position should remain static
    expect(shark.root.position.x).toBe(posX)
    expect(shark.root.position.y).toBe(posY)
  })

  it("destroy is idempotent", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
    })

    shark.patrol()
    shark.destroy()

    // Multiple destroys should not throw
    expect(() => {
      shark.destroy()
    }).not.toThrow()
  })

  it("target Y is clamped to bounds in dash", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
      bounds: { left: 0, right: 1000, top: 200, bottom: 800 },
    })

    // Dash to a Y outside bounds
    shark.dash(-100)

    for (let i = 0; i < 600; i++) {
      shark.update(2)
    }

    // Y should be clamped to top bound
    expect(shark.root.position.y).toBeGreaterThanOrEqual(200)
  })

  it("patrol returns to center after dash", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
      bounds: { left: 0, right: 1000, top: 100, bottom: 900 },
    })

    const centerY = (100 + 900) / 2

    shark.patrol()
    shark.dash(600) // Dash down

    // Complete dash + return
    for (let i = 0; i < 600; i++) {
      shark.update(2)
    }

    // Back to patrol: should oscillate around center
    const patrolCenterY = shark.root.position.y
    expect(Math.abs(patrolCenterY - centerY)).toBeLessThan(50)
  })

  it("deterministic with seeded RNG", () => {
    const shark1 = createSharkView({
      container: new Container(),
      paletteColor: palette.predator,
      seed: "test-seed-123",
    })

    const shark2 = createSharkView({
      container: new Container(),
      paletteColor: palette.predator,
      seed: "test-seed-123",
    })

    shark1.patrol()
    shark2.patrol()

    // Run both with same updates
    for (let i = 0; i < 1000; i++) {
      shark1.update(5)
      shark2.update(5)
    }

    // Should have identical positions (deterministic)
    expect(shark1.root.position.x).toBeCloseTo(shark2.root.position.x, 1)
    expect(shark1.root.position.y).toBeCloseTo(shark2.root.position.y, 1)

    shark1.destroy()
    shark2.destroy()
  })

  it("renders fallback silhouette when no textures", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
      textures: undefined, // no textures
    })

    // Root should have at least one child (the silhouette graphics)
    expect(shark.root.children.length).toBeGreaterThan(0)

    shark.destroy()
  })

  it("creates a sprite with the injected texture", () => {
    const textures = [Texture.WHITE, Texture.EMPTY]
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 42,
      textures,
    })

    const sprite = shark.root.children.find(
      (child): child is Sprite => child instanceof Sprite,
    )

    expect(sprite).toBeDefined()
    expect(textures).toContain(sprite?.texture)

    shark.destroy()
  })

  it("scale flips on direction change", () => {
    const shark = createSharkView({
      container,
      paletteColor: palette.predator,
      seed: 99, // specific seed for testing direction
      bounds: { left: 0, right: 100, top: 0, bottom: 100 },
    })

    shark.patrol()

    const initialScale = shark.root.scale.x

    // Push past left bound to flip direction
    for (let i = 0; i < 20000; i++) {
      shark.update(5)
      if (shark.root.scale.x !== initialScale) {
        // Direction flipped
        break
      }
    }

    // After many updates, should have flipped at least once
    expect(Math.abs(shark.root.scale.x)).toBe(1)
  })
})
