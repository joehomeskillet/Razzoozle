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

  it("lets the question rise in only where it is shown first", () => {
    const answers = renderToStaticMarkup(<QuestionStage question="Welche Stadt?" />)
    const first = renderToStaticMarkup(
      <QuestionStage animateQuestion question="Welche Stadt?" />,
    )

    const heading = (html: string) => /<h2[^>]*>/.exec(html)?.[0]
    expect(heading(first)).toContain("opacity:0")
    expect(heading(answers)).not.toContain("opacity:0")
  })

  it("uses named phone grid utilities instead of arbitrary templates when media is shown", () => {
    const html = renderToStaticMarkup(
      <QuestionStage
        fitContent
        mediaType="image"
        question="Welche Stadt?"
        media={<img src="city.png" alt="Stadt" />}
      />,
    )

    expect(html).toContain("max-sm:grid-cols-stage-media")
    expect(html).toContain("max-sm:grid-rows-stage-media")
    expect(html).not.toContain("grid-cols-[")
    expect(html).not.toContain("grid-rows-[")
    // Chrome 100 drops :has() rules, the picture would have no height there.
    expect(html).not.toContain("has-[")
  })

  it("gives a HUD with an answer counter its own row on phones", () => {
    const html = renderToStaticMarkup(
      <QuestionStage
        fitContent
        wideHud
        mediaType="image"
        question="Welche Stadt?"
        media={<img src="city.png" alt="Stadt" />}
      />,
    )

    expect(html).not.toContain("max-sm:grid")
    expect(html).not.toContain("max-sm:contents")
  })
})
