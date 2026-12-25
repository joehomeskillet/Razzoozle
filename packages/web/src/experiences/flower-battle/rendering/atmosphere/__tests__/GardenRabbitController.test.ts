/**
 * Garden rabbit controller tests.
 *
 * Permanent-resident contract (owner: "es sollen 3 hasen ständig
 * rumhüpfen"):
 *   - Quality-gated pool size (high=3, medium=3, low=3, static=0).
 *   - All rabbits are visible immediately at bind — no sighting delay.
 *   - No rabbit ever despawns/hides over long simulated runs.
 *   - Rabbits keep hopping (positions change over time) and stay inside
 *     the canvas and outside safe zones (HUD strip, team plots).
 *   - reducedMotion = "statisch-sichtbar": the same three rabbits, but
 *     update() is a no-op — deliberate DIFFERENCE from birds, which
 *     empty their pool.
 *   - Determinism: same seed → same position/state sequence.
 */

import { Container, Sprite } from "pixi.js"
import { describe, expect, it } from "vitest"

import { ATMOSPHERE_HEIGHT, ATMOSPHERE_WIDTH } from "../garden-atmosphere.constants"
import { FENCE_BOTTOM_Y_RATIO } from "../../gardenLayers"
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

function rabbitSprites(ground: Container): Sprite[] {
  return ground.children.filter(
    (c): c is Sprite =>
      c instanceof Sprite &&
      typeof c.label === "string" &&
      c.label.startsWith("rabbit-"),
  )
}

