import { QUESTION_TYPES } from "@razzoozle/common/constants"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import Prepared from "./Prepared"

const SHAPE_TYPES = ["choice", "boolean", "multiple-select", "poll"]

describe("Prepared", () => {
  it.each(QUESTION_TYPES)("announces %s with its own kind of control", (type) => {
    // Types without answer options report zero, collection types may report some.
    for (const totalAnswers of [0, 4]) {
      const html = renderToStaticMarkup(<Prepared data={{ totalAnswers, questionNumber: 1, type }} />)

      expect(html.includes('data-testid="prepared-slider"')).toBe(type === "slider")
      expect(html.includes('<polygon points="12,3 22,21 2,21"')).toBe(SHAPE_TYPES.includes(type))
    }
  })

  it("keeps the previous preview for payloads without a type", () => {
    const tiles = renderToStaticMarkup(<Prepared data={{ totalAnswers: 2, questionNumber: 1 }} />)
    const slider = renderToStaticMarkup(<Prepared data={{ totalAnswers: 0, questionNumber: 1 }} />)

    expect(tiles).toContain('<polygon points="12,2 22,12 12,22 2,12"')
    expect(slider).toContain('data-testid="prepared-slider"')
  })
})
