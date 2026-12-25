// The real question canvas: what survives when the media card is taken away.
import { EVENTS } from "@razzoozle/common/constants"
import {
  button,
  choice,
  cleanup,
  click,
  editor,
  find,
  findAll,
  fire,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { buildTypePatch } from "@razzoozle/web/features/quizz/questionTypeTransition"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import QuestionEditor from "."

vi.mock(
  "react-i18next",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).i18nMock,
)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).socketContextMock,
)
vi.mock("motion/react", () => ({
  motion: {
    div: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => true,
}))
vi.mock("@razzoozle/web/features/quizz/components/MediaPickerModal", () => ({
  default: () => null,
}))
vi.mock(
  "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig",
  () => ({ default: () => null }),
)

const PROMPT = "quizz:question.media.aiPromptPlaceholder"

beforeEach(setupDom)
afterEach(cleanup)

it("keeps a running image generation while the question is a word list", () => {
  mountEditor(<QuestionEditor />, [choice("A")])
  perform(() =>
    find((p) => p.placeholder === PROMPT).onChange({ target: { value: "Igel" } }),
  )
  click(button("quizz:question.media.aiGenerate"))

  perform(() =>
    editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")),
  )
  expect(findAll((p) => p.placeholder === PROMPT)).toEqual([])
  fire(EVENTS.MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })

  expect(editor.currentQuestion.media).toEqual({
    type: "image",
    url: "/media/igel.webp",
  })
})
