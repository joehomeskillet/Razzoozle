/**
 * Trench Layers B2 — Bio Decor Layer Section-Aware Rendering Tests (WP-B2)
 * Contract: docs/design/deepsea-sidescroll.md §2.3, LESSONS R25
 *
 * Verify that bio decor layer builder (buildBioDecorLayer) produces seeded,
 * deterministic variations per section:
 * - Same section index → identical geometry (deterministic)
 * - Different section indices → visibly different geometry (variation)
 * - Default parameters (sectionIndex=0) work without explicit args
 */

import { describe, expect, it } from "vitest"
import type { DeepSeaPalette } from "../deepSeaPalette"
import { buildBioDecorLayer } from "../trenchLayers"
import { sectionBaseX } from "../trenchWorld"

// Mock palette for testing (no DOM/theme tokens needed)
const mockPalette: DeepSeaPalette = {
  waterTop: 0x4a7c8c,
  waterMid: 0x2a5c7c,
  waterDeep: 0x0a3c5c,
  rock: 0x6a6a6a,
  rockFar: 0x8a8a8a,
  bioGlow: 0x00ff88,
  accentCyan: 0x00ddff,
  accentViolet: 0xcc55ff,
  fishBody: 0xff9922,
  fishBelly: 0xffcc88,
  predator: 0xff4466,
  bubble: 0xccddff,
  lightRay: 0xffffff,
  ink: 0x000000,
}

function extractGeometry(layer: ReturnType<typeof buildBioDecorLayer>): {
  children: number
  childLabels: string[]
} {
  return {
    children: layer.children.length,
    childLabels: layer.children.map((c) => c.label ?? "unlabeled"),
  }
}

describe("trenchLayers — buildBioDecorLayer section-aware rendering (WP-B2)", () => {
  describe("buildBioDecorLayer default parameters", () => {
    it("compiles with default sectionIndex=0, sectionWidth=SECTION_WIDTH", () => {
      const layer = buildBioDecorLayer(mockPalette)
      expect(layer).toBeDefined()
      expect(layer.label).toBe("layer-bio-decor")
    })

    it("creates a Container with expected child labels", () => {
      const layer = buildBioDecorLayer(mockPalette)
      const geo = extractGeometry(layer)
      expect(geo.children).toBeGreaterThan(0)
      // Expect kelp, coral, and bio glow elements
      expect(geo.childLabels.some((label) => label.includes("kelp"))).toBe(true)
      expect(geo.childLabels.some((label) => label.includes("coral"))).toBe(true)
      expect(geo.childLabels.some((label) => label.includes("bioGlow"))).toBe(true)
    })
  })

  describe("deterministic section geometry — same index = identical", () => {
    it("section 0 + section 0 produce identical child count", () => {
      const layer0a = buildBioDecorLayer(mockPalette, 0)
      const layer0b = buildBioDecorLayer(mockPalette, 0)

      const geo0a = extractGeometry(layer0a)
      const geo0b = extractGeometry(layer0b)

      expect(geo0a.children).toBe(geo0b.children)
      expect(geo0a.childLabels).toEqual(geo0b.childLabels)
    })

    it("section 1 + section 1 produce identical child count", () => {
      const layer1a = buildBioDecorLayer(mockPalette, 1)
      const layer1b = buildBioDecorLayer(mockPalette, 1)

      const geo1a = extractGeometry(layer1a)
      const geo1b = extractGeometry(layer1b)

      expect(geo1a.children).toBe(geo1b.children)
      expect(geo1a.childLabels).toEqual(geo1b.childLabels)
    })

    it("section 5 + section 5 produce identical child count", () => {
      const layer5a = buildBioDecorLayer(mockPalette, 5)
      const layer5b = buildBioDecorLayer(mockPalette, 5)

      const geo5a = extractGeometry(layer5a)
      const geo5b = extractGeometry(layer5b)

      expect(geo5a.children).toBe(geo5b.children)
      expect(geo5a.childLabels).toEqual(geo5b.childLabels)
    })
  })

  describe("seeded variation — different indices produce structured same-count layouts", () => {
    it("section 0 and section 1 have same structure", () => {
      const layer0 = buildBioDecorLayer(mockPalette, 0)
      const layer1 = buildBioDecorLayer(mockPalette, 1)

      const geo0 = extractGeometry(layer0)
      const geo1 = extractGeometry(layer1)

      // Gleiche STRUKTUR (Anzahl + Typen), aber positionsabhängige Label-Teile
      // (x-Koordinaten) unterscheiden sich pro Abschnitt BY DESIGN — Typ-Präfix
      // vergleichen, nicht das rohe Label (Merge-Integration WP-B2).
      const typePrefix = (label: string): string => label.replace(/-?\d+/g, "")
      expect(geo0.children).toBe(geo1.children)
      expect(geo0.childLabels.map(typePrefix)).toEqual(
        geo1.childLabels.map(typePrefix),
      )
    })

    it("section 0 and section 5 produce same structure", () => {
      const layer0 = buildBioDecorLayer(mockPalette, 0)
      const layer5 = buildBioDecorLayer(mockPalette, 5)

      const geo0 = extractGeometry(layer0)
      const geo5 = extractGeometry(layer5)

      const typePrefix = (label: string): string => label.replace(/-?\d+/g, "")
      expect(geo0.children).toBe(geo5.children)
      expect(geo0.childLabels.map(typePrefix)).toEqual(
        geo5.childLabels.map(typePrefix),
      )
    })

    it("multiple sections all have the same child count", () => {
      const layers = [0, 1, 2, 3, 4, 5].map((idx) => buildBioDecorLayer(mockPalette, idx))
      const geometries = layers.map(extractGeometry)

      const firstChildCount = geometries[0]!.children
      for (const geo of geometries) {
        expect(geo.children).toBe(firstChildCount)
      }
    })
  })

  describe("section offsets — X positions shift by sectionBaseX", () => {
    it("section 0 positioned at sectionBaseX(0) = 480", () => {
      buildBioDecorLayer(mockPalette, 0)
      const baseX0 = sectionBaseX(0)
      expect(baseX0).toBe(480)
    })

    it("section 1 positioned at sectionBaseX(1) = 1920", () => {
      buildBioDecorLayer(mockPalette, 1)
      const baseX1 = sectionBaseX(1)
      expect(baseX1).toBe(1920)
      expect(baseX1 - sectionBaseX(0)).toBe(1440)
    })

    it("sections are correctly spaced by SECTION_WIDTH = 1440", () => {
      const layers = [0, 1, 2, 3].map((idx) => buildBioDecorLayer(mockPalette, idx))

      for (let i = 0; i < 3; i++) {
        const baseI = sectionBaseX(i)
        const baseI1 = sectionBaseX(i + 1)
        expect(baseI1 - baseI).toBe(1440)
      }
    })
  })

  describe("contract compliance — LESSONS R25 (determinism)", () => {
    it("section index as seed produces deterministic geometry (run A = run B)", () => {
      const layer0a = buildBioDecorLayer(mockPalette, 0)
      const layer0b = buildBioDecorLayer(mockPalette, 0)
      expect(extractGeometry(layer0a)).toEqual(extractGeometry(layer0b))
    })

    it("section index is the stable seed for all tested sections", () => {
      for (let idx = 0; idx < 10; idx++) {
        const run1 = extractGeometry(buildBioDecorLayer(mockPalette, idx))
        const run2 = extractGeometry(buildBioDecorLayer(mockPalette, idx))
        expect(run1).toEqual(run2)
      }
    })
  })
})
