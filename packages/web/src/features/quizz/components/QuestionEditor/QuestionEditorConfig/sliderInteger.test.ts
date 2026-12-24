import { describe, expect, it } from "vitest"
import { parseSliderInteger, parseSliderStep } from "./index"

describe("slider integer parsers", () => {
  it("keeps an empty field empty and rejects decimals", () => {
    expect(parseSliderInteger("")).toBeUndefined()
    expect(parseSliderInteger("2")).toBe(2)
    expect(parseSliderInteger("2.5")).toBe("reject")
    expect(parseSliderInteger("-3")).toBe(-3)
  })

  it("rejects a step that is not a positive integer", () => {
    expect(parseSliderStep("1")).toBe(1)
    expect(parseSliderStep("0")).toBe("reject")
    expect(parseSliderStep("0.5")).toBe("reject")
    expect(parseSliderStep("")).toBeUndefined()
  })
})
