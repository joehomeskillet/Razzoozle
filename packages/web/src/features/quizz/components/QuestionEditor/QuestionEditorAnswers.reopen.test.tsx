import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import QuestionEditorAnswers, { applyAnswerDraft } from "./QuestionEditorAnswers"

const editor = vi.hoisted(() => ({
  question: {
    type: "choice",
    question: "Frage",
    answers: ["A", "B"],
    solutions: [0],
    cooldown: 5,
    time: 20,
  } as {
    type?: string
    question?: string
    answers?: string[]
    solutions?: number[]
    cooldown?: number
    time?: number
  },
}))

vi.mock("@razzoozle/web/components/Markdown", () => ({
  default: ({ children }: { children?: string }) => children ?? null,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
  }),
}))

vi.mock("@razzoozle/web/features/quizz/contexts/quizz-editor-context", () => ({
  useQuizzEditor: () => ({
    currentQuestion: editor.question,
    currentIndex: 0,
    updateQuestion: vi.fn(),
  }),
}))

function reopen(type: string, answers: string[]) {
  return dropEmptyAnswers(
    projectQuestionForSave({
      type,
      question: "Frage",
      answers,
      solutions: [0],
      cooldown: 5,
      time: 20,
    }),
  )
}

describe("ungraded answer fields after save", () => {
  it.each(["poll", "word-cloud", "brainstorm", "micro-lesson"])(
    "shows %s lines again when solutions were removed",
    (type) => {
      const saved = reopen(type, ["Baum", "Haus"])
      expect(saved.solutions).toBeUndefined()
      editor.question = saved
      const html = renderToStaticMarkup(<QuestionEditorAnswers />)
      expect(html).toContain("Baum")
      expect(html).toContain("Haus")
      expect(html).not.toContain("aria-pressed")
      expect(applyAnswerDraft(saved.answers ?? [], 0, "Wald")[0]).toBe("Wald")
    },
  )

  it("still hides a graded question whose solutions are missing", () => {
    editor.question = {
      type: "choice",
      question: "Frage",
      answers: ["A", "B"],
      cooldown: 5,
      time: 20,
    }
    expect(renderToStaticMarkup(<QuestionEditorAnswers />)).toBe("")
  })

  it("hides confidence, which has no answer lines", () => {
    editor.question = projectQuestionForSave({
      type: "confidence",
      question: "Sicher?",
      cooldown: 5,
      time: 20,
    })
    expect(renderToStaticMarkup(<QuestionEditorAnswers />)).toBe("")
  })
})
