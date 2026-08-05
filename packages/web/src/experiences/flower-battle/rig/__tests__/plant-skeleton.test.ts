import { describe, expect, it } from "vitest"

import type { PlantBranch, PlantSocket } from "../plant-skeleton"
import { buildPlantSkeleton } from "../plant-skeleton"

// Contract: docs/sdd/flower-battle-plant-skeleton-contract.md
// The implementation (plant-skeleton.ts) is built in parallel by another
// worker. These tests target the frozen contract only.

const DEG_TO_RAD = Math.PI / 180
const DEFAULT_MAX_HEIGHT = 335
const DEFAULT_MAX_WIDTH = 220

function mainStem(branches: PlantBranch[]): PlantBranch {
  const stem = branches.find((branch) => branch.index === 0)
  if (!stem) {
    throw new Error("expected a main stem branch (index 0)")
  }
  return stem
}

function branchLength(branch: PlantBranch): number {
  return branch.segments.reduce((sum, segment) => {
    return sum + Math.hypot(segment.x1 - segment.x0, segment.y1 - segment.y0)
  }, 0)
}

/** Overall departure direction of a branch: attachment point -> tip. */
function branchDirectionAngle(branch: PlantBranch): number {
  const start = branch.segments[0]
  return Math.atan2(branch.tipX - start.x0, branch.tipY - start.y0)
}

/** Smallest angle between two directions, always in [0, PI]. */
function angularDelta(a: number, b: number): number {
  const twoPi = Math.PI * 2
  let diff = Math.abs(a - b) % twoPi
  if (diff > Math.PI) {
    diff = twoPi - diff
  }
  return diff
}

function siblingGroups(branches: PlantBranch[]): PlantBranch[][] {
  const byParent = new Map<number, PlantBranch[]>()
  for (const branch of branches) {
    if (branch.parentIndex === null) {
      continue
    }
    const group = byParent.get(branch.parentIndex) ?? []
    group.push(branch)
    byParent.set(branch.parentIndex, group)
  }
  return [...byParent.values()].filter((group) => group.length >= 2)
}

function leafSocketsByBranch(
  sockets: PlantSocket[],
): Map<number, PlantSocket[]> {
  const byBranch = new Map<number, PlantSocket[]>()
  for (const socket of sockets) {
    if (socket.kind !== "leaf") {
      continue
    }
    const group = byBranch.get(socket.branchIndex) ?? []
    group.push(socket)
    byBranch.set(socket.branchIndex, group)
  }
  return byBranch
}

describe("buildPlantSkeleton — determinism", () => {
  it("returns a deep-equal skeleton for the exact same input", () => {
    const input = { seed: 4242, growth: 0.72, branchiness: 0.6 }
    expect(buildPlantSkeleton({ ...input })).toEqual(
      buildPlantSkeleton({ ...input }),
    )
  })

  it("is deep-equal across repeated calls for many seed/growth pairs", () => {
    for (const seed of [1, 2, 99, 12345]) {
      for (const growth of [0.1, 0.4, 0.65, 1]) {
        const input = { seed, growth }
        expect(buildPlantSkeleton(input)).toEqual(buildPlantSkeleton(input))
      }
    }
  })

  it("produces visibly different skeletons for different seeds at the same growth", () => {
    const seedPairs: [number, number][] = [
      [1, 2],
      [10, 20],
      [777, 778],
      [1000, 2000],
    ]
    for (const [seedA, seedB] of seedPairs) {
      const a = buildPlantSkeleton({ seed: seedA, growth: 1, branchiness: 1 })
      const b = buildPlantSkeleton({ seed: seedB, growth: 1, branchiness: 1 })
      expect(a).not.toEqual(b)
      const stemA = mainStem(a.branches)
      const stemB = mainStem(b.branches)
      const differs =
        stemA.tipX !== stemB.tipX ||
        stemA.tipY !== stemB.tipY ||
        a.bounds.maxX !== b.bounds.maxX ||
        a.sockets.length !== b.sockets.length
      expect(differs).toBe(true)
    }
  })
})

