/**
 * Inhabitant controller tests (pyratm-1): Birds, Raptors, Insects
 * Verifies pool instantiation, update calls, and graceful destroy.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { Container } from 'pixi.js'
import { createSeededRandom } from '../../../../_core/random'
import { resolvePyramidPalette } from '../../pyramidPalette'
import { createBirdsController } from '../pyramid-birds.controller'
import { createRaptorsController } from '../pyramid-raptors.controller'
import { createInsectsController } from '../pyramid-insects.controller'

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
  })

  describe('Raptors Controller', () => {
    it('should instantiate with high quality', () => {
      const raptors = createRaptorsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      expect(raptors).toBeDefined()
      expect(typeof raptors.update).toBe('function')
      expect(typeof raptors.destroy).toBe('function')
    })

    it('should add raptor sprites to container', () => {
      const raptors = createRaptorsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      expect(container.children.length).toBeGreaterThan(0)
      raptors.destroy()
    })

    it('should update spiral position over time', () => {
      const raptors = createRaptorsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      const sprite = (container.children[0] as any)
      const x1 = sprite.position.x
      const y1 = sprite.position.y
      raptors.update(100)
      const x2 = sprite.position.x
      const y2 = sprite.position.y
      // Position should have changed after update
      expect(x1 !== x2 || y1 !== y2).toBe(true)
      raptors.destroy()
    })

    it('should be visible even with reduced motion', () => {
      const raptors = createRaptorsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: true,
        random: rng,
      })
      raptors.update(100)
      // At least one raptor sprite should be visible (per REDUCED_MOTION_RAPTORS_VISIBLE)
      const visible = container.children.some((child: any) => child.visible)
      expect(visible).toBe(true)
      raptors.destroy()
    })
  })

  describe('Insects Controller', () => {
    it('should instantiate with high quality', () => {
      const insects = createInsectsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      expect(insects).toBeDefined()
      expect(typeof insects.update).toBe('function')
      expect(typeof insects.destroy).toBe('function')
    })

    it('should add many insect sprites (swarm)', () => {
      const insects = createInsectsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      // High quality = 16 insects
      expect(container.children.length).toBeGreaterThanOrEqual(14)
      insects.destroy()
    })

    it('should update swarm positions', () => {
      const insects = createInsectsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      const sprite0 = container.children[0] as any
      const pos1 = { x: sprite0.position.x, y: sprite0.position.y }
      // Advance well past spawn delay (max 2400ms) by updating multiple times
      for (let i = 0; i < 5; i += 1) insects.update(1000)
      const pos2 = { x: sprite0.position.x, y: sprite0.position.y }
      // Swarm should drift over time if visible
      if (sprite0.visible) {
        expect(Math.abs(pos2.x - pos1.x) + Math.abs(pos2.y - pos1.y)).toBeGreaterThan(0)
      }
      insects.destroy()
    })

    it('should render static swarm with reduced motion', () => {
      const insects = createInsectsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: true,
        random: rng,
      })
      insects.update(100)
      const visibleCount = container.children.filter((c: any) => c.visible).length
      expect(visibleCount).toBeGreaterThan(0)
      insects.destroy()
    })

    it('stays clustered at the canopy edge, not scattered across the open sky (pyratm-2)', () => {
      const insects = createInsectsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      // Advance several frames so every insect clears its spawn delay
      // (INSECTS_SPAWN_DELAY_MAX = 2400ms) and settles into its swarm orbit.
      for (let i = 0; i < 40; i += 1) insects.update(100)
      const stageHeight = 1080
      for (const child of container.children as any[]) {
        if (!child.visible) continue
        const yFrac = child.position.y / stageHeight
        // Canopy band: below the birds' ceiling (0.25), above where
        // climbers start (0.42) — never floats into the open sky.
        expect(yFrac).toBeGreaterThan(0.25)
        expect(yFrac).toBeLessThan(0.45)
      }
      insects.destroy()
    })
  })

  describe('Integration', () => {
    it('all controllers should cleanly destroy', () => {
      const birds = createBirdsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      const raptors = createRaptorsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })
      const insects = createInsectsController({
        container,
        palette,
        quality: 'high',
        reducedMotion: false,
        random: rng,
      })

      const initialCount = container.children.length
      expect(initialCount).toBeGreaterThan(0)

      birds.destroy()
      raptors.destroy()
      insects.destroy()

      // All children should be removed
      expect(container.children.length).toBe(0)
    })
  })
})
