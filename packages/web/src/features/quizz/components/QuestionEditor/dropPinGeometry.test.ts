import { describe, expect, it } from "vitest"
import {
  hitTestZone,
  moveZone,
  nudgeZone,
  resizeZone,
  zoneFromPoints,
  zonesAfterDraw,
} from "./dropPinGeometry"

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

  it("keeps the opposite edge when a resize passes the minimum", () => {
    const next = resizeZone(zone, "w", 0.5, 0)
    expect(next.w).toBeGreaterThanOrEqual(0.01)
    expect(next.x + next.w).toBeCloseTo(zone.x + zone.w)
  })

  it("keeps the centre of a narrow zone movable on touch", () => {
    const narrow = { x: 0.1, y: 0.1, w: 0.022, h: 0.2 }
    const hit = hitTestZone([narrow], { x: 0.111, y: 0.2 }, 1000, 1000, true)
    expect(hit?.handle).toBe("move")
  })

  it("appends a drawn zone when one was already stored at the default square", () => {
    const stored = { x: 0.25, y: 0.25, w: 0.25, h: 0.25 }
    const drawn = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }
    expect(zonesAfterDraw([stored], drawn)).toEqual([stored, drawn])
    expect(zonesAfterDraw([], drawn)).toEqual([drawn])
  })

  it("nudges by one percent, and by five percent with alt", () => {
    expect(nudgeZone(zone, "ArrowRight", false, false)?.x).toBeCloseTo(0.21)
    expect(nudgeZone(zone, "ArrowRight", false, true)?.x).toBeCloseTo(0.25)
  })

  it("does not turn a click into a zone", () => {
    expect(zoneFromPoints({ x: 0.2, y: 0.2 }, { x: 0.205, y: 0.2 })).toBeNull()
  })
})
