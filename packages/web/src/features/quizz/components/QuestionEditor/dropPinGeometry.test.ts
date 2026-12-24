import { describe, expect, it } from "vitest"
import {
  handleAtPoint,
  hitTestZone,
  moveZone,
  nextCoordinateText,
  nudgeZone,
  reducePinKey,
  resizeHandlePx,
  resizeZone,
  zoneFromPoints,
  zonesAfterAdd,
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

  it("adds one zone when nothing is stored yet", () => {
    expect(zonesAfterAdd([])).toHaveLength(1)
    expect(zonesAfterAdd([zone])).toHaveLength(2)
  })

  it("keeps the centre of a 22px zone as a move target", () => {
    expect(resizeHandlePx(22, 80)).toBeLessThan(11)
    expect(handleAtPoint(22, 80, 11, 40)).toBe("move")
  })

  it("holds arrow keys as a draft until enter and drops them on escape", () => {
    const saved = [zone]
    const nudged = reducePinKey({ saved, draft: null }, 0, "ArrowRight", false, false)
    expect(nudged.saved).toEqual(saved)
    expect(nudged.draft?.[0]?.x).toBeCloseTo(0.21)
    const discarded = reducePinKey(nudged, 0, "Escape", false, false)
    expect(discarded.draft).toBeNull()
    expect(discarded.saved).toEqual(saved)
    const committed = reducePinKey(nudged, 0, "Enter", false, false)
    expect(committed.draft).toBeNull()
    expect(committed.saved[0]?.x).toBeCloseTo(0.21)
  })

  it("does not store a keyboard nudge of the display placeholder until enter", () => {
    const nudged = reducePinKey({ saved: [], draft: null }, 0, "ArrowRight", false, false)
    expect(nudged.saved).toEqual([])
    expect(nudged.draft).not.toBeNull()
    const discarded = reducePinKey(nudged, 0, "Escape", false, false)
    expect(discarded.saved).toEqual([])
    expect(discarded.draft).toBeNull()
  })

  it("keeps a cleared coordinate field empty", () => {
    expect(nextCoordinateText("")).toEqual({ text: "", value: null })
    expect(nextCoordinateText("0.")).toEqual({ text: "0.", value: 0 })
    expect(nextCoordinateText("abc").value).toBeNull()
  })
})
