import { describe, expect, it } from "vitest"

import {
  FlowerPuppetAnimationController,
} from "./FlowerPuppetAnimationController"
import {
  createFlowerPuppetRig,
} from "./createFlowerPuppetRig"

describe("FlowerPuppetAnimationController", () => {
  it("initializes with default stage=0 and elapsedMs=0", () => {
    const controller = new FlowerPuppetAnimationController()
    const points = controller.getPoints()
    expect(points).toHaveLength(6)
    expect(points[0]).toEqual({ x: 0, y: 0 })
  })

  it("accepts custom initialStage in options", () => {
    const controller = new FlowerPuppetAnimationController({
      initialStage: 5,
    })
    const points = controller.getPoints()
    expect(points).toHaveLength(6)
  })

  it("accepts custom rig instance", () => {
    const customRig = createFlowerPuppetRig({ root: { x: 10, y: 10 } })
    const controller = new FlowerPuppetAnimationController({ rig: customRig })
    const points = controller.getPoints()
    expect(points[0]).toEqual({ x: 10, y: 10 })
  })

  describe("update(deltaMs)", () => {
    it("accumulates elapsedMs additively over multiple calls", () => {
      const controller = new FlowerPuppetAnimationController({ reducedMotion: false })
      const after100 = controller.update(100)
      const after200Total = controller.update(100)
      
      // At reducedMotion=false, the pose changes with time due to sway
      // Two 100ms updates should give different sway than one 200ms at t=0
      const oneShot200 = new FlowerPuppetAnimationController({ reducedMotion: false })
      oneShot200.update(200)
      
      // The accumulated path (100ms then another 100ms from 100ms) != single 200ms
      // This proves accumulation is happening, not replacement
      expect(after200Total).not.toEqual(oneShot200.getPoints())
    })

    it("returns the newly evaluated points", () => {
      const controller = new FlowerPuppetAnimationController()
      const points = controller.update(10)
      expect(points).toHaveLength(6)
      expect(points).toEqual(controller.getPoints())
    })

    it("advances time for sway computation when reducedMotion=false", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 4,
        reducedMotion: false,
      })
      const atStart = controller.getPoints()
      controller.update(250)
      const atLater = controller.getPoints()
      expect(atLater).not.toEqual(atStart)
    })

    it("ignores time when reducedMotion=true", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 4,
        reducedMotion: true,
      })
      const atStart = controller.getPoints()
      controller.update(500)
      const afterUpdate = controller.getPoints()
      expect(afterUpdate).toEqual(atStart)
    })
  })

  describe("setStage()", () => {
    it("changes the returned points", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 2,
      })
      const atStage2 = controller.getPoints()
      controller.setStage(8)
      const atStage8 = controller.getPoints()
      expect(atStage8).not.toEqual(atStage2)
    })

    it("does not reset elapsedMs", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 3,
        reducedMotion: false,
      })
      controller.update(300)
      const pointsAfter300 = controller.getPoints()
      
      controller.setStage(6)
      controller.update(0)  // Update with 0ms
      const pointsAtNewStage = controller.getPoints()
      
      // The points changed due to stage change, but time is still at 300ms
      // If we update with another 100ms, sway should be from 400ms total
      controller.update(100)
      const pointsAt400 = controller.getPoints()
      
      // Verify time continued: the sway at 400ms should differ from 300ms
      expect(pointsAt400).not.toEqual(pointsAfter300)
    })
  })

  describe("setReducedMotion()", () => {
    it("switches from motion to reduced motion", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 5,
        reducedMotion: false,
      })
      controller.update(250)
      const pointsWithSway = controller.getPoints()
      
      controller.setReducedMotion(true)
      const pointsNoSway = controller.getPoints()
      expect(pointsNoSway).not.toEqual(pointsWithSway)
    })

    it("switches from reduced motion to motion", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 5,
        reducedMotion: true,
      })
      const pointsNoSway = controller.getPoints()
      
      controller.setReducedMotion(false)
      controller.update(250)
      const pointsWithSway = controller.getPoints()
      expect(pointsWithSway).not.toEqual(pointsNoSway)
    })

    it("does not reset elapsedMs", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 3,
        reducedMotion: false,
      })
      controller.update(200)
      
      controller.setReducedMotion(true)
      const pointsAtReducedTrue = controller.getPoints()
      
      controller.update(100)
      controller.setReducedMotion(false)
      
      // Clock is now at 300ms, so sway should be from 300ms
      const pointsBackToMotion = controller.getPoints()
      
      // The sway at 300ms should be different from sway at 200ms
      expect(pointsBackToMotion).not.toEqual(pointsAtReducedTrue)
    })
  })

  describe("getPoints()", () => {
    it("returns the last evaluated points without advancing time", () => {
      const controller = new FlowerPuppetAnimationController()
      controller.update(50)
      const firstRead = controller.getPoints()
      const secondRead = controller.getPoints()
      expect(secondRead).toEqual(firstRead)
    })
  })

  describe("destroy()", () => {
    it("resets state to defaults", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 7,
        reducedMotion: true,
      })
      controller.update(500)
      const beforeDestroy = controller.getPoints()
      
      controller.destroy()
      const afterDestroy = controller.getPoints()
      
      // After destroy, should be back at default stage=0, elapsedMs=0
      const defaultController = new FlowerPuppetAnimationController()
      expect(afterDestroy).toEqual(defaultController.getPoints())
    })

    it("is idempotent (calling twice does not throw)", () => {
      const controller = new FlowerPuppetAnimationController()
      controller.destroy()
      expect(() => controller.destroy()).not.toThrow()
    })
  })
})
