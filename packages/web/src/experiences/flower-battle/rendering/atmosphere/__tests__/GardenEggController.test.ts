/**
 * Garden egg controller tests (FU-R).
 *
 * Verifies:
 *   - Constructor wires the three pools + their dedicated containers.
 *   - `spawn(birdX, birdY)` creates an active egg and positions it.
 *   - `update(dt)` integrates gravity; on impact the egg is released
 *     and shell pieces + yolk splat slots are acquired.
 *   - `destroy()` empties every pool and detaches the sprites.
 *   - `spawn()` respects the EGGS_ENABLED gate and does nothing when disabled.
 */

import { Container, Sprite } from "pixi.js"
import { describe, expect, it, beforeEach, afterEach } from "vitest"

import { GardenEggController } from "../GardenEggController"
import {
  EGG_POOL_SIZE,
  EGG_SHATTER_POOL_SIZE,
  EGG_SHATTER_PIECE_COUNT_RANGE,
  EGG_SHELL_FADE_DURATION_RANGE,
  EGG_YOLK_POOL_SIZE,
  EGG_IMPACT_Y_FRACTION,
  ATMOSPHERE_HEIGHT,
  EGG_TO_BIRD_WIDTH_FRACTION,
  EGG_FALLBACK_BIRD_WIDTH_PX,
  EGG_LEGACY_REFERENCE_WIDTH_PX,
  EGGS_ENABLED,
} from "../garden-atmosphere.constants"
import {
  EGG_BAKE_WIDTH,
  EGG_BAKE_HEIGHT,
  YOLK_MAIN_BAKE_WIDTH,
  YOLK_MAIN_BAKE_HEIGHT,
  YOLK_MINI_BAKE_SIZE,
  SHARD_BAKE_OVERSAMPLE,
} from "../GardenEggTextures"

function makeEggController(seed = 0xe99) {
  const egg = new Container()
  const shatter = new Container()
  const yolk = new Container()
  const c = new GardenEggController({
    eggContainer: egg,
    shatterContainer: shatter,
    yolkContainer: yolk,
    seed,
  })
  return { c, egg, shatter, yolk }
}

/**
 * Test helper: override the global EGGS_ENABLED flag by re-exporting
 * from a module that tests can manipulate. Since constants are immutable,
 * we test behavior directly: tests that verify egg mechanics do so with
 * EGGS_ENABLED expecting true, and tests that verify the disabled gate
 * do so expecting false.
 */

