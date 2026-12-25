import type { Question } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { questionValidator } from "@razzoozle/common/validators/quizz"
import {
  cleanup,
  click,
  editor,
  find,
  findAll,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import QuestionEditorAnswers from "./QuestionEditorAnswers"

vi.mock(
  "react-i18next",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).i18nMock,
)
vi.mock("@razzoozle/web/components/Markdown", () => ({
  default: ({ children }: { children?: string }) => children ?? null,
}))
vi.mock("./QuestionEditorTitle", () => ({ syncMarkdownPreview: () => {} }))

const save = (question: Question) => dropEmptyAnswers(projectQuestionForSave(question))

beforeEach(setupDom)
afterEach(cleanup)

describe("ungraded answer fields after save", () => {
  it.each(["poll", "word-cloud", "brainstorm", "micro-lesson"] as const)(
    "reopens and edits the lines of a saved %s question",
    (type) => {
      const saved = save({
        type,
        question: "Frage",
        answers: ["Baum", "Haus", "Wald"],
        solutions: [0],
        cooldown: 5,
        time: 20,
      })
      expect(saved.solutions).toBeUndefined()

      mountEditor(<QuestionEditorAnswers />, [saved])
      expect(findAll((p) => "aria-pressed" in p)).toHaveLength(0)

      perform(() =>
        find((p) => p.value === "Baum").onChange({ target: { value: "Tanne" } }),
      )
      const [removeLine] = findAll((p) => p.type === "button" && !!p.onClick)
      click(removeLine)

      expect(editor.currentQuestion.answers).toEqual(["Tanne", "Haus"])
      expect(editor.currentQuestion.solutions).toBeUndefined()
      expect(questionValidator.safeParse(save(editor.currentQuestion)).success).toBe(true)
    },
  )
})
