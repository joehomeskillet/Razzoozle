import { describe, expect, it } from "vitest"
import { moveZone, nudgeZone, resizeZone, zoneFromPoints } from "./dropPinGeometry"

const zone = { x: 0.2, y: 0.2, w: 0.2, h: 0.2 }

describe("dropPinGeometry", () => {
  it("clamps a move inside the image", () => {
    expect(moveZone({ x: 0.05, y: 0.1, w: 0.2, h: 0.2 }, -1, 0)).toEqual({
      x: 0,
      y: 0.1,
      w: 0.2,
      h: 0.2,
    })
  })

  it("keeps a resized zone at least 0.01 wide", () => {
    expect(resizeZone(zone, "w", 0.5, 0).w).toBeGreaterThanOrEqual(0.01)
  })

  it("nudges by one percent, and by five percent with alt", () => {
    expect(nudgeZone(zone, "ArrowRight", false, false)?.x).toBeCloseTo(0.21)
    expect(nudgeZone(zone, "ArrowRight", false, true)?.x).toBeCloseTo(0.25)
  })

  it("does not turn a click into a zone", () => {
    expect(zoneFromPoints({ x: 0.2, y: 0.2 }, { x: 0.205, y: 0.2 })).toBeNull()
  })
})
