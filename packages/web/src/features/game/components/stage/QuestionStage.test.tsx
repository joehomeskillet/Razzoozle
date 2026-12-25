import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { QuestionStage } from "./QuestionStage"

describe("QuestionStage", () => {
  it("reserves three lines for a short question with two Markdown line breaks", () => {
    const withSpaces = renderToStaticMarkup(
      <QuestionStage fitContent question={"Erste  \nZweite  \nDritte"} />,
    )
    const withBackslashes = renderToStaticMarkup(
      <QuestionStage fitContent question={"A\\\nB\\\nC"} />,
    )
    const twoLineQuestion = renderToStaticMarkup(
      <QuestionStage fitContent question={"Erste  \nZweite"} />,
    )

    expect(withSpaces).toContain("min-h-24 md:min-h-30")
    expect(withBackslashes).toContain("min-h-24 md:min-h-30")
    expect(twoLineQuestion).toContain("min-h-16 md:min-h-24")
  })

  it("uses named phone grid utilities instead of arbitrary templates when media is shown", () => {
    const html = renderToStaticMarkup(
      <QuestionStage
        fitContent
        question="Welche Stadt?"
        media={<img src="city.png" alt="Stadt" />}
      />,
    )

    expect(html).toContain("max-sm:grid-cols-stage-media")
    expect(html).toContain("max-sm:grid-rows-stage-media")
    expect(html).not.toContain("grid-cols-[")
    expect(html).not.toContain("grid-rows-[")
  })
})
