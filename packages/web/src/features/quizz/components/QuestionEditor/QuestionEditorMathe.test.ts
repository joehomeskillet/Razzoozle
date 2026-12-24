import { describe, expect, it } from "vitest"
import {
  parseMatheCorrect,
  parseMatheDecimals,
  parseMatheTolerance,
} from "./QuestionEditorMathe"

describe("mathe field parsers", () => {
  it("keeps an empty correct answer empty and required", () => {
    expect(parseMatheCorrect("")).toEqual({ value: undefined, error: "required" })
    expect(parseMatheCorrect("1.5")).toEqual({ value: 1.5, error: null })
  })

  it("rejects a negative tolerance and keeps zero", () => {
    expect(parseMatheTolerance("-0.1")).toEqual({ value: undefined, error: "negative" })
    expect(parseMatheTolerance("0")).toEqual({ value: 0, error: null })
  })

  it("allows empty decimals and only the range 0 through 6", () => {
    expect(parseMatheDecimals("")).toEqual({ value: undefined, error: null })
    expect(parseMatheDecimals("6")).toEqual({ value: 6, error: null })
    expect(parseMatheDecimals("7")).toEqual({ value: undefined, error: "range" })
    expect(parseMatheDecimals("2.5")).toEqual({ value: undefined, error: "range" })
  })
})
