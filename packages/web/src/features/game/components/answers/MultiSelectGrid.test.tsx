import { createInstance } from "i18next"
import { describe, test, expect, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import MultiSelectGrid from "./MultiSelectGrid"

const translations = createInstance()
await translations.init({ lng: "en", resources: { en: { common: {} } }, defaultNS: "common" })

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translations.t }),
}))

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

describe("MultiSelectGrid — Parity RED Characterization (Issue #319 / WP #435)", () => {
  const defaultAnswers = ["Option A", "Option B", "Option C", "Option D"]

  test("gives players readable controls if the quiz locale is unavailable", () => {
    const html = renderToStaticMarkup(
      <MultiSelectGrid value={[]} onChange={() => {}} onSubmit={() => {}} disabled={false} answers={defaultAnswers} />,
    )
    expect(html).toContain("Select all that apply")
    expect(html).toContain("Submit answers")
  })

  test("lets the solo tiles rise one after the other, 40 ms apart", () => {
    const html = renderToStaticMarkup(
      <MultiSelectGrid
        value={[]}
        onChange={() => {}}
        onSubmit={() => {}}
        disabled={false}
        testIdPrefix="solo-"
        answers={defaultAnswers.slice(0, 3)}
      />,
    )
    expect(html.match(/data-delay="[^"]*"/g)).toEqual([
      'data-delay="0"',
      'data-delay="0.04"',
      'data-delay="0.08"',
    ])
  })

  test("marks the picked solo tiles only when the whole choice is right", () => {
    const show = (correct: boolean) =>
      renderToStaticMarkup(
        <MultiSelectGrid
          value={[0, 1]}
          onChange={() => {}}
          onSubmit={() => {}}
          disabled
          feedback={{ correct }}
          testIdPrefix="solo-"
          answers={["2", "3", "4"]}
        />,
      )
    expect(show(false)).not.toMatch(/state-(wrong|correct)/)
    expect(show(false).match(/ring-\(--game-fg\)/g)).toHaveLength(2)
    expect(show(false)).toContain("svg]:invisible")
    expect(show(true)).not.toContain("svg]:invisible")
    expect(show(true).match(/bg-state-correct/g)).toHaveLength(2)
  })

  describe("Passing baseline characterization", () => {
    test("renders all answer choices and submit button", () => {
      const html = renderToStaticMarkup(
        <MultiSelectGrid
          value={[]}
          disabled={false}
          onChange={() => {}}
          onSubmit={() => {}}
          answers={defaultAnswers}
        />
      )
      expect(html).toContain("Option A")
      expect(html).toContain("Option B")
      expect(html).toContain("Option C")
      expect(html).toContain("Option D")
      expect(html).toContain("multi-select-submit")
    })

    test("disables submit button when no options are selected", () => {
      const html = renderToStaticMarkup(
        <MultiSelectGrid
          value={[]}
          disabled={false}
          onChange={() => {}}
          onSubmit={() => {}}
          answers={defaultAnswers}
        />
      )
      // Submit button should have disabled attribute when value is empty
      const match = /<button[^>]*data-testid="multi-select-submit"[^>]*>/.exec(html)
      expect(match).toBeTruthy()
      expect(match![0]).toMatch(/\sdisabled(=|"|>)/)
    })

    test("enables submit button when at least one option is selected", () => {
      const html = renderToStaticMarkup(
        <MultiSelectGrid
          value={[0]}
          disabled={false}
          onChange={() => {}}
          onSubmit={() => {}}
          answers={defaultAnswers}
        />
      )
      // Submit button should NOT have disabled attribute when value is non-empty
      const match = /<button[^>]*data-testid="multi-select-submit"[^>]*>/.exec(html)
      expect(match).toBeTruthy()
      expect(match![0]).not.toMatch(/\sdisabled(=|"|>)/)
    })
  })

  describe("RED Parity Failures (Target behavior to be fixed in WP #436 / #319)", () => {
    test.each(["", "solo-"] as const)(
      "shows a checkmark on each pressed tile (%j prefix)",
      (testIdPrefix) => {
        const html = renderToStaticMarkup(
          <MultiSelectGrid
            value={[1, 2]}
            disabled={false}
            onChange={() => {}}
            onSubmit={() => {}}
            answers={defaultAnswers}
            testIdPrefix={testIdPrefix}
          />,
        )

        const pressed = html.match(
          /<button[^>]*aria-pressed="true"[^>]*>.*?<\/button>/g,
        )
        const unpressed = html.match(
          /<button[^>]*aria-pressed="false"[^>]*>.*?<\/button>/g,
        )
        expect(pressed).toHaveLength(2)
        expect(unpressed).toHaveLength(2)
        for (const tile of pressed ?? []) {
          expect(tile).toContain("lucide-check")
        }
        for (const tile of unpressed ?? []) {
          expect(tile).not.toContain("lucide-check")
        }
        expect(html).not.toContain("aria-selected")
      },
    )

    test("2. Locked tiles have a solid muted fill and keep the selection ring", () => {
      const html = renderToStaticMarkup(
        <MultiSelectGrid
          value={[0]}
          disabled={true}
          onChange={() => {}}
          onSubmit={() => {}}
          answers={defaultAnswers}
        />
      )

      const tile0Match = /<button[^>]*data-testid="answer-btn-0"[^>]*>/.exec(html)
      expect(tile0Match).toBeTruthy()
      const tile0Tag = tile0Match![0]

      expect(tile0Tag).toContain("ring-(--game-fg)")
      expect(tile0Tag).toContain("bg-surface-3 text-ink-muted")

      const tile1Match = /<button[^>]*data-testid="answer-btn-1"[^>]*>/.exec(html)
      expect(tile1Match).toBeTruthy()
      const tile1Tag = tile1Match![0]
      expect(tile1Tag).toContain("bg-surface-3 text-ink-muted")
    })

    test("3. Geometry parity with ChoiceGrid (min-h-14/min-h-16, col-span-2 on 3-item 3rd tile, break-words)", () => {
      const threeAnswers = ["Option A", "Option B", "Option C"]
      const html = renderToStaticMarkup(
        <MultiSelectGrid
          value={[]}
          disabled={false}
          onChange={() => {}}
          onSubmit={() => {}}
          answers={threeAnswers}
        />
      )

      // Tiles must specify minimum height class (min-h-14 or min-h-16) and text wrapping (break-words)
      const tile0Match = /<button[^>]*data-testid="answer-btn-0"[^>]*>/.exec(html)
      expect(tile0Match).toBeTruthy()
      const tile0Tag = tile0Match![0]
      expect(tile0Tag).toMatch(/min-h-14|min-h-16/)
      expect(tile0Tag).toContain("break-words")

      // 3rd tile in a 3-item grid must span 2 columns (col-span-2)
      const tile2Match = /<button[^>]*data-testid="answer-btn-2"[^>]*>/.exec(html)
      expect(tile2Match).toBeTruthy()
      const tile2Tag = tile2Match![0]
      expect(tile2Tag).toContain("col-span-2")
    })
  })
})

describe("MultiSelectGrid — live shape icons follow the canonical key", () => {
  test("keeps ShapeIcon and color bound to the canonical answer key when displayOrder is swapped", () => {
    const html = renderToStaticMarkup(
      <MultiSelectGrid
        value={[]}
        disabled={false}
        onChange={() => {}}
        onSubmit={() => {}}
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

  test("shows the authored order when displayOrder does not fit the answers", () => {
    const html = renderToStaticMarkup(
      <MultiSelectGrid
        value={[]}
        disabled={false}
        onChange={() => {}}
        onSubmit={() => {}}
        answers={["Alpha", "Beta"]}
        displayOrder={[3, 1, 0, 2]}
      />,
    )

    expect(html.match(/answer-btn-[^"]+/g)).toEqual(["answer-btn-0", "answer-btn-1"])
  })
})
