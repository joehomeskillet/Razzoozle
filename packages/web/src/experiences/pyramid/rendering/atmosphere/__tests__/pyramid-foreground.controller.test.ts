/**
 * Pyramid foreground controller tests (pyr-fg-v2).
 *
 * WP-5 REGRESSION: The foreground controller (pyr-fg-v2) was experimental,
 * never merge-ready (line 19-21 of source). Tests converted to verify it
 * remains disabled in the production aggregator per Gitea #1385.
 *
 * Foreground was the dschungel framing layer: dark vine/leaf clusters at the
 * scene edges, wind-swayed. The layer was opt-in for this
 * branch (`feat/pyr-foreground-v2`) — the older binding spec leaves the
 * foreground empty, so these tests are the contract that justifies the
 * branch experiment.
 *
 * Each test calls out a single invariant from the spec:
 *  - Pool <= 8 Graphics, allocated once at construction.
 *  - `update` transforms position/alpha only — no clear/redraw/allocation.
 *  - Side clusters stay outside x bounds (considering width+sway).
 *  - Bottom cluster top >= 1026.
 *  - non-reduced: initial hidden until deterministic spawn delay.
 *  - reducedMotion: visible and static.
 *  - delta clamp 50ms everywhere.
 *  - Deterministic same-seed transforms.
 *  - high=8 / low=4 / static=0 quality counts.
 *  - Aggregate create/update/destroy/getForegroundCount; Noop=0; double destroy
 *    safe.
 */

import { Container, Graphics } from "pixi.js"
import { describe, it, expect } from "vitest"

import { createPyramidAtmosphere } from "../PyramidAtmosphereController"
import type { BoundPyramidAtmosphere } from "../PyramidAtmosphereController"
import { createForegroundController } from "../pyramid-foreground.controller"
import type { PyramidPalette } from "../../pyramidPalette"
import { createSeededRandom } from "../../../../_core/random"
import { FOREGROUND_COUNTS } from "../pyramid-atmosphere.constants"

const SAFE_X_MIN = 480
const SAFE_X_MAX = 1440
const SAFE_Y_MIN = 453.6
const SAFE_Y_MAX = 1026
const SWAY_AMP = 8
const SPAWN_DELAY_MAX = 1200
const PIXI_STROKE_TOLERANCE = 1
const STAGE_HEIGHT = 1080
const FAR_RIDGE_Y = STAGE_HEIGHT * 0.58
const SIDE_Y_MAX = FAR_RIDGE_Y + 60

const PYRAMID_TEST_PALETTE: PyramidPalette = {
  sky: 0x1b2a4a,
  skyHorizon: 0x3d5a80,
  sun: 0xffd166,
  stone: 0xc9a227,
  stoneShade: 0x8d6e2f,
  stoneDeep: 0x5c4420,
  jungleFar: 0x1e4620,
  jungleMid: 0x2e7d32,
  jungleNear: 0x1b5e20,
  gold: 0xe9b949,
  jade: 0x00a86b,
  torch: 0xff7b3d,
  glyph: 0x7fd1ae,
  ink: 0x14110c,
}

interface MountedController {
  fg: ReturnType<typeof createForegroundController>
  container: Container
  palette: PyramidPalette
}

const mountController = (
  quality: "high" | "low" | "static" = "high",
  reducedMotion = false,
  seed = 0x7a5d3c,
): MountedController => {
  const container = new Container()
  const fg = createForegroundController({
    container,
    palette: PYRAMID_TEST_PALETTE,
    quality,
    reducedMotion,
    random: createSeededRandom(seed),
  })
  return { fg, container, palette: PYRAMID_TEST_PALETTE }
}

const byLabelPrefix = (c: Container, prefix: string): Graphics[] =>
  c.children.filter(
    (child): child is Graphics =>
      child instanceof Graphics && child.label.startsWith(prefix),
  )

const snapshotTransforms = (container: Container) =>
  container.children.map((child) => ({
    label: child.label,
    x: child.position.x,
    y: child.position.y,
    scaleX: child.scale.x,
    scaleY: child.scale.y,
    alpha: child.alpha,
    rotation: child.rotation,
    visible: child.visible,
  }))

