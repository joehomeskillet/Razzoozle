import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { isUnscoredQuestionType, type QuestionType } from "@razzoozle/common/constants"
import ChoiceGrid from "./ChoiceGrid"
import { vi } from "vitest"

// Node-env SSR render (no jsdom in this package — see vitest.config.ts), same
// pattern as MultiSelectGrid.test.tsx: motion/react is mocked to plain tags so
// renderToStaticMarkup doesn't need a DOM.
vi.mock("motion/react", () => ({
  useReducedMotion: () => false,
  motion: {
    div: ({ children, className, transition, "data-testid": testId }: any) => (
      <div className={className} data-testid={testId} data-delay={transition.delay}>
        {children}
      </div>
    ),
  },
}))

/**
 * Pins the exact `feedback` computation SoloAnswers.tsx uses for its
 * ChoiceGrid branch (the poll/choice/boolean fallback — see
 * SoloAnswers.tsx §isUnscored): `resultReady && !isUnscoredQuestionType(type)
 * ? { correct } : undefined`. Regression test for #504 — a solo poll answer
 * was rendered with a red "wrong" tile because `poll` correctness was passed
 * straight through instead of being suppressed for unscored types.
 */
function soloFeedback(type: QuestionType, correct: boolean) {
  return isUnscoredQuestionType(type) ? undefined : { correct }
}

describe("ChoiceGrid — unscored feedback suppression (#504)", () => {
  it("does not mark the picked tile wrong for a poll (unscored)", () => {
    const html = renderToStaticMarkup(
      <ChoiceGrid
        value={0}
        onChange={() => {}}
        onSubmit={() => {}}
        disabled
        feedback={soloFeedback("poll", false)}
        testIdPrefix="solo-"
        answers={["Ja", "Nein"]}
      />,
    )

    expect(html).not.toContain("var(--state-wrong)")
    expect(html).not.toContain("var(--state-correct)")
  })

  it("still marks the picked tile wrong for a SCORED choice question (regression guard)", () => {
    const html = renderToStaticMarkup(
      <ChoiceGrid
        value={0}
        onChange={() => {}}
        onSubmit={() => {}}
        disabled
        feedback={soloFeedback("choice", false)}
        testIdPrefix="solo-"
        answers={["Berlin", "Paris"]}
      />,
    )

    expect(html).toContain("var(--state-wrong)")
  })

  it("suppresses feedback for all 5 unscored types (poll, word-cloud, brainstorm, confidence, micro-lesson)", () => {
    const unscoredTypes: QuestionType[] = [
      "poll",
      "word-cloud",
      "brainstorm",
      "confidence",
      "micro-lesson",
    ]

    for (const type of unscoredTypes) {
      const html = renderToStaticMarkup(
        <ChoiceGrid
          value={0}
          onChange={() => {}}
          onSubmit={() => {}}
          disabled
          feedback={soloFeedback(type, false)}
          testIdPrefix="solo-"
          answers={["A", "B"]}
        />,
      )

      expect(html).not.toContain("var(--state-wrong)")
    }
  })
})

it("answers a tap in solo with the same press feedback as in a live game", () => {
  const tile = (testIdPrefix: "" | "solo-", disabled: boolean) =>
    /<button[^>]*>/.exec(
      renderToStaticMarkup(
        <ChoiceGrid
          value={null}
          onChange={() => {}}
          onSubmit={() => {}}
          disabled={disabled}
          testIdPrefix={testIdPrefix}
          answers={["Alpha", "Beta"]}
        />,
      ),
    )?.[0]

  expect(tile("solo-", false)).toContain("active:scale-[0.97]")
  expect(tile("", false)).toContain("active:scale-[0.97]")
  expect(tile("solo-", true)).not.toContain("active:scale-[0.97]")
})

it("lets the solo tiles rise one after the other, 40 ms apart", () => {
  const html = renderToStaticMarkup(
    <ChoiceGrid
      value={null}
      onChange={() => {}}
      onSubmit={() => {}}
      disabled={false}
      testIdPrefix="solo-"
      answers={["Alpha", "Beta", "Gamma"]}
    />,
  )
  expect(html.match(/data-delay="[^"]*"/g)).toEqual(
    ['data-delay="0"', 'data-delay="0.04"', 'data-delay="0.08"'],
  )
})

describe("ChoiceGrid — multiplayer shape icons during question (REQ-10/11)", () => {
  it("passes colorIndex and renders each tile's ShapeIcon SVG in multiplayer mode", () => {
    const html = renderToStaticMarkup(
      <ChoiceGrid
        value={null}
        onChange={() => {}}
        onSubmit={() => {}}
        disabled={false}
        testIdPrefix=""
        answers={["Alpha", "Beta", "Gamma", "Delta"]}
      />,
    )

    expect(html.match(/<svg\b/g)?.length).toBe(4)
    expect(html).toContain('<polygon points="12,3 22,21 2,21"')
    expect(html).toContain('<polygon points="12,2 22,12 12,22 2,12"')
    expect(html).toContain('<circle cx="12" cy="12" r="10"')
    expect(html).toContain('<rect x="3" y="3" width="18" height="18" rx="1.5"')
    expect(html).toContain("bg-answer-1 text-answer-text")
    expect(html).toContain("bg-answer-2 text-answer-text")
    expect(html).toContain("bg-answer-3 text-answer-text")
    expect(html).toContain("bg-answer-4 text-answer-text")
    expect(html).toContain("border-[var(--border-hairline)]")
  })

  it("keeps ShapeIcon and color bound to canonical answer key with displayOrder", () => {
    const html = renderToStaticMarkup(
      <ChoiceGrid
        value={null}
        onChange={() => {}}
        onSubmit={() => {}}
        disabled={false}
        testIdPrefix=""
        answers={["Alpha", "Beta", "Gamma"]}
        displayOrder={[2, 0, 1]}
      />,
    )

    const circleIdx = html.indexOf('<circle cx="12" cy="12" r="10"')
    const triangleIdx = html.indexOf('<polygon points="12,3 22,21 2,21"')
    expect(circleIdx).toBeGreaterThan(-1)
    expect(triangleIdx).toBeGreaterThan(-1)
    expect(circleIdx).toBeLessThan(triangleIdx)
    expect(html).toContain("bg-answer-3 text-answer-text")
    expect(html).toContain("bg-answer-1 text-answer-text")
  })

  it.each([[[0, 1, 2, 3]], [[1]], [[1, 1]], [[0, 1.5]], [[-1, 0]]])(
    "shows the authored order when displayOrder %j does not fit the answers",
    (displayOrder) => {
      const html = renderToStaticMarkup(
        <ChoiceGrid
          value={null}
          onChange={() => {}}
          onSubmit={() => {}}
          disabled={false}
          answers={["Wahr", "Falsch"]}
          displayOrder={displayOrder}
        />,
      )

      expect(html.match(/answer-btn-[^"]+/g)).toEqual(["answer-btn-0", "answer-btn-1"])
    },
  )
})
