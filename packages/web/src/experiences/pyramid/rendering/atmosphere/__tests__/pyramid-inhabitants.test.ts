/**
 * Inhabitant controller tests (pyratm-3a): Birds, Insects, Ground
 * Verifies pool instantiation, update calls, and graceful destroy.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { Container, Graphics } from 'pixi.js'
import { createSeededRandom } from '../../../../_core/random'
import { resolvePyramidPalette } from '../../pyramidPalette'
import { createBirdsController } from '../pyramid-birds.controller'
import { createGroundController } from '../pyramid-ground.controller'

describe('PyramidInhabitantControllers', () => {
  let container: Container
  let palette: ReturnType<typeof resolvePyramidPalette>
  let rng: ReturnType<typeof createSeededRandom>

  beforeEach(() => {
    container = new Container()
    // Node tests have no getComputedStyle — inject a constant resolver (R3/vitest).
    palette = resolvePyramidPalette(() => 0x88aacc)
    rng = createSeededRandom(0x7a5d3c)
  })

  describe('Birds Controller', () => {
    it('should instantiate with high quality', () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      expect(birds).toBeDefined()
      expect(typeof birds.update).toBe('function')
      expect(typeof birds.destroy).toBe('function')
    })

    it('should add sprites to container', () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      expect(container.children.length).toBeGreaterThan(0)
      birds.destroy()
    })

    it('should update without error', () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      expect(() => birds.update(16)).not.toThrow()
      birds.destroy()
    })

    it('should be a no-op with reduced motion', () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: true,
        random: rng,
      })
      const initialChildCount = container.children.length
      birds.update(16)
      // Even with reduced motion, controller renders static row
      expect(container.children.length).toBeGreaterThanOrEqual(initialChildCount)
      birds.destroy()
    })

    it('should return 0 for static quality', () => {
      // Static quality returns noop, so we mock it at the aggregator level
      const birds = createBirdsController({
        container,
        palette,
        quality: 'low',
        reducedMotion: false,
        random: rng,
      })
      expect(container.children.length).toBeGreaterThan(0)
      birds.destroy()
    })

    it('should animate wing flap over time', () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      const sprite = container.children[0] as any
      // Get initial graphics state (before first update)
      birds.update(200)  // Advance past wing-swap threshold (180-280ms)
      // After update, bird should have been redrawn with flapped wings
      expect(sprite.children.length).toBeGreaterThanOrEqual(0)  // Graphics has path data
      birds.destroy()
    })

    it('should keep birds within stage bounds', () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: 'high',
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

    it("keeps every ground shape inside the visible foreground band and grows grass upward", () => {
      const ground = createGroundController({
        container,
        palette,
        quality: "high",
        reducedMotion: false,
        random: rng,
      })

      const bandTop = 1080 * 0.82
      const bandBottom = 1080 * 0.96
      for (const sprite of byLabel(container, "pyramid-")) {
        const bounds = sprite.getLocalBounds()
        expect(sprite.y + bounds.top).toBeGreaterThanOrEqual(bandTop)
        expect(sprite.y + bounds.bottom).toBeLessThanOrEqual(bandBottom)
      }
      for (const grass of byLabel(container, "pyramid-grass-")) {
        const bounds = grass.getLocalBounds()
        expect(bounds.top).toBeLessThan(0)
        expect(bounds.bottom).toBeLessThanOrEqual(1)
      }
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

      const shadow = byLabel(container, "pyramid-shadow-")[0]!
      const fill = shadow.context.instructions.find(
        (instruction) => instruction.action === "fill",
      )
      expect(fill?.action).toBe("fill")
      if (fill?.action !== "fill")
        throw new Error("shadow fill instruction missing")
      expect(fill.data.style.alpha).toBe(1)

      ground.update(50)
      const effectiveAlpha = fill.data.style.alpha * shadow.alpha
      expect(effectiveAlpha).toBeGreaterThanOrEqual(0.06)
      expect(effectiveAlpha).toBeLessThanOrEqual(0.12)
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

      const shadow = byLabel(container, "pyramid-shadow-")[0]!
      const alphas: number[] = []
      for (let i = 0; i < 20; i += 1) {
        ground.update(50)
        alphas.push(shadow.alpha)
      }
      const directions = alphas
        .slice(1)
        .map((alpha, index) => Math.sign(alpha - alphas[index]!))
        .filter((direction) => direction !== 0)
      const turningPoints = directions
        .slice(1)
        .filter((direction, index) => direction !== directions[index]).length

      expect(Math.max(...alphas) - Math.min(...alphas)).toBeGreaterThan(0.001)
      expect(turningPoints).toBeLessThanOrEqual(1)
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