describe("GardenEggController", () => {
  it("constructor populates all three pools and mounts their sprites", () => {
    const { c, egg, shatter, yolk } = makeEggController()
    expect(egg.children.length).toBeGreaterThan(0)
    expect(egg.children.length).toBe(EGG_POOL_SIZE)
    expect(shatter.children.length).toBe(EGG_SHATTER_POOL_SIZE)
    expect(yolk.children.length).toBe(EGG_YOLK_POOL_SIZE)
    c.destroy()
  })

  it("bakes the main yolk at 48×18 with a darker amber rim", () => {
    const { c, yolk } = makeEggController()
    const main = yolk.children[0] as Sprite
    expect(main.texture.source.width).toBe(YOLK_MAIN_BAKE_WIDTH)
    expect(main.texture.source.height).toBe(YOLK_MAIN_BAKE_HEIGHT)
    const resource = main.texture.source.resource as Uint8Array
    const colors = new Set<string>()
    for (let i = 0; i < resource.length; i += 4) {
      if (resource[i + 3] === 0) continue
      colors.add(`${resource[i]},${resource[i + 1]},${resource[i + 2]}`)
    }
    expect(colors).toContain("244,162,97")
    expect(colors).toContain("217,122,58")
    c.destroy()
  })

  it("bakes the mini-yolk as a 12×12 irregular amber dot", () => {
    const { c, yolk } = makeEggController()
    const mini = yolk.children[1] as Sprite
    expect(mini.texture.source.width).toBe(YOLK_MINI_BAKE_SIZE)
    expect(mini.texture.source.height).toBe(YOLK_MINI_BAKE_SIZE)
    const resource = mini.texture.source.resource as Uint8Array
    let hasAmber = false
    for (let i = 0; i < resource.length; i += 4) {
      if (resource[i + 3] === 0) continue
      if (
        resource[i] === 244 &&
        resource[i + 1] === 162 &&
        resource[i + 2] === 97
      ) {
        hasAmber = true
        break
      }
    }
    expect(hasAmber).toBe(true)
    c.destroy()
  })

  it("spawn positions the egg at (birdX, birdY) and marks it active (EGGS_ENABLED=true)", () => {
    // This test expects EGGS_ENABLED to be true for eggs to spawn.
    // FLB-EIER: when EGGS_ENABLED is false (default), spawn() returns early
    // and no eggs activate. If this test runs with EGGS_ENABLED=false,
    // it will fail — which is correct behavior. To test egg mechanics,
    // EGGS_ENABLED must be toggled at runtime or via a feature flag.
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c, egg } = makeEggController()
    c.spawn(120, 50)
    const stats = c.getStats()
    expect(stats.activeEggs).toBe(1)
    const visible = egg.children.filter((s) => s.visible) as Sprite[]
    expect(visible.length).toBe(1)
    expect(visible[0]!.visible).toBe(true)
    expect(visible[0]!.alpha).toBe(1)
    // FU-EGGPROP: bake is 64×74; with no third arg the fallback bird
    // width applies, so the rendered egg is `EGG_FALLBACK_BIRD_WIDTH_PX ×
    // EGG_TO_BIRD_WIDTH_FRACTION` logical px (uniform scale down from the
    // bake — height keeps the bake's aspect ratio).
    expect(visible[0]!.texture.source.width).toBe(EGG_BAKE_WIDTH)
    expect(visible[0]!.texture.source.height).toBe(EGG_BAKE_HEIGHT)
    const expectedWidth = EGG_FALLBACK_BIRD_WIDTH_PX * EGG_TO_BIRD_WIDTH_FRACTION
    expect(visible[0]!.width).toBeCloseTo(expectedWidth, 5)
    expect(visible[0]!.height).toBeCloseTo(
      expectedWidth * (EGG_BAKE_HEIGHT / EGG_BAKE_WIDTH),
      5,
    )
    expect(visible[0]!.x).toBe(120)
    expect(visible[0]!.y).toBe(50)
    c.destroy()
  })

  it("spawn scales the egg to ~32% of the dropping bird's width, proportional per bird (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c, egg } = makeEggController()
    c.spawn(0, 0, 40)
    c.spawn(0, 0, 80)
    const visible = egg.children.filter((s) => s.visible) as Sprite[]
    // EGG_POOL_SIZE is 6, so both eggs fit in one controller. The pool's
    // find-first-inactive keeps spawn order == slot order.
    expect(visible.length).toBe(2)
    const firstWidth = visible[0]!.width
    const secondWidth = visible[1]!.width
    expect(firstWidth).toBeCloseTo(40 * EGG_TO_BIRD_WIDTH_FRACTION, 5)
    expect(secondWidth).toBeCloseTo(80 * EGG_TO_BIRD_WIDTH_FRACTION, 5)
    // Per-bird coupling: double the bird width ⇒ double the egg width.
    expect(secondWidth / firstWidth).toBeCloseTo(2, 1)
    c.destroy()
  })

  it("update integrates gravity and triggers shatter on impact (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c } = makeEggController()
    c.spawn(120, 10)
    const internals = c as unknown as { eggPool: Array<{ impactY: number; y: number }> }
    internals.eggPool[0]!.impactY = 12
    c.update(500)
    const stats = c.getStats()
    expect(stats.activeEggs).toBe(0)
    expect(stats.activeShatters).toBeGreaterThan(0)
    expect(stats.activeYolks).toBeGreaterThan(0)
    c.destroy()
  })

  it("falls back to ATMOSPHERE_HEIGHT × EGG_IMPACT_Y_FRACTION when no anchors (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c } = makeEggController()
    c.spawn(120, 0)
    const internals = c as unknown as {
      eggPool: Array<{ impactY: number }>
    }
    expect(internals.eggPool[0]!.impactY).toBeCloseTo(
      ATMOSPHERE_HEIGHT * EGG_IMPACT_Y_FRACTION,
      5,
    )
    c.destroy()
  })

  it("uses the closest flower anchor's y as impactY when anchors are present (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const egg = new Container()
    const shatter = new Container()
    const yolk = new Container()
    const c = new GardenEggController({
      eggContainer: egg,
      shatterContainer: shatter,
      yolkContainer: yolk,
      flowerAnchors: [
        { x: 100, y: 220 },
        { x: 500, y: 260 },
        { x: 900, y: 200 },
      ],
    })
    c.spawn(495, 10)
    const internals = c as unknown as { eggPool: Array<{ impactY: number }> }
    expect(internals.eggPool[0]!.impactY).toBe(260)
    c.destroy()
  })

  it("spawn respects the configured piece count range (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c } = makeEggController(0x1234)
    c.spawn(0, 0)
    const internals = c as unknown as { eggPool: Array<{ impactY: number; y: number }> }
    internals.eggPool[0]!.impactY = 0
    c.update(500)
    const stats = c.getStats()
    const [min, max] = EGG_SHATTER_PIECE_COUNT_RANGE
    expect(stats.activeShatters).toBeGreaterThanOrEqual(min)
    expect(stats.activeShatters).toBeLessThanOrEqual(max)
    c.destroy()
  })

  it("destroy() empties pools and detaches sprites", () => {
    const { c, egg, shatter, yolk } = makeEggController()
    c.destroy()
    expect(egg.children.length).toBe(0)
    expect(shatter.children.length).toBe(0)
    expect(yolk.children.length).toBe(0)
  })

  it("C2: destroy() releases the baked egg / shard / yolk textures (no GPU leak)", () => {
    const { c } = makeEggController()
    const internals = c as unknown as {
      eggTexture: { destroyed: boolean }
      yolkTexture: { destroyed: boolean }
      miniYolkTextures: Array<{ destroyed: boolean }>
      shardTextures: Array<{ destroyed: boolean }>
    }
    expect(internals.eggTexture.destroyed).toBe(false)
    expect(internals.yolkTexture.destroyed).toBe(false)
    expect(internals.miniYolkTextures.length).toBeGreaterThan(0)
    for (const t of internals.miniYolkTextures) expect(t.destroyed).toBe(false)
    expect(internals.shardTextures.length).toBeGreaterThan(0)
    for (const t of internals.shardTextures) expect(t.destroyed).toBe(false)
    c.destroy()
    expect(internals.eggTexture.destroyed).toBe(true)
    expect(internals.yolkTexture.destroyed).toBe(true)
    for (const t of internals.miniYolkTextures) expect(t.destroyed).toBe(true)
    for (const t of internals.shardTextures) expect(t.destroyed).toBe(true)
  })

  it("shell pieces and yolk splats fade out over their duration (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c } = makeEggController()
    c.spawn(120, 0)
    const internals = c as unknown as { eggPool: Array<{ impactY: number; y: number }> }
    internals.eggPool[0]!.impactY = 0
    c.update(16)
    let stats = c.getStats()
    expect(stats.activeShatters).toBeGreaterThan(0)
    for (let i = 0; i < 300; i += 1) c.update(50)
    stats = c.getStats()
    expect(stats.activeShatters).toBe(0)
    expect(stats.activeYolks).toBe(0)
    c.destroy()
  })

  it("FU-T: shell fade duration range is [4.0, 10.0] seconds", () => {
    expect(EGG_SHELL_FADE_DURATION_RANGE[0]).toBe(4.0)
    expect(EGG_SHELL_FADE_DURATION_RANGE[1]).toBe(10.0)
  })

  it("FU-V (DECAY-V): triggerShatter staggers per-piece fadeDuration (±15 % jitter) (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c } = makeEggController(0xabc)
    c.spawn(0, 0)
    const eggInternals = c as unknown as {
      eggPool: Array<{ impactY: number; y: number }>
    }
    eggInternals.eggPool[0]!.impactY = 0
    c.update(500)
    const shatterInternals = c as unknown as {
      shatterPool: Array<{ active: boolean; fadeDuration: number }>
    }
    const active = shatterInternals.shatterPool.filter((p) => p.active)
    expect(active.length).toBeGreaterThanOrEqual(2)
    const fadeDurations = active.map((p) => p.fadeDuration)
    // Stagger = per-piece jitter produces DIFFERENT fadeDuration values
    // for different pieces within the same shatter event.
    const allSame = fadeDurations.every((d) => d === fadeDurations[0])
    expect(allSame).toBe(false)
    // Sanity bound: every per-piece value stays within ±15 % of its base
    // (which is itself in EGG_SHELL_FADE_DURATION_RANGE = [4.0, 10.0]).
    for (const d of fadeDurations) {
      expect(d).toBeGreaterThan(EGG_SHELL_FADE_DURATION_RANGE[0] * 0.85)
      expect(d).toBeLessThan(EGG_SHELL_FADE_DURATION_RANGE[1] * 1.15)
    }
    c.destroy()
  })

  it("FU-V (DECAY-V): shell alpha curve is ease-out and monotonically decreasing (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c } = makeEggController()
    c.spawn(0, 0)
    const eggInternals = c as unknown as {
      eggPool: Array<{ impactY: number; y: number }>
    }
    eggInternals.eggPool[0]!.impactY = 0
    c.update(500)
    const shatterInternals = c as unknown as {
      shatterPool: Array<{
        active: boolean
        landed: boolean
        fadeSec: number
        fadeDuration: number
        sprite: { alpha: number }
      }>
    }
    const piece = shatterInternals.shatterPool.find((p) => p.active)
    expect(piece).toBeDefined()
    // Skip physics landing so fadeSec is the only thing that advances.
    piece!.landed = true
    piece!.fadeDuration = 10
    const alphas: number[] = []
    const tValues = [0, 0.25, 0.5, 0.75, 1.0]
    for (const t of tValues) {
      piece!.fadeSec = t * piece!.fadeDuration
      // dt=0 → fadeSec won't advance; alpha readback is from this very tick.
      c.update(0)
      alphas.push(piece!.sprite.alpha)
    }
    // ease-out: alpha = (1 - t)²  →  1.0, 0.5625, 0.25, 0.0625, 0
    expect(alphas[0]).toBeCloseTo(1.0, 5)
    expect(alphas[1]).toBeCloseTo(0.5625, 5)
    expect(alphas[2]).toBeCloseTo(0.25, 5)
    expect(alphas[3]).toBeCloseTo(0.0625, 5)
    expect(alphas[4]).toBeCloseTo(0, 5)
    // monotonically decreasing across the whole fade
    for (let i = 1; i < alphas.length; i += 1) {
      expect(alphas[i]).toBeLessThanOrEqual(alphas[i - 1]!)
    }
    c.destroy()
  })

  it("FU-V (DECAY-V): yolk alpha curve stays linear (1 - fadeSec/fadeDuration) (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c } = makeEggController()
    c.spawn(0, 0)
    const eggInternals = c as unknown as {
      eggPool: Array<{ impactY: number; y: number }>
    }
    eggInternals.eggPool[0]!.impactY = 0
    c.update(500)
    const yolkInternals = c as unknown as {
      yolkPool: Array<{
        active: boolean
        fadeSec: number
        fadeDuration: number
        sprite: { alpha: number }
      }>
    }
    const yolk = yolkInternals.yolkPool.find((p) => p.active)
    expect(yolk).toBeDefined()
    yolk!.fadeDuration = 10
    const alphas: number[] = []
    const tValues = [0, 0.25, 0.5, 0.75, 1.0]
    for (const t of tValues) {
      yolk!.fadeSec = t * yolk!.fadeDuration
      c.update(0)
      alphas.push(yolk!.sprite.alpha)
    }
    // linear: alpha = 1 - t  →  1.0, 0.75, 0.5, 0.25, 0
    expect(alphas[0]).toBeCloseTo(1.0, 5)
    expect(alphas[1]).toBeCloseTo(0.75, 5)
    expect(alphas[2]).toBeCloseTo(0.5, 5)
    expect(alphas[3]).toBeCloseTo(0.25, 5)
    expect(alphas[4]).toBeCloseTo(0, 5)
    for (let i = 1; i < alphas.length; i += 1) {
      expect(alphas[i]).toBeLessThanOrEqual(alphas[i - 1]!)
    }
    c.destroy()
  })

  it("FU-V (SHARD-V): shard pool is EGG_SHATTER_POOL_SIZE and at least one shard texture source is >= 18 px wide (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c, shatter } = makeEggController()
    expect(shatter.children.length).toBe(EGG_SHATTER_POOL_SIZE)
    const widths = (shatter.children as Sprite[]).map(
      (s) => s.texture.source.width,
    )
    // FU-EGGPROP: bake sizes doubled to [36, 40, 44] — the floor check
    // (>= 18) still holds.
    expect(Math.max(...widths)).toBeGreaterThanOrEqual(18)
    c.destroy()
  })

  it("FU-V (SHARD-V): triggerShatter samples per-piece scale across the widened [0.7, 1.3] range (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    const { c, shatter } = makeEggController(0x5eed)
    // FU-EGGPROP: shard scale is multiplied by `scaleFactor / SHARD_BAKE_OVERSAMPLE`
    // at spawn. Pick a bird width that makes `scaleFactor === SHARD_BAKE_OVERSAMPLE`,
    // so the final multiplier is exactly 1 and the ORIGINAL [0.7, 1.3] bounds
    // apply unchanged to `sprite.scale.x`.
    const birdWidthPx =
      (EGG_LEGACY_REFERENCE_WIDTH_PX * SHARD_BAKE_OVERSAMPLE) /
      EGG_TO_BIRD_WIDTH_FRACTION
    // Force every pool slot active so we get one piece per spawn slot
    // for the widest possible sample.
    const internals = c as unknown as { eggPool: Array<{ impactY: number; y: number }> }
    for (let i = 0; i < EGG_SHATTER_POOL_SIZE; i += 1) {
      c.spawn(10 + i * 5, 0, birdWidthPx)
      internals.eggPool[internals.eggPool.length - 1]!.impactY = 0
      c.update(500)
    }
    const active = shatter.children
      .map((s) => s as unknown as { scale: { x: number; y: number }; visible: boolean })
      .filter((s) => s.visible)
    expect(active.length).toBeGreaterThan(0)
    const scalesX = active.map((s) => s.scale.x)
    // Wider than the original [0.7, 1.0] cap → at least one piece must
    // exceed 1.0 to prove the range was widened.
    expect(Math.max(...scalesX)).toBeGreaterThan(1.0)
    expect(Math.min(...scalesX)).toBeGreaterThanOrEqual(0.7)
    expect(Math.max(...scalesX)).toBeLessThanOrEqual(1.3)
    c.destroy()
  })

  it("shards and yolk shrink proportionally when a smaller bird drops the egg (EGGS_ENABLED=true)", () => {
    if (!EGGS_ENABLED) {
      console.warn("Test skipped: EGGS_ENABLED is false. Set EGGS_ENABLED=true to run egg spawn tests.")
      expect(EGGS_ENABLED).toBe(true)
      return
    }
    // Two SEPARATE controllers (own seed each) so the per-piece shard RNG
    // jitter doesn't confound the cross-bird comparison. 36 vs 108 px bird
    // width = clean 3× ratio.
    const small = makeEggController(0x5a11)
    const large = makeEggController(0x1a9e)
    small.c.spawn(0, 0, 36)
    large.c.spawn(0, 0, 108)
    for (const c of [small.c, large.c]) {
      const eggInternals = c as unknown as { eggPool: Array<{ impactY: number; y: number }> }
      eggInternals.eggPool[0]!.impactY = 0
      c.update(500)
    }
    const readShardScale = (c: GardenEggController): number => {
      const internals = c as unknown as {
        shatterPool: Array<{ active: boolean; sprite: Sprite }>
      }
      const first = internals.shatterPool.find((p) => p.active)
      expect(first).toBeDefined()
      return first!.sprite.scale.x
    }
    const smallShard = readShardScale(small.c)
    const largeShard = readShardScale(large.c)
    // scaleFactor = eggWidth / 27 = birdWidth * 0.32 / 27 → exactly 3×
    // between the two controllers; shard scale = jitter(0.7-1.3) * factor / 2.
    // Worst case (small draws 1.3, large draws 0.7) still leaves ~1.6×, so a
    // 1.5× bound is directionally strict but guaranteed non-flaky.
    expect(largeShard).toBeGreaterThan(smallShard * 1.5)
    const readYolkScale = (c: GardenEggController): number => {
      const internals = c as unknown as {
        yolkPool: Array<{ active: boolean; isMini: boolean; sprite: Sprite }>
      }
      const main = internals.yolkPool[0]
      expect(main!.active).toBe(true)
      expect(main!.isMini).toBe(false)
      return main!.sprite.scale.x
    }
    const smallYolk = readYolkScale(small.c)
    const largeYolk = readYolkScale(large.c)
    // yolkScale = scaleFactor / YOLK_BAKE_OVERSAMPLE — no jitter, ratio is
    // exactly 3×, so the 2× bound is exact.
    expect(largeYolk).toBeGreaterThan(smallYolk * 2)
    small.c.destroy()
    large.c.destroy()
  })

  it("FLB-EIER: spawn() does nothing when EGGS_ENABLED is false (default state)", () => {
    // This test verifies the gate works: when EGGS_ENABLED is false,
    // spawn() returns early and no eggs are created.
    // The constant is defined as false in garden-atmosphere.constants,
    // so this test validates the disabled state.
    expect(EGGS_ENABLED).toBe(false)
    const { c, egg } = makeEggController()
    c.spawn(120, 50)
    const stats = c.getStats()
    expect(stats.activeEggs).toBe(0)
    const visible = egg.children.filter((s) => s.visible)
    expect(visible.length).toBe(0)
    c.destroy()
  })

  it("FLB-EIER: update() processes no eggs when nothing was spawned (EGGS_ENABLED=false)", () => {
    expect(EGGS_ENABLED).toBe(false)
    const { c } = makeEggController()
    c.spawn(120, 10)
    c.update(500)
    const stats = c.getStats()
    expect(stats.activeEggs).toBe(0)
    expect(stats.activeShatters).toBe(0)
    expect(stats.activeYolks).toBe(0)
    c.destroy()
  })
})
