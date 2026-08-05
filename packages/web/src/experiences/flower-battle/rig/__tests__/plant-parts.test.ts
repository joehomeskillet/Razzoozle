/**
 * plant-parts contract tests (Module 1).
 * Source of truth: docs/sdd/flower-battle-plant-render-contract.md
 * Pure geometry — no Pixi. Style mirrors plant-skeleton.test.ts.
 */

import { describe, expect, it } from "vitest"

import {
  buildBloomPath,
  buildLeafPath,
  buildPotPath,
  type PathCommand,
  type PartPaths,
} from "../plant-parts"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Point = { x: number; y: number }

/** Collect every coordinate point from a single command list. Q yields both control + end. */
function pointsFromCommands(cmds: readonly PathCommand[]): Point[] {
  const pts: Point[] = []
  for (const cmd of cmds) {
    if (cmd.c === "Z") continue
    if (cmd.c === "Q") {
      pts.push({ x: cmd.cx, y: cmd.cy }, { x: cmd.x, y: cmd.y })
    } else {
      pts.push({ x: cmd.x, y: cmd.y })
    }
  }
  return pts
}

/** All points across fill, shade, and every detail line. */
function allPoints(paths: PartPaths): Point[] {
  return [
    ...pointsFromCommands(paths.fill),
    ...pointsFromCommands(paths.shade),
    ...paths.detail.flatMap(pointsFromCommands),
  ]
}

function maxPointMove(a: PartPaths, b: PartPaths): number {
  const pa = allPoints(a)
  const pb = allPoints(b)
  // Continuity requires same structure (point count / ordering) across 0.01 steps.
  if (pa.length !== pb.length) return Infinity
  let max = 0
  for (let i = 0; i < pa.length; i += 1) {
    const d = Math.hypot(pa[i].x - pb[i].x, pa[i].y - pb[i].y)
    if (d > max) max = d
  }
  return max
}

function isExactlyAxisSymmetric(fill: readonly PathCommand[], epsilon = 1e-9): boolean {
  const pts = pointsFromCommands(fill)
  if (pts.length < 3) return false
  // Reflect every point about x=0 (negate x). Exact symmetry ⇔ every reflected
  // point has a matching original within epsilon.
  for (const p of pts) {
    const rx = -p.x
    const ry = p.y
    const match = pts.some(
      (q) => Math.abs(q.x - rx) <= epsilon && Math.abs(q.y - ry) <= epsilon,
    )
    if (!match) return false
  }
  return true
}

function assertClosedArea(cmds: readonly PathCommand[], label: string): void {
  expect(cmds.length, `${label} command count`).toBeGreaterThanOrEqual(3)
  expect(cmds[0]?.c, `${label} starts with M`).toBe("M")
  expect(cmds[cmds.length - 1]?.c, `${label} ends with Z`).toBe("Z")
}

function assertOpenStroke(cmds: readonly PathCommand[], label: string): void {
  expect(cmds.length, `${label} command count`).toBeGreaterThanOrEqual(2)
  expect(cmds[0]?.c, `${label} starts with M`).toBe("M")
  // Open accent strokes must NOT close with Z (stroke, not fill).
  expect(cmds[cmds.length - 1]?.c, `${label} must not end with Z`).not.toBe("Z")
}

function assertFinitePaths(paths: PartPaths): void {
  for (const p of allPoints(paths)) {
    expect(Number.isFinite(p.x)).toBe(true)
    expect(Number.isFinite(p.y)).toBe(true)
  }
}

function maxRadiusFromOrigin(cmds: readonly PathCommand[]): number {
  let max = 0
  for (const p of pointsFromCommands(cmds)) {
    const r = Math.hypot(p.x, p.y)
    if (r > max) max = r
  }
  return max
}

function distinctPointCount(cmds: readonly PathCommand[], epsilon = 1e-9): number {
  const pts = pointsFromCommands(cmds)
  const unique: Point[] = []
  for (const p of pts) {
    if (!unique.some((q) => Math.abs(q.x - p.x) <= epsilon && Math.abs(q.y - p.y) <= epsilon)) {
      unique.push(p)
    }
  }
  return unique.length
}

// ---------------------------------------------------------------------------
// Determinism
// ---------------------------------------------------------------------------

