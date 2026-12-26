import { EVENTS } from "@razzoozle/common/constants"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuizzEditorSidebar from "../QuizzEditorSidebar"
import {
  byLabel,
  choice,
  cleanup,
  click,
  editor,
  emitted,
  find,
  findAll,
  fire,
  focused,
  hasText,
  mountEditor,
  perform,
  setConnected,
  setupDom,
} from "./editorHarness"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const dnd = vi.hoisted(() => ({
  onDragEnd: (_result: unknown) => {},
  buttonsMayDrag: false,
}))
const picker = vi.hoisted(() => ({ onPick: (_question: unknown) => {} }))
const screen = vi.hoisted(() => ({ width: 1200, height: 800 }))

vi.mock("react-hot-toast", () => ({ default: toast }))
vi.mock("react-i18next", async () => (await import("./editorHarness")).i18nMock)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./editorHarness")).socketContextMock,
)
vi.mock("@razzoozle/web/hooks/useScreenSize", () => ({
  default: () => screen,
}))
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: (select: (_state: unknown) => unknown) =>
    select({
      theme: {
        backgrounds: { managerGame: "/media/gone.webp" },
        colorPrimary: "red",
        colorSecondary: "blue",
      },
    }),
}))
vi.mock("@hello-pangea/dnd", () => {
  const provided = {
    innerRef: () => {},
    droppableProps: {},
    draggableProps: {},
    dragHandleProps: { "data-drag-handle": true },
    placeholder: null,
  }

  return {
    DragDropContext: ({
      children,
      onDragEnd,
    }: {
      children: ReactNode
      onDragEnd: (_result: unknown) => void
    }) => {
      dnd.onDragEnd = onDragEnd

      return children
    },
    Droppable: ({ children }: { children: (_p: unknown) => ReactNode }) =>
      children(provided),
    Draggable: ({
      children,
      disableInteractiveElementBlocking = false,
    }: {
      children: (_p: unknown, _s: unknown) => ReactNode
      disableInteractiveElementBlocking?: boolean
    }) => {
      dnd.buttonsMayDrag = disableInteractiveElementBlocking

      return children(provided, { isDragging: false })
    },
  }
})
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({
    trigger,
    title,
    onConfirm,
  }: {
    trigger?: ReactNode
    title: string
    onConfirm: () => void
  }) => (
    <>
      {trigger}
      <button data-confirm={title} onClick={onConfirm} />
    </>
  ),
}))
vi.mock("../CatalogPickerModal", () => ({
  default: ({ onPick }: { onPick: (_question: unknown) => void }) => {
    picker.onPick = onPick

    return null
  },
}))

const titles = () => editor.questions.map((q) => q.question)
const selectSlide = (n: number) => click(byLabel(`quizz:selectSlideLabel ${n}`))
const selectedTitles = () =>
  findAll((p) => p.role === "checkbox").flatMap((p, i) =>
    p["aria-checked"] ? [titles()[i]] : [],
  )
const deleteSlide = (n: number) =>
  click(
    findAll((p) => p["data-confirm"] === "quizz:question.deleteQuestion")[
      n - 1
    ],
  )
const bulkDelete = () =>
  click(find((p) => p["data-confirm"] === "quizz:bulkDelete"))

beforeEach(setupDom)
afterEach(cleanup)

describe("selection", () => {
  it("keeps pointing at the same question when another one is deleted", () => {
    mountEditor(
      <QuizzEditorSidebar />,
      ["A", "B", "C"].map((q) => choice(q)),
    )
    selectSlide(2)

    deleteSlide(1)
    expect(selectedTitles()).toEqual(["B"])

    bulkDelete()
    expect(titles()).toEqual(["C"])
  })

  it("survives reordering", () => {
    mountEditor(
      <QuizzEditorSidebar />,
      ["A", "B", "C"].map((q) => choice(q)),
    )
    selectSlide(1)

    perform(() =>
      dnd.onDragEnd({ source: { index: 0 }, destination: { index: 2 } }),
    )

    expect(titles()).toEqual(["B", "C", "A"])
    expect(selectedTitles()).toEqual(["A"])
  })

  it("disables bulk deletion with a reason before the last question is removed", () => {
    mountEditor(
      <QuizzEditorSidebar />,
      ["A", "B"].map((q) => choice(q)),
    )
    selectSlide(1)

    expect(byLabel("quizz:bulkDelete").disabled).toBe(false)
    selectSlide(2)
    expect(byLabel("quizz:bulkDelete").disabled).toBe(true)
    expect(hasText("quizz:editor.keepOneQuestion")).toBe(true)
    bulkDelete()
    expect(titles()).toEqual(["A", "B"])
  })
})

