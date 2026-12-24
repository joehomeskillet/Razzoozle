import type {
  DragDropContextProps,
  DragStart,
  SensorAPI,
} from "@hello-pangea/dnd"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuizzEditorSidebar from "./QuizzEditorSidebar"
import {
  byLabel,
  choice,
  cleanup,
  editor,
  mountEditor,
  perform,
  setupDom,
} from "./__tests__/editorHarness"

const announce = vi.fn()
let keyboard: EventTarget

vi.mock(
  "react-i18next",
  async () => (await import("./__tests__/editorHarness")).i18nMock,
)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./__tests__/editorHarness")).socketContextMock,
)
vi.mock("@razzoozle/web/hooks/useScreenSize", () => ({
  default: () => ({ width: 1200, height: 800 }),
}))

vi.mock("@hello-pangea/dnd", async (importOriginal) => {
  const { useKeyboardSensor } =
    await importOriginal<typeof import("@hello-pangea/dnd")>()

  // Use the library's keyboard sensor. Supply the adjacent drop target and
  // responder transport here because the Node DOM shim has no layout.
  return {
    DragDropContext: ({
      children,
      onDragStart,
      onDragUpdate,
      onDragEnd,
    }: DragDropContextProps) => {
      const api: SensorAPI = {
        findClosestDraggableId: (event) =>
          (event as CustomEvent<string>).detail ?? null,
        canGetLock: () => true,
        isLockClaimed: () => false,
        tryReleaseLock: () => {},
        findOptionsForDraggable: () => null,
        tryGetLock: (draggableId) => ({
          abort: () => {},
          isActive: () => true,
          shouldRespectForcePress: () => false,
          fluidLift: () => {
            throw new Error("Expected a keyboard drag")
          },
          snapLift: () => {
            const start: DragStart = {
              draggableId,
              type: "DEFAULT",
              mode: "SNAP",
              source: {
                droppableId: "questions",
                index: editor.questions.findIndex(
                  (question) => question.id === draggableId,
                ),
              },
            }
            let destination = start.source
            onDragStart?.(start, { announce })

            return {
              isActive: () => true,
              shouldRespectForcePress: () => false,
              moveDown: () => {
                destination = { ...start.source, index: start.source.index + 1 }
                onDragUpdate?.(
                  { ...start, destination, combine: null },
                  { announce },
                )
              },
              moveUp: () => {},
              moveLeft: () => {},
              moveRight: () => {},
              drop: () =>
                onDragEnd(
                  { ...start, destination, combine: null, reason: "DROP" },
                  { announce },
                ),
              cancel: () =>
                onDragEnd(
                  {
                    ...start,
                    destination: null,
                    combine: null,
                    reason: "CANCEL",
                  },
                  { announce },
                ),
            }
          },
        }),
      }
      useKeyboardSensor(api)

      return children
    },
    Droppable: ({
      children,
    }: {
      children: (_provided: { innerRef: () => void }) => ReactNode
    }) => children({ innerRef: () => {} }),
    Draggable: ({
      children,
      draggableId,
    }: {
      draggableId: string
      children: (
        _provided: {
          innerRef: () => void
          dragHandleProps: { "data-rfd-drag-handle-draggable-id": string }
        },
        _snapshot: { isDragging: boolean },
      ) => ReactNode
    }) =>
      children(
        {
          innerRef: () => {},
          dragHandleProps: {
            "data-rfd-drag-handle-draggable-id": draggableId,
          },
        },
        { isDragging: false },
      ),
  }
})

const keyCodes = { Space: 32, ArrowDown: 40, Escape: 27 }

const press = (key: keyof typeof keyCodes, handleId: string) => {
  const event = new CustomEvent("keydown", {
    detail: handleId,
    cancelable: true,
  })
  Object.defineProperty(event, "keyCode", { value: keyCodes[key] })
  perform(() => keyboard.dispatchEvent(event))
  expect(event.defaultPrevented).toBe(true)
}

const titles = () => editor.questions.map((question) => question.question)
const firstHandle = () =>
  byLabel("quizz:reorderSlideLabel 1")["data-rfd-drag-handle-draggable-id"]

beforeEach(() => {
  setupDom()
  keyboard = new EventTarget()
  window.addEventListener = keyboard.addEventListener.bind(keyboard)
  window.removeEventListener = keyboard.removeEventListener.bind(keyboard)
  mountEditor(
    <QuizzEditorSidebar />,
    ["A", "B", "C"].map((title) => choice(title)),
  )
  perform(() => editor.setCurrentIndex(1))
})
afterEach(cleanup)

describe("keyboard slide reordering", () => {
  it("drops with Space and keeps the active question as its index changes", () => {
    const activeId = editor.currentQuestion.id
    const handle = firstHandle()

    press("Space", handle)
    press("ArrowDown", handle)
    expect(titles()).toEqual(["A", "B", "C"])
    press("Space", handle)

    expect(titles()).toEqual(["B", "A", "C"])
    expect(editor.currentQuestion.id).toBe(activeId)
    expect(editor.currentIndex).toBe(0)
    expect(announce.mock.calls).toEqual([
      ["quizz:reorderSlide.pickedUp 1"],
      ["quizz:reorderSlide.moved 2"],
      ["quizz:reorderSlide.dropped 2"],
    ])
  })

  it("cancels with Escape and keeps the original order and active question", () => {
    const activeId = editor.currentQuestion.id
    const handle = firstHandle()

    press("Space", handle)
    press("ArrowDown", handle)
    press("Escape", handle)

    expect(titles()).toEqual(["A", "B", "C"])
    expect(editor.currentQuestion.id).toBe(activeId)
    expect(editor.currentIndex).toBe(1)
    expect(announce).toHaveBeenLastCalledWith("quizz:reorderSlide.cancelled 1")
  })
})
