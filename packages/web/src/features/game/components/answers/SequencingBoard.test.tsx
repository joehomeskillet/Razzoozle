import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import deGame from "@razzoozle/web/locales/de/game.json"
import { SequencingBoard } from "./SequencingBoard"

const lookupDeGame = (key: string): string => {
  const path = key.replace(/^game:/, "").split(".")
  let current: unknown = deGame
  for (const segment of path) {
    if (current && typeof current === "object" && segment in current) {
      current = (current as Record<string, unknown>)[segment]
    } else {
      return key
    }
  }
  return typeof current === "string" ? current : key
}

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; label?: string }) => {
      let str = lookupDeGame(key)
      if (str === key && options?.defaultValue) {
        str = options.defaultValue
      }
      if (options?.label) {
        str = str.replace("{{label}}", options.label)
      }
      return str
    },
  }),
}))

describe("SequencingBoard Component (Issue #466 / SDD #466)", () => {
  const initialValue = {
    bank: [
      { id: "item-1", label: "First Step" },
      { id: "item-2", label: "Second Step" },
      { id: "item-3", label: "Third Step" },
    ],
    placed: [],
  }

  it("renders empty hint, bank heading, and all bank items in German", () => {
    const html = renderToStaticMarkup(
      <SequencingBoard
        value={initialValue}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        disabled={false}
      />
    )

    expect(html).toContain("Tippe die Kärtchen in der richtigen Reihenfolge an.")
    expect(html).toContain("Kärtchen")
    expect(html).toContain("First Step hinzufügen")
    expect(html).toContain("First Step")
    expect(html).toContain("Second Step")
    expect(html).toContain("Third Step")
  })

  it("renders placed chips correctly when placed array has items", () => {
    const placedValue = {
      bank: [{ id: "item-3", label: "Third Step" }],
      placed: [
        { id: "item-1", label: "First Step" },
        { id: "item-2", label: "Second Step" },
      ],
    }

    const html = renderToStaticMarkup(
      <SequencingBoard
        value={placedValue}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        disabled={false}
      />
    )

    expect(html).toContain("First Step")
    expect(html).toContain("Second Step")
    expect(html).toContain("Third Step")
    expect(html).toContain("First Step entfernen")
    expect(html).toContain("Third Step hinzufügen")
  })

  it("wraps the submit button in a sticky opaque answer-actions bar", () => {
    const html = renderToStaticMarkup(
      <SequencingBoard
        value={initialValue}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        disabled={false}
      />
    )

    const match = /<div[^>]*data-testid="answer-actions"[^>]*>/.exec(html)
    expect(match).toBeTruthy()
    expect(match![0]).toContain("sticky")
    expect(match![0]).toContain("bottom-0")
    expect(match![0]).toContain("bg-field-cream")
    expect(html).toContain('data-testid="sequencing-submit"')
  })

  it("disables buttons when disabled prop is true", () => {
    const html = renderToStaticMarkup(
      <SequencingBoard
        value={initialValue}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        disabled={true}
      />
    )

    expect(html).toContain("disabled")
    expect(html).toContain("cursor-not-allowed")
  })

  it("renders with solo test-id attributes when testIdPrefix is solo-", () => {
    const html = renderToStaticMarkup(
      <SequencingBoard
        value={initialValue}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        disabled={false}
        testIdPrefix="solo-"
      />
    )

    expect(html).toContain('data-testid="solo-sequencing-answer-bar"')
    expect(html).toContain('data-testid="solo-sequencing-bank"')
  })

  it("renders correct feedback state classes when feedback prop is provided", () => {
    const htmlCorrect = renderToStaticMarkup(
      <SequencingBoard
        value={initialValue}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        disabled={false}
        feedback={{ correct: true }}
      />
    )
    expect(htmlCorrect).toContain("bg-state-correct text-state-correct-text")

    const htmlWrong = renderToStaticMarkup(
      <SequencingBoard
        value={initialValue}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        disabled={false}
        feedback={{ correct: false }}
      />
    )
    expect(htmlWrong).toContain("bg-state-wrong text-state-wrong-text")
  })

  it("exports SequencingBoard component matching AnswerViewProps contract", () => {
    expect(typeof SequencingBoard).toBe("function")
  })
})