describe("GardenRabbitController", () => {
  it("matches pool size to quality (high=3, medium=3, low=3, static=0)", () => {
    const high = new GardenRabbitController(makeOpts({ quality: "high" }))
    expect(high.getRabbitCount()).toBe(3)
    high.destroy()

    const medium = new GardenRabbitController(makeOpts({ quality: "medium" }))
    expect(medium.getRabbitCount()).toBe(3)
    medium.destroy()

    const low = new GardenRabbitController(makeOpts({ quality: "low" }))
    expect(low.getRabbitCount()).toBe(3)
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

  it("places all three rabbits visibly at bind — no sighting delay", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(makeOpts({ groundLayer: ground }))
    expect(rabbits.getActiveRabbitCount()).toBe(3)
    const sprites = rabbitSprites(ground)
    expect(sprites.length).toBe(3)
    for (const sprite of sprites) {
      expect(sprite.visible).toBe(true)
    }
    rabbits.destroy()
  })

  it("never hides a rabbit over a long simulated run (no despawn)", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(
      makeOpts({ groundLayer: ground, seed: 7 }),
    )
    const sprites = rabbitSprites(ground)
    expect(sprites.length).toBe(3)
    // ~2 minutes of simulated time at 40 ms steps.
    for (let i = 0; i < 3_000; i += 1) {
      rabbits.update(40)
      for (const sprite of sprites) {
        expect(sprite.visible).toBe(true)
      }
      expect(rabbits.getActiveRabbitCount()).toBe(3)
    }
    rabbits.destroy()
  })

  it("keeps three rabbits visible but animates only one on low quality", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(makeOpts({ groundLayer: ground, quality: "low" }))
    const sprites = rabbitSprites(ground)
    const starts = sprites.map(s => s.x)
    const moved = new Set<number>()
    for (let i = 0; i < 100; i++) {
      rabbits.update(50)
      sprites.forEach((sprite, index) => {
        if (sprite.x !== starts[index]) moved.add(index)
      })
    }
    expect(sprites.filter(sprite => sprite.visible)).toHaveLength(3)
    expect(moved.size).toBe(1)
    rabbits.destroy()
  })

  it("rabbits actually hop — positions change over time", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(
      makeOpts({ groundLayer: ground, seed: 42 }),
    )
    const sprites = rabbitSprites(ground)
    const initialX = sprites.map((s) => s.x)
    // Sit pauses cap at 1.2 s; 5 s of updates guarantees hops happened.
    for (let i = 0; i < 125; i += 1) rabbits.update(40)
    const moved = sprites.some((s, k) => s.x !== initialX[k])
    expect(moved).toBe(true)
    rabbits.destroy()
  })

  it("keeps every rabbit inside the canvas over a long run", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(
      makeOpts({ groundLayer: ground, seed: 1234 }),
    )
    const sprites = rabbitSprites(ground)
    for (let i = 0; i < 3_000; i += 1) {
      rabbits.update(40)
      for (const sprite of sprites) {
        expect(sprite.x).toBeGreaterThanOrEqual(0)
        expect(sprite.x).toBeLessThanOrEqual(ATMOSPHERE_WIDTH)
      }
    }
    rabbits.destroy()
  })

  it("never places or lands a rabbit inside a safe zone", () => {
    // Wider than the max hop distance (90 px) so a hop cannot clear it.
    const zone = {
      x: ATMOSPHERE_WIDTH * 0.4,
      y: 0,
      width: ATMOSPHERE_WIDTH * 0.2,
      height: ATMOSPHERE_HEIGHT,
    }
    const ground = new Container()
    const rabbits = new GardenRabbitController(
      makeOpts({ groundLayer: ground, seed: 99, safeZones: [zone] }),
    )
    const sprites = rabbitSprites(ground)
    const inZone = (x: number): boolean =>
      x >= zone.x && x <= zone.x + zone.width
    for (const sprite of sprites) {
      expect(inZone(sprite.x)).toBe(false)
    }
    for (let i = 0; i < 3_000; i += 1) {
      rabbits.update(40)
      for (const sprite of sprites) {
        expect(inZone(sprite.x)).toBe(false)
      }
    }
    rabbits.destroy()
  })

  // Deliberate behavioral DIFFERENCE from birds: reducedMotion keeps the
  // same three rabbits statically visible ("statisch-sichtbar") rather
  // than emptying the pool. update() must never move them.
  it("reducedMotion=true → 3 static visible rabbits; update is a no-op", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(
      makeOpts({ groundLayer: ground, reducedMotion: true, quality: "high" }),
    )
    expect(rabbits.getRabbitCount()).toBe(3)
    expect(rabbits.getActiveRabbitCount()).toBe(3)
    const sprites = rabbitSprites(ground)
    expect(sprites.length).toBe(3)
    const positions = sprites.map((s) => ({ x: s.x, y: s.y }))
    for (const sprite of sprites) {
      expect(sprite.visible).toBe(true)
    }
    for (let i = 0; i < 100; i += 1) rabbits.update(50)
    for (let k = 0; k < sprites.length; k += 1) {
      expect(sprites[k]!.x).toBe(positions[k]!.x)
      expect(sprites[k]!.y).toBe(positions[k]!.y)
      expect(sprites[k]!.visible).toBe(true)
    }
    expect(rabbits.getActiveRabbitCount()).toBe(3)
    rabbits.destroy()
  })

  // Owner: "hasen immer vor dem zaun" — the ground band must lie
  // entirely BELOW the fence baseline (front meadow), derived from the
  // actual fence position rather than a guessed number.
  it("Y-band lies entirely below the fence baseline", () => {
    expect(RABBIT_Y_BAND[0]).toBeGreaterThan(FENCE_BOTTOM_Y_RATIO)
    expect(RABBIT_Y_BAND[1]).toBeGreaterThan(RABBIT_Y_BAND[0])
    const rabbits = new GardenRabbitController(makeOpts({ seed: 5 }))
    const internals = rabbits as unknown as {
      pool: Array<{ baseY: number }>
    }
    const fenceLineY = ATMOSPHERE_HEIGHT * FENCE_BOTTOM_Y_RATIO
    for (const slot of internals.pool) {
      expect(slot.baseY).toBeGreaterThan(fenceLineY)
    }
    rabbits.destroy()
  })

  it("keeps every rabbit's Y within the configured Y-band", () => {
    const yMin = ATMOSPHERE_HEIGHT * RABBIT_Y_BAND[0]
    const yMax = ATMOSPHERE_HEIGHT * RABBIT_Y_BAND[1]
    // Hop arc bumps Y upward by up to ~30 logical px — allow that headroom
    // above the band floor while still requiring the base Y in-band.
    const hopCeil = yMax + 1
    const hopFloor = yMin - 35

    const rabbits = new GardenRabbitController(makeOpts({ seed: 42 }))
    const internals = rabbits as unknown as {
      pool: Array<{ sprite: Sprite; baseY: number }>
    }
    expect(internals.pool.length).toBe(3)
    for (let i = 0; i < 600; i += 1) {
      rabbits.update(20)
      for (const slot of internals.pool) {
        expect(slot.baseY).toBeGreaterThanOrEqual(yMin)
        expect(slot.baseY).toBeLessThanOrEqual(yMax)
        expect(slot.sprite.y).toBeGreaterThanOrEqual(hopFloor)
        expect(slot.sprite.y).toBeLessThanOrEqual(hopCeil)
      }
    }
    rabbits.destroy()
  })

  it("same seed → same sequence of positions/states across two instances", () => {
    const opts = {
      quality: "high" as const,
      seed: 0xc0ffee,
      palette: TEST_PALETTE,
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
        pool: Array<{ state: string; sprite: Sprite; baseY: number }>
      }).pool
      const bPool = (b as unknown as {
        pool: Array<{ state: string; sprite: Sprite; baseY: number }>
      }).pool
      expect(aPool.length).toBe(bPool.length)
      for (let k = 0; k < aPool.length; k += 1) {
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
    expect(rabbits.getRabbitCount()).toBe(0)
    expect(rabbits.getActiveRabbitCount()).toBe(0)
  })

  it("destroys both owned frame textures and their sources", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(makeOpts({ groundLayer: ground }))
    const sprites = rabbitSprites(ground)
    const textures = new Set(sprites.map(({ texture }) => texture))
    for (let frame = 0; frame < 125 && textures.size < 2; frame += 1) {
      rabbits.update(40)
      for (const sprite of sprites) textures.add(sprite.texture)
    }
    expect(textures.size).toBe(2)
    const sources = [...textures].map(({ source }) => source)

    rabbits.destroy()
    rabbits.destroy()

    for (const texture of textures) expect(texture.destroyed).toBe(true)
    for (const source of sources) expect(source.destroyed).toBe(true)
  })

  it("never allocates new sprites over a long run (stable pool)", () => {
    const ground = new Container()
    const rabbits = new GardenRabbitController(makeOpts({ groundLayer: ground }))
    const poolSize = rabbits.getRabbitCount()
    for (let i = 0; i < 2_000; i += 1) rabbits.update(40)
    expect(rabbits.getRabbitCount()).toBe(poolSize)
    expect(rabbitSprites(ground).length).toBe(poolSize)
    rabbits.destroy()
  })
})
