import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { createDomDocument, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { buildTypePatch } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { TemplateApiError } from "@razzoozle/web/lib/templatesApi"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useQuizzManager } from "@razzoozle/web/features/manager/components/configurations/quizzes/useQuizzManager"
import { FakeFileReader } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { Route as QuizLayout } from "@razzoozle/web/pages/manager/quizz/layout"
import {
  createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider,
} from "@tanstack/react-router"
import { act, useEffect, useSyncExternalStore, type ChangeEvent, type PropsWithChildren } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import QuizzEditorShell from "../QuizzEditorShell"
import QuestionEditorAnswers from "../QuestionEditor/QuestionEditorAnswers"
import QuestionEditorTitle from "../QuestionEditor/QuestionEditorTitle"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"

const handlers = vi.hoisted(() => new Map<string, Set<(value: unknown) => void>>())
const io = vi.hoisted(() => ({
  emit: vi.fn(),
  handlers,
  on: (event: string, callback: (value: unknown) => void) => {
    handlers.set(event, (handlers.get(event) ?? new Set()).add(callback))
  },
  change: new Set<() => void>(),
  connected: true,
  toast: { success: vi.fn(), error: vi.fn() },
  updateTemplate: vi.fn(),
  createTemplate: vi.fn(),
  reload: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => {
    const isConnected = useSyncExternalStore((notify) => {
      io.change.add(notify)
      return () => io.change.delete(notify)
    }, () => io.connected)
    return { isConnected, socket: io, reconnect: () => connection(false) }
  },
  useEvent: (event: string, callback: (value: unknown) => void) => {
    useEffect(() => {
      const handlers = io.handlers.get(event) ?? new Set()
      io.handlers.set(event, handlers)
      handlers.add(callback)
      return () => { handlers.delete(callback) }
    }, [event, callback])
  },
}))

vi.mock("react-i18next", () => {
  const t = (key: string | string[], options?: { label?: string }) => {
    const first = Array.isArray(key) ? key[0] : key
    return options?.label ? `${first} ${options.label}` : first
  }
  return { useTranslation: () => ({ t, i18n: { exists: () => true, language: "en" } }) }
})
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ quizz: [] }),
}))
vi.mock("react-hot-toast", () => ({ default: io.toast }))
vi.mock("motion/react", () => ({ useReducedMotion: () => true }))
vi.mock("@razzoozle/web/lib/templatesApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/lib/templatesApi")>()),
  updateTemplate: io.updateTemplate,
  createTemplate: io.createTemplate,
}))
vi.mock("@radix-ui/react-alert-dialog", () => ({
  Root: ({ open, children }: PropsWithChildren<{ open: boolean }>) => open ? <div>{children}</div> : null,
  Portal: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Overlay: () => null,
  Content: ({ children }: PropsWithChildren) => <div role="alertdialog">{children}</div>,
  Title: ({ children }: PropsWithChildren) => <h2>{children}</h2>,
  Description: ({ children }: PropsWithChildren) => <p>{children}</p>,
  Cancel: ({ children }: PropsWithChildren) => children,
}))
vi.mock("@razzoozle/web/features/quizz/components/QuizzEditorSidebar", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor", () => ({
  default: function EditorProbe() {
    editor = useQuizzEditor()
    return <><QuestionEditorTitle /><QuestionEditorAnswers /></>
  },
}))

const question: Question = {
  question: "Which answer?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5,
}
const quizz = { id: "quiz-1", subject: "Quiz", questions: [question] }
const reply = (event: string, value: unknown) => {
  for (const handler of [...(io.handlers.get(event) ?? [])]) handler(value)
}
const connection = (connected: boolean) => {
  io.connected = connected
  reply(connected ? "connect" : "disconnect", undefined)
  for (const notify of io.change) notify()
}

let quizList: ReturnType<typeof useQuizzManager>
const QuizList = () => {
  quizList = useQuizzManager()
  return <p>Quiz list</p>
}

