import { describe, expect, it } from "vitest"
import { questionValidator, quizzReadValidator } from "./quizz"

const base = {
  question: "Frage",
  cooldown: 5,
  time: 20,
}

describe("questionValidator follow-up rules", () => {
  const slider = (min: number, max: number, correct: number, step: number) => {
    const result = questionValidator.safeParse({
      ...base,
      type: "slider",
      min,
      max,
      correct,
      step,
    })

    return result.success ? [] : result.error.issues.map(({ message }) => message)
  }

  it("accepts a decimal slider and values beyond i32", () => {
    expect(slider(0, 5, 2.5, 0.5)).toEqual([])
    expect(slider(2147483648, 2147483650, 2147483649, 1)).toEqual([])
    expect(slider(-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 0, 1)).toEqual([])
  })

  it("rejects a step that is not positive and values the protocol cannot keep exact", () => {
    expect(slider(0, 5, 1, 0)).toEqual(["errors:quizz.sliderStepPositive"])
    expect(slider(0, 5, 1, -0.5)).toEqual(["errors:quizz.sliderStepPositive"])
    expect(slider(0, Number.MAX_SAFE_INTEGER + 1, 1, 1)).toEqual([
      "errors:quizz.sliderBounds",
    ])
  })

  it("accepts an answer beside the step grid and rejects a step beyond the range on save only", () => {
    expect(slider(0, 10, 5, 3)).toEqual([])
    expect(slider(0, 10, 11, 3)).toEqual(["errors:quizz.sliderCorrect"])
    expect(slider(10, 10, 10, 3)).toEqual(["errors:quizz.sliderRange"])
    expect(slider(0, 10, 0, 50)).toEqual(["errors:quizz.sliderStepRange"])
    expect(slider(-0.2, 0.9, 0.4, 0.2)).toEqual([])
    expect(questionValidator.safeParse({ ...base, type: "slider", min: 0, max: 10, correct: 5.5 }).success)
      .toBe(true)
    expect(quizzReadValidator.safeParse({
      subject: "Alt",
      questions: [{ ...base, type: "slider", min: 0, max: 10, correct: 0, step: 50 }],
    }).success).toBe(true)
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
      expect(decimals.error.issues.some((issue) => issue.message === "errors:quizz.mathematikDecimalsRange")).toBe(
        true,
      )
    }
    if (!tolerance.success) {
      expect(
        tolerance.error.issues.some((issue) => issue.message === "errors:quizz.mathematikToleranceNegative"),
      ).toBe(true)
    }
  })

  it("keeps the coordinate space of drop-pin zones in the parsed question", () => {
    const pin = {
      ...base,
      type: "drop-pin",
      media: { type: "image", url: "/media/karte.webp" },
      hotspots: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
    }
    expect(questionValidator.parse({ ...pin, hotspotSpace: "image" }).hotspotSpace).toBe("image")
    expect(questionValidator.safeParse({ ...pin, hotspotSpace: "px" }).success).toBe(false)
    expect(questionValidator.parse({ ...base, type: "confidence", hotspotSpace: "image" }))
      .not.toHaveProperty("hotspotSpace")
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
      expect(empty.error.issues.some((issue) => issue.message === "errors:quizz.answerEmpty")).toBe(
        true,
      )
    }
    if (!blank.success) {
      expect(blank.error.issues.some((issue) => issue.message === "errors:quizz.answerEmpty")).toBe(
        true,
      )
    }
  })
})
