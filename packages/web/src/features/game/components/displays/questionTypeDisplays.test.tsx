import { describe, it, expect, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { GameAudienceContext } from "@razzoozle/web/features/game/audience"
import type { QuestionTypeDisplay, ResponsesDisplayProps } from "./questionTypeDisplays"
import {
  QUESTION_TYPE_DISPLAYS,
  resolveDisplay,
} from "./questionTypeDisplays"

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({
    container: () => ({}),
    item: () => ({}),
    spring: {},
    reduced: false,
  }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => typeof fallback === "string" ? fallback : key }),
}))

// MUI-02d registered the ten extracted display types (WP-01 scaffolded the
// registry empty). This list is the single source of truth for what
// "registered" means below — a type NOT in it must fall through to the
// caller-provided fallback, never crash or silently render nothing.
const REGISTERED_TYPES = [
  "type-answer",
  "sentence-builder",
  "brainstorm",
  "slider",
  "mathematik",
  "wortarten",
  "fill-blank",
  "matching",
  "drop-pin",
  "word-cloud",
  "sequencing",
  "choice",
  "boolean",
  "poll",
  "multiple-select",
] as const

describe("questionTypeDisplays", () => {
  it("QUESTION_TYPE_DISPLAYS has an entry for every MUI-02d registered type", () => {
    for (const type of REGISTERED_TYPES) {
      expect(QUESTION_TYPE_DISPLAYS[type], `missing entry for "${type}"`).toBeTypeOf(
        "function",
      )
    }
  })

  it("QUESTION_TYPE_DISPLAYS should be Partial<Record<QuestionTypeKey, QuestionTypeDisplay>>", () => {
    expect(typeof QUESTION_TYPE_DISPLAYS).toBe("object")
  })

  it("resolveDisplay should return the fallback when type is undefined", () => {
    const fallback: QuestionTypeDisplay = () => null
    const result = resolveDisplay(undefined, fallback)
    expect(result).toBe(fallback)
  })

  it("resolveDisplay should return the registered entry for sequencing", () => {
    const fallback: QuestionTypeDisplay = () => null
    const result = resolveDisplay("sequencing", fallback)
    expect(result).not.toBe(fallback)
    expect(result).toBe(QUESTION_TYPE_DISPLAYS.sequencing)
  })

  it("resolveDisplay should return the registered entry for a known type", () => {
    const fallback: QuestionTypeDisplay = () => null
    const result = resolveDisplay("choice", fallback)
    expect(result).not.toBe(fallback)
    expect(result).toBe(QUESTION_TYPE_DISPLAYS.choice)
  })

  it("ResponsesDisplayProps should have all required fields", () => {
    const props: ResponsesDisplayProps = {
      question: "test",
      responses: { 0: 1 },
      solutions: [0],
      answers: ["a"],
    }
    expect(props.question).toBe("test")
  })

  const matchingBase: ResponsesDisplayProps = {
    question: "Zuordnen",
    responses: {},
    solutions: [],
    answers: [],
  }

  function renderMatching(props: Partial<ResponsesDisplayProps>): string {
    const display = QUESTION_TYPE_DISPLAYS.matching
    if (!display) {
      throw new Error("matching display is not registered")
    }
    return renderToStaticMarkup(<>{display({ ...matchingBase, ...props })}</>)
  }

  it("matching display shows left → right pairs from correctAnswer", () => {
    const html = renderMatching({
      correctMatches: ["Welpe", "Fohlen", "Küken"],
      correctAnswer: "Hund → Welpe · Pferd → Fohlen · Huhn → Küken",
    })

    expect(html).toContain("game:matching.correctMatches")
    expect(html).toContain("Hund → Welpe")
    expect(html).toContain("Pferd → Fohlen")
    expect(html).toContain("Huhn → Küken")
    expect(html).not.toContain(">Welpe<")
  })

  it("matching display falls back to correctMatches when the pair count differs", () => {
    const html = renderMatching({
      correctMatches: ["Welpe · klein", "Fohlen"],
      correctAnswer: "Hund → Welpe · klein · Pferd → Fohlen",
    })

    expect(html).toContain("Welpe · klein")
    expect(html).toContain(">Fohlen<")
    expect(html).not.toContain("Hund → Welpe")
    expect(html).not.toContain("Pferd → Fohlen")
    expect(html).not.toContain(">klein<")
  })

  it("wortarten display widens the stage shell and scales down long sentences from 8+ pairs", () => {
    const display = QUESTION_TYPE_DISPLAYS.wortarten
    if (!display) {
      throw new Error("wortarten display is not registered")
    }
    const pairs = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ token: `Wort${i}`, pos: "Nomen" }))

    const renderPresenter = (n: number) =>
      renderToStaticMarkup(
        <GameAudienceContext.Provider value="display">
          {display({ ...matchingBase, correctTokenPos: pairs(n) })}
        </GameAudienceContext.Provider>,
      )

    const shortHtml = renderPresenter(4)
    const midHtml = renderPresenter(8)
    const longHtml = renderPresenter(14)

    expect(shortHtml).toContain("lg:max-w-[85vw]")
    expect(shortHtml).toContain("md:text-5xl")
    expect(midHtml).toContain("md:text-4xl")
    expect(longHtml).toContain("md:text-3xl")
  })
})