describe("buildLeafPath — determinism", () => {
  it("returns deep-equal output for the exact same input", () => {
    const input = { length: 80, droop: 0.4, seed: 4242 }
    expect(buildLeafPath(input)).toEqual(buildLeafPath(input))
  })

  it("is deep-equal across repeated calls for many seed/droop pairs", () => {
    for (const seed of [1, 2, 99, 12345]) {
      for (const droop of [0, 0.3, 0.7, 1]) {
        const input = { length: 60, droop, seed }
        expect(buildLeafPath(input)).toEqual(buildLeafPath(input))
      }
    }
  })

  it("produces different output for different seeds at the same droop", () => {
    const pairs: [number, number][] = [
      [1, 2],
      [10, 20],
      [777, 778],
      [1000, 2000],
    ]
    for (const [seedA, seedB] of pairs) {
      const a = buildLeafPath({ length: 70, droop: 0.5, seed: seedA })
      const b = buildLeafPath({ length: 70, droop: 0.5, seed: seedB })
      expect(a).not.toEqual(b)
    }
  })
})

describe("buildBloomPath — determinism", () => {
  it("returns deep-equal output for the exact same input", () => {
    const input = { radius: 40, petalCount: 6, openness: 0.6, seed: 4242 }
    expect(buildBloomPath(input)).toEqual(buildBloomPath(input))
  })

  it("is deep-equal across repeated calls for many seed/openness pairs", () => {
    for (const seed of [1, 2, 99, 12345]) {
      for (const openness of [0, 0.3, 0.7, 1]) {
        const input = { radius: 35, petalCount: 6, openness, seed }
        expect(buildBloomPath(input)).toEqual(buildBloomPath(input))
      }
    }
  })

  it("produces different output for different seeds at the same openness", () => {
    const pairs: [number, number][] = [
      [1, 2],
      [10, 20],
      [777, 778],
      [1000, 2000],
    ]
    for (const [seedA, seedB] of pairs) {
      const a = buildBloomPath({
        radius: 40,
        petalCount: 6,
        openness: 0.8,
        seed: seedA,
      })
      const b = buildBloomPath({
        radius: 40,
        petalCount: 6,
        openness: 0.8,
        seed: seedB,
      })
      expect(a).not.toEqual(b)
    }
  })
})

describe("buildPotPath — determinism", () => {
  it("returns deep-equal output for the exact same input", () => {
    const input = { width: 90, height: 70, seed: 4242 }
    expect(buildPotPath(input)).toEqual(buildPotPath(input))
  })

  it("is deep-equal across repeated calls for many seeds", () => {
    for (const seed of [1, 2, 99, 12345]) {
      const input = { width: 80, height: 60, seed }
      expect(buildPotPath(input)).toEqual(buildPotPath(input))
    }
  })

  it("produces different output for different seeds", () => {
    const pairs: [number, number][] = [
      [1, 2],
      [10, 20],
      [777, 778],
      [1000, 2000],
    ]
    for (const [seedA, seedB] of pairs) {
      const a = buildPotPath({ width: 90, height: 70, seed: seedA })
      const b = buildPotPath({ width: 90, height: 70, seed: seedB })
      expect(a).not.toEqual(b)
    }
  })
})

// ---------------------------------------------------------------------------
// Continuity (0.01 steps, max 4% of base size)
// ---------------------------------------------------------------------------

describe("buildLeafPath — continuity in droop", () => {
  it("moves no point more than 4% of length per 0.01 droop step across seeds", () => {
    const seeds = [4, 17, 88, 303]
    const length = 100
    const maxMove = length * 0.04
    let comparedSteps = 0

    for (const seed of seeds) {
      let previous = buildLeafPath({ length, droop: 0, seed })
      for (let step = 1; step <= 100; step += 1) {
        const droop = step / 100
        const current = buildLeafPath({ length, droop, seed })
        const move = maxPointMove(previous, current)
        expect(move, `seed=${seed} droop ${droop - 0.01}→${droop}`).toBeLessThanOrEqual(
          maxMove + 1e-9,
        )
        comparedSteps += 1
        previous = current
      }
    }
    expect(comparedSteps).toBeGreaterThan(0)
  })
})