describe("card actions", () => {
  it.each([
    [375, "moveLeft", "moveRight", "arrow-left", "arrow-right"],
    [768, "moveUp", "moveDown", "arrow-up", "arrow-down"],
  ])("matches the rail direction and names both move controls at %i px", (width, back, forward, backIcon, forwardIcon) => {
    screen.width = width
    vi.stubGlobal("matchMedia", () => ({
      get matches() { return screen.width >= 768 },
      addEventListener() {},
      removeEventListener() {},
    }))
    try {
      mountEditor(<QuizzEditorSidebar />, [choice("A"), choice("B")])
      const previous = findAll((p) => p["aria-label"] === `quizz:sequencing.${back}`)[1]
      const next = findAll((p) => p["aria-label"] === `quizz:sequencing.${forward}`)[1]

      expect(previous?.title).toBe(`quizz:sequencing.${back}`)
      expect(next?.title).toBe(`quizz:sequencing.${forward}`)
      expect(findAll((p) => p.className?.split(" ").includes(`lucide-${backIcon}`))).toHaveLength(2)
      expect(findAll((p) => p.className?.split(" ").includes(`lucide-${forwardIcon}`))).toHaveLength(2)
      const actions = find((p) => p.children?.[2]?.props?.id === previous.id)
      expect(actions.children[3].props.id).toBe(next.id)
      expect(actions.children[4].props["aria-label"]).toBe("quizz:question.duplicateQuestion")
      click(previous)
      expect(titles()).toEqual(["B", "A"])
    } finally {
      screen.width = 1200
    }
  })

  it("moves a slide by clicking its arrows and keeps selection, focus and feedback", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A"), choice("B"), choice("C")])
    const [a, b, c] = editor.questions
    const moveUp = (index: number) =>
      findAll((p) => p["aria-label"] === "quizz:sequencing.moveUp")[index]
    const moveDown = (index: number) =>
      findAll((p) => p["aria-label"] === "quizz:sequencing.moveDown")[index]
    selectSlide(2)

    expect(moveUp(0).disabled).toBe(true)
    expect(moveDown(2).disabled).toBe(true)
    click(moveUp(1))

    expect(editor.questions.map((q) => q.id)).toEqual([b.id, a.id, c.id])
    expect(editor.currentQuestion.id).toBe(a.id)
    expect(selectedTitles()).toEqual(["B"])
    expect(moveUp(0).disabled).toBe(true)
    expect(focused).toEqual([moveDown(0).id])
    expect(find((p) => p.role === "status").children.props.children).toBe(
      "quizz:reorderSlide.moved 1",
    )

    click(moveDown(0))
    expect(editor.questions.map((q) => q.id)).toEqual([a.id, b.id, c.id])
    expect(focused.at(-1)).toBe(moveDown(1).id)

    click(moveDown(1))
    expect(editor.questions.map((q) => q.id)).toEqual([a.id, c.id, b.id])
    expect(editor.currentQuestion.id).toBe(a.id)
    expect(selectedTitles()).toEqual(["B"])
    expect(moveDown(2).disabled).toBe(true)
    expect(focused.at(-1)).toBe(moveUp(2).id)
    expect(find((p) => p.role === "status").children.props.children).toBe(
      "quizz:reorderSlide.moved 3",
    )
  })

  it("disables both move actions on a single slide", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A")])

    expect(byLabel("quizz:sequencing.moveUp").disabled).toBe(true)
    expect(byLabel("quizz:sequencing.moveDown").disabled).toBe(true)
    expect(byLabel("quizz:question.deleteQuestion")).toMatchObject({
      disabled: true, title: "quizz:editor.keepOneQuestion",
    })
  })

  it("duplicates a question directly behind the original", () => {
    mountEditor(
      <QuizzEditorSidebar />,
      ["A", "B"].map((q) => choice(q)),
    )

    click(
      findAll((p) => p["aria-label"] === "quizz:question.duplicateQuestion")[0],
    )

    expect(titles()).toEqual(["A", "A", "B"])
    expect(editor.currentIndex).toBe(1)
  })

  it("moves the focus to the next card, or the last one at the end", () => {
    mountEditor(
      <QuizzEditorSidebar />,
      ["A", "B", "C"].map((q) => choice(q)),
    )
    const [, b, c] = editor.questions

    deleteSlide(1)
    expect(focused).toEqual([`slide-${b.id}`])

    deleteSlide(2)
    expect(titles()).toEqual(["B"])
    expect(focused).toEqual([`slide-${b.id}`, `slide-${b.id}`])
    expect(c.id).not.toBe(b.id)
  })

  it("moves the focus to the open card after a deletion and to a copy", () => {
    mountEditor(
      <QuizzEditorSidebar />,
      ["A", "B", "C"].map((q) => choice(q)),
    )
    const [a, b] = editor.questions
    perform(() => editor.setCurrentIndex(1))
    deleteSlide(2)
    expect(editor.currentQuestion.id).toBe(a.id)
    expect(focused).toEqual([`slide-${a.id}`])

    click(findAll((p) => p["aria-label"] === "quizz:question.duplicateQuestion")[0])
    expect(editor.currentQuestion.id).not.toBe(a.id)
    expect(focused.at(-1)).toBe(`slide-${editor.currentQuestion.id}`)
    expect(b.id).not.toBe(editor.currentQuestion.id)
  })

  it("does not steal the focus when the only question cannot be deleted", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A")])
    selectSlide(1)
    bulkDelete()

    perform(() => editor.updateQuestion(0, { question: "A2" }))

    expect(titles()).toEqual(["A2"])
    expect(focused).toEqual([])
  })

  it("lets a drag start on the handle, which is a button", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A")])

    expect(find((p) => p["data-drag-handle"]).type).toBe("button")
    expect(dnd.buttonsMayDrag).toBe(true)
  })

  it("shows the picture of a drop-pin slide once", () => {
    const media = { type: "image" as const, url: "/media/star.webp" }
    mountEditor(<QuizzEditorSidebar />, [
      { type: "drop-pin", question: "Wo?", media, hotspots: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }], cooldown: 5, time: 20 },
      choice("A", undefined, { media }),
    ])

    // One in the drop-pin preview, one above the answers of the choice slide.
    expect(findAll((p) => p.src === media.url)).toHaveLength(2)
  })

  it("names an untitled slide by its question type", () => {
    mountEditor(<QuizzEditorSidebar />, [
      { type: "sequencing", question: "", items: [], cooldown: 5, time: 20 },
      choice(""),
    ])

    expect(hasText("quizz:type.sequencing")).toBe(true)
    expect(hasText("quizz:type.choice")).toBe(true)
  })

  it("does not load a theme background or show a stripe on a text question", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A")])
    expect(findAll((p) => p.src === "/media/gone.webp")).toEqual([])
    expect(findAll((p) => !!p.style?.background)).toHaveLength(0)
  })
})

