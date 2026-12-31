import { MEDIA_TYPES } from "@razzoozle/common/constants"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import Question from "../states/Question"
import { QuestionStage } from "./QuestionStage"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe("QuestionStage", () => {
  it("renders the preview image and timer before the image loads", () => {
    const html = renderToStaticMarkup(
      <Question data={{
        question: "Welche Stadt?",
        cooldown: 5,
        media: { type: MEDIA_TYPES.IMAGE, url: "/city.png" },
      }} />,
    )

    expect(html).toContain('alt="Welche Stadt?"')
    expect(html).toContain('src="/city.png"')
    expect(html).toContain('role="timer"')
  })

  it.each([
    [MEDIA_TYPES.IMAGE, true, false],
    [MEDIA_TYPES.VIDEO, true, true],
    [MEDIA_TYPES.AUDIO, false, false],
  ])("reserves the fitting stage's media height for %s", (type, visual, tallerOnPhone) => {
    const html = renderToStaticMarkup(
      <QuestionStage
        fitContent
        question="Welche Stadt?"
        media={<QuestionMedia media={{ type, url: "/media" }} />}
      />,
    )

    expect(html.includes("min-h-24")).toBe(visual)
    expect(html.includes("max-sm:min-h-32")).toBe(tallerOnPhone)
    expect(html).not.toContain("has-[")
  })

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

  it("shares a row with the answer counter only on low player screens", () => {
    const html = renderToStaticMarkup(
      <QuestionStage
        fitContent
        wideHud
        mediaType="image"
        question="Welche Stadt?"
        media={<img src="city.png" alt="Stadt" />}
      />,
    )

    expect(html).not.toContain(" max-sm:grid")
    expect(html).toContain("[@media(height&lt;40rem)]:max-sm:grid-cols-stage-media-low")
    expect(html).not.toContain("max-sm:contents")
  })

  it("shares row 1 with the timer on low phones without media and leaves space above the answers", () => {
    const html = renderToStaticMarkup(
      <QuestionStage
        fitContent
        question="Bestimme die Wortarten."
        hud={<div role="timer">60</div>}
      >
        <div>Antworten</div>
      </QuestionStage>,
    )

    expect(html).toContain("max-sm:[@media(height&lt;42rem)]:grid-cols-stage-media")
    expect(html).toContain("max-sm:[@media(height&lt;42rem)]:contents")
    expect(html).toContain("-mt-1 w-full overflow-y-auto pt-1")
  })
})
