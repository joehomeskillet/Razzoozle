/**
 * SkeletonPlantView contract tests (Module 2).
 * Source of truth: docs/sdd/flower-battle-plant-render-contract.md
 * Real Pixi Container/Graphics in Node — no WebGL, no mocks library.
 * Style mirrors AssetPlantView.test.ts.
 */

import { Container, Graphics } from "pixi.js"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SkeletonPlantView } from "../SkeletonPlantView"

/** One PixiJS ticker.deltaTime unit (~1 at 60fps). Time advances only via update(). */
const FRAME_DELTA = 1

const DEFAULT_PALETTE = {
  stem: 0x2d6a4f,
  leaf: 0x52b788,
  pot: 0xa98467,
  ink: 0x1b1b1b,
}

const Z_ORDER_LABELS = [
  "plant-pot-shadow",
  "plant-soil-contact",
  "plant-leaves-back",
  "plant-stem",
  "plant-pot",
  "plant-leaves-front",
  "plant-blooms",
] as const

const GROWABLE_LABELS = [
  "plant-stem",
  "plant-leaves-back",
  "plant-leaves-front",
  "plant-blooms",
] as const

function makePlant(
  overrides: Partial<ConstructorParameters<typeof SkeletonPlantView>[0]> = {},
): SkeletonPlantView {
  return new SkeletonPlantView({
    seed: 4242,
    bloomTint: 0xc77dff,
    palette: DEFAULT_PALETTE,
    ...overrides,
  })
}

function requireGraphics(root: Container, label: string): Graphics {
  const child = root.getChildByLabel(label, true)
  expect(child, label).toBeInstanceOf(Graphics)
  if (!(child instanceof Graphics)) {
    throw new Error(`expected ${label} to be a Graphics`)
  }
  return child
}

function stepFrames(plant: SkeletonPlantView, frames: number): void {
  for (let i = 0; i < frames; i += 1) plant.update(FRAME_DELTA)
}

function settleTransition(plant: SkeletonPlantView, maxFrames = 60): void {
  let frames = 0
  while (!plant.isTransitionSettled() && frames < maxFrames) {
    plant.update(FRAME_DELTA)
    frames += 1
  }
  expect(plant.isTransitionSettled(), "transition should settle within budget").toBe(
    true,
  )
}

function boundsSize(g: Graphics): { width: number; height: number } {
  const b = g.getLocalBounds()
  return { width: b.width, height: b.height }
}

function isEmptyDrawn(g: Graphics): boolean {
  const b = g.getLocalBounds()
  return b.width === 0 && b.height === 0
}

