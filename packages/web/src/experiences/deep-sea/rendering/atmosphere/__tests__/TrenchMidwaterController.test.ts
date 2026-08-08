import { Container, Graphics } from "pixi.js"
import { describe, expect, it } from "vitest"

import { createTrenchMidwaterController } from "../TrenchMidwaterController"
import { MIDWATER_COUNTS } from "../trench-atmosphere.constants"
import type { DeepSeaPalette } from "../../deepSeaPalette"

const palette: DeepSeaPalette = {
  waterTop: 0x001a33,
  waterMid: 0x001126,
  waterDeep: 0x000a1a,
  rock: 0x112233,
  rockFar: 0x0a1522,
  bioGlow: 0x00ff88,
  accentCyan: 0x66ccff,
  accentViolet: 0x9966ff,
  fishBody: 0x336699,
  fishBelly: 0x99ccff,
  predator: 0xff3333,
  bubble: 0x66ccff,
  lightRay: 0x99ccff,
  ink: 0x001122,
}

function createFixture(reducedMotion = false, seed = 1234) {
  const midwater = new Container()
  const controller = createTrenchMidwaterController({
    container: midwater,
    palette,
    quality: "high",
    reducedMotion,
    seed,
  })
  return { controller, midwater }
}

describe("TrenchMidwaterController", () => {
  it("uses the fixed quality pool and exposes getCount / getMidwaterCount", () => {
    const { controller, midwater } = createFixture()

    expect(MIDWATER_COUNTS).toEqual({ high: 19, medium: 12, low: 6, static: 0 })
    expect(controller.getCount()).toBe(19)
    expect(controller.getMidwaterCount()).toBe(19)
    expect(midwater.children).toHaveLength(19)
  })

  it("supports medium quality and static quality pool", () => {
    const midwater = new Container()
    const mediumCtrl = createTrenchMidwaterController({
      container: midwater,
      palette,
      quality: "medium",
      reducedMotion: false,
      seed: 123,
    })
    expect(mediumCtrl.getCount()).toBe(12)

    const staticCtrl = createTrenchMidwaterController({
      container: midwater,
      palette,
      quality: "static",
      reducedMotion: false,
      seed: 123,
    })
    expect(staticCtrl.getCount()).toBe(0)
  })

  it("is deterministic for the same seed", () => {
    const first = createFixture(false, 7)
    const second = createFixture(false, 7)

    expect(first.midwater.children.map((node) => [node.x, node.y, node.alpha])).toEqual(
      second.midwater.children.map((node) => [node.x, node.y, node.alpha]),
    )
  })

  it("keeps reduced motion visible and static", () => {
    const { controller, midwater } = createFixture(true)
    const before = midwater.children.map((node) => [node.x, node.y, node.rotation, node.alpha])

    controller.update(1000)

    expect(midwater.children.map((node) => [node.x, node.y, node.rotation, node.alpha])).toEqual(before)
    expect(midwater.children.every((node) => node.visible)).toBe(true)
  })

  it("clamps time, shares current direction, and keeps geometry stable", () => {
    const first = createFixture(false, 8)
    const second = createFixture(false, 8)
    const before = first.midwater.children.map((node) => (node as Graphics).context.instructions.length)
    const initial = first.midwater.children.map((node) => node.x)

    first.controller.update(1000)
    second.controller.update(50)

    expect(first.midwater.children.map((node) => node.x)).toEqual(second.midwater.children.map((node) => node.x))
    expect(first.midwater.children.map((node) => (node as Graphics).context.instructions.length)).toEqual(before)
    const deltas = first.midwater.children.map((node, index) => node.x - initial[index])
    expect(new Set(deltas.map(Math.sign)).size).toBe(1)
  })

  it("caps alpha, preserves silhouettes, and destroys safely", () => {
    const { controller, midwater } = createFixture()
    const initial = midwater.children.map((node) => node.alpha)

    controller.update(50)

    expect(midwater.children.every((node) => node.alpha <= 0.72)).toBe(true)
    expect(midwater.children.some((node, index) => node.alpha !== initial[index])).toBe(true)
    expect(midwater.children.every((node) => node.width > 0 && node.height > 0)).toBe(true)

    controller.destroy()
    controller.destroy()
    expect(controller.getMidwaterCount()).toBe(0)
    expect(controller.getCount()).toBe(0)
  })
})