describe("inserting from the catalog", () => {
  it("replaces the untouched starting question even when the quiz has a title", () => {
    mountEditor(<QuizzEditorSidebar />)
    perform(() => editor.setSubject("Tiere"))
    perform(() => picker.onPick(choice("Katze")))
    expect(titles()).toEqual(["Katze"])
  })

  it("keeps unfinished input and inserts directly after the open question", () => {
    mountEditor(<QuizzEditorSidebar />)
    perform(() => editor.updateQuestion(0, { mediaUrlDraft: "https://example.org/" }))
    perform(() => picker.onPick(choice("B")))
    perform(() => editor.setCurrentIndex(0))
    perform(() => picker.onPick(choice("A")))
    expect(titles()).toEqual(["", "A", "B"])
    expect(editor.questions[0].mediaUrlDraft).toBe("https://example.org/")
    expect(editor.currentIndex).toBe(1)
  })

  it("adds a question without answer tiles unmixed", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A")])
    const slider = {
      type: "slider" as const,
      question: "Wie alt?",
      min: 0,
      max: 10,
      correct: 5,
      cooldown: 5,
      time: 20,
    }

    perform(() => picker.onPick(slider))

    const { id: _id, ...inserted } = editor.currentQuestion
    expect(inserted).toEqual(slider)
  })
})