const SPRITE_HALF_W_X = (g: Graphics): number => {
  const b = g.getLocalBounds()
  return Math.max(b.width / 2, 1)
}

const SPRITE_HALF_W_Y = (g: Graphics): number => {
  const b = g.getLocalBounds()
  return Math.max(b.height / 2, 1)
}

const numInstructions = (g: Graphics): number => g.context.instructions.length

const overlapsSafeRect = (g: Graphics): boolean => {
  const halfW = SPRITE_HALF_W_X(g)
  const halfH = SPRITE_HALF_W_Y(g)
  const xMin = g.x - halfW - SWAY_AMP
  const xMax = g.x + halfW + SWAY_AMP
  const yMin = g.y - halfH
  const yMax = g.y + halfH
  // AABB disjoint from [480, 1440] x [453.6, 1026]?
  const disjoint =
    xMax < SAFE_X_MIN ||
    xMin > SAFE_X_MAX ||
    yMax < SAFE_Y_MIN ||
    yMin > SAFE_Y_MAX
  return !disjoint
}

describe("pyramid foreground controller (pyr-fg-v2)", () => {
  describe("pool sizing", () => {
    it("uses a fixed pool of 8 Graphics at high quality", () => {
      const { fg, container } = mountController("high")
      const sprites = byLabelPrefix(container, "pyramid-foreground-")
      expect(sprites.length).toBe(8)
      fg.destroy()
    })

    it("uses a fixed pool of 4 Graphics at low quality", () => {
      const { fg, container } = mountController("low")
      const sprites = byLabelPrefix(container, "pyramid-foreground-")
      expect(sprites.length).toBe(4)
      fg.destroy()
    })

    it("exposes 0 sprites at static quality", () => {
      const { fg, container } = mountController("static")
      const sprites = byLabelPrefix(container, "pyramid-foreground-")
      expect(sprites.length).toBe(0)
      fg.destroy()
    })

    it("matches the FOREGROUND_COUNTS type-constrained table", () => {
      expect(FOREGROUND_COUNTS.high).toBe(8)
      expect(FOREGROUND_COUNTS.low).toBe(4)
      expect(FOREGROUND_COUNTS.static).toBe(0)
    })

    it("allocates the pool exactly once at construction", () => {
      const { fg, container } = mountController("high")
      const initialCount = container.children.length
      for (let i = 0; i < 30; i += 1) fg.update(16)
      expect(container.children.length).toBe(initialCount)
      fg.destroy()
    })
  })

  describe("safe rectangle (climber[s])", () => {
    it("keeps every visible sprite disjoint from the safe rectangle (init)", () => {
      const { fg, container } = mountController("high")
      // Drive past the spawn delay so all sprites are visible.
      for (let i = 0; i < SPAWN_DELAY_MAX / 16; i += 1) fg.update(16)
      const sprites = byLabelPrefix(container, "pyramid-foreground-")
      expect(sprites.length).toBeGreaterThan(0)
      for (const s of sprites) {
        expect(overlapsSafeRect(s)).toBe(false)
      }
      fg.destroy()
    })

    it("keeps every visible sprite disjoint from the safe rectangle across 6s", () => {
      const { fg, container } = mountController("high")
      // 6 seconds × 60 fps = 360 frames at 16ms.
      for (let frame = 0; frame < 360; frame += 1) {
        fg.update(16)
        for (const s of byLabelPrefix(container, "pyramid-foreground-")) {
          if (!s.visible) continue
          expect(overlapsSafeRect(s)).toBe(false)
        }
      }
      fg.destroy()
    })

    it("places side clusters outside the x safe bounds", () => {
      const { fg, container } = mountController("high")
      for (let i = 0; i < SPAWN_DELAY_MAX / 16; i += 1) fg.update(16)
      for (const s of byLabelPrefix(container, "pyramid-foreground-")) {
        if (!s.visible) continue
        const halfW = SPRITE_HALF_W_X(s)
        const xMin = s.x - halfW - SWAY_AMP
        const xMax = s.x + halfW + SWAY_AMP
        const outsideLeft = xMax < SAFE_X_MIN
        const outsideRight = xMin > SAFE_X_MAX
        const outsideX = outsideLeft || outsideRight
        // Bottom cluster can't be tested via x-bounds; for x-bound check,
        // bottom clusters with x in [SAFE_X_MIN, SAFE_X_MAX] are still legal
        // IF their y is below the safe rect (checked separately).
        if (outsideX) {
          expect(true).toBe(true)
        } else {
          // Bottom cluster case: y must be strictly below SAFE_Y_MAX.
          const halfH = SPRITE_HALF_W_Y(s)
          expect(s.y - halfH).toBeGreaterThanOrEqual(SAFE_Y_MAX)
        }
      }
      fg.destroy()
    })

    it("places bottom cluster top >= 1026", () => {
      const { fg, container } = mountController("high")
      for (let i = 0; i < SPAWN_DELAY_MAX / 16; i += 1) fg.update(16)
      for (const s of byLabelPrefix(container, "pyramid-foreground-")) {
        if (!s.visible) continue
        const halfW = SPRITE_HALF_W_X(s)
        const xMin = s.x - halfW - SWAY_AMP
        const xMax = s.x + halfW + SWAY_AMP
        const insideX = xMin < SAFE_X_MAX && xMax > SAFE_X_MIN
        if (!insideX) continue
        const halfH = SPRITE_HALF_W_Y(s)
        expect(s.y - halfH).toBeGreaterThanOrEqual(SAFE_Y_MAX - 1e-6)
      }
      fg.destroy()
    })
  })

  describe("spawn delay", () => {
    it("renders sprites hidden until spawn delay elapsed", () => {
      const { fg, container } = mountController("high", false, 0x1234)
      // t=0: every sprite is in pre-spawn state.
      const sprites = byLabelPrefix(container, "pyramid-foreground-")
      for (const s of sprites) {
        expect(s.visible).toBe(false)
      }
      fg.destroy()
    })

    it("flips sprites visible after their deterministic spawn delay", () => {
      const { fg, container } = mountController("high", false, 0x1234)
      // Drive past the maximum spawn delay.
      for (let i = 0; i < (SPAWN_DELAY_MAX / 16) + 5; i += 1) fg.update(16)
      const sprites = byLabelPrefix(container, "pyramid-foreground-")
      const visibleCount = sprites.filter((s) => s.visible).length
      expect(visibleCount).toBe(sprites.length)
      fg.destroy()
    })

    it("hides sprites with spawn delay not yet reached during animation", () => {
      const { fg, container } = mountController("high", false, 0x1234)
      // Drive through the entire spawn window. The visible count must be
      // monotonically non-decreasing (time only adds visibility, never
      // removes it), and at some point we must observe a partial state
      // (proves the spawn delay is staggered, not all-on/all-off).
      const maxFrames = Math.ceil(SPAWN_DELAY_MAX / 16) + 5
      let lastVisible = 0
      let sawPartial = false
      for (let frame = 0; frame < maxFrames; frame += 1) {
        fg.update(16)
        const sprites = byLabelPrefix(container, "pyramid-foreground-")
        const visibleCount = sprites.filter((s) => s.visible).length
        expect(visibleCount).toBeGreaterThanOrEqual(lastVisible)
        if (visibleCount > 0 && visibleCount < sprites.length) {
          sawPartial = true
        }
        lastVisible = visibleCount
      }
      expect(sawPartial).toBe(true)
      fg.destroy()
    })
  })

  describe("reducedMotion", () => {
    it("renders sprites visible at construction (no spawn-pop)", () => {
      const { fg, container } = mountController("high", true)
      const sprites = byLabelPrefix(container, "pyramid-foreground-")
      expect(sprites.length).toBeGreaterThan(0)
      for (const s of sprites) {
        expect(s.visible).toBe(true)
      }
      fg.destroy()
    })

    it("update() is a no-op (positions frozen)", () => {
      const { fg, container } = mountController("high", true)
      const before = snapshotTransforms(container)
      for (let i = 0; i < 50; i += 1) fg.update(16)
      const after = snapshotTransforms(container)
      expect(after).toEqual(before)
      fg.destroy()
    })
  })

  describe("delta clamp", () => {
    it("clamps deltaMs to 50ms everywhere", () => {
      const { fg, container } = mountController("high", false, 0x1234)
      // First advance a known amount in 50ms steps.
      for (let i = 0; i < 10; i += 1) fg.update(50)
      const baseline = snapshotTransforms(container)
      // Now apply a single 1000ms update — should be clamped to 50ms.
      for (let i = 0; i < 10; i += 1) fg.update(1000)
      const after = snapshotTransforms(container)
      // Hard to assert exact equality because spawn-delay rollover behaves
      // differently, but each sprite's x/y must not differ from a 50ms twin
      // step by more than one frame's sway envelope.
      for (let i = 0; i < baseline.length; i += 1) {
        const b = baseline[i]!
        const a = after[i]!
        // The two controllers ran identical steps; the 1000ms-step version
        // must not have skipped or wildly advanced.
        if (a.visible && b.visible) {
          expect(Math.abs(a.x - b.x)).toBeLessThan(SWAY_AMP + 1)
          expect(Math.abs(a.y - b.y)).toBeLessThan(1)
        }
      }
      fg.destroy()
    })

    it("non-negative delta clamps to 0 (no reverse animation)", () => {
      const { fg, container } = mountController("high", false, 0x1234)
      for (let i = 0; i < 10; i += 1) fg.update(16)
      const before = snapshotTransforms(container)
      fg.update(-1000)
      const after = snapshotTransforms(container)
      expect(after).toEqual(before)
      fg.destroy()
    })
  })

  describe("determinism", () => {
    it("same seed ⇒ identical transforms", () => {
      const a = mountController("high", false, 0xfeedbeef)
      const b = mountController("high", false, 0xfeedbeef)
      for (let i = 0; i < 40; i += 1) {
        a.fg.update(16)
        b.fg.update(16)
      }
      expect(snapshotTransforms(b.container)).toEqual(
        snapshotTransforms(a.container),
      )
      a.fg.destroy()
      b.fg.destroy()
    })

    it("different seeds ⇒ different transforms", () => {
      const a = mountController("high", false, 0x1111)
      const b = mountController("high", false, 0x2222)
      // Same construction seed for init means pools and shapes match, but
      // post-update the per-slot drift should diverge.
      for (let i = 0; i < 40; i += 1) {
        a.fg.update(16)
        b.fg.update(16)
      }
      const aTransforms = snapshotTransforms(a.container)
      const bTransforms = snapshotTransforms(b.container)
      // At least one visible sprite must have moved to a different x.
      const sameX = aTransforms.every(
        (aT, i) => aT.x === (bTransforms[i] ?? aT).x,
      )
      expect(sameX).toBe(false)
      a.fg.destroy()
      b.fg.destroy()
    })
  })

  describe("update path (no clear/redraw/allocation)", () => {
    it("does not clear or redraw Graphics per frame (instruction count stable)", () => {
      const { fg, container } = mountController("high", false, 0x1234)
      const before = byLabelPrefix(container, "pyramid-foreground-").map(numInstructions)
      for (let i = 0; i < 30; i += 1) fg.update(16)
      const after = byLabelPrefix(container, "pyramid-foreground-").map(numInstructions)
      expect(after).toEqual(before)
      fg.destroy()
    })

    it("does not add or remove children during update", () => {
      const { fg, container } = mountController("high", false, 0x1234)
      const initial = container.children.length
      for (let i = 0; i < 60; i += 1) fg.update(16)
      expect(container.children.length).toBe(initial)
      fg.destroy()
    })
  })

  describe("palette tokens only", () => {
    it("uses only palette token colors (jungleFar fill + ink stroke) — no hardcoded hex", () => {
      const { fg, container } = mountController("high", false, 0x1234)
      const allowedFill = new Set<number>([PYRAMID_TEST_PALETTE.jungleFar])
      const allowedStroke = new Set<number>([PYRAMID_TEST_PALETTE.ink])
      for (const g of byLabelPrefix(container, "pyramid-foreground-")) {
        for (const instr of g.context.instructions) {
          if (instr.action === "fill") {
            const style = instr.data.style as { color?: number } | undefined
            if (style?.color === undefined) continue
            expect(allowedFill).toContain(style.color)
          } else if (instr.action === "stroke") {
            const style = instr.data.style as { color?: number } | undefined
            if (style?.color === undefined) continue
            expect(allowedStroke).toContain(style.color)
          }
        }
      }
      fg.destroy()
    })
  })

  describe("spawn bounds", () => {
    it("keeps full side sprite bounds on or below the visible far-jungle ridge", () => {
      const { fg, container } = mountController("high", false, 0xabcd)
      for (let i = 0; i < SPAWN_DELAY_MAX / 16; i += 1) fg.update(16)

      for (const s of byLabelPrefix(container, "pyramid-foreground-")) {
        if (!s.visible) continue
        const halfW = SPRITE_HALF_W_X(s)
        const xMin = s.x - halfW - SWAY_AMP
        const xMax = s.x + halfW + SWAY_AMP

        const isSide = xMax < SAFE_X_MIN || xMin > SAFE_X_MAX
        if (!isSide) continue

        const spriteTop = s.y + s.getLocalBounds().y
        expect(spriteTop).toBeGreaterThanOrEqual(
          FAR_RIDGE_Y - PIXI_STROKE_TOLERANCE,
        )
        expect(s.y).toBeLessThanOrEqual(SIDE_Y_MAX)
      }
      fg.destroy()
    })
  })

  describe("destroy", () => {
    it("removes all sprites from container", () => {
      const { fg, container } = mountController("high")
      fg.destroy()
      const fgChildren = byLabelPrefix(container, "pyramid-foreground-")
      expect(fgChildren.length).toBe(0)
    })

    it("is safe to call twice (double destroy)", () => {
      const { fg, container } = mountController("high")
      fg.destroy()
      expect(() => fg.destroy()).not.toThrow()
      // Children still removed.
      const fgChildren = byLabelPrefix(container, "pyramid-foreground-")
      expect(fgChildren.length).toBe(0)
    })

    it("update() after destroy is a safe no-op", () => {
      const { fg, container } = mountController("high")
      fg.destroy()
      expect(() => fg.update(16)).not.toThrow()
      expect(container.children.length).toBe(0)
    })
  })
})