const createTestRouter = (paths: string[], initialIndex?: number) => {
  const rootRoute = createRootRoute({ component: Outlet })
  const layout = createRoute({
    getParentRoute: () => rootRoute,
    path: "manager/quizz",
    component: QuizLayout.options.component,
  })
  const index = createRoute({ getParentRoute: () => layout, path: "/" })
  const detail = createRoute({ getParentRoute: () => layout, path: "$quizzId" })
  const list = createRoute({
    getParentRoute: () => rootRoute, path: "manager/config/$tab", component: QuizList,
  })
  const login = createRoute({ getParentRoute: () => rootRoute, path: "manager" })
  return createRouter({
    routeTree: rootRoute.addChildren([layout.addChildren([index, detail]), list, login]),
    history: createMemoryHistory({ initialEntries: paths, initialIndex }),
    isServer: false,
  })
}

let editor: ReturnType<typeof useQuizzEditor>
let container: DomElement
let root: Root
let keyboard: ((event: Partial<KeyboardEvent>) => void) | undefined
let router: ReturnType<typeof createTestRouter>

const mount = async (...paths: string[]) => {
  router = createTestRouter(paths)
  await act(async () => {
    root.render(<RouterProvider router={router} />)
    await router.load()
  })
}

const pressSave = () => keyboard?.({ ctrlKey: true, key: "s", preventDefault: vi.fn() })

// Access button callbacks through the repository's minimal React DOM shim.
const button = (element: DomElement, label: string): HTMLButtonElement | undefined => {
  const propsKey = Object.keys(element).find((key) => key.startsWith("__reactProps"))
  const props = propsKey ? Reflect.get(element, propsKey) : undefined
  if (element.tagName === "BUTTON" && props?.children?.props?.children === label) {
    return element as unknown as HTMLButtonElement
  }
  for (const child of element.children) {
    if (typeof child === "object" && child && "tagName" in child) {
      const found = button(child as DomElement, label)
      if (found) return found
    }
  }
}
const click = (label: string) => {
  const node = button(container, label)
  expect(node, label).toBeDefined()
  const propsKey = Object.keys(node!).find((key) => key.startsWith("__reactProps"))!
  Reflect.get(node!, propsKey).onClick()
}

const descendants = (node: DomElement): DomElement[] => node.children
  .filter((child): child is DomElement => !!child && typeof child === "object" && "tagName" in child)
  .flatMap((child) => [child, ...descendants(child)])

beforeEach(() => {
  const doc = createDomDocument()
  const storage = new Map<string, string>()
  const createElement = doc.createElement
  Object.assign(doc, {
    getElementById: (id: string) => descendants(container).find((node) => node.getAttribute("id") === id) ?? null,
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text, parentNode: null, ownerDocument: doc }),
    createElementNS: (_namespace: string, tag: string) => createElement(tag),
    createElement: (tag: string) => {
      const element = createElement(tag)
      Object.assign(element, {
        focus: () => { doc.activeElement = element },
        querySelectorAll: (selector: string) => descendants(element).filter((node) =>
          selector === "[aria-label]" ? node.hasAttribute("aria-label") : node.tagName.toLowerCase() === selector),
        querySelector: (selector: string) => descendants(element).find((node) => node.tagName.toLowerCase() === selector) ?? null,
        insertBefore: (child: DomElement, sibling: DomElement) => {
          const position = element.children.indexOf(sibling)
          child.parentNode = element
          element.children.splice(position, 0, child)
        },
      })
      if (tag === "select") Object.defineProperty(element, "options", { get: () => element.children })
      return element
    },
  })
  Object.assign(doc.defaultView, {
    setTimeout, clearTimeout,
    requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
    cancelAnimationFrame: clearTimeout,
    location: { reload: io.reload },
    addEventListener: (event: string, callback: typeof keyboard) => {
      if (event === "keydown") keyboard = callback
    },
    removeEventListener: (event: string, callback: typeof keyboard) => {
      if (event === "keydown" && keyboard === callback) keyboard = undefined
    },
  })
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("self", doc.defaultView)
  vi.stubGlobal("scrollTo", vi.fn())
  vi.stubGlobal("document", doc)
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  io.connected = true
  vi.clearAllMocks()
  useManagerStore.setState({ username: "test", role: "admin", config: {} as ManagerConfig })
  container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  // Ends what the shared request queue still waits for.
  connection(false)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it("requires a title before saving a new quiz", async () => {
  Object.assign(document, { getElementById: () => null })
  await mount("/manager/quizz/")
  act(() => editor.updateQuestion(0, question))
  act(pressSave)

  expect(io.toast.error).toHaveBeenCalledWith("errors:quizz.subjectEmpty")
  expect(io.emit.mock.calls.map(([event]) => event)).not.toContain(EVENTS.QUIZZ.SAVE)
})