afterEach(() => {
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Growth stage mapping
// ---------------------------------------------------------------------------

describe("SkeletonPlantView — growth stage", () => {
  it("setGrowthStage(0..10) is reported back by getGrowthStage for every stage", () => {
    const plant = makePlant()
    for (let n = 0; n <= 10; n += 1) {
      plant.setGrowthStage(n)
      expect(plant.getGrowthStage()).toBe(n)
    }
  })

  it("clamps and floors stage to the integer range 0..10", () => {
    const plant = makePlant()
    plant.setGrowthStage(-3)
    expect(plant.getGrowthStage()).toBe(0)
    plant.setGrowthStage(99)
    expect(plant.getGrowthStage()).toBe(10)
    plant.setGrowthStage(4.9)
    expect(plant.getGrowthStage()).toBe(4)
    plant.setGrowthStage(0.1)
    expect(plant.getGrowthStage()).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Stage 0 — nothing grown
// ---------------------------------------------------------------------------

describe("SkeletonPlantView — stage 0", () => {
  it("hides pot-adjacent graphics and draws nothing into growable layers at construction", () => {
    const plant = makePlant()
    expect(plant.getGrowthStage()).toBe(0)

    for (const label of ["plant-pot", "plant-pot-shadow", "plant-soil-contact"] as const) {
      const g = requireGraphics(plant.root, label)
      expect(g.visible, label).toBe(false)
    }

    for (const label of GROWABLE_LABELS) {
      const g = requireGraphics(plant.root, label)
      expect(isEmptyDrawn(g), `${label} should have zero-area bounds`).toBe(true)
    }
  })

  it("keeps pot hidden after explicitly setting stage 0", () => {
    const plant = makePlant()
    plant.setGrowthStage(5)
    plant.setGrowthStage(0)
    expect(requireGraphics(plant.root, "plant-pot").visible).toBe(false)
    expect(requireGraphics(plant.root, "plant-pot-shadow").visible).toBe(false)
    expect(requireGraphics(plant.root, "plant-soil-contact").visible).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Idle sway continues after transition settles
// ---------------------------------------------------------------------------

describe("SkeletonPlantView — idle sway", () => {
  it("keeps moving stem/leaf rotation after the stage transition has settled", () => {
    const plant = makePlant({ seed: 7 })
    plant.setGrowthStage(8)
    settleTransition(plant)

    const stem = requireGraphics(plant.root, "plant-stem")
    const backLeaves = requireGraphics(plant.root, "plant-leaves-back")
    const frontLeaves = requireGraphics(plant.root, "plant-leaves-front")

    const seenStem = new Set<number>()
    const seenBack = new Set<number>()
    const seenFront = new Set<number>()
    for (let frame = 0; frame < 90; frame += 1) {
      plant.update(FRAME_DELTA)
      seenStem.add(stem.rotation)
      seenBack.add(backLeaves.rotation)
      seenFront.add(frontLeaves.rotation)
    }

    expect(seenStem.size).toBeGreaterThan(1)
    expect(seenBack.size).toBeGreaterThan(1)
    expect(seenFront.size).toBeGreaterThan(1)
  })
})

// ---------------------------------------------------------------------------
// reducedMotion — no sway, immediate settle
// ---------------------------------------------------------------------------

describe("SkeletonPlantView — reducedMotion", () => {
  it("settles immediately on setGrowthStage and keeps rotation at 0 across updates", () => {
    const plant = makePlant({ reducedMotion: true })
    plant.setGrowthStage(7)
    // No update() yet — reducedMotion jumps transitionT to 1.
    expect(plant.isTransitionSettled()).toBe(true)
    expect(plant.getGrowthStage()).toBe(7)

    const stem = requireGraphics(plant.root, "plant-stem")
    const backLeaves = requireGraphics(plant.root, "plant-leaves-back")
    const frontLeaves = requireGraphics(plant.root, "plant-leaves-front")
    const blooms = requireGraphics(plant.root, "plant-blooms")

    for (let frame = 0; frame < 60; frame += 1) {
      plant.update(FRAME_DELTA)
      expect(stem.rotation, `stem frame ${frame}`).toBe(0)
      expect(backLeaves.rotation, `backLeaves frame ${frame}`).toBe(0)
      expect(frontLeaves.rotation, `frontLeaves frame ${frame}`).toBe(0)
      expect(blooms.rotation, `blooms frame ${frame}`).toBe(0)
      expect(plant.isTransitionSettled(), `settled frame ${frame}`).toBe(true)
    }
  })
})

// ---------------------------------------------------------------------------
// Pot size fixed across growth stages
// ---------------------------------------------------------------------------

describe("SkeletonPlantView — pot size stability", () => {
  it("keeps pot local bounds unchanged across growth stages 1..10", () => {
    // reducedMotion so stage changes apply fully without waiting on transitions.
    const plant = makePlant({ reducedMotion: true, seed: 11 })
    plant.setGrowthStage(1)
    const pot = requireGraphics(plant.root, "plant-pot")
    const baseline = boundsSize(pot)
    expect(baseline.width).toBeGreaterThan(0)
    expect(baseline.height).toBeGreaterThan(0)

    for (let stage = 1; stage <= 10; stage += 1) {
      plant.setGrowthStage(stage)
      const size = boundsSize(pot)
      expect(size, `stage ${stage}`).toEqual(baseline)
      expect(pot.visible, `stage ${stage} visible`).toBe(true)
    }
  })
})

// ---------------------------------------------------------------------------
// Z-order (contract: back → front)
// ---------------------------------------------------------------------------

describe("SkeletonPlantView — z-order", () => {
  it("orders root children back-to-front per the render contract", () => {
    const plant = makePlant()
    expect(plant.root.children.map((c) => c.label)).toEqual([...Z_ORDER_LABELS])
  })
})

// ---------------------------------------------------------------------------
// destroy
// ---------------------------------------------------------------------------

describe("SkeletonPlantView — destroy", () => {
  it("marks root as destroyed and is idempotent", () => {
    const plant = makePlant({ reducedMotion: true })
    plant.setGrowthStage(10)
    plant.destroy()
    expect(plant.root.destroyed).toBe(true)
    expect(() => plant.destroy()).not.toThrow()
  })
})

// ---------------------------------------------------------------------------
// No redraw per idle frame (expensive regression)
// ---------------------------------------------------------------------------

describe("SkeletonPlantView — no idle redraw", () => {
  it("does not call Graphics.clear during idle updates after the stage settles", () => {
    const clearSpy = vi.spyOn(Graphics.prototype, "clear")
    const plant = makePlant({ reducedMotion: true, seed: 19 })
    plant.setGrowthStage(6)
    expect(plant.isTransitionSettled()).toBe(true)

    clearSpy.mockClear()
    stepFrames(plant, 60)
    expect(clearSpy).toHaveBeenCalledTimes(0)
  })

  it("does not call Graphics.clear during idle sway after a normal (eased) settle", () => {
    const clearSpy = vi.spyOn(Graphics.prototype, "clear")
    const plant = makePlant({ seed: 23 })
    plant.setGrowthStage(9)
    settleTransition(plant)

    clearSpy.mockClear()
    stepFrames(plant, 60)
    expect(clearSpy).toHaveBeenCalledTimes(0)
  })
})
