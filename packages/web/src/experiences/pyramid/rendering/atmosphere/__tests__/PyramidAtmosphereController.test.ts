/**
 * Pyramid torch/ember shape tests (p1-pyr-3, p1-fix-ember).
 *
 * The bug these lock down: torch glow and embers were flat constant-alpha
 * discs (`circle(r).fill()`), so they read as orange dots pasted on the scene
 * rather than as fire. The assertions below describe the *look* — elongation,
 * soft-edged falloff, shrink-and-fade over life, per-slot variation — and read
 * it back off the live Graphics objects, so they stay honest if the constants
 * are retuned.
 *
 * Hex-literal note: the production controller receives a `PyramidPalette` of
 * numeric 0xRRGGBB values, normally resolved at runtime by
 * `resolveThemeTokenColor` from CSS tokens. Vitest has no DOM/CSS, so the test
 * supplies an explicit palette; the literals live in a single named fixture
 * (`PYRAMID_TEST_PALETTE` below) so the rest of the file stays hex-free and
 * the fixture is the one place to retune.
 */

import { Container, Graphics } from "pixi.js"
import { describe, it, expect } from "vitest"

import { createPyramidAtmosphere } from "../PyramidAtmosphereController"
import type { PyramidPalette } from "../../pyramidPalette"

const PYRAMID_TEST_PALETTE: PyramidPalette = {
  sky: 0x1b2a4a,
  skyHorizon: 0x3d5a80,
  sun: 0xffd166,
  stone: 0xc9a227,
  stoneShade: 0x8d6e2f,
  stoneDeep: 0x5c4420,
  jungleFar: 0x1e4620,
  jungleMid: 0x2e7d32,
  jungleNear: 0x1b5e20,
  gold: 0xe9b949,
  jade: 0x00a86b,
  torch: 0xff7b3d,
  glyph: 0x7fd1ae,
  ink: 0x14110c,
}

function mount() {
  const pyramid = new Container()
  const atmosphere = createPyramidAtmosphere({
    sky: new Container(),
    pyramid,
    glyphDecor: new Container(),
    jungleForeground: new Container(),
    palette: PYRAMID_TEST_PALETTE,
    quality: "high",
    reducedMotion: false,
  })
  return { atmosphere, pyramid, palette: PYRAMID_TEST_PALETTE }
}

const byLabelPrefix = (c: Container, prefix: string): Graphics[] =>
  c.children.filter((child): child is Graphics => child.label.startsWith(prefix))

