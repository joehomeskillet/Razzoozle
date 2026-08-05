/**
 * Garden rabbit controller tests.
 *
 * Mirrors GardenBirdController.test.ts coverage shape:
 *   - Quality-gated pool size (sparse: high=2, medium=1, low=1, static=0).
 *   - reducedMotion = "statisch-sichtbar" (ONE visible sit rabbit; update
 *     is a no-op) — deliberate DIFFERENCE from birds, which empty the pool.
 *   - Determinism: same seed → same position/state sequence.
 *   - Never exceeds the pool's active cap under hammered updates.
 *   - Active rabbit Y stays inside the configured Y-band.
 */

import { Container, Sprite } from "pixi.js"
import { describe, expect, it } from "vitest"

import { ATMOSPHERE_HEIGHT } from "../garden-atmosphere.constants"
import {
  GardenRabbitController,
  RABBIT_Y_BAND,
} from "../GardenRabbitController"
import type { GardenPalette } from "../../gardenPalette"

/** Deterministic palette — soil/cloud/ink must be non-zero for fur bake. */
const TEST_PALETTE: GardenPalette = {
  sky: 0x87ceeb,
  skyNight: 0x0a1628,
  sun: 0xffe08a,
  moon: 0xf0f0ff,
  cloud: 0xf5f0e6,
  hillBack: 0,
  hillMid: 0,
  bushBack: 0,
  bushMid: 0,
  midground: 0,
  fence: 0,
  grass: 0x4a7c3f,
  soil: 0x8b5a2b,
  soilEdge: 0x6b4423,
  foreground: 0x2f6b2f,
  ink: 0x242236,
  plantStem: 0,
  plantLeaf: 0,
  plantPetal: 0,
  hillsFar: 0,
  hillsNear: 0,
  clouds: 0xf5f0e6,
  teamMeterFrame: 0,
}

function makeOpts(
  overrides: Partial<ConstructorParameters<typeof GardenRabbitController>[0]> = {},
) {
  return {
    quality: "high" as const,
    groundLayer: new Container(),
    palette: TEST_PALETTE,
    ...overrides,
  }
}

