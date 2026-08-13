import { describe, expect, it } from "vitest"

import {
  evaluateFlowerRigPoints,
  FLOWER_RIG_IDLE_SWAY,
} from "./flower-rig-math"
import {
  createFlowerPuppetRig,
  type FlowerPuppetRigOptions,
} from "./createFlowerPuppetRig"
import type { FlowerRigIdleSwayConfig } from "./flower-rig.types"

describe("createFlowerPuppetRig", () => {
  it("returns a rig instance with default idleSwayConfig and root", () => {
    const rig = createFlowerPuppetRig()
    expect(rig.idleSwayConfig).toBe(FLOWER_RIG_IDLE_SWAY)
    expect(rig.root).toEqual({ x: 0, y: 0 })
  })

  it("accepts custom idleSwayConfig and stores it as-is", () => {
    const customConfig: FlowerRigIdleSwayConfig = {
      components: [
        { frequencyHz: 1, phaseRadians: 0, weight: 1 },
        { frequencyHz: 2, phaseRadians: 0, weight: 1 },
        { frequencyHz: 3, phaseRadians: 0, weight: 1 },
      ],
      boneAmplitudes: [0.1, 0.2, 0.3, 0.4],
      segmentDamping: [1, 1, 1, 1],
    }
    const rig = createFlowerPuppetRig({ idleSwayConfig: customConfig })
    expect(rig.idleSwayConfig).toBe(customConfig)
  })

  it("accepts custom root and stores it as-is", () => {
    const customRoot = { x: 50, y: 75 }
    const rig = createFlowerPuppetRig({ root: customRoot })
    expect(rig.root).toBe(customRoot)
  })

  describe("rig.evaluate() with reducedMotion: true", () => {
    it("returns exact baked pose with no sway", () => {
      const rig = createFlowerPuppetRig()
      const points = rig.evaluate(4, 1000, true)
      expect(points).toHaveLength(6)
      expect(points[0]).toEqual({ x: 0, y: 0 })
    })

    it("ignores timeMs entirely (bit-identical for all timeMs)", () => {
      const rig = createFlowerPuppetRig()
      const atZero = rig.evaluate(3, 0, true)
      const atEarly = rig.evaluate(3, 123, true)
      const atLate = rig.evaluate(3, 987654, true)
      expect(atEarly).toEqual(atZero)
      expect(atLate).toEqual(atZero)
    })

    it("handles non-finite timeMs (NaN, ±Infinity) without crashing", () => {
      const rig = createFlowerPuppetRig()
      const atNaN = rig.evaluate(3, NaN, true)
      const atPosInf = rig.evaluate(3, Infinity, true)
      const atNegInf = rig.evaluate(3, -Infinity, true)
      expect(atNaN).toHaveLength(6)
      expect(atPosInf).toHaveLength(6)
      expect(atNegInf).toHaveLength(6)
      for (const point of atNaN.concat(atPosInf, atNegInf)) {
        expect(Number.isFinite(point.x)).toBe(true)
        expect(Number.isFinite(point.y)).toBe(true)
      }
    })
  })

  describe("rig.evaluate() with reducedMotion: false", () => {
    it("includes sway offset that changes with time", () => {
      const rig = createFlowerPuppetRig()
      const atZero = rig.evaluate(5, 0, false)
      const atLater = rig.evaluate(5, 500, false)
      expect(atLater).not.toEqual(atZero)
    })

    it("differs from default sway when using custom idleSwayConfig", () => {
      const customConfig: FlowerRigIdleSwayConfig = {
        components: [
          { frequencyHz: 0.1, phaseRadians: 0, weight: 1 },
          { frequencyHz: 0.2, phaseRadians: 0, weight: 1 },
          { frequencyHz: 0.3, phaseRadians: 0, weight: 1 },
        ],
        boneAmplitudes: [0.1, 0.1, 0.1, 0.1],
        segmentDamping: [1, 1, 1, 1],
      }
      const defaultRig = createFlowerPuppetRig()
      const customRig = createFlowerPuppetRig({ idleSwayConfig: customConfig })
      const defaultPoints = defaultRig.evaluate(5, 250, false)
      const customPoints = customRig.evaluate(5, 250, false)
      expect(customPoints).not.toEqual(defaultPoints)
    })
  })

  describe("custom root translation", () => {
    it("translates all six points by the root offset", () => {
      const rootOffset = { x: 100, y: 50 }
      const rigDefault = createFlowerPuppetRig()
      const rigOffset = createFlowerPuppetRig({ root: rootOffset })
      const pointsDefault = rigDefault.evaluate(4, 1000, true)
      const pointsOffset = rigOffset.evaluate(4, 1000, true)
      for (let i = 0; i < 6; i += 1) {
        expect(pointsOffset[i].x).toBeCloseTo(
          pointsDefault[i].x + rootOffset.x,
          10,
        )
        expect(pointsOffset[i].y).toBeCloseTo(
          pointsDefault[i].y + rootOffset.y,
          10,
        )
      }
    })

    it("maintains root point at root offset", () => {
      const rootOffset = { x: -50, y: 200 }
      const rigOffset = createFlowerPuppetRig({ root: rootOffset })
      const points = rigOffset.evaluate(6, 500, false)
      expect(points[0]).toEqual(rootOffset)
    })
  })
})