it("saves a true/false question that was switched from an empty fill-blank", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, { question: "Is Bern the capital?" })
  })
  act(() => editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "fill-blank")))
  act(() => editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "boolean")))
  act(pressSave)

  expect(io.toast.error).not.toHaveBeenCalled()
  const [event, payload] = io.emit.mock.lastCall!
  expect(event).toBe(EVENTS.QUIZZ.SAVE)
  expect(payload.questions[0]).toMatchObject({ type: "boolean", answers: ["Wahr", "Falsch"], solutions: [0] })
  expect(payload.questions[0].slots).toBeUndefined()
})

it("names the field that keeps a quiz from being saved as a template", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  const key = "errors:quizz.slotOptionEmpty"
  io.createTemplate.mockRejectedValueOnce(new TemplateApiError(key, key))
  await act(async () => click("manager:templates.saveAsTemplate"))

  expect(io.createTemplate).toHaveBeenCalledWith(expect.objectContaining({ fromQuizId: "quiz-1" }))
  expect(io.toast.error).toHaveBeenCalledWith(key)
})

it("saves a micro-lesson with a single filled line", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, { ...question, type: "micro-lesson", answers: ["One line", ""], solutions: [] })
  })
  act(pressSave)

  expect(io.toast.error).not.toHaveBeenCalled()
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.SAVE, expect.objectContaining({
    questions: [expect.objectContaining({ type: "micro-lesson", answers: ["One line"], solutions: [] })],
  }))
})

it.each([
  ["word-cloud", "quizz:wordCloud.termInputLabel B", "Content"],
  ["brainstorm", "quizz:brainstorm.ideaInputLabel B", "Content"],
  // One filled line is a valid micro-lesson, so only a fully blank one fails.
  ["micro-lesson", "quizz:microLesson.lineInputLabel 1", ""],
] as const)("focuses and describes the blank %s field after saving", async (type, name, first) => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, { ...question, type, answers: [first, ""], solutions: [] })
  })

  const nodes = descendants(container)
  const title = nodes.find((node) => node.getAttribute("aria-label") === "quizz:question.inputLabel")
  const label = nodes.find((node) => node.tagName === "LABEL" && Reflect.get(node, "textContent") === name)
  const answerId = label?.getAttribute("for")
  const answer = answerId && document.getElementById(answerId)
  if (!title || !label || !answer) throw new Error(`Missing editor fields for ${type}`)

  act(pressSave)

  expect(io.toast.error).toHaveBeenCalledWith("errors:quizz.answerEmpty")
  expect(answer.getAttribute("aria-invalid")).toBe("true")
  expect(title.getAttribute("aria-invalid")).toBeNull()
  const description = document.getElementById(answer.getAttribute("aria-describedby")!)
  expect(description?.textContent).toBe("errors:quizz.answerEmpty")
  await vi.waitFor(() => expect(document.activeElement).toBe(answer))
  expect(answer.getAttribute("aria-labelledby")).toBe(label.getAttribute("id"))
})

it("opens a stored micro-lesson without answers, takes a line and saves it", async () => {
  await mount("/manager/quizz/quiz-1")
  const stored: Question = { type: "micro-lesson", question: "Lesson", time: 20, cooldown: 5 }
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [stored], updatedAt: "v1" }))
  expect(editor.currentQuestion.answers).toBeUndefined()

  const lines = () => descendants(container).filter((node) =>
    node.tagName === "INPUT" && node.getAttribute("id")?.includes("-answer-"))
  expect(lines()).toHaveLength(1)
  const [line] = lines()
  const propsKey = Object.keys(line).find((key) => key.startsWith("__reactProps"))!
  act(() => Reflect.get(line, propsKey).onChange({ target: { value: "First line" } }))
  act(pressSave)

  expect(io.toast.error).not.toHaveBeenCalled()
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, {
    id: "quiz-1",
    subject: "Quiz",
    questions: [{ ...stored, answers: ["First line"] }],
    expectedUpdatedAt: "v1",
  })
})

