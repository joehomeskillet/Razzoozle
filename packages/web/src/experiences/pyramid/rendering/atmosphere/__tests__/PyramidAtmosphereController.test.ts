/**
 * Pyramid torch/ember shape tests (p1-pyr-3).
 *
 * The bug these lock down: torch glow and embers were flat constant-alpha
 * discs (`circle(r).fill()`), so they read as orange dots pasted on the scene
 * rather than as fire. The assertions below describe the *look* — elongation,
 * soft-edged falloff, shrink-and-fade over life — and read it back off the
 * live Graphics objects, so they stay honest if the constants are retuned.
 */

import { Container, Graphics } from "pixi.js"
import { describe, it, expect } from "vitest"

import { createPyramidAtmosphere } from "../PyramidAtmosphereController"
import type { PyramidPalette } from "../../pyramidPalette"

const palette: PyramidPalette = {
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
    palette,
    quality: "high",
    reducedMotion: false,
  })
  return { atmosphere, pyramid }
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
    const { pyramid, atmosphere } = mount()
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