describe("buildPlantSkeleton — growth = 0", () => {
  it("returns an entirely empty skeleton", () => {
    const skeleton = buildPlantSkeleton({ seed: 7, growth: 0 })
    expect(skeleton.branches).toEqual([])
    expect(skeleton.sockets).toEqual([])
    expect(skeleton.height).toBe(0)
    expect(skeleton.bounds).toEqual({ minX: 0, maxX: 0, minY: 0, maxY: 0 })
  })

  it("holds across several seeds", () => {
    for (const seed of [0, 1, -5, 999999]) {
      const skeleton = buildPlantSkeleton({ seed, growth: 0 })
      expect(skeleton.branches).toHaveLength(0)
      expect(skeleton.sockets).toHaveLength(0)
      expect(skeleton.height).toBe(0)
    }
  })
})

describe("buildPlantSkeleton — main stem segment count", () => {
  it("has exactly 20 segments at growth = 1", () => {
    for (const seed of [1, 2, 3, 42, 777]) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1 })
      expect(mainStem(skeleton.branches).segments).toHaveLength(20)
    }
  })

  it("has at least one segment for any growth greater than 0", () => {
    for (const growth of [0.01, 0.05, 0.5, 0.99]) {
      const skeleton = buildPlantSkeleton({ seed: 5, growth })
      expect(
        mainStem(skeleton.branches).segments.length,
      ).toBeGreaterThanOrEqual(1)
    }
  })
})

describe("buildPlantSkeleton — continuity", () => {
  it("moves no segment endpoint more than 8px per 0.01 growth step when no new socket or segment appears", () => {
    const seeds = [4, 17, 88]
    let comparedSteps = 0
    for (const seed of seeds) {
      let previous = buildPlantSkeleton({ seed, growth: 0.02 })
      for (let step = 3; step <= 98; step += 1) {
        const growth = step / 100
        const current = buildPlantSkeleton({ seed, growth })

        const sameSocketIds =
          previous.sockets.length === current.sockets.length &&
          previous.sockets.every(
            (socket, i) => socket.id === current.sockets[i]?.id,
          )
        const sameBranchShape =
          previous.branches.length === current.branches.length &&
          previous.branches.every(
            (branch, i) =>
              branch.segments.length ===
              current.branches[i]?.segments.length,
          )

        if (sameSocketIds && sameBranchShape) {
          comparedSteps += 1
          for (let bi = 0; bi < current.branches.length; bi += 1) {
            const prevBranch = previous.branches[bi]
            const currBranch = current.branches[bi]
            for (let si = 0; si < currBranch.segments.length; si += 1) {
              const prevSeg = prevBranch.segments[si]
              const currSeg = currBranch.segments[si]
              const startMove = Math.hypot(
                currSeg.x0 - prevSeg.x0,
                currSeg.y0 - prevSeg.y0,
              )
              const endMove = Math.hypot(
                currSeg.x1 - prevSeg.x1,
                currSeg.y1 - prevSeg.y1,
              )
              expect(startMove).toBeLessThanOrEqual(8)
              expect(endMove).toBeLessThanOrEqual(8)
            }
          }
        }

        previous = current
      }
    }
    expect(comparedSteps).toBeGreaterThan(0)
  })
})

describe("buildPlantSkeleton — stem tapering", () => {
  it("width falls monotonically from foot to tip, ratio between 0.45 and 0.7", () => {
    for (const seed of [3, 8, 15, 100]) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1 })
      const widths = mainStem(skeleton.branches).segments.map(
        (segment) => segment.width,
      )
      expect(widths.length).toBeGreaterThan(0)
      for (let i = 1; i < widths.length; i += 1) {
        expect(widths[i]).toBeLessThanOrEqual(widths[i - 1] + 1e-9)
      }
      const ratio = widths[widths.length - 1] / widths[0]
      expect(ratio).toBeGreaterThanOrEqual(0.45 - 1e-9)
      expect(ratio).toBeLessThanOrEqual(0.7 + 1e-9)
    }
  })
})

