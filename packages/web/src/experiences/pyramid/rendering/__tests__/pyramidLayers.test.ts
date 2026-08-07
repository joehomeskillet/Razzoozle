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

  // WP pybg-2 + pyrpol-1: scene backdrop replaces sky/sun/jungle-hill/pyramid-body
  // painters and disables glyph-decor + jungle-foreground to avoid doubling content.
  describe("sceneBackdrop", () => {
    it("mounts the backdrop sprite as the backmost child of the sky layer and keeps the z-order contract", () => {
      const layers = createPyramidLayers(TEST_PALETTE, 5, { sceneBackdrop: Texture.WHITE })

      expect(layers.ordered.map((c) => c.label)).toEqual([...PYRAMID_LAYER_LABELS])
      const backdropSprite = findChild(layers.sky, "scene-backdrop-sprite")
      expect(backdropSprite).toBeDefined()
    })

    it("skips the procedural sky/sun/jungle-far/jungle-mid/pyramid-body painters when active", () => {
      const withoutBackdrop = createPyramidLayers(TEST_PALETTE, 5)
      const withBackdrop = createPyramidLayers(TEST_PALETTE, 5, { sceneBackdrop: Texture.WHITE })

      // Baseline (no backdrop) draws real procedural content.
      expect(withoutBackdrop.sky.children.length).toBeGreaterThan(0)
      expect(withoutBackdrop.sun.children.length).toBeGreaterThan(0)
      expect(withoutBackdrop.jungleFar.children.length).toBeGreaterThan(0)
      expect(withoutBackdrop.jungleMid.children.length).toBeGreaterThan(0)
      expect(withoutBackdrop.pyramid.children.length).toBeGreaterThan(0)

      // Backdrop active: sun/jungle-far/jungle-mid/pyramid stay empty; sky holds
      // the backdrop sprite + edge-cover rectangles for the pale PNG bands.
      expect(withBackdrop.sky.children.length).toBe(2)
      expect(withBackdrop.sun.children.length).toBe(0)
      expect(withBackdrop.jungleFar.children.length).toBe(0)
      expect(withBackdrop.jungleMid.children.length).toBe(0)
      expect(withBackdrop.pyramid.children.length).toBe(0)
    })

    it("disables glyph-decor and jungle-foreground procedural painters when active", () => {
      const withoutBackdrop = createPyramidLayers(TEST_PALETTE, 5)
      const withBackdrop = createPyramidLayers(TEST_PALETTE, 5, { sceneBackdrop: Texture.WHITE })

      // Without backdrop: glyph-decor and jungle-foreground render procedurally.
      expect(withoutBackdrop.glyphDecor.children.length).toBeGreaterThan(0)
      expect(withoutBackdrop.jungleForeground.children.length).toBeGreaterThan(0)

      // With backdrop: both layers empty to avoid doubling baked backdrop content.
      expect(withBackdrop.glyphDecor.children.length).toBe(0)
      expect(withBackdrop.jungleForeground.children.length).toBe(0)
    })

    it("skips sprite hydration when backdrop is active to avoid doubling vegetation", () => {
      const layers = createPyramidLayers(TEST_PALETTE, 5, {
        sceneBackdrop: Texture.WHITE,
        palmTrees: Texture.WHITE,
      })

      // Sprite overlays are skipped when backdrop is active (pyrpol-1).
      expect(layers.jungleFar.children.length).toBe(0)
      expect(layers.jungleMid.children.length).toBe(0)
      expect(layers.jungleForeground.children.length).toBe(0)
    })

    it("ignores a zero-sized backdrop texture (defensive no-op, same as no assets)", () => {
      const zeroTexture = { width: 0, height: 0 } as unknown as Texture
      const layers = createPyramidLayers(TEST_PALETTE, 5, { sceneBackdrop: zeroTexture })

      expect(findChild(layers.sky, "scene-backdrop-sprite")).toBeUndefined()
      expect(layers.sun.children.length).toBeGreaterThan(0)
      expect(layers.pyramid.children.length).toBeGreaterThan(0)
    })
  })
})
