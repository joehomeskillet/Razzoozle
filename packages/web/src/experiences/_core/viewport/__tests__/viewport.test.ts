import { describe, expect, it } from "vitest"
import {
  computeVisibleLogicalRect,
  fitLogicalViewport,
} from "../viewport"

describe("core viewport", () => {
  it("cover-fits: fills the screen, crops the wider axis", () => {
    const t = fitLogicalViewport(960, 540, 1920, 1080)
    expect(t.scale).toBeCloseTo(0.5)
    expect(t.offsetX).toBeCloseTo(0)
    expect(t.offsetY).toBeCloseTo(0)
    // 4:3 host: vertical fit dominates, horizontal crop
    const crop = fitLogicalViewport(800, 600, 1920, 1080)
    expect(crop.scale).toBeCloseTo(600 / 1080)
    expect(crop.offsetX).toBeLessThan(0)
    expect(crop.offsetY).toBeCloseTo(0)
  })

  it("visible logical rect equals the cropped inner band", () => {
    const t = fitLogicalViewport(800, 600, 1920, 1080)
    const rect = computeVisibleLogicalRect(t)
    expect(rect.y).toBeCloseTo(0)
    expect(rect.height).toBeCloseTo(1080)
    expect(rect.width).toBeCloseTo(800 / t.scale)
    expect(rect.x).toBeCloseTo((1920 - rect.width) / 2)
  })

  it("guards degenerate screen sizes to >= 1px", () => {
    const t = fitLogicalViewport(0, 0, 100, 100)
    expect(t.screen).toEqual({ width: 1, height: 1 })
    expect(t.scale).toBeGreaterThan(0)
  })
})
