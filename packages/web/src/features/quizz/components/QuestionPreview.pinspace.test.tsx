import type { QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import QuestionPreview from "./QuestionPreview"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
  }),
}))

const question = {
  id: "q1",
  question: "Wo?",
  cooldown: 5,
  time: 20,
  type: "drop-pin",
  media: { url: "https://example.test/portrait.jpg", type: "image" },
  hotspots: [{ x: 0.05, y: 0.4, w: 0.1, h: 0.2 }],
} as QuestionWithId

describe("QuestionPreview drop-pin space", () => {
  it("keeps image-space pins on the picture", () => {
    const html = renderToStaticMarkup(
      <QuestionPreview question={{ ...question, hotspotSpace: "image" }} />,
    )
    expect(html).toContain('data-pin-space="image"')
    expect(html).not.toContain("aspect-video")
  })

  it("draws a legacy zone on the frame, including the letterbox", () => {
    const html = renderToStaticMarkup(<QuestionPreview question={question} />)
    expect(html).toContain('data-pin-space="frame"')
    expect(html).toContain("aspect-video")
    expect(html).toContain("object-contain")
  })
})