it("keeps the unit of a stored mathematics question after a title change", async () => {
  await mount("/manager/quizz/quiz-1")
  const stored: Question = {
    type: "mathematik", question: "How long is the line?",
    correct: 3.14, tolerance: 0.01, decimals: 2, unit: "cm", time: 20, cooldown: 5,
  }
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [stored], updatedAt: "v1" }))
  act(() => editor.setSubject("Renamed"))
  act(pressSave)

  expect(io.toast.error).not.toHaveBeenCalled()
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, {
    id: "quiz-1", subject: "Renamed", questions: [stored], expectedUpdatedAt: "v1",
  })
})

it("replaces the new URL, retains edits made during the save, and then updates the same quiz", async () => {
  await mount("/manager/config/quiz", "/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, question)
  })
  const questionId = editor.currentQuestion.id
  act(() => { pressSave(); pressSave() })
  expect(io.emit.mock.calls.filter(([event]) => event === EVENTS.QUIZZ.SAVE)).toHaveLength(1)

  act(() => editor.setSubject("Edited during the save"))
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1" }))
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  expect(router.history.length).toBe(2)
  expect(editor.currentQuestion.id).toBe(questionId)
  expect(editor.subject).toBe("Edited during the save")
  expect(editor.isDirty).toBe(true)
  act(pressSave)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({
    id: "quiz-1", subject: "Edited during the save", expectedUpdatedAt: "v1",
  }))
})

it.each(["create", "update"])("keeps a timed-out %s pending until its original confirmation arrives", async (kind) => {
  const creating = kind === "create"
  await mount(creating ? "/manager/quizz/" : "/manager/quizz/quiz-1")
  if (creating) act(() => editor.updateQuestion(0, question))
  else act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v0" }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  io.emit.mockClear()

  act(() => editor.setSubject("Original save"))
  act(pressSave)
  act(() => { vi.advanceTimersByTime(15_000) })
  act(() => editor.setSubject("Edited after the timeout"))
  act(pressSave)
  expect(io.emit).toHaveBeenCalledTimes(1)

  const confirmation = creating ? EVENTS.QUIZZ.SAVE_SUCCESS : EVENTS.QUIZZ.UPDATE_SUCCESS
  await act(async () => reply(confirmation, { id: "quiz-1", updatedAt: "v1" }))
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  expect(editor.quizzId).toBe("quiz-1")
  expect(editor.updatedAt).toBe("v1")
  expect(editor.subject).toBe("Edited after the timeout")
  expect(editor.isDirty).toBe(true)
  act(() => { vi.advanceTimersByTime(400) })
  const draftKey = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", "quiz-1"])
  expect(JSON.parse(localStorage.getItem(draftKey) ?? "null")).toMatchObject({
    subject: "Edited after the timeout", updatedAt: "v1",
  })

  act(pressSave)
  expect(io.emit).toHaveBeenCalledTimes(2)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({
    id: "quiz-1", subject: "Edited after the timeout", expectedUpdatedAt: "v1",
  }))
})

it("does not adopt the id of an import that is confirmed during the first save", async () => {
  await mount("/manager/config/quiz")
  vi.stubGlobal("FileReader", FakeFileReader)
  const files = [new File([JSON.stringify({ subject: "Import", questions: [question] })], "a.json")]
  await act(async () => {
    quizList.handleImport({ target: { files, value: "" } } as unknown as ChangeEvent<HTMLInputElement>)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await act(async () => router.navigate({ to: "/manager/quizz" }))
  act(() => {
    editor.setSubject("New quiz")
    editor.updateQuestion(0, question)
  })
  act(pressSave)
  const saves = () => io.emit.mock.calls.filter(([event]) => event === EVENTS.QUIZZ.SAVE).map(([, data]) => data.subject)
  expect(saves()).toEqual(["Import"])

  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "imported", updatedAt: "i1" }))
  expect(editor.quizzId).toBeNull()
  expect(saves()).toEqual(["Import", "New quiz"])
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "new-quiz", updatedAt: "n1" }))
  expect(editor.quizzId).toBe("new-quiz")
  expect(editor.updatedAt).toBe("n1")
})

