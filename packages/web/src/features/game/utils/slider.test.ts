import { describe, expect, it } from "vitest"
import { sliderMidpoint } from "./slider"

describe("sliderMidpoint", () => {
  it("keeps whole numbers for whole-number steps", () => {
    expect(sliderMidpoint(0, 100, 1)).toBe(50)
    expect(sliderMidpoint(1, 10)).toBe(6)
    expect(sliderMidpoint(0, 50, 10)).toBe(25)
  })

  it("stays inside the range and on the grid for decimal steps", () => {
    expect(sliderMidpoint(0, 1, 0.5)).toBe(0.5)
    expect(sliderMidpoint(0.25, 0.75, 0.25)).toBe(0.5)
    expect(sliderMidpoint(0, 0.6, 0.1)).toBe(0.3)
  })

  it("keeps steps finer than ten decimals", () => {
    expect(sliderMidpoint(1e-11, 3e-11, 1e-11)).toBe(2e-11)
    expect(sliderMidpoint(0, 5e-12, 2.5e-12)).toBe(2.5e-12)
    expect(sliderMidpoint(1e-120, 3e-120, 1e-120)).toBeGreaterThanOrEqual(1e-120)
  })
})
