import { describe, expect, it } from "vitest"
import { sliderNearestTarget } from "./slider"

describe("sliderNearestTarget", () => {
  it("names the nearest value a player can select", () => {
    expect(sliderNearestTarget(0, 10, 5, 3)).toBe(6)
    expect(sliderNearestTarget(1, 10, 5, 3)).toBe(4)
    expect(sliderNearestTarget(0, 1, 0.34, 0.1)).toBe(0.3)
    expect(sliderNearestTarget(0, 10, 5.4)).toBe(5)
  })

  it("stays below the maximum when the last step does not reach it", () => {
    expect(sliderNearestTarget(0, 10, 10, 4)).toBe(8)
    expect(sliderNearestTarget(0, 0.3, 0.29, 0.1)).toBe(0.3)
  })

  it("has nothing to suggest for a target on the grid", () => {
    expect(sliderNearestTarget(0, 10, 6, 3)).toBeUndefined()
    expect(sliderNearestTarget(-0.2, 0.9, 0.4, 0.2)).toBeUndefined()
    expect(sliderNearestTarget(0, 0.3, 0.3, 0.1)).toBeUndefined()
    expect(sliderNearestTarget(0, 5, 2.5)).toBeUndefined()
  })

  it("leaves real errors to the validators", () => {
    expect(sliderNearestTarget(0, 10, 11, 3)).toBeUndefined()
    expect(sliderNearestTarget(0, 10, -1, 3)).toBeUndefined()
    expect(sliderNearestTarget(10, 0, 5, 3)).toBeUndefined()
    expect(sliderNearestTarget(0, 10, 5, 0)).toBeUndefined()
  })
})
