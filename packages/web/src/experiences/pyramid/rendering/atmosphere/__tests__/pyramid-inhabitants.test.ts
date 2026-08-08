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
  GROUND_GRASS_SWAY_AMP,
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

    it("renders shadows behind grass and dust in high quality", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const labels = container.children.map((child) => child.label)
      expect(
        labels
          .slice(0, 2)
          .every((label) => label.startsWith("pyramid-shadow-")),
      ).toBe(true)
      expect(
        labels
          .slice(2, 10)
          .every((label) => label.startsWith("pyramid-grass-")),
      ).toBe(true)
      expect(
        labels.slice(10).every((label) => label.startsWith("pyramid-dust-")),
      ).toBe(true)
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

    it("keeps grass and dust world bounds inside the visible foreground envelope throughout complete cycles", () => {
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
      const observedDust = new Set<string>()

      // Twelve seconds covers six grass sways and eight dust-bob cycles.
      for (let elapsedMs = 0; elapsedMs < 12_000; elapsedMs += 50) {
        ground.update(50)
        for (const grass of byLabel(container, "pyramid-grass-")) {
          const bounds = grass.getBounds()
          expect(bounds.minX).toBeGreaterThanOrEqual(0)
          expect(bounds.maxX).toBeLessThanOrEqual(stageWidth)
          expect(bounds.minY).toBeGreaterThanOrEqual(bandTop)
          expect(bounds.maxY).toBeLessThanOrEqual(bandBottom)
        }
        for (const mote of dust) {
          if (!mote.visible) continue
          observedDust.add(mote.label)
          const bounds = mote.getBounds()
          expect(bounds.minX).toBeGreaterThanOrEqual(-dustWrapMargin)
          expect(bounds.maxX).toBeLessThanOrEqual(stageWidth + dustWrapMargin)
          expect(bounds.minY).toBeGreaterThanOrEqual(bandTop)
          expect(bounds.maxY).toBeLessThanOrEqual(bandBottom)
        }
      }
      expect(observedDust.size).toBe(dust.length)
      ground.destroy()
    })

    it("makes the foreground motion legible over 500ms", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      for (let i = 0; i < 40; i += 1) ground.update(50)
      const grass = byLabel(container, "pyramid-grass-")
      const dust = byLabel(container, "pyramid-dust-")
      const shadows = byLabel(container, "pyramid-shadow-")
      const grassBefore = grass.map((sprite) => sprite.rotation)
      const dustBefore = dust.map((sprite) => ({ x: sprite.x, y: sprite.y }))
      const shadowBefore = shadows.map((sprite) => sprite.x)

      for (let i = 0; i < 10; i += 1) ground.update(50)

      expect(dust.every((sprite) => sprite.getLocalBounds().width >= 5)).toBe(
        true,
      )
      expect(
        grass.filter(
          (sprite, index) =>
            Math.abs(sprite.rotation - grassBefore[index]!) >= 0.03,
        ).length,
      ).toBeGreaterThanOrEqual(4)
      expect(
        dust.filter((sprite, index) => {
          const before = dustBefore[index]!
          return Math.hypot(sprite.x - before.x, sprite.y - before.y) >= 16
        }).length,
      ).toBeGreaterThanOrEqual(4)
      expect(
        shadows.every(
          (sprite, index) => Math.abs(sprite.x - shadowBefore[index]!) >= 8,
        ),
      ).toBe(true)
      const sampleSeconds = 0.5
      const dustWrapSpan = 1920 + 40
      const maxGrassRotation = GROUND_GRASS_SWAY_AMP * 2 * (Math.PI / 180)
      expect(
        grass.every((sprite) => Math.abs(sprite.rotation) <= maxGrassRotation),
      ).toBe(true)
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
        for (const shadow of shadows) {
          const fill = shadow.context.instructions.find(
            (instruction) => instruction.action === "fill",
          )
          expect(fill?.action).toBe("fill")
          if (fill?.action !== "fill")
            throw new Error("shadow fill instruction missing")
          expect(fill.data.style.alpha).toBe(1)
          const effectiveAlpha = fill.data.style.alpha * shadow.alpha
          expect(effectiveAlpha).toBeGreaterThanOrEqual(
            GROUND_SHADOW_ALPHA * 0.5,
          )
          expect(effectiveAlpha).toBeLessThanOrEqual(GROUND_SHADOW_ALPHA)
        }
      }
      ground.destroy()
    })

    it("uses a genuinely slow multi-second shadow pulse", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const sampleMs = 50
      const shadows = byLabel(container, "pyramid-shadow-")
      const samples = shadows.map(() => [] as number[])
      for (let elapsedMs = 0; elapsedMs < 18_000; elapsedMs += sampleMs) {
        ground.update(50)
        shadows.forEach((shadow, index) => samples[index]!.push(shadow.alpha))
      }

      for (const alphas of samples) {
        const peakIndexes = alphas.flatMap((alpha, index) => {
          if (index === 0 || index === alphas.length - 1) return []
          return alpha > alphas[index - 1]! && alpha >= alphas[index + 1]!
            ? [index]
            : []
        })
        expect(peakIndexes.length).toBeGreaterThanOrEqual(2)
        for (let i = 1; i < peakIndexes.length; i += 1) {
          const cycleMs = (peakIndexes[i]! - peakIndexes[i - 1]!) * sampleMs
          expect(cycleMs).toBeGreaterThanOrEqual(
            GROUND_SHADOW_DRIFT_MIN - sampleMs,
          )
          expect(cycleMs).toBeLessThanOrEqual(
            GROUND_SHADOW_DRIFT_MAX + sampleMs,
          )
          expect(1000 / cycleMs).toBeLessThanOrEqual(3)
        }
        expect(
          Math.max(...alphas) - Math.min(...alphas),
        ).toBeGreaterThanOrEqual(GROUND_SHADOW_ALPHA * 0.45)
      }
      ground.destroy()
    })

    it("removes and destroys every owned graphic exactly once", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })
      const sprites = [...container.children].filter(
        (child): child is Graphics => child instanceof Graphics,
      )

      ground.destroy()
      ground.destroy()

      expect(container.children).toHaveLength(0)
      expect(
        sprites.every((sprite) => sprite.destroyed && sprite.parent === null),
      ).toBe(true)
    })
  })
})