it("ends an unconfirmed save when the connection drops", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  act(() => editor.setSubject("Sent edit"))
  act(pressSave)
  act(() => { vi.advanceTimersByTime(15_000) })
  expect(io.toast.error).not.toHaveBeenCalled()

  act(() => connection(false))
  expect(io.toast.error).toHaveBeenCalledExactlyOnceWith("quizz:editor.saveInterrupted")
  act(() => connection(true))
  io.emit.mockClear()
  act(pressSave)
  expect(io.emit).toHaveBeenCalledExactlyOnceWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({
    subject: "Sent edit", expectedUpdatedAt: "v1",
  }))
})

it("keeps the editor when the connection drops and retries on an older server", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => editor.setSubject("Offline change"))
  const questionId = editor.currentQuestion.id
  act(pressSave)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.not.objectContaining({ expectedUpdatedAt: expect.anything() }))
  act(() => connection(false))
  expect(io.toast.error).toHaveBeenCalledWith("quizz:editor.saveInterrupted")
  expect(editor.currentQuestion.id).toBe(questionId)
  expect(editor.subject).toBe("Offline change")
  io.emit.mockClear()
  act(pressSave)
  expect(io.emit).not.toHaveBeenCalled()
  act(() => connection(true))
  act(pressSave)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({ subject: "Offline change" }))
})

it("unlocks an unauthorized save and keeps the draft when login navigation is blocked", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Unsaved edit"))
  act(pressSave)

  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, undefined))
  expect(io.toast.error).toHaveBeenCalledWith("quizz:editor.saveUnauthorized")
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  expect(editor.isDirty).toBe(true)
  io.emit.mockClear()
  act(() => click("common:save"))
  expect(io.emit).toHaveBeenCalledOnce()
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({ subject: "Unsaved edit", expectedUpdatedAt: "v1" }))
})

it("keeps the latest draft before reloading after a missing save reply", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })

  act(() => editor.setSubject("Sent edit"))
  act(pressSave)
  act(() => { vi.advanceTimersByTime(15_000) })
  act(() => editor.setSubject("Latest edit"))
  const key = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", "quiz-1"])
  const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new Error("storage unavailable")
  })
  act(() => click("quizz:editor.reload"))
  expect(io.reload).not.toHaveBeenCalled()
  expect(io.toast.error).toHaveBeenCalledWith("quizz:editor.draftPersistFailed")
  expect(editor.subject).toBe("Latest edit")

  setItem.mockRestore()
  io.reload.mockImplementationOnce(() => {
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toMatchObject({ subject: "Latest edit", updatedAt: "v1" })
  })
  act(() => click("quizz:editor.reload"))
  expect(io.reload).toHaveBeenCalledOnce()

  act(() => root.render(null))
  // The reloaded page starts on a connection of its own.
  connection(false)
  connection(true)
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v2" }))
  act(() => click("quizz:editor.restoreDraft"))
  act(pressSave)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({ subject: "Latest edit", expectedUpdatedAt: "v1" }))
})

it("blocks navigation until changes are discarded through the leave dialog", async () => {
  await mount("/manager/config/quiz", "/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => editor.setSubject("Unsaved"))
  await act(async () => { void router.navigate({ to: "/manager/config/$tab", params: { tab: "quiz" } }) })
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  await act(async () => click("manager:editor.discard"))
  expect(router.state.location.pathname).toBe("/manager/config/quiz")
})

it("saves a title-only edit of a legacy boolean question with leftover slots", async () => {
  const legacy = {
    ...question, type: "boolean", answers: ["True", "False"],
    segments: ["", ""], slots: [{ options: ["", ""], correctIndex: 0 }],
  }
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [legacy], updatedAt: "v1" }))
  act(() => editor.setSubject("Renamed"))
  act(pressSave)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, {
    id: "quiz-1",
    subject: "Renamed",
    expectedUpdatedAt: "v1",
    questions: [{ ...question, type: "boolean", answers: ["True", "False"] }],
  })
})

it("only removes the expected version after an explicit conflict overwrite", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Conflicting edit"))
  act(pressSave)
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict"))
  expect(editor.isDirty).toBe(true)
  act(() => click("quizz:editor.overwrite"))
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, {
    id: "quiz-1", subject: "Conflicting edit", questions: [expect.objectContaining(question)],
  })
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v3" }))
  expect(editor.updatedAt).toBe("v3")
  expect(editor.isDirty).toBe(false)
})