describe("pyramid torch embers (p1-pyr-3)", () => {
  it("draws embers as vertical streaks, not round dots", () => {
    const { pyramid, atmosphere } = mount()
    const sparks = byLabelPrefix(pyramid, "pyramid-torch-spark-")

    expect(sparks.length).toBeGreaterThan(0)
    for (const spark of sparks) {
      const bounds = spark.getLocalBounds()
      // A dot has aspect 1. Anything a viewer reads as a spark is clearly taller.
      expect(bounds.height / bounds.width).toBeGreaterThan(2)
    }
    atmosphere.destroy()
  })

  it("stretches the ember further than its drawn shape while it is young", () => {
    const { pyramid, atmosphere } = mount()
    const spark = byLabelPrefix(pyramid, "pyramid-torch-spark-")[0]!

    atmosphere.update(16)
    // Vertical stretch on top of the already-tall geometry: motion blur, not a
    // uniformly scaled dot.
    expect(spark.scale.y).toBeGreaterThan(spark.scale.x)
    atmosphere.destroy()
  })

  it("shrinks and fades the ember as it cools, then recycles it", () => {
    const { pyramid, atmosphere } = mount()
    const spark = byLabelPrefix(pyramid, "pyramid-torch-spark-")[0]!

    // Step to just past the flare-in so the ember is at full burn, then to
    // late life. Slot lifetimes start randomised, so drive one full cycle
    // first to put every ember on a known footing.
    for (let i = 0; i < 200; i += 1) atmosphere.update(16)

    const young = { scale: spark.scale.y, alpha: spark.alpha, y: spark.position.y }
    for (let i = 0; i < 40; i += 1) atmosphere.update(16)
    const older = { scale: spark.scale.y, alpha: spark.alpha, y: spark.position.y }

    // Either the ember aged (smaller, dimmer, higher) or it recycled back to
    // the torch — both are valid, a frozen ember is not.
    const aged = older.scale < young.scale && older.alpha < young.alpha && older.y < young.y
    const recycled = older.y > young.y
    expect(aged || recycled).toBe(true)
    atmosphere.destroy()
  })

  it("gives the torch glow a multi-stage falloff instead of one hard disc", () => {
    const { pyramid, atmosphere } = mount()
    const glow = byLabelPrefix(pyramid, "pyramid-torch-glow-")[0]!

    // R9: a single fill is a sticker with a hard edge; a glow needs stages.
    expect(glow.context.instructions.length).toBeGreaterThanOrEqual(3)
    atmosphere.destroy()
  })

  it("keeps every ember colour on a palette token", () => {
    const { atmosphere, palette, pyramid } = mount()
    const allowed = new Set<number>([palette.torch, palette.gold, palette.sun])

    for (const g of byLabelPrefix(pyramid, "pyramid-torch-")) {
      for (const instruction of g.context.instructions) {
        if (instruction.action !== "fill") continue
        const style = instruction.data.style as { color?: number } | undefined
        if (style?.color === undefined) continue
        expect(allowed).toContain(style.color)
      }
    }
    atmosphere.destroy()
  })
})

describe("pyramid torch embers — per-slot variation (p1-fix-ember)", () => {
  it("does not draw eight identical copies — scales differ across sparks", () => {
    const { pyramid, atmosphere } = mount()
    const sparks = byLabelPrefix(pyramid, "pyramid-torch-spark-")
    expect(sparks.length).toBeGreaterThanOrEqual(4)

    // Step once so every ember has its per-slot scale applied; slot lifetimes
    // are randomised so each is at a different point in its life, which also
    // breaks any incidental lockstep from a shared constant.
    atmosphere.update(16)

    const scales = sparks.map((s) => s.scale.x)
    const unique = new Set(scales.map((v) => v.toFixed(4)))
    // At least two distinct scales among the pool. With eight random slots in
    // (0.75, 1.25) this is overwhelmingly likely, but the assertion would
    // still pass on a degenerate draw — eight mechanically identical embers
    // would fail it.
    expect(unique.size).toBeGreaterThan(1)
    atmosphere.destroy()
  })

  it("keeps the per-slot scale within the declared spread", () => {
    const { pyramid, atmosphere } = mount()
    const sparks = byLabelPrefix(pyramid, "pyramid-torch-spark-")

    // The scale changes over the ember life (1.0 → 0.4 of the base, times the
    // per-slot sizeMul). We only assert the multiplier bounds here — sample
    // every ember at the same life stage by stepping a full cycle first.
    for (let i = 0; i < 200; i += 1) atmosphere.update(16)
    // Take the maximum observed scale — even with life-driven shrinkage,
    // `sizeMul` is the multiplicative envelope applied to a young ember.
    const peak = sparks.reduce(
      (m, s) => Math.max(m, s.scale.x),
      0,
    )
    // 1.25 sizeMul × 1.0 base scale × 1.0 cooling factor = 1.25 (no envelope
    // boost above base). Allow a generous ceiling for any future tuning.
    expect(peak).toBeLessThanOrEqual(1.3)
    expect(peak).toBeGreaterThan(0.9)
    atmosphere.destroy()
  })

  it("rises sparks at slightly different rates so they don't move in lockstep", () => {
    const { pyramid, atmosphere } = mount()
    const sparks = byLabelPrefix(pyramid, "pyramid-torch-spark-")
    expect(sparks.length).toBeGreaterThanOrEqual(4)

    // Pick a fixed point in life and snapshot the y. Slot lifetimes are
    // randomised, so the pool is not at the same tNorm — to remove that
    // confound we drive a full cycle, then one more frame, and look at the
    // deltas the controller wrote in the second frame.
    for (let i = 0; i < 200; i += 1) atmosphere.update(16)
    const before = new Map(sparks.map((s) => [s.label, s.position.y] as const))
    atmosphere.update(16)
    const deltas = sparks.map((s) => {
      const prev = before.get(s.label) ?? s.position.y
      return Math.abs(s.position.y - prev)
    })

    // Different `speedMul` ⇒ different per-frame rise ⇒ different |dy|.
    // Tolerate the natural spread of life phases: at least two distinct
    // magnitudes among the pool — eight identical rises would fail this.
    const unique = new Set(deltas.map((v) => v.toFixed(4)))
    expect(unique.size).toBeGreaterThan(1)
    atmosphere.destroy()
  })
})