describe("GardenRabbitController", () => {
  it("matches pool size to quality (high=2, medium=1, low=1, static=0)", () => {
    const high = new GardenRabbitController(makeOpts({ quality: "high" }))
    expect(high.getRabbitCount()).toBe(2)
    high.destroy()

    const medium = new GardenRabbitController(makeOpts({ quality: "medium" }))
    expect(medium.getRabbitCount()).toBe(1)
    medium.destroy()

    const low = new GardenRabbitController(makeOpts({ quality: "low" }))
    expect(low.getRabbitCount()).toBe(1)
    low.destroy()

    const stat = new GardenRabbitController(makeOpts({ quality: "static" }))
    expect(stat.getRabbitCount()).toBe(0)
    stat.destroy()
  })

  it("throws when groundLayer is missing", () => {
    expect(
      () =>
        new GardenRabbitController({
          quality: "high",
          palette: TEST_PALETTE,
          // @ts-expect-error — intentional missing groundLayer
          groundLayer: undefined,
        }),
    ).toThrow(/groundLayer/)
  })

  // Deliberate behavioral DIFFERENCE from birds: reducedMotion keeps
  // exactly one rabbit statically visible ("statisch-sichtbar"), rather
  // than emptying the pool. update() must never move it.
  it("reducedMotion=true → exactly 1 visible/active rabbit; update is a no-op", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(
      makeOpts({ groundLayer: ground, reducedMotion: true, quality: "high" }),
    )
    expect(rabbits.getRabbitCount()).toBe(1)
    expect(rabbits.getActiveRabbitCount()).toBe(1)
    const sprite = ground.children.find(
      (c) =>
        c instanceof Sprite &&
        typeof c.label === "string" &&
        c.label.startsWith("rabbit-"),
    ) as Sprite | undefined
    expect(sprite).toBeDefined()
    expect(sprite!.visible).toBe(true)
    const x0 = sprite!.x
    const y0 = sprite!.y
    for (let i = 0; i < 100; i += 1) rabbits.update(50)
    expect(sprite!.x).toBe(x0)
    expect(sprite!.y).toBe(y0)
    expect(rabbits.getActiveRabbitCount()).toBe(1)
    rabbits.destroy()
  })

  it("never activates more rabbits than the pool size under hammered updates", () => {
    const rabbits = new GardenRabbitController(
      makeOpts({
        quality: "high",
        spawnIntervalRangeMs: [10, 20],
        firstSpawnRangeMs: [1, 2],
      }),
    )
    const cap = rabbits.getRabbitCount()
    expect(cap).toBe(2)
    for (let i = 0; i < 400; i += 1) {
      rabbits.update(20)
      expect(rabbits.getActiveRabbitCount()).toBeLessThanOrEqual(cap)
    }
    rabbits.destroy()
  })

  it("keeps an active rabbit's Y within the configured Y-band", () => {
    const yMin = ATMOSPHERE_HEIGHT * RABBIT_Y_BAND[0]
    const yMax = ATMOSPHERE_HEIGHT * RABBIT_Y_BAND[1]
    // Hop arc bumps Y upward by up to ~30 logical px — allow that headroom
    // above the band floor while still requiring base/spot Y in-band.
    const hopCeil = yMax + 1 // spot itself must be in-band; hop goes below yMin
    const hopFloor = yMin - 35

    const rabbits = new GardenRabbitController(
      makeOpts({
        quality: "high",
        seed: 42,
        spawnIntervalRangeMs: [1, 2],
        firstSpawnRangeMs: [1, 2],
      }),
    )
    let sawActive = false
    for (let i = 0; i < 600; i += 1) {
      rabbits.update(20)
      const internals = rabbits as unknown as {
        pool: Array<{ active: boolean; sprite: Sprite; baseY: number }>
      }
      for (const slot of internals.pool) {
        if (!slot.active) continue
        sawActive = true
        expect(slot.baseY).toBeGreaterThanOrEqual(yMin)
        expect(slot.baseY).toBeLessThanOrEqual(yMax)
        expect(slot.sprite.y).toBeGreaterThanOrEqual(hopFloor)
        expect(slot.sprite.y).toBeLessThanOrEqual(hopCeil)
      }
    }
    expect(sawActive).toBe(true)
    rabbits.destroy()
  })

  it("same seed → same sequence of positions/states across two instances", () => {
    const opts = {
      quality: "high" as const,
      seed: 0xc0ffee,
      palette: TEST_PALETTE,
      spawnIntervalRangeMs: [1, 2] as const,
      firstSpawnRangeMs: [1, 2] as const,
    }
    const a = new GardenRabbitController({
      ...opts,
      groundLayer: new Container(),
    })
    const b = new GardenRabbitController({
      ...opts,
      groundLayer: new Container(),
    })
    for (let i = 0; i < 200; i += 1) {
      a.update(20)
      b.update(20)
      const aPool = (a as unknown as {
        pool: Array<{
          active: boolean
          state: string
          sprite: Sprite
          baseY: number
        }>
      }).pool
      const bPool = (b as unknown as {
        pool: Array<{
          active: boolean
          state: string
          sprite: Sprite
          baseY: number
        }>
      }).pool
      expect(aPool.length).toBe(bPool.length)
      for (let k = 0; k < aPool.length; k += 1) {
        expect(aPool[k]!.active).toBe(bPool[k]!.active)
        expect(aPool[k]!.state).toBe(bPool[k]!.state)
        expect(aPool[k]!.sprite.x).toBeCloseTo(bPool[k]!.sprite.x, 6)
        expect(aPool[k]!.sprite.y).toBeCloseTo(bPool[k]!.sprite.y, 6)
        expect(aPool[k]!.baseY).toBeCloseTo(bPool[k]!.baseY, 6)
      }
    }
    a.destroy()
    b.destroy()
  })

  it("destroy is idempotent and detaches every sprite", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(makeOpts({ groundLayer: ground }))
    rabbits.destroy()
    expect(() => rabbits.destroy()).not.toThrow()
    expect(ground.children.length).toBe(0)
  })

  it("returns retired rabbits to the pool without allocating new sprites", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(
      makeOpts({
        groundLayer: ground,
        spawnIntervalRangeMs: [1, 2],
        firstSpawnRangeMs: [1, 2],
      }),
    )
    const poolSize = rabbits.getRabbitCount()
    for (let i = 0; i < 2_000; i += 1) rabbits.update(40)
    expect(rabbits.getRabbitCount()).toBe(poolSize)
    const kids = ground.children.filter(
      (c) => typeof c.label === "string" && c.label.startsWith("rabbit-"),
    )
    expect(kids.length).toBe(poolSize)
    rabbits.destroy()
  })
})