it("restores a local draft with its original expected version and removes it on save", async () => {
  const key = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", "quiz-1"])
  localStorage.setItem(key, JSON.stringify({
    ...quizz, subject: "Draft", themeId: "", savedAt: Date.now(), updatedAt: "v1",
  }))
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v2" }))
  act(() => click("quizz:editor.restoreDraft"))
  expect(editor.subject).toBe("Draft")
  expect(editor.isDirty).toBe(true)
  act(pressSave)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({ expectedUpdatedAt: "v1" }))
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v3" }))
  expect(localStorage.getItem(key)).toBeNull()
})

it("ends a missing quiz lookup with a route back to the list", async () => {
  await mount("/manager/quizz/missing")
  expect(io.emit).toHaveBeenCalledWith(EVENTS.QUIZZ.GET, "missing")
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound"))
  await act(async () => click("manager:common.back"))
  expect(router.state.location.pathname).toBe("/manager/config/quiz")
})

it("attributes overlapping import and editor load replies to their own requests", async () => {
  await mount("/manager/config/quiz")
  vi.stubGlobal("FileReader", FakeFileReader)
  for (const subject of ["Import A", "Import B"]) {
    const files = [new File([JSON.stringify({ subject, questions: [question] })], "quiz.json")]
    await act(async () => {
      quizList.handleImport({ target: { files, value: "" } } as unknown as ChangeEvent<HTMLInputElement>)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }

  await act(async () => router.navigate({ to: "/manager/quizz/$quizzId", params: { quizzId: "missing" } }))
  expect(io.emit).not.toHaveBeenCalledWith(EVENTS.QUIZZ.GET, "missing")
  act(() => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "import-a", updatedAt: "a1" }))
  expect(io.toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.imported")
  expect(io.emit).not.toHaveBeenCalledWith(EVENTS.QUIZZ.GET, "missing")

  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave"))
  expect(io.toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.failedToSave")
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.GET, "missing")
  expect(button(container, "manager:common.back")).toBeUndefined()

  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound"))
  expect(button(container, "manager:common.back")).toBeDefined()
  expect(io.toast.error).toHaveBeenCalledOnce()
})

it("saves the edited template name through REST and keeps later edits dirty", async () => {
  const meta = { id: "tpl", name: "Template", category: "custom", description: "", tags: [], questionCount: 1 }
  let resolve!: () => void
  io.updateTemplate.mockImplementation(() => new Promise<void>((done) => { resolve = done }))
  const route = createRootRoute({
    component: () => (
      <QuizzEditorProvider initialData={{ ...quizz, id: meta.id }}>
        <QuizzEditorShell templateMode={{ templateId: meta.id, meta }} />
      </QuizzEditorProvider>
    ),
  })
  const templateRouter = createRouter({ routeTree: route, history: createMemoryHistory(), isServer: false })
  await act(async () => {
    root.render(<RouterProvider router={templateRouter} />)
    await templateRouter.load()
  })
  act(() => editor.setSubject("Renamed"))
  act(pressSave)
  expect(io.updateTemplate).toHaveBeenCalledWith("tpl", expect.objectContaining({ name: "Renamed" }))
  expect(io.emit).not.toHaveBeenCalled()
  act(() => editor.setSubject("Edited again"))
  await act(async () => resolve())
  expect(editor.isDirty).toBe(true)
})

it("opens an empty template draft with an editable first question", async () => {
  const meta = { id: "draft", name: "Template", category: "custom", description: "", tags: [], questionCount: 0 }
  const route = createRootRoute({
    component: () => (
      <QuizzEditorProvider initialData={{ id: meta.id, subject: meta.name, questions: [] }}>
        <QuizzEditorShell templateMode={{ templateId: meta.id, meta }} />
      </QuizzEditorProvider>
    ),
  })
  const templateRouter = createRouter({ routeTree: route, history: createMemoryHistory(), isServer: false })
  await act(async () => {
    root.render(<RouterProvider router={templateRouter} />)
    await templateRouter.load()
  })
  expect(editor.isDirty).toBe(false)
  act(() => editor.updateQuestion(0, question))
  io.updateTemplate.mockResolvedValueOnce(undefined)
  await act(async () => pressSave())
  expect(io.updateTemplate).toHaveBeenCalledWith("draft", expect.objectContaining({
    questions: [question],
  }))
})
