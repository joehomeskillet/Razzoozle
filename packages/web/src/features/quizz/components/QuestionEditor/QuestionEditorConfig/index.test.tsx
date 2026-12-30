import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import type { Question } from "@razzoozle/common/types/game"
import type { ReactNode } from "react"

// Mock lucide-react with all necessary exports (before any imports)
vi.mock("lucide-react", () => ({
  Clock: () => null,
  Timer: () => null,
  BarChart3: () => null,
  Blocks: () => null,
  Calculator: () => null,
  CircleDot: () => null,
  Keyboard: () => null,
  Languages: () => null,
  ListChecks: () => null,
  ListOrdered: () => null,
  TextCursorInput: () => null,
  Link2: () => null,
  MapPin: () => null,
  SlidersHorizontal: () => null,
  ToggleLeft: () => null,
  BookOpen: () => null,
  Cloud: () => null,
  Lightbulb: () => null,
  Gauge: () => null,
  GraduationCap: () => null,
  X: () => null,
  Sparkles: () => null,
  ChevronDown: () => null,
}))

// Mock dependencies
vi.mock("@razzoozle/web/features/quizz/contexts/quizz-editor-context", () => ({
  useQuizzEditor: () => ({
    currentQuestion: mockQuestion,
    currentIndex: 0,
    questions: [mockQuestion],
    isManager: true,
    updateQuestion: mockUpdateQuestion,
  }),
}))

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (selector: (state: any) => any) =>
    selector({ config: { klassenEnabled: false } }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: any) => opts?.defaultValue ?? key,
  }),
}))

vi.mock("@razzoozle/web/features/quizz/components/QuestionEditorAIAssist", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor/editorParts", () => ({
  QUESTION_TEXT_ID: "question-text",
  Disclosure: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("@razzoozle/web/hooks/useScreenSize", () => ({ default: () => ({ width: 1200, height: 800 }) }))

// Now import the component after mocks are set up
import QuestionEditorConfig from "./index"

let mockQuestion: Partial<Question> = {
  type: "choice",
  cooldown: 3,
  time: 30,
  bonus: false,
  practice: false,
  min: 0,
  max: 100,
  correct: 50,
  step: 1,
  unit: "",
}

const mockUpdateQuestion = vi.fn()

describe("QuestionEditorConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("renders sections in correct order: question type, time and scoring sections in order", () => {
    mockQuestion = { ...mockQuestion, type: "slider" }
    const html = renderToStaticMarkup(<QuestionEditorConfig />)

    const fragetyp = html.indexOf("question.config.questionType")
    const timings = html.indexOf("timings")
    const optionen = html.indexOf("question.config.scoring")

    expect(fragetyp).toBeGreaterThan(-1)
    expect(timings).toBeGreaterThan(-1)
    expect(optionen).toBeGreaterThan(-1)
    expect(fragetyp).toBeLessThan(timings)
    expect(timings).toBeLessThan(optionen)
  })

  it("renders QuestionTypeSelector with current type", () => {
    mockQuestion = { ...mockQuestion, type: "slider" }
    const html = renderToStaticMarkup(<QuestionEditorConfig />)

    expect(html).toContain('data-testid="question-type-trigger"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('quizz:type.selectType: quizz:type.slider')
  })

  it("renders one points selection with the three scoring values", () => {
    const html = renderToStaticMarkup(<QuestionEditorConfig />)

    expect(html).toContain("question.config.pointsNormal")
    expect(html).toContain("question.config.pointsDouble")
    expect(html).toContain("question.config.pointsNone")
    expect(html).toContain("<select")
    expect(html).not.toContain('type="checkbox"')
  })

  it.each(["poll", "word-cloud", "brainstorm", "confidence", "micro-lesson"] as const)(
    "labels %s as unscored and keeps its timing controls",
    (type) => {
      mockQuestion = { ...mockQuestion, type, bonus: true }
      const html = renderToStaticMarkup(<QuestionEditorConfig />)

      expect(html).not.toContain("question.config.pointsDouble")
      expect(html).not.toContain("question.config.pointsNone")
      expect(html).toContain("question.config.unscored")
      expect(html).toContain("question.config.timings")
    },
  )

  it("shows slide display time and no reading time for a memo", () => {
    mockQuestion = { ...mockQuestion, type: "micro-lesson" }
    const html = renderToStaticMarkup(<QuestionEditorConfig />)
    expect(html).toContain("question.config.displayTime")
    expect(html).toContain('name="time"')
    expect(html).not.toContain('name="cooldown"')
    expect(html).not.toContain("question.config.questionDisplayHint")
    expect(html).toContain("question.config.unscored")
  })

  it("renders the type chooser and the detail fields as separate sections", () => {
    mockQuestion = { ...mockQuestion, type: "choice" }
    const typeHtml = renderToStaticMarkup(<QuestionEditorConfig section="type" />)
    const detailsHtml = renderToStaticMarkup(<QuestionEditorConfig section="details" />)

    expect(typeHtml).toContain('data-testid="question-type-trigger"')
    expect(typeHtml).not.toContain("question.config.timings")
    expect(detailsHtml).not.toContain('data-testid="question-type-trigger"')
    expect(detailsHtml).toContain("question.config.timings")
  })
})
