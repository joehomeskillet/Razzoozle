import Markdown from "@razzoozle/web/components/Markdown"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import AnswerButton from "./AnswerButton"

const classOf = (html: string) => /^<\w+[^>]*class="([^"]*)"/.exec(html)![1]

describe("AnswerButton", () => {
  it("is named by letter and Markdown answer text, not by the letter alone", () => {
    const html = renderToStaticMarkup(
      <AnswerButton colorIndex={1} onClick={vi.fn()}>
        <Markdown>{"**Bern** am Fluss"}</Markdown>
      </AnswerButton>,
    )

    // An aria-label on the button would replace the rendered answer text.
    expect(/<button[^>]*>/.exec(html)![0]).not.toContain("aria-label")
    expect(html).toContain('role="img" aria-label="B"')
    expect(html).toContain("<strong>Bern</strong> am Fluss")
    // Only the shape is decorative. The computed name itself is checked in a real
    // browser in stageBounds.spec.ts.
    expect(html.replace(/<svg.*?<\/svg>/, "")).not.toContain("aria-hidden")
  })

  it("keeps the letter in the name when a caller only passes a label", () => {
    const html = renderToStaticMarkup(
      <AnswerButton label="C">
        <Markdown>Basel</Markdown>
      </AnswerButton>,
    )

    expect(html).toContain('role="img" aria-label="C"')
    expect(html).not.toContain("<svg")
  })

  it("lets the padding of tappable and revealed tiles follow the window height", () => {
    const tappable = renderToStaticMarkup(
      <AnswerButton colorIndex={0} onClick={vi.fn()}>
        A
      </AnswerButton>,
    )
    const reveal = renderToStaticMarkup(
      <AnswerButton colorIndex={0} correct>
        A
      </AnswerButton>,
    )

    for (const html of [tappable, reveal]) {
      expect(classOf(html)).toContain("lg:py-[clamp(0.75rem,2vh,2.5rem)]")
      expect(classOf(html)).not.toContain("lg:py-10")
    }
  })

  it("keeps the colour of the right tile on the stage and marks it with a frame and a check", () => {
    const html = renderToStaticMarkup(<AnswerButton colorIndex={2} correct>Genf</AnswerButton>)

    expect(classOf(html).split(" ")).toEqual(expect.arrayContaining(["bg-answer-3", "text-answer-text", "border-[0.36rem]", "border-ink"]))
    expect(html).toContain("lucide-check")
    expect(html).not.toContain("lucide-x")
  })

  it("takes fill and frame from a wrong tile on the stage and crosses it out", () => {
    const html = renderToStaticMarkup(<AnswerButton colorIndex={2} muted>Genf</AnswerButton>)

    expect(classOf(html).split(" ")).toEqual(expect.arrayContaining(["border-transparent", "text-ink-subtle"]))
    expect(classOf(html)).not.toMatch(/(^| )bg-/)
    expect(html).toContain("lucide-x")
    expect(html).not.toContain("lucide-check")
  })

  it("keeps a locked tile of a player filled and without a verdict", () => {
    const html = renderToStaticMarkup(<AnswerButton colorIndex={2} muted disabled onClick={vi.fn()}>Genf</AnswerButton>)

    expect(classOf(html).split(" ")).toEqual(expect.arrayContaining(["bg-surface-3", "text-ink-muted"]))
    expect(html).not.toMatch(/lucide-(x|check)/)
  })

  it("keeps the tile label readable without a drop-shadow filter", () => {
    const html = renderToStaticMarkup(
      <AnswerButton colorIndex={0}>Antwort</AnswerButton>,
    )
    // Label and shape icon alike.
    expect(html).toContain("<svg")
    expect(html).not.toContain("drop-shadow")
    expect(classOf(html)).toContain("text-answer-text")
  })
})
