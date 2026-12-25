import { describe, expect, it } from "vitest"
import {
  dragEndsInside,
  moveZone,
  nextCoordinateText,
  nudgeZone,
  reducePinKey,
  resizeZone,
  zoneFromPoints,
  zoneTargets,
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

  it("does not push the opposite edge when a resize leaves the picture", () => {
    expect(resizeZone(zone, "se", 2, 2)).toEqual({ x: 0.2, y: 0.2, w: 0.8, h: 0.8 })
    expect(resizeZone(zone, "nw", -2, -2)).toEqual({ x: 0, y: 0, w: 0.4, h: 0.4 })
  })

  it.each([
    ["narrow", { width: 22, height: 80 }],
    ["tiny", { width: 3, height: 3 }],
    ["wide", { width: 300, height: 200 }],
  ])("gives every grip of a %s zone 24px of its own", (_name, box) => {
    const { move, ...grips } = zoneTargets(box)
    const overlap = (a: typeof move, b: typeof move) =>
      a.left < b.left + b.width &&
      b.left < a.left + a.width &&
      a.top < b.top + b.height &&
      b.top < a.top + a.height
    const centre = { left: box.width / 2, top: box.height / 2, width: 0, height: 0 }
    const list = Object.values(grips)

    expect(list).toHaveLength(8)
    for (const [index, grip] of list.entries()) {
      expect([grip.width, grip.height]).toEqual([24, 24])
      expect(overlap(grip, centre)).toBe(false)
      expect(list.slice(index + 1).some((other) => overlap(grip, other))).toBe(false)
    }
    expect(Math.min(move.width, move.height)).toBeGreaterThanOrEqual(24)
  })

  it("counts a drag only when it ends on the picture", () => {
    const picture = { left: 100, top: 50, width: 200, height: 100 }
    const start = { x: 150, y: 100 }
    expect(dragEndsInside({ x: 300, y: 150 }, start, picture)).toBe(true)
    expect(dragEndsInside({ x: 301, y: 100 }, start, picture)).toBe(false)
    expect(dragEndsInside({ x: 150, y: 49 }, start, picture)).toBe(false)
  })

  it("lets a grip beside the picture resize along its own side", () => {
    const picture = { left: 100, top: 50, width: 200, height: 100 }
    const grip = { x: 85, y: 100 }
    expect(dragEndsInside({ x: 83, y: 130 }, grip, picture)).toBe(true)
    expect(dragEndsInside({ x: 60, y: 130 }, grip, picture)).toBe(false)
    expect(dragEndsInside({ x: 85, y: 151 }, grip, picture)).toBe(false)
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

  it("keeps a cleared coordinate field empty and refuses values outside the range", () => {
    expect(nextCoordinateText("", 0, 1)).toEqual({ text: "", value: null, rejected: false })
    expect(nextCoordinateText("0.", 0, 1)).toEqual({ text: "0.", value: 0, rejected: false })
    expect(nextCoordinateText("abc", 0, 1).value).toBeNull()
    expect(nextCoordinateText("0.9", 0, 0.75)).toEqual({ text: "0.9", value: null, rejected: true })
  })

  it("shows the four decimals that are stored", () => {
    expect(nextCoordinateText("0.123456", 0, 1)).toEqual({
      text: "0.1235",
      value: 0.1235,
      rejected: false,
    })
  })
})
