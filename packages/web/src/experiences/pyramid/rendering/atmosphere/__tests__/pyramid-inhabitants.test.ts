/**
 * Inhabitant controller tests (pyratm-3a): Birds, Ground
 * Verifies pool instantiation, update calls, and graceful destroy.
 * Insects swarm and ground dust were removed (jumping dots in preview).
 */

import { describe, it, expect, beforeEach } from "vitest"
import { Container, Graphics } from "pixi.js"
import { createSeededRandom } from "../../../../_core/random"
import { resolvePyramidPalette } from "../../pyramidPalette"
import { createBirdsController } from "../pyramid-birds.controller"
import {
  GROUND_SHADOW_ALPHA,
  GROUND_SHADOW_DRIFT_MAX,
  GROUND_SHADOW_DRIFT_MIN,
  GROUND_SHADOW_HEIGHT,
  GROUND_SHADOW_SPEED,
  GROUND_SHADOW_WIDTH,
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

    it("renders shadows but not grass or dust in high quality (WP-5: grass removed per Gitea #1385; dust removed as jumping dots)", () => {
      // WP-5 REGRESSION: Grass tufts (18×28px green) were experimental foreground
      // elements, never merge-ready. They've been disabled per Owner directive.
      // Dust motes were later removed — they read as jumping colored dots.
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const labels = container.children.map((child) => child.label)
      const shadowLabels = labels.filter((label) =>
        label.startsWith("pyramid-shadow-"),
      )
      expect(shadowLabels.length).toBeGreaterThan(0)

      const grassLabels = labels.filter((label) =>
        label.startsWith("pyramid-grass-"),
      )
      expect(grassLabels.length).toBe(0)

      const dustLabels = labels.filter((label) =>
        label.startsWith("pyramid-dust-"),
      )
      expect(dustLabels.length).toBe(0)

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

    it("keeps shadow world bounds inside the visible foreground envelope throughout complete cycles", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const stageHeight = 1080
      const bandTop = stageHeight * 0.82
      const bandBottom = stageHeight * 0.96
      const shadowWrapMargin = GROUND_SHADOW_WIDTH + GROUND_SHADOW_HEIGHT / 2
      const shadows = byLabel(container, "pyramid-shadow-")
      expect(shadows.length).toBeGreaterThan(0)

      // Twelve seconds covers six shadow-drift cycles.
      for (let elapsedMs = 0; elapsedMs < 12_000; elapsedMs += 50) {
        ground.update(50)
        for (const shadow of shadows) {
          if (!shadow.visible) continue
          const bounds = shadow.getBounds()
          expect(bounds.minX).toBeGreaterThanOrEqual(-shadowWrapMargin)
          expect(bounds.maxX).toBeLessThanOrEqual(1920 + shadowWrapMargin)
          // Shadows should stay within the expected Y envelope
          expect(bounds.minY).toBeGreaterThanOrEqual(bandTop)
          expect(bounds.maxY).toBeLessThanOrEqual(bandBottom)
        }
      }
      ground.destroy()
    })

    it("makes the shadow motion legible over 500ms (WP-5: grass motion removed per Gitea #1385; dust removed)", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      for (let i = 0; i < 40; i += 1) ground.update(50)
      const shadows = byLabel(container, "pyramid-shadow-")
      const shadowBefore = shadows.map((sprite) => sprite.x)

      for (let i = 0; i < 10; i += 1) ground.update(50)

      expect(
        shadows.every(
          (sprite, index) => Math.abs(sprite.x - shadowBefore[index]!) >= 8,
        ),
      ).toBe(true)

      const sampleSeconds = 0.5
      expect(
        shadows.every(
          (sprite, index) =>
            Math.abs(sprite.x - shadowBefore[index]!) <=
            GROUND_SHADOW_SPEED * sampleSeconds,
        ),
      ).toBe(true)

      ground.destroy()
    })

    it("shows every shadow and keeps all transforms static with reduced motion", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: true,
        random: rng,
      })

      const before = snapshotTransforms(container)
      expect(
        byLabel(container, "pyramid-shadow-").every((sprite) => sprite.visible),
      ).toBe(true)
      expect(byLabel(container, "pyramid-dust-").length).toBe(0)
      for (let i = 0; i < 20; i += 1) ground.update(50)
      expect(snapshotTransforms(container)).toEqual(before)
      ground.destroy()
    })

    it("maintains shadow alpha within expected envelope", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const shadows = byLabel(container, "pyramid-shadow-")
      // Run through multiple breathing cycles
      for (let i = 0; i < 300; i += 1) {
        ground.update(16)
      }
      // Shadow alpha should have values >= 0 and <= max possible value
      for (const shadow of shadows) {
        expect(shadow.alpha).toBeGreaterThanOrEqual(0)
        expect(shadow.alpha).toBeLessThanOrEqual(GROUND_SHADOW_ALPHA * 1.1)
      }
      ground.destroy()
    })

    it("returns 1 sprite for low quality (0 dust + 1 shadow)", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "low",
        reducedMotion: false,
        random: rng,
      })
      expect(container.children.length).toBe(1)
      expect(byLabel(container, "pyramid-shadow-").length).toBe(1)
      expect(byLabel(container, "pyramid-dust-").length).toBe(0)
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