describe("buildBloomPath — continuity in openness", () => {
  it("moves no point more than 4% of radius per 0.01 openness step across seeds", () => {
    const seeds = [4, 17, 88, 303]
    const radius = 50
    const maxMove = radius * 0.04
    let comparedSteps = 0

    for (const seed of seeds) {
      let previous = buildBloomPath({
        radius,
        petalCount: 6,
        openness: 0,
        seed,
      })
      for (let step = 1; step <= 100; step += 1) {
        const openness = step / 100
        const current = buildBloomPath({
          radius,
          petalCount: 6,
          openness,
          seed,
        })
        const move = maxPointMove(previous, current)
        expect(
          move,
          `seed=${seed} openness ${openness - 0.01}→${openness}`,
        ).toBeLessThanOrEqual(maxMove + 1e-9)
        comparedSteps += 1
        previous = current
      }
    }
    expect(comparedSteps).toBeGreaterThan(0)
  })
})

// ---------------------------------------------------------------------------
// openness = 0 → real bud (not radius 0)
// ---------------------------------------------------------------------------

describe("buildBloomPath — openness = 0 is a real bud", () => {
  it("keeps genuine fill extent well above 10% of radius across seeds", () => {
    const radius = 40
    for (const seed of [1, 42, 999]) {
      const paths = buildBloomPath({
        radius,
        petalCount: 6,
        openness: 0,
        seed,
      })
      const maxR = maxRadiusFromOrigin(paths.fill)
      // Contract: closed knosp, not a zero-radius point. BUD_FRAC is 0.38 —
      // require clearly above 10% and below full openness.
      expect(maxR, `seed ${seed} bud extent`).toBeGreaterThan(radius * 0.2)
      expect(maxR, `seed ${seed} below full radius`).toBeLessThan(radius * 0.9)
      expect(paths.fill[0]?.c).toBe("M")
      expect(paths.fill[paths.fill.length - 1]?.c).toBe("Z")
      expect(distinctPointCount(paths.fill)).toBeGreaterThan(1)
    }
  })
})

// ---------------------------------------------------------------------------
// petalCount visibly changes the shape (contract range 5..7)
// ---------------------------------------------------------------------------

describe("buildBloomPath — petalCount", () => {
  it("visibly changes the shape within the contract's 5..7 range", () => {
    const base = { radius: 40, openness: 0.85, seed: 55 }
    const p5 = buildBloomPath({ ...base, petalCount: 5 })
    const p6 = buildBloomPath({ ...base, petalCount: 6 })
    const p7 = buildBloomPath({ ...base, petalCount: 7 })

    expect(p5).not.toEqual(p6)
    expect(p6).not.toEqual(p7)
    expect(p5).not.toEqual(p7)

    // Different petal counts yield different ring point counts (2 pts/petal in fill DNA).
    const count = (p: PartPaths) => pointsFromCommands(p.fill).length
    expect(count(p5)).not.toBe(count(p6))
    expect(count(p6)).not.toBe(count(p7))
  })

  // Known contract deviation: implementation silently accepts 3..12 instead of the contracted 5..7.
  it("clamps or rejects petalCount outside the contract's 5..7 range", () => {
    const base = { radius: 40, openness: 0.8, seed: 42 }
    const at3 = buildBloomPath({ ...base, petalCount: 3 })
    const at5 = buildBloomPath({ ...base, petalCount: 5 })
    const at12 = buildBloomPath({ ...base, petalCount: 12 })
    const at7 = buildBloomPath({ ...base, petalCount: 7 })
    // Strict contract reading: out-of-range values must clamp into 5..7
    // (or produce an equivalent rejected/fallback result).
    expect(at3).toEqual(at5) // 3 → clamp to 5
    expect(at12).toEqual(at7) // 12 → clamp to 7
  })
})

// ---------------------------------------------------------------------------
// No exact axis symmetry (organic silhouettes)
// ---------------------------------------------------------------------------

describe("plant-parts — no exact axis symmetry", () => {
  it("leaf fill paths are not exact mirrors about x=0 across seeds", () => {
    for (const seed of [1, 7, 42, 99, 303]) {
      const paths = buildLeafPath({ length: 80, droop: 0.2, seed })
      expect(isExactlyAxisSymmetric(paths.fill), `leaf seed ${seed}`).toBe(false)
    }
  })

  it("bloom fill paths are not exact mirrors about x=0 across seeds", () => {
    for (const seed of [1, 7, 42, 99, 303]) {
      const paths = buildBloomPath({
        radius: 40,
        petalCount: 6,
        openness: 0.9,
        seed,
      })
      expect(isExactlyAxisSymmetric(paths.fill), `bloom seed ${seed}`).toBe(false)
    }
  })

  it("pot fill paths are not exact mirrors about x=0 across seeds", () => {
    for (const seed of [1, 7, 42, 99, 303]) {
      const paths = buildPotPath({ width: 90, height: 70, seed })
      expect(isExactlyAxisSymmetric(paths.fill), `pot seed ${seed}`).toBe(false)
    }
  })
})