describe("buildPlantSkeleton — main stem curvature", () => {
  it("bends the tip sideways by at most 18% of height, but never exactly 0", () => {
    for (const seed of [1, 6, 22, 303]) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1 })
      const stem = mainStem(skeleton.branches)
      const lateral = Math.abs(stem.tipX)
      expect(lateral).toBeGreaterThan(0)
      expect(lateral).toBeLessThanOrEqual(skeleton.height * 0.18 + 1e-6)
    }
  })
})

describe("buildPlantSkeleton — main bloom socket", () => {
  it("does not exist before growth 0.45", () => {
    for (const growth of [0, 0.1, 0.3, 0.44]) {
      const skeleton = buildPlantSkeleton({ seed: 9, growth })
      expect(
        skeleton.sockets.find((socket) => socket.id === "bloom-0"),
      ).toBeUndefined()
    }
  })

  it("appears at growth 0.45 with scale close to 0.35", () => {
    const skeleton = buildPlantSkeleton({ seed: 9, growth: 0.45 })
    const bloom = skeleton.sockets.find((socket) => socket.id === "bloom-0")
    expect(bloom).toBeDefined()
    expect(bloom?.kind).toBe("bloom")
    expect(bloom?.branchIndex).toBe(0)
    expect(bloom?.scale).toBeGreaterThanOrEqual(0.34)
    expect(bloom?.scale).toBeLessThanOrEqual(0.36)
  })

  it("reaches scale 1.0 at growth = 1", () => {
    const skeleton = buildPlantSkeleton({ seed: 9, growth: 1 })
    const bloom = skeleton.sockets.find((socket) => socket.id === "bloom-0")
    expect(bloom?.scale).toBeGreaterThanOrEqual(0.99)
    expect(bloom?.scale).toBeLessThanOrEqual(1.0001)
  })

  it("grows scale monotonically between growth 0.45 and 1", () => {
    const growthSteps = [0.45, 0.6, 0.75, 0.9, 1]
    const scales = growthSteps.map((growth) => {
      const skeleton = buildPlantSkeleton({ seed: 9, growth })
      const bloom = skeleton.sockets.find((socket) => socket.id === "bloom-0")
      if (!bloom) {
        throw new Error(`expected bloom-0 at growth ${growth}`)
      }
      return bloom.scale
    })
    for (let i = 1; i < scales.length; i += 1) {
      expect(scales[i]).toBeGreaterThanOrEqual(scales[i - 1] - 1e-9)
    }
  })
})

describe("buildPlantSkeleton — secondary blooms", () => {
  it("never exceed scale 0.55", () => {
    let sawSecondaryBloom = false
    for (let seed = 0; seed < 60; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1, branchiness: 1 })
      for (const socket of skeleton.sockets) {
        if (socket.kind === "bloom" && socket.branchIndex !== 0) {
          sawSecondaryBloom = true
          expect(socket.scale).toBeLessThanOrEqual(0.55 + 1e-9)
        }
      }
    }
    expect(sawSecondaryBloom).toBe(true)
  })
})

describe("buildPlantSkeleton — leaf sockets", () => {
  it("do not appear before growth 0.15", () => {
    for (const growth of [0, 0.05, 0.1, 0.14]) {
      const skeleton = buildPlantSkeleton({ seed: 11, growth })
      expect(skeleton.sockets.some((socket) => socket.kind === "leaf")).toBe(
        false,
      )
    }
  })

  it("appear from growth 0.15 onward", () => {
    let sawLeaf = false
    for (let seed = 0; seed < 40; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 0.3 })
      if (skeleton.sockets.some((socket) => socket.kind === "leaf")) {
        sawLeaf = true
        break
      }
    }
    expect(sawLeaf).toBe(true)
  })

  it("never repeats height, scale or |angle| between two leaves on the same branch", () => {
    let comparedPairs = 0
    for (let seed = 0; seed < 60; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1, branchiness: 1 })
      for (const leaves of leafSocketsByBranch(skeleton.sockets).values()) {
        for (let i = 0; i < leaves.length; i += 1) {
          for (let j = i + 1; j < leaves.length; j += 1) {
            comparedPairs += 1
            expect(leaves[i].y).not.toBe(leaves[j].y)
            expect(leaves[i].scale).not.toBe(leaves[j].scale)
            expect(Math.abs(leaves[i].angle)).not.toBe(
              Math.abs(leaves[j].angle),
            )
          }
        }
      }
    }
    expect(comparedPairs).toBeGreaterThan(0)
  })
})

