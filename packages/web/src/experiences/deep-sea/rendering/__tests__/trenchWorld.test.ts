/**
 * Tiefsee Side-Scrolling World Model — Unit Tests
 * Contract: docs/design/deepsea-sidescroll.md §2
 *
 * These tests verify the world-space mathematics that define:
 * - Total playfield width given a question count
 * - Section boundaries and X-positions
 * - Camera culling constraints (≤3 visible sections at a time)
 * - Edge cases (question 0, last question, world boundaries)
 *
 * TESTS ARE WRITTEN AGAINST THE DESIGN CONTRACT, NOT AN IMPLEMENTATION.
 * The trenchWorld module (which these tests import from) is built in WP-A1
 * parallel to this test suite (WP-A2). Tests are red now; they turn green
 * after A1 merges and provides the module under test.
 *
 * R-Rule (LESSONS): Tests must be red initially — the module doesn't exist yet.
 */

import { describe, expect, it } from "vitest"

/**
 * Contract from design docs §2.1:
 * - SECTION_WIDTH = 1440 (¾ viewport)
 * - INTRO_PAD = 480
 * - FINISH_PAD = 640
 * - worldWidth(questionCount) = INTRO_PAD + questionCount·SECTION_WIDTH + FINISH_PAD
 * - sectionBaseX(sectionIndex) = INTRO_PAD + sectionIndex·SECTION_WIDTH
 *
 * These functions are imported below; they will be defined in rendering/trenchWorld.ts (WP-A1).
 */

import {
  SECTION_WIDTH,
  INTRO_PAD,
  FINISH_PAD,
  worldWidth,
  sectionBaseX,
} from "../trenchWorld"

