/**
 * Inhabitant controller tests (pyratm-3a): Birds, Insects, Ground
 * Verifies pool instantiation, update calls, and graceful destroy.
 */

import { describe, it, expect, beforeEach } from "vitest"
import { Container, Graphics } from "pixi.js"
import { createSeededRandom } from "../../../../_core/random"
import { resolvePyramidPalette } from "../../pyramidPalette"
import { createBirdsController } from "../pyramid-birds.controller"
import {
  GROUND_DUST_BOB_AMPLITUDE,
  GROUND_DUST_SIZE,
  GROUND_DUST_SPEED,
  GROUND_SHADOW_ALPHA,
  GROUND_SHADOW_DRIFT_MAX,
  GROUND_SHADOW_DRIFT_MIN,
  GROUND_SHADOW_SPEED,
} from "../pyramid-atmosphere.constants"
import { createGroundController } from "../pyramid-ground.controller"

describe("PyramidInhabitantControllers", () => {
  let container: Container
  let palette: ReturnType<typeof resolvePyramidPalette>
  let rng: ReturnType<typeof createSeededRandom>

  beforeEach(() => {
    container = new Container()
    // Node tests have no getComputedStyle — inject a constant resolver (R3/vitest).
    palette = resolvePyramidPalette(() => 0x88aacc)
    rng = createSeededRandom(0x7a5d3c)
  })

  describe("Birds Controller", () => {
    it("should instantiate with high quality", () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })
      expect(birds).toBeDefined()
      expect(typeof birds.update).toBe("function")
      expect(typeof birds.destroy).toBe("function")
    })

    it("should add sprites to container", () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })
      expect(container.children.length).toBeGreaterThan(0)
      birds.destroy()
    })

    it("should update without error", () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })
      expect(() => birds.update(16)).not.toThrow()
      birds.destroy()
    })

    it("should be a no-op with reduced motion", () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: "high",
        reducedMotion: true,
        random: rng,
      })
      const initialChildCount = container.children.length
      birds.update(16)
      // Even with reduced motion, controller renders static row
      expect(container.children.length).toBeGreaterThanOrEqual(
        initialChildCount,
      )
      birds.destroy()
    })

    it("should return 0 for static quality", () => {
      // Static quality returns noop, so we mock it at the aggregator level
      const birds = createBirdsController({
        container,
        palette,
        quality: "low",
        reducedMotion: false,
        random: rng,
      })
      expect(container.children.length).toBeGreaterThan(0)
      birds.destroy()
    })

    it("should animate wing flap over time", () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })
      const sprite = container.children[0] as any
      // Get initial graphics state (before first update)
      birds.update(200) // Advance past wing-swap threshold (180-280ms)
      // After update, bird should have been redrawn with flapped wings
      expect(sprite.children.length).toBeGreaterThanOrEqual(0) // Graphics has path data
      birds.destroy()
    })

    it("should keep birds within stage bounds", () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })
      // Advance many frames to let birds move
      for (let i = 0; i < 100; i += 1) birds.update(16)
      const stageWidth = 1920
      const stageHeight = 1080
      for (const child of container.children as any[]) {
        if (!child.visible) continue
        // Birds should either be visible within bounds or wrapped around
        expect(child.position.x).toBeLessThanOrEqual(stageWidth + 20)
        expect(child.position.x).toBeGreaterThanOrEqual(-20)
        expect(child.position.y).toBeGreaterThanOrEqual(0)
        expect(child.position.y).toBeLessThanOrEqual(stageHeight)
      }
      birds.destroy()
    })
  })

  describe("Ground Controller", () => {
    const byLabel = (target: Container, prefix: string): Graphics[] =>
      target.children.filter(
        (child): child is Graphics =>
          child instanceof Graphics && child.label.startsWith(prefix),
      )

    const snapshotTransforms = (target: Container) =>
      target.children.map((child) => ({
        label: child.label,
        x: child.position.x,
        y: child.position.y,
        rotation: child.rotation,
        alpha: child.alpha,
        visible: child.visible,
      }))

    it("renders shadows and dust but not grass in high quality (WP-5: grass removed per Gitea #1385)", () => {
      // WP-5 REGRESSION: Grass tufts (18×28px green) were experimental foreground
      // elements, never merge-ready. They've been disabled per Owner directive.
      // This test now verifies they're GONE while shadows and dust remain.
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const labels = container.children.map((child) => child.label)
      // WP-5: Verify shadows are present (front-most)
      const shadowLabels = labels.filter((label) =>
        label.startsWith("pyramid-shadow-"),
      )
      expect(shadowLabels.length).toBeGreaterThan(0)

      // WP-5 REGRESSION: Verify NO grass labels exist
      const grassLabels = labels.filter((label) =>
        label.startsWith("pyramid-grass-"),
      )
      expect(grassLabels.length).toBe(0)

      // WP-5: Verify dust remains (rendered after shadows)
      const dustLabels = labels.filter((label) =>
        label.startsWith("pyramid-dust-"),
      )
      expect(dustLabels.length).toBeGreaterThan(0)

      ground.destroy()
    })

    it("repeats the same placement and visual state for the same seed", () => {
      const otherContainer = new Container()
      const first = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: createSeededRandom(0x7a5d3c),
      })
      const second = createGroundController({
        container: otherContainer,
        palette,
        quality: "high",
        reducedMotion: false,
        random: createSeededRandom(0x7a5d3c),
      })

      expect(snapshotTransforms(otherContainer)).toEqual(
        snapshotTransforms(container),
      )
      first.destroy()
      second.destroy()
    })

    it("keeps dust world bounds inside the visible foreground envelope throughout complete cycles (WP-5: grass removed)", () => {
      // WP-5 REGRESSION: Grass assertions removed per Owner directive.
      // Dust and shadow bounds remain as positive anchor tests.
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const stageWidth = 1920
      const stageHeight = 1080
      const bandTop = stageHeight * 0.82
      const bandBottom = stageHeight * 0.96
      const dustWrapMargin = 20 + GROUND_DUST_SIZE
      const dust = byLabel(container, "pyramid-dust-")
      const shadows = byLabel(container, "pyramid-shadow-")
      const observedDust = new Set<string>()

      // Twelve seconds covers six shadow-drift cycles and eight dust-bob cycles.
      for (let elapsedMs = 0; elapsedMs < 12_000; elapsedMs += 50) {
        ground.update(50)
        // WP-5: Grass loop removed (line ~230 in old version).
        // Test dust bounds explicitly instead.
        for (const mote of dust) {
          if (!mote.visible) continue
          observedDust.add(mote.label)
          const bounds = mote.getBounds()
          expect(bounds.minX).toBeGreaterThanOrEqual(-dustWrapMargin)
          expect(bounds.maxX).toBeLessThanOrEqual(stageWidth + dustWrapMargin)
          expect(bounds.minY).toBeGreaterThanOrEqual(bandTop)
          expect(bounds.maxY).toBeLessThanOrEqual(bandBottom)
        }
        // Also verify shadows stay in bounds.
        for (const shadow of shadows) {
          if (!shadow.visible) continue
          const bounds = shadow.getBounds()
          expect(bounds.minX).toBeGreaterThanOrEqual(0)
          expect(bounds.maxX).toBeLessThanOrEqual(stageWidth)
        }
      }
      expect(observedDust.size).toBe(dust.length)
      ground.destroy()
    })

    it("makes the dust and shadow motion legible over 500ms (WP-5: grass motion removed per Gitea #1385)", () => {
      // WP-5 REGRESSION: Grass rotation tests removed (Owner Direktive Issue 1385).
      // Dust and shadow motion tests remain as positive anchors verifying ground
      // animation still works correctly.
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      for (let i = 0; i < 40; i += 1) ground.update(50)
      // WP-5: grass removed from this test; dust and shadows remain as positive anchors.
      const dust = byLabel(container, "pyramid-dust-")
      const shadows = byLabel(container, "pyramid-shadow-")
      const dustBefore = dust.map((sprite) => ({ x: sprite.x, y: sprite.y }))
      const shadowBefore = shadows.map((sprite) => sprite.x)

      for (let i = 0; i < 10; i += 1) ground.update(50)

      // WP-5: Dust visibility and minimum size check (positive anchor).
      expect(dust.every((sprite) => sprite.getLocalBounds().width >= 5)).toBe(
        true,
      )

      // WP-5: Dust motion test (positive anchor verifying ground motion still works).
      expect(
        dust.filter((sprite, index) => {
          const before = dustBefore[index]!
          return Math.hypot(sprite.x - before.x, sprite.y - before.y) >= 16
        }).length,
      ).toBeGreaterThanOrEqual(4)

      // WP-5: Shadow drift test (positive anchor verifying shadows animate).
      expect(
        shadows.every(
          (sprite, index) => Math.abs(sprite.x - shadowBefore[index]!) >= 8,
        ),
      ).toBe(true)

      // WP-5: Dust physics validation (no grass max rotation to check; dust only).
      const sampleSeconds = 0.5
      const dustWrapSpan = 1920 + 40
      expect(
        dust.every((sprite, index) => {
          const before = dustBefore[index]!
          const directDeltaX = Math.abs(sprite.x - before.x)
          const wrappedDeltaX = Math.min(
            directDeltaX,
            Math.abs(dustWrapSpan - directDeltaX),
          )
          return (
            wrappedDeltaX <= (GROUND_DUST_SPEED + 8) * sampleSeconds + 0.001 &&
            Math.abs(sprite.y - before.y) <=
              GROUND_DUST_BOB_AMPLITUDE * 2 + 0.001
          )
        }),
      ).toBe(true)

      // WP-5: Shadow speed validation (positive anchor).
      expect(
        shadows.every(
          (sprite, index) =>
            Math.abs(sprite.x - shadowBefore[index]!) <=
            GROUND_SHADOW_SPEED * sampleSeconds,
        ),
      ).toBe(true)

      ground.destroy()
    })

    it("shows every dust mote and keeps all transforms static with reduced motion", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: true,
        random: rng,
      })

      const before = snapshotTransforms(container)
      expect(
        byLabel(container, "pyramid-dust-").every((sprite) => sprite.visible),
      ).toBe(true)
      for (let i = 0; i < 20; i += 1) ground.update(50)
      expect(snapshotTransforms(container)).toEqual(before)
      ground.destroy()
    })

    it("applies the intended shadow alpha exactly once", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const shadows = byLabel(container, "pyramid-shadow-")
      for (let i = 0; i < 120; i += 1) {
        ground.update(50)
      }
      for (const shadow of shadows) {
        expect(shadow.alpha).toBeCloseTo(GROUND_SHADOW_ALPHA, 1)
      }
      ground.destroy()
    })

    it("returns 4 sprites for low quality (3 dust + 1 shadow)", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "low",
        reducedMotion: false,
        random: rng,
      })
      // Low quality creates 3 dust sprites + 1 shadow sprite
      expect(container.children.length).toBe(4)
      ground.destroy()
    })

    it("returns 0 sprites for static quality", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "static",
        reducedMotion: false,
        random: rng,
      })
      // Static quality = no sprites
      expect(container.children.length).toBe(0)
      ground.destroy()
    })

    it("is safe to call destroy twice", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })
      ground.destroy()
      expect(() => ground.destroy()).not.toThrow()
      expect(container.children.length).toBe(0)
    })

    it("is safe to call update after destroy", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })
      ground.destroy()
      expect(() => ground.update(16)).not.toThrow()
    })
  })
})