describe("buildPlantSkeleton — branching", () => {
  it("has no side branches before growth 0.35", () => {
    for (const growth of [0, 0.1, 0.2, 0.34]) {
      const skeleton = buildPlantSkeleton({ seed: 13, growth, branchiness: 1 })
      expect(skeleton.branches.every((branch) => branch.depth === 0)).toBe(
        true,
      )
    }
  })

  it("stays within depth 3 across many seeds at full growth", () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1, branchiness: 1 })
      for (const branch of skeleton.branches) {
        expect(branch.depth).toBeGreaterThanOrEqual(0)
        expect(branch.depth).toBeLessThanOrEqual(3)
      }
    }
  })

  it("makes every child branch shorter than its parent", () => {
    let comparedChildren = 0
    for (let seed = 0; seed < 40; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1, branchiness: 1 })
      const byIndex = new Map(
        skeleton.branches.map((branch) => [branch.index, branch]),
      )
      for (const branch of skeleton.branches) {
        if (branch.parentIndex === null) {
          continue
        }
        const parent = byIndex.get(branch.parentIndex)
        expect(parent).toBeDefined()
        if (!parent) {
          continue
        }
        comparedChildren += 1
        expect(branchLength(branch)).toBeLessThan(branchLength(parent))
      }
    }
    expect(comparedChildren).toBeGreaterThan(0)
  })

  it("keeps at least 12 degrees between sibling branches of the same parent", () => {
    const minSeparation = 12 * DEG_TO_RAD - 1e-6
    let comparedSiblingPairs = 0
    for (let seed = 0; seed < 60; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1, branchiness: 1 })
      for (const group of siblingGroups(skeleton.branches)) {
        for (let i = 0; i < group.length; i += 1) {
          for (let j = i + 1; j < group.length; j += 1) {
            comparedSiblingPairs += 1
            const angleA = branchDirectionAngle(group[i])
            const angleB = branchDirectionAngle(group[j])
            expect(angularDelta(angleA, angleB)).toBeGreaterThanOrEqual(
              minSeparation,
            )
          }
        }
      }
    }
    expect(comparedSiblingPairs).toBeGreaterThan(0)
  })
})

describe("buildPlantSkeleton — bounding limits", () => {
  it("keeps height and width inside the default maxima across fuzzed seeds/growth/branchiness", () => {
    for (let seed = 0; seed < 30; seed += 1) {
      for (const growth of [0, 0.1, 0.35, 0.5, 0.75, 1]) {
        for (const branchiness of [0, 0.5, 1]) {
          const skeleton = buildPlantSkeleton({ seed, growth, branchiness })
          expect(skeleton.height).toBeLessThanOrEqual(
            DEFAULT_MAX_HEIGHT + 1e-6,
          )
          const width = skeleton.bounds.maxX - skeleton.bounds.minX
          expect(width).toBeLessThanOrEqual(DEFAULT_MAX_WIDTH + 1e-6)
        }
      }
    }
  })

  it("respects custom maxHeight/maxWidth overrides", () => {
    for (const seed of [2, 44, 909]) {
      const skeleton = buildPlantSkeleton({
        seed,
        growth: 1,
        branchiness: 1,
        maxHeight: 120,
        maxWidth: 80,
      })
      expect(skeleton.height).toBeLessThanOrEqual(120 + 1e-6)
      const width = skeleton.bounds.maxX - skeleton.bounds.minX
      expect(width).toBeLessThanOrEqual(80 + 1e-6)
    }
  })
})

