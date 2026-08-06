import { Texture } from "pixi.js"
import { describe, expect, it } from "vitest"

import { createPyramidLayers, PYRAMID_LAYER_LABELS } from "../pyramidLayers"
import type { PyramidPalette } from "../pyramidPalette"

const TEST_PALETTE: PyramidPalette = {
  sky: 0x112233,
  skyHorizon: 0x112233,
  sun: 0x112233,
  stone: 0x112233,
  stoneShade: 0x112233,
  stoneDeep: 0x112233,
  jungleFar: 0x112233,
  jungleMid: 0x112233,
  jungleNear: 0x112233,
  gold: 0x112233,
  jade: 0x112233,
  torch: 0x112233,
  glyph: 0x112233,
  ink: 0x112233,
}

function findChild(layer: { children: { label: string }[] }, label: string) {
  return layer.children.find((child) => child.label === label)
}

describe("createPyramidLayers", () => {
  it("keeps the procedural label contract in z-order", () => {
    const layers = createPyramidLayers(TEST_PALETTE, 5)
    expect(layers.ordered.map((c) => c.label)).toEqual([...PYRAMID_LAYER_LABELS])
  })

  it("leaves the glyph-decor layer untouched when no assets are supplied", () => {
    const withoutAssets = createPyramidLayers(TEST_PALETTE, 5)
    const withUndefinedAssets = createPyramidLayers(TEST_PALETTE, 5, {})

    expect(findChild(withoutAssets.glyphDecor, "glyph-motif-sprite")).toBeUndefined()
    expect(
      findChild(withUndefinedAssets.glyphDecor, "glyph-motif-sprite"),
    ).toBeUndefined()
    expect(withoutAssets.glyphDecor.children.length).toBe(
      withUndefinedAssets.glyphDecor.children.length,
    )
  })

  it("mounts an extra glyph-motif Sprite on top of the procedural frieze when a texture is supplied", () => {
    const baseline = createPyramidLayers(TEST_PALETTE, 5)
    const baselineChildCount = baseline.glyphDecor.children.length

    const hydrated = createPyramidLayers(TEST_PALETTE, 5, {
      glyphMotif: Texture.WHITE,
    })

    const sprite = findChild(hydrated.glyphDecor, "glyph-motif-sprite")
    expect(sprite).toBeDefined()
    // Additive only — the procedural triangle frieze children are still present.
    expect(hydrated.glyphDecor.children.length).toBe(baselineChildCount + 1)
  })

  it("ignores a zero-sized texture (defensive no-op, same as no assets)", () => {
    const zeroTexture = { width: 0, height: 0 } as unknown as Texture
    const layers = createPyramidLayers(TEST_PALETTE, 5, { glyphMotif: zeroTexture })
    expect(findChild(layers.glyphDecor, "glyph-motif-sprite")).toBeUndefined()
  })
})
