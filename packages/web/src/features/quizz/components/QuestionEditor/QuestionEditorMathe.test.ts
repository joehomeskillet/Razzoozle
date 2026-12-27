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
    expect(parseMatheTolerance("-0.1")).toEqual({ value: -0.1, error: "negative" })
    expect(parseMatheTolerance("0")).toEqual({ value: 0, error: null })
  })

  it.each([parseMatheCorrect, parseMatheTolerance])("takes decimal numbers only (%o)", (parse) => {
    for (const [raw, value] of [["12", 12], [" 0.75 ", 0.75], [".5", 0.5], ["3.", 3], ["+2", 2]] as const) {
      expect(parse(raw)).toEqual({ value, error: null })
    }
    for (const raw of ["0x10", "0b11", "0o7", "1e3", "Infinity", ".", "-", "1.2.3", "1 000"]) {
      expect(parse(raw)).toEqual({ value: undefined, error: "required" })
    }
  })

  it("allows empty decimals and only the range 0 through 6", () => {
    expect(parseMatheDecimals("")).toEqual({ value: undefined, error: null })
    expect(parseMatheDecimals("6")).toEqual({ value: 6, error: null })
    expect(parseMatheDecimals("7")).toEqual({ value: 7, error: "range" })
    expect(parseMatheDecimals("2.5")).toEqual({ value: -1, error: "range" })
  })
})