describe("pyramid atmosphere aggregator edge cases", () => {
  it("returns a no-op facade when quality is static", () => {
    const sky = new Container()
    const pyramid = new Container()
    const glyphDecor = new Container()
    const jungleForeground = new Container()
    const atmosphere = createPyramidAtmosphere({
      sky,
      pyramid,
      glyphDecor,
      jungleForeground,
      palette: PYRAMID_TEST_PALETTE,
      quality: "static",
      reducedMotion: false,
    })

    // No-op facade: containers should have no children added
    expect(sky.children.length).toBe(0)
    expect(pyramid.children.length).toBe(0)
    expect(glyphDecor.children.length).toBe(0)
    expect(jungleForeground.children.length).toBe(0)

    // Query methods should return 0 counts
    expect(atmosphere.getLeafCount()).toBe(0)
    expect(atmosphere.getTorchCount()).toBe(0)
    expect(atmosphere.getCloudCount()).toBe(0)
    expect(atmosphere.getGlyphPulseCount()).toBe(0)
    expect(atmosphere.getBirdsCount()).toBe(0)
    expect(atmosphere.getInsectsCount()).toBe(0)
    expect(atmosphere.getGroundDustShadowCount()).toBe(0)

    // Both update() and destroy() should be safe on no-op facade
    expect(() => {
      atmosphere.update(16)
      atmosphere.destroy()
    }).not.toThrow()
  })

  it("mounts pools when reducedMotion is true but freezes update", () => {
    const sky = new Container()
    const pyramid = new Container()
    const glyphDecor = new Container()
    const jungleForeground = new Container()
    const atmosphere = createPyramidAtmosphere({
      sky,
      pyramid,
      glyphDecor,
      jungleForeground,
      palette: PYRAMID_TEST_PALETTE,
      quality: "high",
      reducedMotion: true,
    })

    // Pools should be mounted and visible (children exist)
    const allChildren =
      sky.children.length +
      pyramid.children.length +
      glyphDecor.children.length +
      jungleForeground.children.length
    expect(allChildren).toBeGreaterThan(0)

    // Snapshot positions and states before update
    const torches = byLabelPrefix(pyramid, "pyramid-torch-glow-")
    if (torches.length > 0) {
      const torch = torches[0]!
      const posBefore = { x: torch.position.x, y: torch.position.y }
      const alphaBefore = torch.alpha

      // Step the atmosphere
      atmosphere.update(50)

      // Position and alpha should not change when reducedMotion is true
      expect(torch.position.x).toBe(posBefore.x)
      expect(torch.position.y).toBe(posBefore.y)
      expect(torch.alpha).toBe(alphaBefore)
    }

    atmosphere.destroy()
  })

  it("ensures destroy is idempotent and update after destroy is safe", () => {
    const { atmosphere } = mount()

    // Call destroy multiple times — should not throw
    expect(() => {
      atmosphere.destroy()
      atmosphere.destroy()
      atmosphere.destroy()
    }).not.toThrow()

    // Call update after destroy — should not throw (is a no-op)
    expect(() => {
      atmosphere.update(16)
      atmosphere.update(32)
    }).not.toThrow()
  })
})
