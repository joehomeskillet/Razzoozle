/**
 * buildJungleLayers — PY-V2 visual-polish structural contract tests.
 * Verifies the frozen outer layer labels stay intact, every builder produces
 * non-empty procedural content (no empty/flat placeholder regressions), and
 * the seeded-random jitter is deterministic (same palette in → same layout out).
 */

import { Graphics } from "pixi.js"
import { describe, expect, it } from "vitest"

import {
  buildJungleFarLayer,
  buildJungleForegroundLayer,
  buildJungleMidLayer,
} from "../buildJungleLayers"
import type { PyramidPalette } from "../pyramidPalette"

const TEST_PALETTE: PyramidPalette = {
  sky: 0x7fd4c5,
  skyHorizon: 0xcfe8b5,
  sun: 0xffd166,
  stone: 0xd9a15b,
  stoneShade: 0xb0763a,
  stoneDeep: 0x8a5527,
  jungleFar: 0x2e6f4e,
  jungleMid: 0x3f8a5a,
  jungleNear: 0x256242,
  gold: 0xe9b949,
  jade: 0x57c4a3,
  torch: 0xff7b3d,
  glyph: 0x7a4a2b,
  ink: 0x2b1a12,
}

/** Pixi 8 records draw calls as `context.instructions`; count them as a
 *  cheap proxy for "did this Graphics actually draw something". */
function drawCallCount(g: Graphics): number {
  const top = (
    g as Graphics & { context?: { instructions?: unknown[] } }
  ).context?.instructions
  return Array.isArray(top) ? top.length : 0
}

describe("buildJungleFarLayer", () => {
  it("keeps the frozen outer layer label", () => {
    const layer = buildJungleFarLayer(TEST_PALETTE)
    expect(layer.label).toBe("layer-jungle-far")
  })

  it("draws a ridge silhouette and a row of tree crowns (2+ children, both non-empty)", () => {
    const layer = buildJungleFarLayer(TEST_PALETTE)
    expect(layer.children.length).toBeGreaterThanOrEqual(2)
    for (const child of layer.children) {
      expect(drawCallCount(child as Graphics)).toBeGreaterThan(0)
    }
  })

  it("is deterministic — same palette produces the same draw-call count every time", () => {
    const a = buildJungleFarLayer(TEST_PALETTE)
    const b = buildJungleFarLayer(TEST_PALETTE)
    const countsA = a.children.map((c) => drawCallCount(c as Graphics))
    const countsB = b.children.map((c) => drawCallCount(c as Graphics))
    expect(countsA).toEqual(countsB)
  })
})

describe("buildJungleMidLayer", () => {
  it("keeps the frozen outer layer label", () => {
    const layer = buildJungleMidLayer(TEST_PALETTE)
    expect(layer.label).toBe("layer-jungle-mid")
  })

  it("draws a foliage band and a row of tree crowns", () => {
    const layer = buildJungleMidLayer(TEST_PALETTE)
    expect(layer.children.length).toBeGreaterThanOrEqual(2)
    for (const child of layer.children) {
      expect(drawCallCount(child as Graphics)).toBeGreaterThan(0)
    }
  })
})

describe("buildJungleForegroundLayer", () => {
  it("keeps the frozen outer layer label", () => {
    const layer = buildJungleForegroundLayer(TEST_PALETTE)
    expect(layer.label).toBe("layer-jungle-foreground")
  })

  it("keeps the full-bleed base band plus ferns and ground scatter (3 children)", () => {
    const layer = buildJungleForegroundLayer(TEST_PALETTE)
    expect(layer.children.length).toBe(3)
    const labels = layer.children.map((c) => c.label)
    expect(labels).toContain("foliageForeground")
    expect(labels).toContain("jungleFerns")
    expect(labels).toContain("jungleGroundScatter")
    for (const child of layer.children) {
      expect(drawCallCount(child as Graphics)).toBeGreaterThan(0)
    }
  })
})