describe("saving to the catalog", () => {
  const saveCurrent = () => click(byLabel(`manager:catalog.saveQuestionToCatalog ${editor.currentIndex + 1}`))
  const saveSelected = () => click(byLabel("quizz:bulkToCatalog"))

  it("drops blank answers and reports success only after the reply", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A", ["x", "y", "", ""])])

    saveCurrent()
    saveCurrent()

    expect(emitted(EVENTS.CATALOG.ADD)).toEqual([
      {
        entry: { question: choice("A", ["x", "y"]), source: "editor" },
        clientRef: expect.any(String),
      },
    ])
    expect(toast.success).not.toHaveBeenCalled()

    fire(EVENTS.CATALOG.ADD_SUCCESS, { id: "a" })
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.saved",
    )
  })

  it("opens the first incomplete question and sends nothing", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A"), choice("")])
    selectSlide(1)
    selectSlide(2)

    saveSelected()

    expect(emitted(EVENTS.CATALOG.ADD)).toEqual([])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "quizz:slideLabel 2: errors:quizz.questionEmpty",
    )
    expect(editor.currentIndex).toBe(1)
  })

  const items = [{ id: "a", label: "Ei" }, { id: "b", label: "Raupe" }]
  const sequencing = choice("Falter", undefined, {
    type: "sequencing", answers: undefined, solutions: undefined, items, correctOrder: ["a", "b"],
  })

  it("takes text along that was typed but not added yet", () => {
    const sentence = choice("Satz", undefined, {
      type: "sentence-builder", answers: undefined, solutions: undefined, chunks: ["Ich", "gehe", "heim"],
    })
    mountEditor(<QuizzEditorSidebar />, [sequencing, sentence])
    perform(() => editor.updateQuestion(0, { sequencingDraft: "Puppe" }))
    perform(() => editor.updateQuestion(1, { sentenceDraft: "Der Hund bellt" }))
    selectSlide(1)
    selectSlide(2)
    saveSelected()
    fire(EVENTS.CATALOG.ADD_SUCCESS, { id: "1" })

    const [first, second] = emitted(EVENTS.CATALOG.ADD).map(({ entry }) => entry.question)
    expect(first.items).toEqual([...items, { id: expect.any(String), label: "Puppe" }])
    expect(second.chunks).toEqual(["Der", "Hund", "bellt"])
    // The editor shows what was saved.
    expect(editor.questions[0]).toMatchObject({ items: first.items, sequencingDraft: undefined })
  })

  it.each([
    [{ sequencingDraft: "Raupe" }, "errors:quizz.sequencingDuplicateLabel"],
    [{ mediaUrlDraft: "https://example.org/a.png" }, "errors:quizz.mediaTypePending"],
  ])("opens the question whose typed entry cannot be taken over (%j)", (typed, message) => {
    mountEditor(<QuizzEditorSidebar />, [choice("A"), sequencing])
    perform(() => editor.updateQuestion(1, typed))
    selectSlide(1)
    selectSlide(2)
    saveSelected()

    expect(emitted(EVENTS.CATALOG.ADD)).toEqual([])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(`quizz:slideLabel 2: ${message}`)
    expect(editor.currentIndex).toBe(1)
  })

  it("saves one by one and keeps only the rejected question selected", () => {
    mountEditor(
      <QuizzEditorSidebar />,
      ["A", "B", "C"].map((q) => choice(q)),
    )
    selectSlide(1)
    selectSlide(2)
    selectSlide(3)

    saveSelected()
    expect(emitted(EVENTS.CATALOG.ADD)).toHaveLength(1)
    const [first] = emitted(EVENTS.CATALOG.ADD)
    fire(EVENTS.CATALOG.ADD_SUCCESS, { id: "a", clientRef: first.clientRef })
    const [, second] = emitted(EVENTS.CATALOG.ADD)
    expect(second.clientRef).not.toBe(first.clientRef)
    fire(EVENTS.CATALOG.ADD_SUCCESS, { id: "a", clientRef: first.clientRef })
    expect(emitted(EVENTS.CATALOG.ADD)).toHaveLength(2)
    fire(EVENTS.CATALOG.ERROR, "errors:catalog.saveFailed")
    fire(EVENTS.CATALOG.ADD_SUCCESS, { id: "c" })

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "quizz:slideLabel 2: errors:catalog.saveFailed",
    )
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.savedCount 2",
    )
    expect(selectedTitles()).toEqual(["B"])

    saveSelected()
    expect(emitted(EVENTS.CATALOG.ADD)[3]).toEqual(second)
    fire(EVENTS.CATALOG.ADD_SUCCESS, { id: "b", clientRef: second.clientRef })
    expect(selectedTitles()).toEqual([])
  })

  it("repeats the same request when the reply was lost", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A"), choice("B")])
    selectSlide(1)
    selectSlide(2)
    saveSelected()

    setConnected(false, () => editor.setSubject("neu"))
    // Unconfirmed: neither reported nor sent as a new request.
    saveCurrent()
    expect(toast.error).not.toHaveBeenCalled()
    expect(emitted(EVENTS.CATALOG.ADD)).toHaveLength(1)

    setConnected(true, () => editor.setSubject("neuer"))
    saveCurrent()
    const [first, second, ...more] = emitted(EVENTS.CATALOG.ADD)
    expect(second).toEqual(first)
    expect(more).toEqual([])

    // An equal entry in a list confirms nothing: it may be another one.
    fire(EVENTS.CATALOG.DATA, [{ id: "a", question: choice("A") }])
    expect(selectedTitles()).toEqual(["A", "B"])

    fire(EVENTS.CATALOG.ADD_SUCCESS, { id: "a-2", clientRef: first.clientRef })
    expect(selectedTitles()).toEqual(["B"])
    fire(EVENTS.CATALOG.ADD_SUCCESS, { id: "b" })
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.savedCount 2",
    )
  })

  it("sends nothing while offline", () => {
    mountEditor(<QuizzEditorSidebar />, [choice("A")])
    setConnected(false, () => editor.setSubject("neu"))

    saveCurrent()

    expect(emitted(EVENTS.CATALOG.ADD)).toEqual([])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "errors:catalog.saveFailed",
    )
  })
})