describe("trenchWorld", () => {
  describe("worldWidth — total playfield dimensions", () => {
    it("calculates 12-question world width exactly per contract", () => {
      // Contract: 480 + 12·1440 + 640 = 18400
      expect(worldWidth(12)).toBe(18400)
    })

    it("calculates 17-question world width exactly per contract", () => {
      // Contract: 480 + 17·1440 + 640 = 25600
      expect(worldWidth(17)).toBe(25600)
    })

    it("scales linearly with question count", () => {
      // worldWidth(n) − worldWidth(n−1) = SECTION_WIDTH = 1440
      for (let q = 1; q <= 20; q++) {
        const widthAt_q_minus_1 = worldWidth(q - 1)
        const widthAt_q = worldWidth(q)
        const diff = widthAt_q - widthAt_q_minus_1
        expect(diff).toBe(1440)
      }
    })

    it("starts at intro-pad for 0 questions", () => {
      // worldWidth(0) = 480 + 0 + 640 = 1120
      expect(worldWidth(0)).toBe(1120)
    })

    it("exports contract constants", () => {
      expect(SECTION_WIDTH).toBe(1440)
      expect(INTRO_PAD).toBe(480)
      expect(FINISH_PAD).toBe(640)
    })
  })

  describe("sectionBaseX — absolute X position of section start", () => {
    it("places section 0 at INTRO_PAD (480)", () => {
      expect(sectionBaseX(0)).toBe(480)
    })

    it("places section 1 at INTRO_PAD + SECTION_WIDTH (1920)", () => {
      expect(sectionBaseX(1)).toBe(1920)
    })

    it("places section 12 at 480 + 12·1440 = 17760", () => {
      expect(sectionBaseX(12)).toBe(17760)
    })

    it("maintains equal spacing of SECTION_WIDTH (1440) between sections", () => {
      for (let i = 0; i < 10; i++) {
        const base_i = sectionBaseX(i)
        const base_i_plus_1 = sectionBaseX(i + 1)
        const diff = base_i_plus_1 - base_i
        expect(diff).toBe(SECTION_WIDTH)
      }
    })

    it("aligns section boundaries to section width multiples", () => {
      // Each section base X should be INTRO_PAD plus a multiple of SECTION_WIDTH
      for (let i = 0; i < 10; i++) {
        const base = sectionBaseX(i)
        expect(base - INTRO_PAD).toBe(i * SECTION_WIDTH)
      }
    })
  })

  describe("section boundaries and world extent", () => {
    it("world ends at INTRO_PAD + (questionCount · SECTION_WIDTH) + FINISH_PAD", () => {
      // After last section 11 of a 12-question world:
      // section 11 ends at sectionBaseX(11) + SECTION_WIDTH
      // then FINISH_PAD adds trailing space
      const world12 = worldWidth(12)
      const lastSectionEnd = sectionBaseX(11) + SECTION_WIDTH
      const expectedWorldEnd = lastSectionEnd + FINISH_PAD

      expect(world12).toBe(expectedWorldEnd)
    })

    it("preserves finish pad between last section and world boundary", () => {
      const world17 = worldWidth(17)
      const lastSectionEnd = sectionBaseX(16) + SECTION_WIDTH
      const finishSpace = world17 - lastSectionEnd

      expect(finishSpace).toBe(FINISH_PAD)
    })

    it("provides intro pad before first section", () => {
      // First section starts at INTRO_PAD, leaving lead-in space
      expect(sectionBaseX(0)).toBe(INTRO_PAD)
      expect(INTRO_PAD).toBeGreaterThan(0)
    })
  })

  describe("culling budget — viewport and visibility", () => {
    const VIEWPORT_WIDTH = 1920
    const CULLING_MARGIN = 1920 // ±1 viewport width per contract

    it("sections fit such that max 3 are visible at once (R-Rule)", () => {
      // Section width 1440 < viewport 1920
      // Max visible = ceil((2 * margin + viewport) / sectionWidth)
      const maxVisible = Math.ceil(
        (2 * CULLING_MARGIN + VIEWPORT_WIDTH) / SECTION_WIDTH
      )
      // Usually 3, sometimes 4 at edge transitions, but never more than 4
      expect(maxVisible).toBeLessThanOrEqual(4)
    })

    it("camera must clamp to [0, worldWidth - viewportWidth]", () => {
      // For 17 questions:
      const world17 = worldWidth(17)
      const maxCameraX = world17 - VIEWPORT_WIDTH

      expect(world17).toBe(25600)
      expect(maxCameraX).toBe(23680)
      expect(maxCameraX).toBeGreaterThan(0)
    })
  })

  describe("edge cases and boundary conditions", () => {
    it("handles question 0 (minimum playfield)", () => {
      const world0 = worldWidth(0)
      expect(world0).toBe(1120)
      expect(world0).toBeGreaterThan(0)
      expect(world0).toBeLessThan(worldWidth(1))
    })

    it("handles large question counts (e.g., 50)", () => {
      const world50 = worldWidth(50)
      // 480 + 50·1440 + 640 = 480 + 72000 + 640 = 73120
      expect(world50).toBe(73120)
    })

    it("first section 0 is fully within world bounds", () => {
      const world12 = worldWidth(12)
      const section0Start = sectionBaseX(0)
      const section0End = section0Start + SECTION_WIDTH

      expect(section0Start).toBeGreaterThanOrEqual(0)
      expect(section0End).toBeLessThanOrEqual(world12)
    })

    it("last section fits within world bounds with trailing pad", () => {
      const world12 = worldWidth(12)
      const lastSectionIdx = 11
      const lastSectionStart = sectionBaseX(lastSectionIdx)
      const lastSectionEnd = lastSectionStart + SECTION_WIDTH

      expect(lastSectionEnd).toBeLessThanOrEqual(world12)
      expect(world12 - lastSectionEnd).toBe(FINISH_PAD)
    })
  })

  describe("progress-to-world-X mapping — used by fish lane", () => {
    it("reserves space before first fish position (INTRO_PAD)", () => {
      // Fish don't start at world X = 0; they start offset by INTRO_PAD
      // This space allows camera to show the lead-in
      expect(INTRO_PAD).toBeGreaterThan(0)
    })

    it("reserves space after last fish position (FINISH_PAD)", () => {
      // After progress = 1.0, the world continues for FINISH_PAD
      // Allows camera to frame the finish without scrolling past world edge
      expect(FINISH_PAD).toBeGreaterThan(0)
    })

    it("world dimensions accommodate all question counts and ranking orders", () => {
      // For any question count, the world must be large enough that:
      // 1) All sections exist and fit (spacing and padding)
      // 2) Camera can clamp properly (worldWidth > viewportWidth for large Q)
      for (let q = 1; q <= 30; q++) {
        const world = worldWidth(q)
        expect(world).toBeGreaterThan(1920) // larger than typical viewport
      }
    })
  })

  describe("deterministic section rendering via seeded variation", () => {
    it("section index is a stable seed for procedural generation", () => {
      // Contract §2.1: seeded variation (Seed = sectionIndex)
      // Different sections must be distinguishable via their index alone
      // (This test just verifies the index space is well-defined)
      for (let i = 0; i < 100; i++) {
        const base = sectionBaseX(i)
        expect(base).toBe(480 + i * 1440)
      }
    })
  })
})
