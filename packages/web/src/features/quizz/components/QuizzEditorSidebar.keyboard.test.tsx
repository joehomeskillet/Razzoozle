import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import QuizzEditorSidebar from "./QuizzEditorSidebar"
import {
  byLabel,
  choice,
  cleanup,
  editor,
  findAll,
  focused,
  hasText,
  mountEditor,
  perform,
  setupDom,
} from "./__tests__/editorHarness"

vi.mock("react-i18next", async () => (await import("./__tests__/editorHarness")).i18nMock)
vi.mock("@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./__tests__/editorHarness")).socketContextMock)
vi.mock("@razzoozle/web/hooks/useScreenSize", () => ({
  default: () => ({ width: 1200, height: 800 }),
}))
vi.mock("@radix-ui/react-dropdown-menu", async () =>
  (await import("@razzoozle/web/features/manager/components/results/testDropdownMenu")).dropdownMenu)
vi.mock("@hello-pangea/dnd", () => {
  const provided = { innerRef: () => {} }
  return {
    useMouseSensor: () => {},
    useTouchSensor: () => {},
    DragDropContext: ({ children }: { children: ReactNode }) => children,
    Droppable: ({ children }: { children: (props: typeof provided) => ReactNode }) => children(provided),
    Draggable: ({ children }: {
      children: (props: typeof provided, snapshot: { isDragging: boolean }) => ReactNode
    }) => children(provided, { isDragging: false }),
  }
})

const row = (n: number) => byLabel(`quizz:slideLabel ${n}`)
const press = (n: number, key: string, altKey = false) => {
  const preventDefault = vi.fn()
  perform(() => row(n).onKeyDown({ key, altKey, preventDefault }))
  expect(preventDefault).toHaveBeenCalledOnce()
}
const titles = () => editor.questions.map((question) => question.question)

beforeEach(setupDom)
afterEach(cleanup)

it("one_tab_stop", () => {
  mountEditor(<QuizzEditorSidebar />, Array.from({ length: 28 }, (_, index) => choice(`Frage ${index + 1}`)))
  const rows = findAll((p) => p.role === "button" && p.id?.startsWith("slide-"))
  expect(rows).toHaveLength(28)
  expect(rows.filter((row) => row.tabIndex === 0)).toEqual([row(1)])
  perform(() => row(2).onFocus())
  expect(row(1).tabIndex).toBe(-1)
  expect(row(2).tabIndex).toBe(0)
})

it("moves focus with arrows, Home and End, then opens with Enter", () => {
  mountEditor(<QuizzEditorSidebar />, ["A", "B", "C"].map((title) => choice(title)))
  press(1, "ArrowDown")
  press(2, "End")
  press(3, "ArrowUp")
  press(2, "Home")
  expect(focused).toEqual([row(2).id, row(3).id, row(2).id, row(1).id])
  expect(editor.currentIndex).toBe(0)
  press(3, "Enter")
  expect(editor.currentIndex).toBe(2)
})

it("moves the focused row with Alt+arrows and keeps the open question", () => {
  mountEditor(<QuizzEditorSidebar />, ["A", "B", "C"].map((title) => choice(title)))
  perform(() => editor.setCurrentIndex(1))
  const openId = editor.currentQuestion.id
  const movingId = row(1).id
  press(1, "ArrowUp", true)
  expect(titles()).toEqual(["A", "B", "C"])
  press(1, "ArrowDown", true)
  expect(titles()).toEqual(["B", "A", "C"])
  expect(editor.currentQuestion.id).toBe(openId)
  expect(focused.at(-1)).toBe(movingId)
  expect(hasText("quizz:reorderSlide.moved 2")).toBe(true)
  press(2, "ArrowUp", true)
  expect(titles()).toEqual(["A", "B", "C"])
  expect(editor.currentQuestion.id).toBe(openId)
})
