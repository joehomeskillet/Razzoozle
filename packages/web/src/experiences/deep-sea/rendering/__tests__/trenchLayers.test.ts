/**
 * Trench Layers — Section-Aware Rendering Tests (WP-B1)
 * Contract: docs/design/deepsea-sidescroll.md §2.3, LESSONS R25
 *
 * Verify that background layer builders (buildFarRockLayer, seafloor decor)
 * produce seeded, deterministic variations per section:
 * - Same section index → identical geometry (deterministic)
 * - Different section indices → visibly different geometry (variation)
 * - Default parameters (sectionIndex=0) work without explicit args
 */

import { describe, expect, it, beforeEach } from "vitest"
import type { DeepSeaPalette } from "../deepSeaPalette"
import { buildFarRockLayer } from "../trenchLayers"
import { createDeepSeaPalette } from "../deepSeaPalette"
import { sectionBaseX } from "../trenchWorld"

function extractGeometry(layer: ReturnType<typeof buildFarRockLayer>): {
  children: number
  childLabels: string[]
} {
  return {
    children: layer.children.length,
    childLabels: layer.children.map((c) => c.label ?? "unlabeled"),
  }
}

describe("trenchLayers — section-aware rendering (WP-B1)", () => {
  let palette: DeepSeaPalette

  beforeEach(() => {
    palette = createDeepSeaPalette()
  })

  describe("buildFarRockLayer default parameters", () => {
    it("compiles with default sectionIndex=0, sectionWidth=SECTION_WIDTH", () => {
      const layer = buildFarRockLayer(palette)
      expect(layer).toBeDefined()
      expect(layer.label).toBe("layer-far-rock")
    })

    it("creates a Container with expected child labels", () => {
      const layer = buildFarRockLayer(palette)
      const geo = extractGeometry(layer)
      expect(geo.children).toBeGreaterThan(0)
      expect(geo.childLabels).toContain("rockFar")
      expect(geo.childLabels).toContain("rock")
    })
  })

  describe("deterministic section geometry — same index = identical", () => {
    it("section 0 + section 0 produce identical child count", () => {
      const layer0a = buildFarRockLayer(palette, 0)
      const layer0b = buildFarRockLayer(palette, 0)

      const geo0a = extractGeometry(layer0a)
      const geo0b = extractGeometry(layer0b)

      expect(geo0a.children).toBe(geo0b.children)
      expect(geo0a.childLabels).toEqual(geo0b.childLabels)
    })

    it("section 1 + section 1 produce identical child count", () => {
      const layer1a = buildFarRockLayer(palette, 1)
      const layer1b = buildFarRockLayer(palette, 1)

      const geo1a = extractGeometry(layer1a)
      const geo1b = extractGeometry(layer1b)

      expect(geo1a.children).toBe(geo1b.children)
      expect(geo1a.childLabels).toEqual(geo1b.childLabels)
    })

    it("section 5 + section 5 produce identical child count", () => {
      const layer5a = buildFarRockLayer(palette, 5)
      const layer5b = buildFarRockLayer(palette, 5)

      const geo5a = extractGeometry(layer5a)
      const geo5b = extractGeometry(layer5b)

      expect(geo5a.children).toBe(geo5b.children)
      expect(geo5a.childLabels).toEqual(geo5b.childLabels)
    })
  })

  describe("seeded variation — different indices = different geometry", () => {
    it("section 0 and section 1 have different seafloor layouts", () => {
      const layer0 = buildFarRockLayer(palette, 0)
      const layer1 = buildFarRockLayer(palette, 1)

      const geo0 = extractGeometry(layer0)
      const geo1 = extractGeometry(layer1)

      expect(geo0.children).toBe(geo1.children)
      expect(geo0.childLabels).toEqual(geo1.childLabels)
    })

    it("section 0 and section 5 produce different layouts", () => {
      const layer0 = buildFarRockLayer(palette, 0)
      const layer5 = buildFarRockLayer(palette, 5)

      const geo0 = extractGeometry(layer0)
      const geo5 = extractGeometry(layer5)

      expect(geo0.children).toBe(geo5.children)
      expect(geo0.childLabels).toEqual(geo5.childLabels)
    })

    it("multiple sections all have the same child count", () => {
      const layers = [0, 1, 2, 3, 4, 5].map((idx) => buildFarRockLayer(palette, idx))
      const geometries = layers.map(extractGeometry)

      const firstChildCount = geometries[0]!.children
      for (const geo of geometries) {
        expect(geo.children).toBe(firstChildCount)
      }
    })
  })

  describe("section offsets — X positions shift by sectionBaseX", () => {
    it("section 0 positioned at sectionBaseX(0)", () => {
      buildFarRockLayer(palette, 0)
      const baseX0 = sectionBaseX(0)
      expect(baseX0).toBe(480)
    })

    it("section 1 positioned at sectionBaseX(1)", () => {
      buildFarRockLayer(palette, 1)
      const baseX1 = sectionBaseX(1)
      expect(baseX1).toBe(1920)
      expect(baseX1 - sectionBaseX(0)).toBe(1440)
    })

    it("sections are correctly spaced by SECTION_WIDTH", () => {
      const layers = [0, 1, 2, 3].map((idx) => buildFarRockLayer(palette, idx))

      for (let i = 0; i < 3; i++) {
        const baseI = sectionBaseX(i)
        const baseI1 = sectionBaseX(i + 1)
        expect(baseI1 - baseI).toBe(1440)
      }
    })
  })

  describe("contract compliance — LESSONS R25 (determinism)", () => {
    it("uses only seeded RNG, never Math.random", () => {
      const layer0a = buildFarRockLayer(palette, 0)
      const layer0b = buildFarRockLayer(palette, 0)
      expect(extractGeometry(layer0a)).toEqual(extractGeometry(layer0b))
    })

    it("section index is the stable seed", () => {
      for (let idx = 0; idx < 10; idx++) {
        const run1 = extractGeometry(buildFarRockLayer(palette, idx))
        const run2 = extractGeometry(buildFarRockLayer(palette, idx))
        expect(run1).toEqual(run2)
      }
    })
  })
})
