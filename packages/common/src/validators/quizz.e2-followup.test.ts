import { describe, expect, it } from "vitest"
import { questionValidator } from "./quizz"

const base = {
  question: "Frage",
  cooldown: 5,
  time: 20,
}

describe("questionValidator follow-up rules", () => {
  it("rejects a slider outside i32 and a zero step", () => {
    const overflow = questionValidator.safeParse({
      ...base,
      type: "slider",
      min: 2147483648,
      max: 2147483650,
      correct: 2147483649,
      step: 1,
    })
    const zero = questionValidator.safeParse({
      ...base,
      type: "slider",
      min: 0,
      max: 5,
      correct: 1,
      step: 0,
    })
    const edge = questionValidator.safeParse({
      ...base,
      type: "slider",
      min: -2147483648,
      max: 2147483647,
      correct: 0,
      step: 1,
    })
    expect(overflow.success).toBe(false)
    expect(zero.success).toBe(false)
    expect(edge.success).toBe(true)
    if (!overflow.success) {
      expect(overflow.error.issues.some((issue) => issue.message === "errors:quizz.sliderBounds")).toBe(
        true,
      )
    }
    if (!zero.success) {
      expect(zero.error.issues.some((issue) => issue.message === "errors:quizz.sliderInteger")).toBe(
        true,
      )
    }
  })

  it("rejects a decimal slider", () => {
    const result = questionValidator.safeParse({
      ...base,
      type: "slider",
      min: 0,
      max: 5,
      correct: 2.5,
      step: 0.5,
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.message === "errors:quizz.sliderInteger")).toBe(
        true,
      )
    }
  })

  it("rejects an out-of-range decimal count and a negative tolerance", () => {
    const decimals = questionValidator.safeParse({
      ...base,
      type: "mathematik",
      correct: 1,
      tolerance: 0,
      decimals: 7,
    })
    const tolerance = questionValidator.safeParse({
      ...base,
      type: "mathematik",
      correct: 1,
      tolerance: -1,
      decimals: 2,
    })
    expect(decimals.success).toBe(false)
    expect(tolerance.success).toBe(false)
    if (!decimals.success) {
      expect(decimals.error.issues.some((issue) => issue.message === "errors:quizz.matheDecimals")).toBe(
        true,
      )
    }
    if (!tolerance.success) {
      expect(
        tolerance.error.issues.some((issue) => issue.message === "errors:quizz.matheTolerance"),
      ).toBe(true)
    }
  })

  it("allows omitted decimals and requires one micro-lesson line", () => {
    const math = questionValidator.safeParse({
      ...base,
      type: "mathematik",
      correct: 1,
      tolerance: 0,
    })
    const lesson = questionValidator.safeParse({
      ...base,
      type: "micro-lesson",
      answers: ["Ein Satz"],
    })
    const empty = questionValidator.safeParse({
      ...base,
      type: "micro-lesson",
    })
    const blank = questionValidator.safeParse({
      ...base,
      type: "micro-lesson",
      answers: [" "],
    })
    const confidence = questionValidator.safeParse({
      ...base,
      type: "confidence",
    })
    expect(math.success).toBe(true)
    expect(lesson.success).toBe(true)
    expect(empty.success).toBe(false)
    expect(blank.success).toBe(false)
    expect(confidence.success).toBe(true)
    if (!empty.success) {
      expect(empty.error.issues.some((issue) => issue.message === "errors:quizz.microLessonEmpty")).toBe(
        true,
      )
    }
    if (!blank.success) {
      expect(blank.error.issues.some((issue) => issue.message === "errors:quizz.microLessonEmpty")).toBe(
        true,
      )
    }
  })
})
