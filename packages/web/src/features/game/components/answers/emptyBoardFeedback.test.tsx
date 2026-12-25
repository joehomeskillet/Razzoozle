import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import SentenceBuilderBoard from "./SentenceBuilderBoard"
import { SequencingBoard } from "./SequencingBoard"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const board = { onChange: vi.fn(), onSubmit: vi.fn(), testIdPrefix: "solo-" as const }

const boards = [
  {
    hint: "game:sentenceBuilder.tapHint",
    render: (feedback?: { correct: boolean }) => renderToStaticMarkup(
      <SentenceBuilderBoard
        {...board}
        value={{ bank: [{ id: "a", text: "Bern", originalIndex: 0 }], placed: [] }}
        disabled={feedback !== undefined}
        feedback={feedback}
      />,
    ),
  },
  {
    hint: "game:sequencing.tapHint",
    render: (feedback?: { correct: boolean }) => renderToStaticMarkup(
      <SequencingBoard
        {...board}
        value={{ bank: [{ id: "a", label: "Bern" }], placed: [] }}
        disabled={feedback !== undefined}
        feedback={feedback}
      />,
    ),
  },
]

describe("empty answer boards", () => {
  it.each(boards)("$hint gives way to a note once the time is up", ({ hint, render }) => {
    expect(render()).toContain(hint)
    expect(render()).not.toContain("game:reveal.noAnswer")

    const expired = render({ correct: false })
    expect(expired).toContain("game:reveal.noAnswer")
    expect(expired).not.toContain(hint)
  })
})