describe("buildBloomPath star guard", () => {
  it("worst ratio above threshold", () => {
    let worstRatio = 1
    for (let s = 1; s < 64; s += 1) {
      const paths = buildBloomPath({ radius: 40, petalCount: 5, openness: 1, seed: s })
      const radii = pointsFromCommands(paths.fill).map((p) => Math.hypot(p.x, p.y))
      const maxR = Math.max(...radii)
      const minR = Math.min(...radii.filter((r) => r > 0))
      const ratio = minR / maxR
      if (ratio < worstRatio) worstRatio = ratio
    }
    expect(worstRatio).toBeGreaterThan(0.60)
  })
})

describe("buildBloomPath star guard sweep", () => {
  it("holds across petal range and radius sweep", () => {
    const seeds = [1, 7, 42, 99, 303, 4242, 51966]
    const radii = [30, 50, 80]
    for (const petalCount of [5, 6, 7]) {
      for (const seed of seeds) {
        for (const radius of radii) {
          const paths = buildBloomPath({ radius, petalCount, openness: 1, seed })
          const ring = pointsFromCommands(paths.fill).map((p) => Math.hypot(p.x, p.y))
          const maxR = Math.max(...ring)
          const minR = Math.min(...ring.filter((r) => r > 0))
          expect(minR / maxR).toBeGreaterThan(0.60)
        }
      }
    }
  })
})

describe("buildPotPath classic-pot silhouette (Auftrag 2)", () => {
  it("rim is always the widest point on both sides, across seeds and sizes", () => {
    for (const seed of [1, 2, 7, 42, 99, 303, 4242]) {
      for (const size of [{ width: 60, height: 50 }, { width: 100, height: 80 }, { width: 40, height: 30 }]) {
        const paths = buildPotPath({ ...size, seed })
        const pts = pointsFromCommands(paths.fill)
        const rimHalf = size.width / 2
        for (const p of pts) {
          expect(Math.abs(p.x), `seed=${seed} size=${size.width}x${size.height}`).toBeLessThanOrEqual(rimHalf * 1.05)
        }
      }
    }
  })
})

// ---------------------------------------------------------------------------
// Path well-formedness + shade/detail cardinality
// ---------------------------------------------------------------------------

describe("plant-parts — well-formed paths", () => {
  const leafSamples = [
    { length: 60, droop: 0, seed: 1 },
    { length: 90, droop: 0.5, seed: 42 },
    { length: 40, droop: 1, seed: 99 },
  ]
  const bloomSamples = [
    { radius: 30, petalCount: 5, openness: 0, seed: 1 },
    { radius: 45, petalCount: 6, openness: 0.5, seed: 42 },
    { radius: 50, petalCount: 7, openness: 1, seed: 99 },
  ]
  const potSamples = [
    { width: 60, height: 50, seed: 1 },
    { width: 100, height: 80, seed: 42 },
    { width: 40, height: 30, seed: 99 },
  ]

  it("leaf fill/shade are closed areas; detail lines are open strokes", () => {
    for (const input of leafSamples) {
      const paths = buildLeafPath(input)
      assertClosedArea(paths.fill, "leaf.fill")
      assertClosedArea(paths.shade, "leaf.shade")
      expect(paths.shade.length).toBeGreaterThan(0)
      expect(paths.detail.length).toBeLessThanOrEqual(3)
      for (let i = 0; i < paths.detail.length; i += 1) {
        assertOpenStroke(paths.detail[i], `leaf.detail[${i}]`)
      }
    }
  })

  it("bloom fill/shade are closed areas; ONE valley separator line per petal (Auftrag 1: not 3 fixed spokes)", () => {
    for (const input of bloomSamples) {
      const paths = buildBloomPath(input)
      assertClosedArea(paths.fill, "bloom.fill")
      // Round-2: bloom now carries rule 6's single cel-shade band, built so
      // its outer edge always coincides with `fill`'s own outer ring (never
      // the earlier floating wedge that touched neither boundary).
      assertClosedArea(paths.shade, "bloom.shade")
      expect(paths.shade.length).toBeGreaterThan(0)
      // Contract exception for bloom (see plant-parts.ts PartPaths.detail
      // doc): one valley separator line PER petal/valley, not the generic
      // leaf/pot cap of 3.
      expect(paths.detail.length, "bloom valley line count == petalCount").toBe(input.petalCount)
      for (let i = 0; i < paths.detail.length; i += 1) {
        assertOpenStroke(paths.detail[i], `bloom.detail[${i}]`)
      }
    }
  })

  it("pot fill/shade are closed areas; detail lines are open strokes", () => {
    for (const input of potSamples) {
      const paths = buildPotPath(input)
      assertClosedArea(paths.fill, "pot.fill")
      assertClosedArea(paths.shade, "pot.shade")
      expect(paths.shade.length).toBeGreaterThan(0)
      expect(paths.detail.length).toBeLessThanOrEqual(3)
      for (let i = 0; i < paths.detail.length; i += 1) {
        assertOpenStroke(paths.detail[i], `pot.detail[${i}]`)
      }
    }
  })
})

