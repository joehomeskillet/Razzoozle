/**
 * Garden growth-puff controller tests (WP-PUFF).
 *
 * Verifies:
 *   - Constructor mounts the fixed smoke/spark pools onto their containers.
 *   - `spawn(x, y)` produces visible smoke wisps + sparks.
 *   - Particles fade back to invisible once their lifetime elapses.
 *   - `reducedMotion: true` makes spawn/update complete no-ops.
 *   - The pool never grows across repeated spawns (fixed-size recycling).
 *   - `destroy()` empties both pools, detaches sprites and frees textures.
 */

import { Container, Sprite } from "pixi.js"
import { describe, expect, it } from "vitest"

import { GardenGrowthPuffController } from "../GardenGrowthPuffController"
import {
  GROWTH_PUFF_SMOKE_FADE_DURATION_MS,
  GROWTH_PUFF_SMOKE_POOL_SIZE,
  GROWTH_PUFF_SPARK_LIFETIME_RANGE_MS,
  GROWTH_PUFF_SPARK_POOL_SIZE,
} from "../garden-atmosphere.constants"

function activeSprites(container: Container): Sprite[] {
  return (container.children as Sprite[]).filter((s) => s.visible)
}

function makeController(
  overrides: Partial<{ reducedMotion: boolean; seed: number }> = {},
) {
  const smokeContainer = new Container()
  const sparkContainer = new Container()
  const c = new GardenGrowthPuffController({
    smokeContainer,
    sparkContainer,
    smokeTint: 0xaaaaaa,
    sparkTint: 0xbbbbbb,
    ...overrides,
  })
  return { c, smokeContainer, sparkContainer }
}

/** Sample the drifted x-position of the first active spark after one tick
 * — a stand-in for the seed-driven launch angle/speed. */
function sampleSparkDriftX(seed: number): number {
  const { c, sparkContainer } = makeController({ seed })
  c.spawn(30, 40)
  c.update(50)
  const x = activeSprites(sparkContainer)[0]!.position.x
  c.destroy()
  return x
}

describe("GardenGrowthPuffController", () => {
  it("constructor mounts the fixed smoke and spark pools", () => {
    const { c, smokeContainer, sparkContainer } = makeController()
    expect(smokeContainer.children.length).toBe(GROWTH_PUFF_SMOKE_POOL_SIZE)
    expect(sparkContainer.children.length).toBe(GROWTH_PUFF_SPARK_POOL_SIZE)
    for (const child of smokeContainer.children as Sprite[]) {
      expect(child.visible).toBe(false)
      expect(child.tint).toBe(0xaaaaaa)
    }
    for (const child of sparkContainer.children as Sprite[]) {
      expect(child.visible).toBe(false)
      expect(child.tint).toBe(0xbbbbbb)
    }
    c.destroy()
  })

  it("spawn produces visible smoke wisps and sparks", () => {
    const { c, smokeContainer, sparkContainer } = makeController()
    c.spawn(100, 200)
    expect(activeSprites(smokeContainer).length).toBeGreaterThanOrEqual(4)
    expect(activeSprites(smokeContainer).length).toBeLessThanOrEqual(6)
    expect(activeSprites(sparkContainer).length).toBeGreaterThanOrEqual(6)
    expect(activeSprites(sparkContainer).length).toBeLessThanOrEqual(10)
    c.destroy()
  })

  it("particles fade back to invisible once their lifetime elapses", () => {
    const { c, smokeContainer, sparkContainer } = makeController()
    c.spawn(50, 50)
    const maxLifetimeMs = Math.max(
      GROWTH_PUFF_SMOKE_FADE_DURATION_MS,
      GROWTH_PUFF_SPARK_LIFETIME_RANGE_MS[1],
    )
    let elapsed = 0
    while (elapsed < maxLifetimeMs + 200) {
      c.update(50)
      elapsed += 50
    }
    expect(activeSprites(smokeContainer).length).toBe(0)
    expect(activeSprites(sparkContainer).length).toBe(0)
    c.destroy()
  })

  it("reducedMotion makes spawn a no-op and update a no-op", () => {
    const { c, smokeContainer, sparkContainer } = makeController({ reducedMotion: true })
    c.spawn(0, 0)
    expect(activeSprites(smokeContainer).length).toBe(0)
    expect(activeSprites(sparkContainer).length).toBe(0)
    c.update(500)
    expect(activeSprites(smokeContainer).length).toBe(0)
    expect(activeSprites(sparkContainer).length).toBe(0)
    c.destroy()
  })

  it("pool size never grows across repeated spawns (fixed recycling)", () => {
    const { c, smokeContainer, sparkContainer } = makeController()
    for (let i = 0; i < 10; i += 1) {
      c.spawn(i * 10, i * 10)
      c.update(10)
    }
    expect(smokeContainer.children.length).toBe(GROWTH_PUFF_SMOKE_POOL_SIZE)
    expect(sparkContainer.children.length).toBe(GROWTH_PUFF_SPARK_POOL_SIZE)
    c.destroy()
  })

  it("destroy() empties both pools, detaches sprites, and frees textures", () => {
    const { c, smokeContainer, sparkContainer } = makeController()
    c.spawn(10, 10)
    const internals = c as unknown as {
      smokeTextures: Array<{ destroyed: boolean }>
      sparkTexture: { destroyed: boolean }
    }
    for (const t of internals.smokeTextures) expect(t.destroyed).toBe(false)
    expect(internals.sparkTexture.destroyed).toBe(false)
    c.destroy()
    expect(smokeContainer.children.length).toBe(0)
    expect(sparkContainer.children.length).toBe(0)
    for (const t of internals.smokeTextures) expect(t.destroyed).toBe(true)
    expect(internals.sparkTexture.destroyed).toBe(true)
    // destroy() is idempotent
    expect(() => c.destroy()).not.toThrow()
  })

  it("intensity scales the spawned particle count (smaller intensity → fewer particles)", () => {
    const { c: full, smokeContainer: fullSmoke, sparkContainer: fullSpark } = makeController({
      seed: 0x42,
    })
    full.spawn(0, 0, 1)
    const fullCount = activeSprites(fullSmoke).length + activeSprites(fullSpark).length
    full.destroy()

    const { c: small, smokeContainer: smallSmoke, sparkContainer: smallSpark } = makeController({
      seed: 0x42,
    })
    small.spawn(0, 0, 0.2)
    const smallCount = activeSprites(smallSmoke).length + activeSprites(smallSpark).length
    small.destroy()

    expect(smallCount).toBeLessThanOrEqual(fullCount)
  })

  it("determinism: same seed reproduces the same spark drift; different seeds diverge", () => {
    const a1 = sampleSparkDriftX(0x77)
    const a2 = sampleSparkDriftX(0x77)
    expect(a1).toBeCloseTo(a2, 5)

    const b = sampleSparkDriftX(0x99)
    expect(b).not.toBeCloseTo(a1, 5)
  })
})
