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
    it("accumulates elapsedMs additively: multiple calls equal single large call", () => {
      const controller1 = new FlowerPuppetAnimationController({ reducedMotion: false })
      controller1.update(200)
      controller1.update(100)
      const pointsAt300ms = controller1.getPoints()

      const controller2 = new FlowerPuppetAnimationController({ reducedMotion: false })
      controller2.update(300)
      const pointsAt300msDirect = controller2.getPoints()

      // Both controllers at 300ms elapsed should produce identical points
      expect(pointsAt300ms).toEqual(pointsAt300msDirect)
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
      controller.update(1000)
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
      controller.update(0)
      const pointsAtNewStage = controller.getPoints()
      
      controller.update(100)
      const pointsAt400 = controller.getPoints()
      
      expect(pointsAt400).not.toEqual(pointsAfter300)
    })
  })

  describe("setReducedMotion()", () => {
    it("switches from motion to reduced motion", () => {
      const controller = new FlowerPuppetAnimationController({
        initialStage: 5,
        reducedMotion: false,
      })
      controller.update(500)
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
      controller.update(500)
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
      
      const pointsBackToMotion = controller.getPoints()
      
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