// ---------------------------------------------------------------------------
// Degenerate inputs — never throw, never produce NaN coordinates
// ---------------------------------------------------------------------------

describe("plant-parts — invalid / degenerate numeric inputs", () => {
  const invalidValues = [NaN, Infinity, -Infinity, 0, -5]
  const invalidSeeds = [NaN, Infinity, -Infinity]

  it("buildLeafPath never throws and yields finite coords for bad length/droop/seed", () => {
    for (const bad of invalidValues) {
      expect(() => buildLeafPath({ length: bad, seed: 1 })).not.toThrow()
      expect(() => buildLeafPath({ length: 50, droop: bad, seed: 1 })).not.toThrow()
      const paths = buildLeafPath({ length: bad, droop: bad, seed: 1 })
      assertFinitePaths(paths)
      assertClosedArea(paths.fill, "leaf.fill (bad length)")
    }
    for (const badSeed of invalidSeeds) {
      expect(() => buildLeafPath({ length: 50, seed: badSeed })).not.toThrow()
      assertFinitePaths(buildLeafPath({ length: 50, seed: badSeed }))
    }
  })

  it("buildBloomPath never throws and yields finite coords for bad radius/openness/seed", () => {
    for (const bad of invalidValues) {
      expect(() =>
        buildBloomPath({ radius: bad, petalCount: 6, openness: 0.5, seed: 1 }),
      ).not.toThrow()
      expect(() =>
        buildBloomPath({ radius: 40, petalCount: 6, openness: bad, seed: 1 }),
      ).not.toThrow()
      const paths = buildBloomPath({
        radius: bad,
        petalCount: 6,
        openness: bad,
        seed: 1,
      })
      assertFinitePaths(paths)
      assertClosedArea(paths.fill, "bloom.fill (bad radius)")
    }
    for (const badSeed of invalidSeeds) {
      expect(() =>
        buildBloomPath({ radius: 40, petalCount: 6, openness: 0.5, seed: badSeed }),
      ).not.toThrow()
      assertFinitePaths(
        buildBloomPath({ radius: 40, petalCount: 6, openness: 0.5, seed: badSeed }),
      )
    }
    // Bad petalCount (incl. NaN/Infinity) must also stay finite — clamp/fallback path.
    for (const bad of [NaN, Infinity, -Infinity, 0, -3]) {
      expect(() =>
        buildBloomPath({ radius: 40, petalCount: bad, openness: 0.5, seed: 1 }),
      ).not.toThrow()
      assertFinitePaths(
        buildBloomPath({ radius: 40, petalCount: bad, openness: 0.5, seed: 1 }),
      )
    }
  })

  it("buildPotPath never throws and yields finite coords for bad width/height/seed", () => {
    for (const bad of invalidValues) {
      expect(() => buildPotPath({ width: bad, height: 50, seed: 1 })).not.toThrow()
      expect(() => buildPotPath({ width: 60, height: bad, seed: 1 })).not.toThrow()
      const paths = buildPotPath({ width: bad, height: bad, seed: 1 })
      assertFinitePaths(paths)
      assertClosedArea(paths.fill, "pot.fill (bad size)")
    }
    for (const badSeed of invalidSeeds) {
      expect(() => buildPotPath({ width: 60, height: 50, seed: badSeed })).not.toThrow()
      assertFinitePaths(buildPotPath({ width: 60, height: 50, seed: badSeed }))
    }
  })
})