describe("PyramidAtmosphereController — foreground aggregate (WP-5: REGRESSION)", () => {
  it("does NOT wire foreground into aggregator (experimental pyr-fg-v2 removed per Gitea #1385)", () => {
    const pyramid = new Container()
    const atmosphere = createPyramidAtmosphere({
      sky: new Container(),
      pyramid,
      glyphDecor: new Container(),
      jungleForeground: new Container(),
      palette: PYRAMID_TEST_PALETTE,
      quality: "high",
      reducedMotion: false,
    })
    // WP-5 fix: foreground controller is NO LONGER part of the aggregator
    // Verify that the getForegroundCount method does not exist
    expect((atmosphere as any).getForegroundCount).toBeUndefined()
    expect(() => {
      for (let i = 0; i < 5; i += 1) atmosphere.update(16)
    }).not.toThrow()
    atmosphere.destroy()
  })

  it("does NOT expose getForegroundCount() method (WP-5: removed experimental API)", () => {
    const mk = (quality: "high" | "low" | "static"): BoundPyramidAtmosphere =>
      createPyramidAtmosphere({
        sky: new Container(),
        pyramid: new Container(),
        glyphDecor: new Container(),
        jungleForeground: new Container(),
        palette: PYRAMID_TEST_PALETTE,
        quality,
        reducedMotion: false,
      })
    // WP-5 regression: the foreground controller is experimental and was never
    // merge-ready. It should remain disabled in production.
    const high = mk("high")
    const low = mk("low")
    const stat = mk("static")

    expect((high as any).getForegroundCount).toBeUndefined()
    expect((low as any).getForegroundCount).toBeUndefined()
    expect((stat as any).getForegroundCount).toBeUndefined()

    high.destroy()
    low.destroy()
    stat.destroy()
  })

  it("destroy is safe to call twice", () => {
    const atmosphere = createPyramidAtmosphere({
      sky: new Container(),
      pyramid: new Container(),
      glyphDecor: new Container(),
      jungleForeground: new Container(),
      palette: PYRAMID_TEST_PALETTE,
      quality: "high",
      reducedMotion: false,
    })
    atmosphere.destroy()
    expect(() => atmosphere.destroy()).not.toThrow()
  })
})