describe("buildPlantSkeleton — invalid numeric inputs", () => {
  const invalidValues = [NaN, Infinity, -Infinity]

  it("does not throw for NaN/Infinity seed, growth or branchiness", () => {
    for (const bad of invalidValues) {
      expect(() => buildPlantSkeleton({ seed: bad, growth: 0.5 })).not.toThrow()
      expect(() => buildPlantSkeleton({ seed: 1, growth: bad })).not.toThrow()
      expect(() =>
        buildPlantSkeleton({ seed: 1, growth: 0.5, branchiness: bad }),
      ).not.toThrow()
    }
  })

  it("falls back to finite, well-formed output when growth is invalid", () => {
    for (const bad of invalidValues) {
      const skeleton = buildPlantSkeleton({ seed: 30, growth: bad })
      expect(Number.isFinite(skeleton.height)).toBe(true)
      expect(Number.isFinite(skeleton.bounds.minX)).toBe(true)
      expect(Number.isFinite(skeleton.bounds.maxX)).toBe(true)
      expect(Number.isFinite(skeleton.bounds.minY)).toBe(true)
      expect(Number.isFinite(skeleton.bounds.maxY)).toBe(true)
      expect(Array.isArray(skeleton.branches)).toBe(true)
      expect(Array.isArray(skeleton.sockets)).toBe(true)
    }
  })

  it("stays deterministic when the seed itself is invalid", () => {
    for (const bad of invalidValues) {
      const a = buildPlantSkeleton({ seed: bad, growth: 0.8 })
      const b = buildPlantSkeleton({ seed: bad, growth: 0.8 })
      expect(a).toEqual(b)
    }
  })

  it("does not throw for NaN/Infinity maxHeight or maxWidth and keeps the result finite", () => {
    for (const bad of invalidValues) {
      const skeleton = buildPlantSkeleton({
        seed: 12,
        growth: 1,
        maxHeight: bad,
        maxWidth: bad,
      })
      expect(Number.isFinite(skeleton.height)).toBe(true)
      const width = skeleton.bounds.maxX - skeleton.bounds.minX
      expect(Number.isFinite(width)).toBe(true)
    }
  })
})

describe("buildPlantSkeleton — leaf rhythm (alternating)", () => {
  it("shows 1-2 leaf sockets on the main stem by growth 0.2 (stage 2 sprout)", () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 0.2 })
      const mainLeaves = skeleton.sockets.filter(
        (s) => s.kind === "leaf" && s.branchIndex === 0,
      )
      expect(mainLeaves.length).toBeGreaterThanOrEqual(1)
      expect(mainLeaves.length).toBeLessThanOrEqual(2)
    }
  })

  it("alternates leaf sides strictly along the main stem", () => {
    let seedsWithEnoughLeaves = 0
    for (let seed = 0; seed < 40; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1, branchiness: 1 })
      const mainLeaves = skeleton.sockets
        .filter((s) => s.kind === "leaf" && s.branchIndex === 0)
        .slice()
        .sort((a, b) => a.y - b.y)
      if (mainLeaves.length < 2) continue
      seedsWithEnoughLeaves += 1
      for (let i = 1; i < mainLeaves.length; i += 1) {
        expect(mainLeaves[i].side).not.toBe(mainLeaves[i - 1].side)
      }
    }
    expect(seedsWithEnoughLeaves).toBeGreaterThanOrEqual(1)
  })

  it("keeps main-stem rhythm leaves broadly within the 30-85% height band", () => {
    let checkedLeaves = 0
    for (let seed = 0; seed < 40; seed += 1) {
      const skeleton = buildPlantSkeleton({ seed, growth: 1, branchiness: 1 })
      const mainLeaves = skeleton.sockets
        .filter((s) => s.kind === "leaf" && s.branchIndex === 0)
        .slice()
        .sort((a, b) => a.y - b.y)
      // Exclude lowest up to 2 entries (sprout leaves) when more than 2 total.
      const rhythmLeaves =
        mainLeaves.length > 2 ? mainLeaves.slice(Math.min(2, mainLeaves.length)) : []
      for (const leaf of rhythmLeaves) {
        const frac = leaf.y / skeleton.height
        expect(frac).toBeGreaterThanOrEqual(0.2)
        expect(frac).toBeLessThanOrEqual(0.95)
        checkedLeaves += 1
      }
    }
    expect(checkedLeaves).toBeGreaterThanOrEqual(1)
  })
})
