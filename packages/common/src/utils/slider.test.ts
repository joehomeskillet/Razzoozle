import { describe, expect, it } from "vitest"
import { questionReadValidator, questionValidator } from "../validators/quizz"
import cases from "../validators/__fixtures__/slider-cases.json"
import { sliderNearestTarget, sliderTolerance, sliderToleranceRange } from "./slider"
import type { SliderPrecision } from "./slider"

describe("sliderToleranceRange", () => {
  it.each([
    [100, 26, 1, "exact", 26, 26],
    [10, 10, 3, "exact", 9, 9],
    [100, 26, 3, "rough", 18, 36],
    [100, 26, undefined, undefined, 21, 31],
  ] as const)("accepted_range_names_selectable_values (%#)", (max, correct, step, mode, minResult, maxResult) => {
    expect(sliderToleranceRange(0, max, correct, step, mode)).toEqual({ min: minResult, max: maxResult })
  })

  it.each(cases)("slider_precision_matches_shared_cases: $name", ({ slider, tolerance, accepted, rejected }) => {
    const { min, max, correct, step, precision } = slider
    const mode = precision as SliderPrecision | undefined
    expect(sliderTolerance({ min, max, correct, step, precision: mode })).toBeCloseTo(tolerance, 12)
    const range = sliderToleranceRange(min, max, correct, step, mode)
    if (!range) throw new Error("Expected a valid slider range")
    const contains = (value: number) => range.min <= value && value <= range.max
    expect(accepted.every(contains)).toBe(true)
    expect(rejected.some(contains)).toBe(false)
    expect(range).toEqual({ min: accepted[0], max: accepted.at(-1) })
  })

  it("old_slider_scores_unchanged", () => {
    expect(sliderToleranceRange(0, 100, 26)).toEqual({ min: 21, max: 31 })
    expect(sliderToleranceRange(0, 100, 20, 10)).toEqual({ min: 10, max: 30 })
  })
})

describe("slider precision validation", () => {
  const timings = { cooldown: 5, time: 20 }
  const slider = { ...timings, question: "Guess", type: "slider", min: 0, max: 100, correct: 26 }
  const choice = { ...timings, question: "Pick", type: "choice", answers: ["A", "B"], solutions: [1] }

  it("slider_precision_is_validated_and_retained_only_for_sliders", () => {
    for (const validator of [questionValidator, questionReadValidator]) {
      expect(validator.safeParse({ ...slider, precision: "very" }).success).toBe(false)
      for (const precision of ["exact", "rough"]) {
        expect(validator.parse({ ...slider, precision })).toHaveProperty("precision", precision)
      }
      expect(validator.parse(slider)).not.toHaveProperty("precision")
      expect(validator.parse({ ...choice, precision: "very" })).not.toHaveProperty("precision")
    }
  })
})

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
