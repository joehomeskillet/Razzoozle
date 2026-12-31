import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { createDomDocument, typedProps, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { buildTypePatch } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { TemplateApiError } from "@razzoozle/web/lib/templatesApi"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import QuizzDrafts from "@razzoozle/web/features/manager/components/configurations/quizzes/QuizzDrafts"
import { useQuizzManager } from "@razzoozle/web/features/manager/components/configurations/quizzes/useQuizzManager"
import { Route as ConfigLayout } from "@razzoozle/web/pages/manager/config"
import { Route as QuizLayout } from "@razzoozle/web/pages/manager/quizz/layout"
import {
  createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider,
} from "@tanstack/react-router"
import {
  act, useEffect, useSyncExternalStore,
  type ChangeEvent, type MouseEventHandler, type PropsWithChildren, type ReactElement, type ReactNode,
} from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import wortartenTemplate from "../../../../../../../config/templates/tpl-deutsch-wortarten.json"
import { stageGeneratedQuizDraft } from "../../drafts"
import QuizzEditorShell from "../QuizzEditorShell"
import { slideElementId } from "../QuizzEditorCard"
import QuestionEditorAnswers from "../QuestionEditor/QuestionEditorAnswers"
import QuestionEditorConfig from "../QuestionEditor/QuestionEditorConfig"
import QuestionEditorSlider from "../QuestionEditor/QuestionEditorSlider"
import QuestionEditorDropPin from "../QuestionEditor/QuestionEditorDropPin"
import QuestionEditorMatching from "../QuestionEditor/QuestionEditorMatching"
import QuestionEditorMathe from "../QuestionEditor/QuestionEditorMathe"
import QuestionEditorSentence from "../QuestionEditor/QuestionEditorSentence"
import QuestionEditorSequencing from "../QuestionEditor/QuestionEditorSequencing"
import QuestionEditorTitle from "../QuestionEditor/QuestionEditorTitle"
import QuestionEditorVokabel from "../QuestionEditor/QuestionEditorVokabel"
import QuestionEditorWortarten from "../QuestionEditor/QuestionEditorWortarten"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"

const handlers = vi.hoisted(() => new Map<string, Set<(...args: unknown[]) => void>>())
// React decides while it loads whether the browser sends input events.
await vi.hoisted(async () => {
  const document = { oninput: null, createElement: () => ({ style: {} }) }
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", { document })
  await import("react-dom/client")
  vi.unstubAllGlobals()
})
const io = vi.hoisted(() => ({
  emit: vi.fn(),
  handlers,
  on: (event: string, callback: (...args: unknown[]) => void) => {
    handlers.set(event, (handlers.get(event) ?? new Set()).add(callback))
  },
  anyHandlers: new Set<(event: string, ...args: unknown[]) => void>(),
  onAny: (callback: (event: string, ...args: unknown[]) => void) => io.anyHandlers.add(callback),
  change: new Set<() => void>(),
  connected: true,
  toast: { success: vi.fn(), error: vi.fn() },
  updateTemplate: vi.fn(),
  createTemplate: vi.fn(),
  listTemplates: vi.fn(),
  reload: vi.fn(),
  pressEscape: () => {},
  fadeOut: false,
  scrollSlide: vi.fn(),
  /** What the preview was opened with, while it is open. */
  preview: null as null | Parameters<typeof import("@razzoozle/web/features/quizz/preview/EditorPreview").EditorPreview>[0],
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => {
    const isConnected = useSyncExternalStore((notify) => {
      io.change.add(notify)
      return () => io.change.delete(notify)
    }, () => io.connected)
    return { isConnected, socket: io, reconnect: () => {
      connection(false)
      queueMicrotask(() => connection(true))
    } }
  },
  useEvent: (event: string, callback: (...args: unknown[]) => void) => {
    useEffect(() => {
      const handlers = io.handlers.get(event) ?? new Set()
      io.handlers.set(event, handlers)
      handlers.add(callback)
      return () => { handlers.delete(callback) }
    }, [event, callback])
  },
}))

vi.mock("react-i18next", () => {
  const t = (key: string | string[], options?: { label?: string; fields?: string; row?: number; title?: string; index?: number; message?: string }) => {
    const first = Array.isArray(key) ? key[0] : key
    if (first === "quizz:editor.slideError") return `Question ${options?.index}: ${options?.message}`
    const detail = options?.label ?? options?.fields ?? options?.row ?? options?.title
    return detail ? `${first} ${detail}` : first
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
  listTemplates: io.listTemplates,
}))
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, title, children, footer }: PropsWithChildren<{ open: boolean; title: ReactNode; footer?: ReactNode }>) =>
    open ? <div role="dialog"><h2>{title}</h2>{children}{footer}</div> : null,
}))
// Moves the focus like Radix does: into the dialog and, without a trigger, nowhere on closing.
vi.mock("@radix-ui/react-alert-dialog", async () => {
  const { cloneElement, createContext, useContext } = await import("react")
  const Dialog = createContext({ open: false, show: () => {} })
  return {
  Root: ({ open, onOpenChange, children }: PropsWithChildren<{ open: boolean; onOpenChange: (open: boolean) => void }>) => {
    if (open) io.pressEscape = () => onOpenChange(false)
    return <Dialog value={{ open, show: () => onOpenChange(true) }}>{children}</Dialog>
  },
  Trigger: ({ children }: { children: ReactElement<{ onClick: () => void }> }) =>
    cloneElement(children, { onClick: useContext(Dialog).show }),
  Portal: ({ children }: PropsWithChildren) => useContext(Dialog).open || io.fadeOut ? <div>{children}</div> : null,
  Overlay: () => null,
  Content: function Content({ children, className, onClickCapture, onOpenAutoFocus, onCloseAutoFocus }: PropsWithChildren<{
    className?: string
    onClickCapture?: MouseEventHandler
    onOpenAutoFocus?: () => void
    onCloseAutoFocus?: (event: { preventDefault: () => void }) => void
  }>) {
    useEffect(() => {
      onOpenAutoFocus?.()
      Object.assign(document, { activeElement: null })
      return () => onCloseAutoFocus?.({ preventDefault: () => {} })
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    return <div role="alertdialog" className={className} onClickCapture={onClickCapture}>{children}</div>
  },
  Title: ({ children }: PropsWithChildren) => <h2>{children}</h2>,
  Description: ({ children }: PropsWithChildren) => <p>{children}</p>,
  Cancel: ({ children }: PropsWithChildren) => children,
  Action: ({ children }: PropsWithChildren) => children,
  }
})
vi.mock("@hello-pangea/dnd", () => ({
  useMouseSensor: () => {},
  useTouchSensor: () => {},
  DragDropContext: ({ children }: PropsWithChildren) => children,
  Droppable: ({ children }: { children: (provided: object) => React.ReactNode }) => children({}),
  Draggable: ({ children }: {
    children: (provided: object, snapshot: { isDragging: boolean }) => React.ReactNode
  }) => children({}, { isDragging: false }),
}))
vi.mock("@razzoozle/web/features/quizz/components/QuizzEditorCard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../QuizzEditorCard")>()),
  default: ({ question }: { question: { id: string } }) => <button id={slideElementId(question.id)} />,
}))
vi.mock("@razzoozle/web/hooks/useScreenSize", () => ({
  default: () => ({ width: 1366, height: 768 }),
}))
vi.mock("@razzoozle/web/features/quizz/preview/EditorPreview", () => ({
  EditorPreview: function Preview(props: NonNullable<typeof io.preview>) {
    useEffect(() => {
      io.preview = props
      return () => { io.preview = null }
    })
    return null
  },
}))
vi.mock("@razzoozle/web/features/quizz/components/CatalogPickerModal", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuestionTypePicker", () => ({ QuestionTypePicker: () => null }))
vi.mock("@razzoozle/web/features/game/components/answers/imageContain", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useObjectContainBox: () => ({
    content: { x: 0, y: 0, width: 500, height: 500 },
    frame: { width: 500, height: 500 },
    ready: true,
    measure: () => {},
  }),
}))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditorAIAssist", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuestionTypeSelector", () => ({
  QuestionTypeSelector: ({ onTypeChange }: { onTypeChange: (type: string) => void }) =>
    ["choice", "poll", "vokabelliste", "multiple-select", "mathematik"].map((type) => (
      <button key={type} data-testid={`switch-${type}`} onClick={() => onTypeChange(type)} />
    )),
}))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor", () => ({
  default: function EditorProbe() {
    editor = useQuizzEditor()
    const { id, type } = editor.currentQuestion
    return <>
      <QuestionEditorTitle />
      {(type as string) === "vokabelliste" ? <QuestionEditorVokabel key={id} onReplaced={() => {}} />
        : type === "wortarten" ? <QuestionEditorWortarten />
        : type === "sequencing" ? <QuestionEditorSequencing key={id} />
        : type === "sentence-builder" ? <QuestionEditorSentence key={id} />
        : type === "drop-pin" ? <QuestionEditorDropPin />
        : type === "mathematik" ? <QuestionEditorMathe />
        : type === "matching" ? <QuestionEditorMatching />
        : type === "slider" ? <QuestionEditorSlider />
        : <QuestionEditorAnswers />}
      <QuestionEditorConfig />
    </>
  },
}))

const question: Question = {
  question: "Which answer?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5,
}
const quizz = { id: "quiz-1", subject: "Quiz", questions: [question] }
const reply = (event: string, ...args: unknown[]) => {
  for (const handler of io.anyHandlers) handler(event, ...args)
  for (const handler of [...(io.handlers.get(event) ?? [])]) handler(...args)
}
const sent = (event: string) => io.emit.mock.calls.filter(([name]) => name === event).map(([, data]) => data)
const storedDrafts = () => Array.from({ length: localStorage.length }, (_, index) =>
  JSON.parse(localStorage.getItem(localStorage.key(index)!)!))
const connection = (connected: boolean) => {
  io.connected = connected
  reply(connected ? "connect" : "disconnect", undefined)
  for (const notify of io.change) notify()
}

let quizList: ReturnType<typeof useQuizzManager>
const QuizList = () => {
  quizList = useQuizzManager()
  return (
    <>
      <QuizzDrafts />
      <p>Quiz list</p>
    </>
  )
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
  const config = createRoute({
    getParentRoute: () => rootRoute, path: "manager/config", component: ConfigLayout.options.component,
  })
  const list = createRoute({ getParentRoute: () => config, path: "$tab", component: QuizList })
  const login = createRoute({ getParentRoute: () => rootRoute, path: "manager" })
  return createRouter({
    routeTree: rootRoute.addChildren([layout.addChildren([index, detail]), config.addChildren([list]), login]),
    history: createMemoryHistory({ initialEntries: paths, initialIndex }),
    isServer: false,
  })
}

let editor: ReturnType<typeof useQuizzEditor>
let container: DomElement
let root: Root
let keyboard: ((event: Partial<KeyboardEvent>) => void) | undefined
let captureKeyboard: typeof keyboard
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
  if (element.tagName === "BUTTON" && (props?.["aria-label"] === label || [props?.children?.props?.children].flat().includes(label))) {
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
  Reflect.get(node!, propsKey).onClick({ currentTarget: node })
}

const hasText = (text: string) => descendants(container).some((node) => {
  const content = Reflect.get(node, "textContent")
  return content === text || content === `Question ${editor.currentIndex + 1}: ${text}`
})
const fillNewQuiz = (subject: string) => act(() => {
  editor.setSubject(subject)
  editor.updateQuestion(0, question)
})
const leaveTo = async (to: string) => {
  await act(async () => { await router.navigate({ to, ignoreBlocker: true }) })
}
/** Web Locks of one browser: held until the callback's promise settles. */
const stubLocks = () => {
  const held = new Set<string>()
  vi.stubGlobal("navigator", {
    locks: {
      request: async (name: string, _options: unknown, callback: (lock: object | null) => unknown) => {
        if (held.has(name)) return callback(null)
        held.add(name)
        try {
          return await callback({ name })
        } finally {
          held.delete(name)
        }
      },
    },
  })
}
/** Reports attribute writes like the browser does: at once to takeRecords, later to the callback. */
class AttributeObserver {
  private records: string[] = []
  private readonly callback: () => void
  constructor(callback: () => void) { this.callback = callback }
  observe(node: DomElement, { attributeFilter }: { attributeFilter: string[] }) {
    const record = (name: string) => {
      if (!attributeFilter.includes(name)) return
      this.records.push(name)
      queueMicrotask(() => { if (this.takeRecords().length > 0) this.callback() })
    }
    const { setAttribute, removeAttribute } = node
    node.setAttribute = (name, value) => { setAttribute(name, value); record(name) }
    node.removeAttribute = (name) => { removeAttribute(name); record(name) }
    this.disconnect = () => { Object.assign(node, { setAttribute, removeAttribute }) }
  }
  takeRecords() { return this.records.splice(0) }
  disconnect() {}
}
/** The page ends without any event or cleanup that could still write a draft. */
const crash = async () => {
  const items = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!)
    .map((key) => [key, localStorage.getItem(key)!])
  await act(async () => root.unmount())
  act(() => { connection(false); connection(true) })
  for (const [key, value] of items) localStorage.setItem(key, value)
}
// The former tab stays open; localStorage is shared.
const openTab = () => {
  const former = root
  container = document.createElement("div") as unknown as DomElement
  root = createRoot(container as unknown as HTMLElement)
  return former
}

const descendants = (node: DomElement): DomElement[] => node.children
  .filter((child): child is DomElement => !!child && typeof child === "object" && "tagName" in child)
  .flatMap((child) => [child, ...descendants(child)])

const propsOf = (node: DomElement) => typedProps(
  node,
  Reflect.get(node, Object.keys(node).find((key) => key.startsWith("__reactProps"))!),
  (event) => dispatch(node, "input", event),
)

const inputs = (key: string, value: unknown) => descendants(container)
  .filter((node) => node.tagName === "INPUT" && propsOf(node)?.[key] === value)
  .map(propsOf)
const typeInto = (placeholder: string, value: string) =>
  act(() => inputs("placeholder", placeholder)[0].onChange({ target: { value } }))
/** The change event of any question field, once it reaches the frame around the editor. */
const editFrame = () => act(() => descendants(container)
  .filter((node) => node.tagName === "DIV").map(propsOf)
  .find((props) => props?.onChange).onChange())
const WORD = "quizz:vokabel.wordPlaceholder"
const TRANSLATION = "quizz:vokabel.translationPlaceholder"

type Listener = (event: object) => void
const listeners = new WeakMap<object, Array<{ type: string; listener: Listener; capture: boolean }>>()
/** Sends an event along its real path: React listens on the root element, the editor header on the window. */
const dispatch = (target: DomElement, type: string, init: object = {}) => {
  const path: DomElement[] = []
  for (let node: DomElement | null = target; node; node = node.parentNode as DomElement | null) path.push(node)
  const event = {
    type, target, bubbles: true, timeStamp: Date.now(), preventDefault: vi.fn(),
    cancelBubble: false,
    stopPropagation() { this.cancelBubble = true },
    ...init,
  }
  const run = (node: DomElement, capture: boolean) => {
    for (const entry of [...(listeners.get(node) ?? [])]) {
      if (entry.type === type && entry.capture === capture) entry.listener(event)
    }
  }
  if (type === "keydown") captureKeyboard?.(event as unknown as KeyboardEvent)
  for (const node of [...path].reverse()) {
    run(node, true)
    if (event.cancelBubble) return
  }
  for (const node of path) {
    run(node, false)
    if (event.cancelBubble) return
  }
  if (type === "keydown") keyboard?.(event as unknown as KeyboardEvent)
}

const switchType = (type: "choice" | "poll" | "vokabelliste" | "multiple-select" | "mathematik") => act(() => {
  const option = descendants(container).find((node) => node.getAttribute("data-testid") === `switch-${type}`)!
  propsOf(option).onClick()
})

beforeEach(() => {
  const doc = createDomDocument()
  const storage = new Map<string, string>()
  const session = new Map<string, string>()
  const createElement = doc.createElement
  Object.assign(doc, {
    getElementById: (id: string) => descendants(container).find((node) => node.getAttribute("id") === id) ?? null,
    querySelector: () => null,
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text, parentNode: null, ownerDocument: doc }),
    createElementNS: (_namespace: string, tag: string) => createElement(tag),
    createElement: (tag: string) => {
      const element = createElement(tag)
      Object.assign(element, {
        scrollIntoView: (options: ScrollIntoViewOptions) => io.scrollSlide(element.getAttribute("id"), options),
        focus: () => {
          const previous = doc.activeElement as DomElement | null
          doc.activeElement = element
          if (previous && previous !== element && descendants(container).includes(previous)) dispatch(previous, "focusout")
        },
        addEventListener: (type: string, listener: Listener, options?: boolean | { capture?: boolean }) => {
          const capture = typeof options === "object" ? !!options.capture : !!options
          listeners.set(element, [...(listeners.get(element) ?? []), { type, listener, capture }])
        },
        closest: () => null,
        getClientRects: () => [{}],
        matches: () => element.hasAttribute("disabled") || ["file", "hidden"].includes(element.getAttribute("type") ?? ""),
        querySelectorAll: (selector: string) => descendants(element).filter((node) =>
          selector === "[data-issue-path]" ? node.hasAttribute("data-issue-path") : node.tagName.toLowerCase() === selector),
        querySelector: (selector: string) => descendants(element).find((node) =>
          selector === `[data-testid="${node.getAttribute("data-testid")}"]` || node.tagName.toLowerCase() === selector) ?? null,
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
    getComputedStyle: () => ({ visibility: "visible" }),
    requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
    cancelAnimationFrame: clearTimeout,
    location: { reload: io.reload },
    history: { state: null },
    addEventListener: (event: string, callback: typeof keyboard, capture?: boolean) => {
      if (event !== "keydown") return
      if (capture) captureKeyboard = callback
      else keyboard = callback
    },
    removeEventListener: (event: string, callback: typeof keyboard, capture?: boolean) => {
      if (event !== "keydown") return
      if (capture && captureKeyboard === callback) captureKeyboard = undefined
      if (!capture && keyboard === callback) keyboard = undefined
    },
  })
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("self", doc.defaultView)
  vi.stubGlobal("scrollTo", vi.fn())
  vi.stubGlobal("MutationObserver", AttributeObserver)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() { return storage.size },
  })
  // Duplicating a tab copies its sessionStorage, so the tabs of a test share it.
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => session.set(key, value),
    clear: () => session.clear(),
  })
  vi.stubGlobal("navigator", {})
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  io.connected = true
  vi.clearAllMocks()
  useManagerStore.setState({ username: "test", role: "admin", config: {} as ManagerConfig })
  container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  io.emit.mockReset()
  // Ends what the shared request queue still waits for.
  connection(false)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it("reports a missing title and then a missing question once, at the field and without a toast", async () => {
  await mount("/manager/quizz/")
  const expectFieldError = (field: DomElement, message: string) => {
    expect(field.getAttribute("aria-invalid")).toBe("true")
    expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe(message)
    expect(descendants(container).filter((node) => Reflect.get(node, "textContent") === message)).toHaveLength(1)
  }
  const field = (label: string) =>
    descendants(container).find((node) => node.getAttribute("aria-label") === label)!

  const title = field("quizz:subjectInputLabel")
  act(() => editor.updateQuestion(0, { time: 30 }))
  act(pressSave)
  expectFieldError(title, "errors:quizz.subjectEmpty")
  expect(document.activeElement).toBe(title)

  // Saving again with the same mistake leads back to the field.
  Object.assign(document, { activeElement: null })
  act(pressSave)
  expect(document.activeElement).toBe(title)

  act(() => editor.setSubject(quizz.subject))
  act(pressSave)
  const text = field("quizz:question.inputLabel")
  expectFieldError(text, "Question 1: errors:quizz.questionEmpty")
  await vi.waitFor(() => expect(document.activeElement).toBe(text))

  expect(io.toast.error).not.toHaveBeenCalled()
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
})

it.each([
  ["errors:quizz.questionEmpty", { ...question, question: "" }],
  ["quizz:wortarten.tokensMismatch", {
    type: "wortarten", question: "Words", sentence: "Der Hund rennt.", tokens: ["Der", "Hund", "bellt"],
    posSet: ["Artikel", "Nomen", "Verb"], solutions: [0, 1, 2], cooldown: 5, time: 30,
  }],
])("reports %s of a resumed save in one replaceable toast", async (message, stale) => {
  localStorage.setItem(JSON.stringify(["razzoozle:editor-draft", "test", "quiz", null, "draft-1"]), JSON.stringify({
    savedAt: 1, updatedAt: null, subject: "Edited", themeId: "", questions: [question],
    unconfirmedCreate: {
      requestId: "request-1", snapshot: JSON.stringify({ subject: "Sent", themeId: "", questions: [stale] }),
    },
  }))
  await mount("/manager/quizz/")
  await act(async () => click("quizz:draft.restore"))
  act(pressSave)

  expect(io.toast.error).toHaveBeenCalledExactlyOnceWith(message, { id: "editor-validation" })
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
})

it("starts its headings with one h1 and lists the settings as h2", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  const headings = () => descendants(container).filter((node) => /^H\d$/.test(node.tagName))

  expect(headings().map((node) => node.tagName)).toEqual(["H1", "H2", "H2", "H2"])
  expect(Reflect.get(headings()[0], "textContent")).toBe("Quiz")
  act(() => editor.setSubject(""))
  expect(Reflect.get(headings()[0], "textContent")).toBe("quizz:subjectInputLabel")
})

it("leaves the arrow of the design choice to the select", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => click("quizz:canvas.options"))
  const label = descendants(container).find((node) =>
    node.tagName === "LABEL" && descendants(node).some((child) => child.tagName === "SELECT"))!

  expect(descendants(label).map((node) => node.tagName.toUpperCase())).not.toContain("SVG")
})

it("requires an explicit answer on a new question and after clearing its marked answer", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, { question: question.question, answers: ["A", "B", "C"] })
  })
  const mark = (label: string) => descendants(container)
    .map(propsOf).find((props) => props?.["aria-label"] === `quizz:markAnswerCorrectLabel ${label}`)
  expect(mark("A").checked).toBe(false)
  expect(hasText("errors:quizz.noSolution")).toBe(true)
  act(pressSave)
  const messages = descendants(container).filter((node) =>
    String(Reflect.get(node, "textContent")).endsWith("errors:quizz.noSolution") && node.tagName === "P" && !Reflect.get(node, "hidden"))
  expect(messages.map((node) => Reflect.get(node, "textContent"))).toEqual(["errors:quizz.noSolution"])
  const first = descendants(container).find((node) => node.getAttribute("aria-label") === "quizz:markAnswerCorrectLabel A")!
  expect(first.getAttribute("aria-invalid")).toBe("true")
  expect(first.getAttribute("aria-describedby")).toBe(messages[0].getAttribute("id"))
  expect(messages[0].getAttribute("role")).toBe("alert")
  expect(propsOf(messages[0]).className).toContain("bg-status-offline-bg")
  await vi.waitFor(() => expect(io.scrollSlide).toHaveBeenCalledWith(messages[0].getAttribute("id"), { block: "center" }))
  expect(io.toast.error).not.toHaveBeenCalled()
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])

  act(() => mark("C").onChange())
  act(() => inputs("data-testid", "answer-input-2")[0].onChange({ target: { value: "" } }))
  expect(mark("A").checked).toBe(false)
  act(() => mark("B").onChange())
  expect(hasText("errors:quizz.noSolution")).toBe(false)
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([expect.objectContaining({
    questions: [expect.objectContaining({ solutions: [1] })],
  })])
})

it("blocks leaving with an unopened Wortarten slide until its words match the sentence", async () => {
  const stored: Question = {
    type: "wortarten", question: "Identify the parts of speech", sentence: "Der Hund rennt.",
    tokens: ["Der", "Hund", "bellt"], posSet: ["Artikel", "Nomen", "Verb"],
    solutions: [0, 1, 2], cooldown: 5, time: 30,
  }
  await mount("/manager/config/play", "/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [question, stored] }))
  expect(editor.currentIndex).toBe(0)
  act(() => editor.updateQuestion(0, { question: "Edited" }))
  await act(async () => { void router.navigate({ to: "/manager/config/$tab", params: { tab: "play" } }) })
  await act(async () => click("quizz:leave.save"))

  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  expect(editor.currentIndex).toBe(1)
  expect(button(container, "quizz:leave.remove")).toBeUndefined()
  expect(io.toast.error).not.toHaveBeenCalled()
  const sentence = descendants(container).find((node) => propsOf(node)?.placeholder === "quizz:wortarten.sentencePlaceholder")!
  expect(sentence.getAttribute("aria-invalid")).toBe("true")
  const description = document.getElementById(sentence.getAttribute("aria-describedby")!)
  expect(description?.textContent).toBe("quizz:wortarten.tokensMismatch")
  expect(io.scrollSlide).toHaveBeenCalledWith(slideElementId(editor.currentQuestion.id), { block: "nearest", inline: "nearest" })
  await vi.waitFor(() => expect(document.activeElement).toBe(sentence))

  act(() => editor.updateQuestion(1, { tokens: ["Der", "Hund", "rennt"] }))
  expect(sentence.getAttribute("aria-invalid")).toBeNull()
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([expect.objectContaining({
    questions: [expect.objectContaining({ question: "Edited" }), expect.objectContaining({ tokens: ["Der", "Hund", "rennt"] })],
  })])
})

it("saves a new title of a quiz whose slider answer is beside the step grid", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, {
    ...quizz, questions: [{ ...question, type: "slider", min: 0, max: 10, correct: 5, step: 3 }],
  }))
  act(() => editor.setSubject("New title"))
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([
    expect.objectContaining({
      subject: "New title", questions: [expect.objectContaining({ correct: 5, step: 3 })],
    }),
  ])
  expect(sliderField("correct").getAttribute("aria-invalid")).toBeNull()
})

const sliderField = (name: string) => {
  const label = descendants(container).find((node) => node.tagName === "LABEL" &&
    descendants(node).some((child) => Reflect.get(child, "textContent") === `quizz:slider.${name}`))!
  return descendants(label).find((node) => node.tagName === "INPUT")!
}
const changeSlider = (name: string, value: string) => act(() => {
  propsOf(sliderField(name)).onChange({ target: { value } })
})
const describedTexts = (node: DomElement) => (node.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((id) => document.getElementById(id)?.textContent)

it("reuses the slider field error on save and keeps it until corrected", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, {
    ...quizz, questions: [{ ...question, type: "slider", min: 0, max: 10, correct: 5, step: 1 }],
  }))
  const step = sliderField("step")
  changeSlider("step", "0")
  act(pressSave)
  expect(step.getAttribute("aria-invalid")).toBe("true")
  expect(describedTexts(step)).toEqual(["errors:quizz.sliderStepPositive"])

  // Another field takes the save error away, but the step is still wrong.
  changeSlider("max", "20")
  expect(step.getAttribute("aria-invalid")).toBe("true")
  expect(describedTexts(step)).toEqual(["errors:quizz.sliderStepPositive"])

  act(pressSave)
  changeSlider("step", "1")
  expect(step.getAttribute("aria-invalid")).toBeNull()
  expect(step.getAttribute("aria-describedby")).toBeNull()
})

it("keeps an error that the slider field gets while the save error is shown", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, {
    ...quizz, questions: [{ ...question, type: "slider", min: 0, max: 10, correct: 50, step: 3 }],
  }))
  const correct = sliderField("correct")
  act(pressSave)
  expect(describedTexts(correct)).toEqual(["errors:quizz.sliderCorrect"])

  changeSlider("correct", "9007199254740993")
  expect(correct.getAttribute("aria-invalid")).toBe("true")
  expect(describedTexts(correct)).toEqual(["errors:quizz.sliderBounds"])

  changeSlider("correct", "6")
  expect(correct.getAttribute("aria-invalid")).toBeNull()
  expect(describedTexts(correct)).toEqual(["quizz:slider.acceptedRange"])
})

it("saves a true/false question with an explicitly marked answer after a type switch", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, { question: "Is Bern the capital?" })
  })
  act(() => editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "fill-blank")))
  act(() => editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "boolean")))
  expect(editor.currentQuestion.solutions).toEqual([])
  act(() => editor.updateQuestion(0, { solutions: [0] }))
  act(pressSave)

  expect(io.toast.error).not.toHaveBeenCalled()
  const [event, payload] = io.emit.mock.lastCall!
  expect(event).toBe(EVENTS.QUIZZ.SAVE)
  expect(payload.questions[0]).toMatchObject({ type: "boolean", answers: ["Wahr", "Falsch"], solutions: [0] })
  expect(payload.questions[0].slots).toBeUndefined()
})

it("look_and_back: shows the open question instead of the columns and gives it back unsaved", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [question, question] }))
  act(() => editor.updateQuestion(1, { question: "Not saved yet?" }))
  act(() => editor.setCurrentIndex(1))
  act(() => click("quizz:preview.open"))
  expect(io.preview).toMatchObject({ index: 1, backLabel: "quizz:preview.back" })
  expect(io.preview!.questions[1]).toMatchObject({ question: "Not saved yet?" })
  expect(button(container, "quizz:preview.open")!.hasAttribute("disabled")).toBe(true)

  // Undoing a change of the list would not be seen here.
  act(() => editor.removeQuestion(0))
  act(() => keyboard?.({ ctrlKey: true, key: "z", preventDefault: vi.fn() }))
  expect(editor.questions).toHaveLength(1)

  act(() => io.preview!.onIndexChange(0))
  expect(editor.currentIndex).toBe(0)
  act(() => io.preview!.onClose())
  expect(io.preview).toBeNull()
  const field = descendants(container).find((node) => node.getAttribute("aria-label") === "quizz:question.inputLabel")
  expect(document.activeElement).toBe(field)
  expect(editor.currentQuestion.question).toBe("Not saved yet?")
  expect(editor.isDirty).toBe(true)
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
})

it("leaves «Ansehen» for a mistake that keeps the quiz from being saved", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [question, question] }))
  act(() => editor.updateQuestion(0, { question: "" }))
  act(() => click("quizz:preview.open"))
  act(() => io.preview!.onIndexChange(1))
  act(pressSave)
  expect(io.preview).toBeNull()
  expect(editor.currentIndex).toBe(0)
  const field = descendants(container).find((node) => node.getAttribute("aria-label") === "quizz:question.inputLabel")
  await vi.waitFor(() => expect(field?.getAttribute("aria-invalid")).toBe("true"))
  expect(document.activeElement).toBe(field)
})

it("keeps «Ansehen» shut for a vocabulary list", async () => {
  await mount("/manager/quizz/")
  expect(button(container, "quizz:preview.open")!.hasAttribute("disabled")).toBe(false)
  act(() => editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")))
  expect(button(container, "quizz:preview.open")!.hasAttribute("disabled")).toBe(true)
})

const openTemplateDialog = async () => {
  act(() => click("quizz:canvas.options"))
  await act(async () => click("manager:templates.saveAsTemplate"))
}

it("makes a template of the current version without saving the quiz", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => {
    editor.setSubject("New title")
    editor.updateQuestion(0, { question: "Not saved yet?" })
  })
  await openTemplateDialog()
  io.listTemplates.mockResolvedValueOnce([])
  const form = descendants(container).find((node) => node.tagName === "FORM")!
  await act(async () => propsOf(form).onSubmit({ preventDefault: () => {} }))

  expect(io.createTemplate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    name: "New title", questions: [expect.objectContaining({ question: "Not saved yet?" })],
  }))
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(editor.isDirty).toBe(true)
})

it("shows the mistake that keeps a quiz from becoming a template", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [question, question] }))
  act(() => editor.updateQuestion(1, { question: "" }))
  await openTemplateDialog()

  expect(descendants(container).filter((node) => node.getAttribute("role") === "dialog")).toEqual([])
  expect(editor.currentIndex).toBe(1)
  const field = descendants(container).find((node) => node.getAttribute("aria-label") === "quizz:question.inputLabel")
  await vi.waitFor(() => expect(document.activeElement).toBe(field))
  expect(field?.getAttribute("aria-invalid")).toBe("true")
})

it("offers templates to admins only", async () => {
  useManagerStore.setState({ role: "user" })
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => click("quizz:canvas.options"))
  expect(descendants(container).some((node) => node.tagName === "SELECT" && propsOf(node).value === "")).toBe(true)
  expect(button(container, "manager:templates.saveAsTemplate")).toBeUndefined()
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
    questions: [expect.objectContaining({ type: "micro-lesson", answers: ["One line"] })],
  }))
  const [payload] = sent(EVENTS.QUIZZ.SAVE)
  expect(payload.questions[0]).not.toHaveProperty("solutions")
})

it.each(["bonus", "practice"] as const)(
  "saves without hidden scoring flags and restores %s when returning to a scored question",
  async (flag) => {
    await mount("/manager/quizz/quiz-1")
    const stored = { ...question, [flag]: true }
    act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [stored], updatedAt: "v1" }))
    switchType("poll")
    act(() => click("quizz:typechange.confirmButton"))
    expect(editor.currentQuestion.type).toBe("poll")

    act(pressSave)
    expect(io.toast.error).not.toHaveBeenCalled()
    const [payload] = sent(EVENTS.QUIZZ.UPDATE)
    expect(payload.questions[0].type).toBe("poll")
    expect(payload.questions[0]).not.toHaveProperty("bonus")
    expect(payload.questions[0]).not.toHaveProperty("practice")
    await act(async () => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, {
      id: "quiz-1", updatedAt: "v2", requestId: payload.requestId,
    }))

    switchType("choice")
    expect(editor.currentQuestion.type).toBe("choice")
    expect(editor.currentQuestion[flag]).toBe(true)
    expect(editor.currentQuestion.solutions).toEqual([])
    act(() => editor.updateQuestion(0, { solutions: [0] }))
    act(pressSave)
    expect(sent(EVENTS.QUIZZ.UPDATE)[1].questions[0][flag]).toBe(true)
  },
)

it.each(["poll", "word-cloud", "brainstorm", "micro-lesson"] as const)(
  "creates a %s, reopens the saved payload and updates its lines",
  async (type) => {
    await mount("/manager/quizz/")
    act(() => {
      editor.setSubject(quizz.subject)
      editor.updateQuestion(0, {
        ...question, type, answers: ["Baum", "Haus", "Wald"], bonus: true,
      })
    })
    act(pressSave)

    const [created] = sent(EVENTS.QUIZZ.SAVE)
    expect(created.questions[0]).toMatchObject({ type, answers: ["Baum", "Haus", "Wald"] })
    expect(created.questions[0]).not.toHaveProperty("bonus")
    await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, {
      id: "quiz-1", updatedAt: "v1", requestId: created.requestId,
    }))
    await leaveTo("/manager/config/play")
    await leaveTo("/manager/quizz/quiz-1")
    expect(sent(EVENTS.QUIZZ.GET)).toEqual(["quiz-1"])
    act(() => reply(EVENTS.QUIZZ.DATA, {
      id: "quiz-1", subject: created.subject, questions: created.questions, updatedAt: "v1",
    }))

    const line = descendants(container).find((node) =>
      node.tagName === "INPUT" && propsOf(node)?.value === "Baum")!
    act(() => propsOf(line).onChange({ target: { value: "Tanne" } }))
    act(pressSave)
    expect(io.toast.error).not.toHaveBeenCalled()
    expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([expect.objectContaining({
      id: "quiz-1", expectedUpdatedAt: "v1",
      questions: [expect.objectContaining({ type, answers: ["Tanne", "Haus", "Wald"] })],
    })])
  },
)

it.each([undefined, 0])("only warns about mathematics fields once there is a solution (%s)", async (correct) => {
  await mount("/manager/quizz/quiz-1")
  const stored: Question = {
    type: "mathematik", question: "3 − 3?", correct, tolerance: 0.1, decimals: 2,
    time: 20, cooldown: 5,
  }
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [stored] }))
  switchType("choice")

  expect(hasText("quizz:typechange.confirmTitle")).toBe(correct === 0)
  if (correct === 0) {
    expect(editor.currentQuestion).toMatchObject(stored)
    expect(hasText(
      "quizz:typechange.fieldLossWarning quizz:typechange.fieldLabels.correct, quizz:typechange.fieldLabels.tolerance, quizz:typechange.fieldLabels.decimals",
    )).toBe(true)
    act(() => click("quizz:typechange.confirmButton"))
  }
  expect(editor.currentQuestion).toMatchObject({
    type: "choice", correct: undefined, tolerance: undefined, decimals: undefined,
  })
})

it("lists the translated target zone once when switching from a stored drop-pin question", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{
    ...question, type: "drop-pin", answers: undefined, solutions: undefined,
    hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }], hotspotSpace: "image",
  }] }))
  switchType("choice")

  expect(hasText("quizz:typechange.fieldLossWarning quizz:typechange.fieldLabels.hotspots")).toBe(true)
})

it("names the question text that switching to a word list discards", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{ ...question, answers: ["", ""], solutions: [] }] }))
  switchType("vokabelliste")

  expect(hasText("quizz:typechange.fieldLossWarning quizz:question.inputLabel")).toBe(true)
})

it("cancels a type change when Ctrl+S selects a different slide with a save error", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [
    question, { ...question, question: "", answers: ["C", "D"] },
  ] }))
  act(() => editor.setSubject("Edited"))
  const before = editor.questions
  switchType("vokabelliste")
  expect(hasText("quizz:typechange.confirmTitle")).toBe(true)

  act(pressSave)

  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(editor.currentIndex).toBe(1)
  expect(hasText("quizz:typechange.confirmTitle")).toBe(false)
  expect(editor.questions).toEqual(before)

  act(() => editor.setCurrentIndex(0))
  expect(hasText("quizz:typechange.confirmTitle")).toBe(false)
})

it.each(["word", "translation"] as const)("blocks conversion when a row has only its %s", async (field) => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => editor.updateQuestion(0, {
    ...buildTypePatch(question, "vokabelliste"),
    vokabel: {
      direction: "word-to-translation",
      rows: [
        { word: "Hund", translation: "chien" },
        { word: field === "word" ? "Katze" : " ", translation: field === "translation" ? "chat" : " " },
        { word: " ", translation: "" },
      ],
    },
  }))
  const before = editor.currentQuestion

  act(() => click("quizz:vokabel.createQuestions"))

  expect(editor.currentQuestion).toEqual(before)
  expect(hasText("quizz:vokabel.incompleteRow 2")).toBe(true)
  const placeholder = field === "word" ? TRANSLATION : WORD
  const missingValue = field === "word" ? "chat" : "Katze"
  act(() => inputs("placeholder", placeholder)[1].onChange({ target: { value: missingValue } }))
  expect(hasText("quizz:vokabel.incompleteRow 2")).toBe(false)

  act(() => click("quizz:vokabel.createQuestions"))
  expect(editor.questions.map((item) => [item.question, item.acceptedAnswers])).toEqual([
    ["Hund", ["chien"]], ["Katze", ["chat"]],
  ])
})

it("keeps the word pairs across slides, a declined type change and a session end", async () => {
  await mount("/manager/quizz/quiz-1")
  const stored = { ...quizz, questions: [question, { ...question, question: "Second?" }], updatedAt: "v1" }
  act(() => reply(EVENTS.QUIZZ.DATA, stored))
  switchType("vokabelliste")
  act(() => click("quizz:typechange.confirmButton"))
  typeInto(WORD, "Hund")
  typeInto(TRANSLATION, "chien")
  act(() => propsOf(descendants(container).find((node) => propsOf(node)?.value === "word-to-translation")!)
    .onChange({ target: { value: "translation-to-word" } }))

  const expectWords = () => {
    expect(inputs("placeholder", WORD).map(({ value }) => value)).toEqual(["Hund"])
    expect(inputs("placeholder", TRANSLATION).map(({ value }) => value)).toEqual(["chien"])
  }
  act(() => editor.setCurrentIndex(1))
  act(() => editor.setCurrentIndex(0))
  expectWords()

  switchType("choice")
  expect(hasText("quizz:typechange.fieldLossWarning quizz:vokabel.wordList")).toBe(true)
  expectWords()

  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, undefined))
  await leaveTo("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, stored))
  act(() => click("quizz:draft.restore"))
  expectWords()

  act(() => click("quizz:vokabel.createQuestions"))
  expect(editor.questions.map((item) => item.question)).toEqual(["chien", "Second?"])
  expect(editor.questions[0]).toMatchObject({ type: "type-answer", acceptedAnswers: ["Hund"] })
})

it.each(["", "Tiernamen"])("asks for the questions of a word list titled %j before saving and drops the error once they exist", async (title) => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [question] }))
  act(() => editor.updateQuestion(0, buildTypePatch(question, "vokabelliste")))
  const message = "quizz:vokabel.createFirst"
  const expectFocus = (find: (node: DomElement) => boolean) => vi.waitFor(() => {
    const node = descendants(container).find(find)!
    expect(document.activeElement).toBe(node)
    expect(node.getAttribute("aria-invalid")).toBe("true")
  })
  act(pressSave)
  expect(hasText(message)).toBe(true)
  // Without a word the create button is disabled.
  await expectFocus((node) => node.getAttribute("aria-label") === WORD)

  typeInto(WORD, "Hund")
  typeInto(TRANSLATION, "chien")
  act(() => editor.updateQuestion(0, { question: title }))
  act(pressSave)
  expect(hasText(message)).toBe(true)
  await expectFocus((node) => node.getAttribute("data-testid") === "vokabel-create")
  act(() => editor.updateQuestion(0, { question: "" }))
  act(pressSave)

  act(() => click("quizz:vokabel.createQuestions"))

  expect(editor.currentQuestion).toMatchObject({ type: "type-answer", question: "Hund" })
  expect(hasText(message)).toBe(false)
})

it.each([
  ["correct", undefined], ["tolerance", undefined], ["tolerance", -1], ["decimals", 7],
])("focuses the maths field %s when saving finds %s in it", async (field, value) => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{
    question: "2 + 2?", type: "mathematik", correct: 4, tolerance: 0, decimals: 0, time: 20, cooldown: 5,
    [field]: value,
  }] }))
  act(() => editor.setSubject("Edited"))
  act(pressSave)

  const input = descendants(container).find((node) => node.getAttribute("data-testid") === `mathe-${field}`)!
  expect(input.getAttribute("aria-invalid")).toBe("true")
  await vi.waitFor(() => expect(document.activeElement).toBe(input))
  const title = descendants(container).find((node) => node.getAttribute("aria-label") === "quizz:question.inputLabel")!
  expect(title.getAttribute("aria-invalid")).not.toBe("true")
})

it("keeps the save error of a slide while another slide is changed", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{ ...question, question: "" }, question] }))
  act(() => editor.setSubject("Edited"))
  act(pressSave)
  const message = "errors:quizz.questionEmpty"
  expect(hasText(message)).toBe(true)

  act(() => editor.setCurrentIndex(1))
  expect(hasText(message)).toBe(false)
  switchType("poll")
  act(() => click("quizz:typechange.confirmButton"))
  expect(editor.currentQuestion.type).toBe("poll")
  editFrame()
  act(() => editor.setCurrentIndex(0))
  expect(hasText(message)).toBe(true)

  editFrame()
  expect(hasText(message)).toBe(false)
})

const timeField = () => descendants(container)
  .find((node) => node.tagName === "INPUT" && propsOf(node)?.max === 120)!
const pressSaveIn = (field: DomElement) => {
  act(() => (field as unknown as HTMLElement).focus())
  act(() => dispatch(field, "keydown", { ctrlKey: true, key: "s" }))
}

it("saves the limited answer time when Ctrl+S is pressed inside the field", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  const time = () => inputs("max", 120)[0]
  act(() => time().onChange({ target: { value: "150" } }))
  pressSaveIn(timeField())

  expect(time().value).toBe("120")
  expect(sent(EVENTS.QUIZZ.UPDATE)[0].questions[0].time).toBe(120)
})

it("keeps the times of both slides when Ctrl+S in the field leads to an error on the other one", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [question, { ...question, question: "" }] }))
  act(() => inputs("max", 120)[0].onChange({ target: { value: "150" } }))
  const former = timeField()
  pressSaveIn(former)

  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(editor.currentIndex).toBe(1)
  await act(async () => {
    await vi.waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("quizz:question.inputLabel"))
  })
  expect(timeField()).not.toBe(former)
  expect(editor.questions.map((item) => item.time)).toEqual([120, 20])
  expect(inputs("max", 120)[0].value).toBe("20")
})

it("does not carry an uncommitted answer time over to another slide", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [question, question] }))
  const time = () => inputs("max", 120)[0]
  act(() => time().onChange({ target: { value: "150" } }))
  act(() => editor.setCurrentIndex(1))
  act(() => time().onBlur())

  expect(editor.questions.map((item) => item.time)).toEqual([20, 20])
})

it("restores the bonus flag of an unscored question after visiting another slide", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{ ...question, bonus: true }, question] }))
  switchType("poll")
  act(() => click("quizz:typechange.confirmButton"))
  act(() => editor.setCurrentIndex(1))
  act(() => editor.setCurrentIndex(0))
  switchType("choice")

  expect(editor.currentQuestion).toMatchObject({ type: "choice", bonus: true })
})

const pointsField = () => descendants(container)
  .filter((node) => node.tagName === "SELECT").map(propsOf)
  .find((props) => ["normal", "double", "none"].includes(props?.value))!
const confirmType = (type: "poll" | "mathematik") => {
  switchType(type)
  act(() => click("quizz:typechange.confirmButton"))
}

it("keeps the points chosen after a type change was undone", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{ ...question, bonus: true }] }))
  confirmType("poll")
  act(() => editor.undo())
  act(() => pointsField().onChange({ target: { value: "none" } }))
  switchType("multiple-select")
  expect(pointsField().value).toBe("none")
})

it("still knows the points of a poll that an undo brought back", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{ ...question, practice: true }] }))
  confirmType("poll")
  switchType("choice")
  act(() => click("quizz:editor.undo"))
  expect(editor.currentQuestion.type).toBe("poll")
  switchType("choice")
  expect(pointsField().value).toBe("none")
})

it("offers to undo a type change even if nothing was lost, until it is saved", async () => {
  await mount("/manager/quizz/quiz-1")
  const slider: Question = { question: "Wie viele?", type: "slider", min: 0, max: 100, step: 1, time: 20, cooldown: 5 }
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [slider, question] }))
  switchType("poll")
  act(() => click("quizz:editor.undo"))
  expect(editor.currentQuestion).toMatchObject(slider)
  changeSlider("correct", "26")

  act(() => editor.setCurrentIndex(1))
  confirmType("poll")
  expect(button(container, "quizz:editor.undo")).toBeDefined()
  act(pressSave)
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v2" }))
  expect(editor.isDirty).toBe(false)
  expect(button(container, "quizz:editor.undo")).toBeUndefined()
})

it("keeps a single undo for applying time to every question", async () => {
  await mount("/manager/quizz/quiz-1")
  const questions = Array.from({ length: 6 }, (_, index) => ({ ...question, time: 20 + index }))
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions }))
  act(() => editor.updateQuestion(0, { time: 45 }))
  act(() => click("quizz:bulk.applyTimes"))
  expect(editor.questions.map(({ time }) => time)).toEqual([45, 45, 45, 45, 45, 45])
  expect(editor.undoKind).toBe("settings")
  expect(io.toast.success).toHaveBeenCalledExactlyOnceWith("quizz:list.settingsApplied")
  act(() => editor.undo())
  expect(editor.questions.map(({ time }) => time)).toEqual([45, 21, 22, 23, 24, 25])
})

it("names the question of a type change and offers nothing for a blank one", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{ ...question, question: "", answers: ["", ""], solutions: [] }, question] }))
  switchType("poll")
  expect(hasText("quizz:editor.undo")).toBe(false)
  expect(editor.undoKind).toBeUndefined()

  act(() => editor.setCurrentIndex(1))
  confirmType("poll")
  act(() => editor.setCurrentIndex(0))
  expect(hasText("Question 2: quizz:editor.typeChanged")).toBe(true)
})

it("puts the cursor into the empty question text after the type was chosen", async () => {
  await mount("/manager/quizz/quiz-1")
  const blank = { ...question, question: "", answers: ["", ""], solutions: [] }
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [blank, { ...blank, question: "Text" }, blank] }))
  const label = () => document.activeElement?.getAttribute("aria-label")
  switchType("mathematik")
  expect(label()).toBe("quizz:question.inputLabel")

  Object.assign(document, { activeElement: null })
  act(() => editor.setCurrentIndex(1))
  switchType("mathematik")
  // A word list has no question text of its own.
  act(() => editor.setCurrentIndex(2))
  switchType("vokabelliste")
  expect(label()).toBeUndefined()
})

it("asks for the solution of a new mathematics question instead of saving 0", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{ ...question, question: "7 mal 8?", answers: ["", ""], solutions: [] }] }))
  switchType("mathematik")
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(hasText("errors:quizz.mathematikCorrectMissing")).toBe(true)
})

it("asks for the missing match of a copied pair", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [{
    ...question, type: "matching", answers: undefined, solutions: undefined,
    leftItems: [{ label: "Hund", options: ["wau", "miau"], correctIndex: 0 }, { label: "Katze", options: ["wau", "miau"], correctIndex: -1 }],
  }] }))
  act(() => editor.setSubject("Edited"))
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  const field = descendants(container).find((node) => node.getAttribute("data-testid") === "matching-match-1")!
  // The note standing at the options is the only message.
  expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe("quizz:matching.matchRequired")
  expect(descendants(container).filter((node) => node.tagName === "P" && !Reflect.get(node, "hidden") &&
    Reflect.get(node, "textContent") === "Question 1: quizz:matching.matchRequired")).toEqual([])
})

it("goes on with the saved quiz in a second tab and keeps the draft of the first", async () => {
  stubLocks()
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => editor.setSubject("Tab A"))
  act(() => { vi.advanceTimersByTime(400) })
  const tabA = openTab()
  sessionStorage.clear()
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  expect(hasText("quizz:draft.title")).toBe(true)

  await act(async () => click("quizz:draft.openSaved"))
  expect(hasText("quizz:draft.title")).toBe(false)
  expect(editor.subject).toBe(quizz.subject)
  act(() => editor.setSubject("Tab B"))
  act(() => { vi.advanceTimersByTime(400) })
  expect(storedDrafts().map(({ subject }) => subject).sort()).toEqual(["Tab A", "Tab B"])
  await act(async () => tabA.unmount())
})

it.each(["edits", "the end of the session"])("keeps the drafts of one quiz in two open tabs apart after %s", async (reason) => {
  stubLocks()
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  const a = editor
  const tabA = openTab()
  sessionStorage.clear()
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  const b = editor
  act(() => a.setSubject("Tab A"))
  act(() => b.setSubject("Tab B"))
  if (reason === "edits") act(() => { vi.advanceTimersByTime(400) })
  else await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, undefined))

  expect(storedDrafts().map(({ subject }) => subject).sort()).toEqual(["Tab A", "Tab B"])
  await act(async () => tabA.unmount())
})

it.each([
  ["word-cloud", "", []],
  ["word-cloud", "Sonne", ["Sonne"]],
  ["brainstorm", "", []],
  ["brainstorm", "Übung", ["Übung"]],
] as const)("saves %s with optional examples (%#)", async (type, first, examples) => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, { ...question, type, answers: [first, ""], solutions: [] })
  })
  act(pressSave)

  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([expect.objectContaining({
    questions: [expect.objectContaining({ type, answers: examples })],
  })])
})

it("focuses and describes the blank micro-lesson field after saving", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, { ...question, type: "micro-lesson", answers: ["", ""], solutions: [] })
  })

  const nodes = descendants(container)
  const title = nodes.find((node) => node.getAttribute("aria-label") === "quizz:question.inputLabel")
  const answer = nodes.find((node) => node.getAttribute("aria-label") === "quizz:microLesson.lineInputLabel 1")
  if (!title || !answer) throw new Error("Missing micro-lesson editor fields")

  act(pressSave)

  expect(io.toast.error).not.toHaveBeenCalled()
  expect(answer.getAttribute("aria-invalid")).toBe("true")
  expect(title.getAttribute("aria-invalid")).toBeNull()
  const description = document.getElementById(answer.getAttribute("aria-describedby")!)
  expect(description?.textContent).toBe("errors:quizz.answerEmpty")
  await vi.waitFor(() => expect(document.activeElement).toBe(answer))
})

it("opens a stored micro-lesson without answers, takes a line and saves it", async () => {
  await mount("/manager/quizz/quiz-1")
  const stored: Question = { type: "micro-lesson", question: "Lesson", time: 20, cooldown: 5 }
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [stored], updatedAt: "v1" }))
  expect(editor.currentQuestion.answers).toBeUndefined()

  const lines = () => descendants(container).filter((node) =>
    node.tagName === "INPUT" && node.getAttribute("data-testid")?.startsWith("answer-input-"))
  expect(lines()).toHaveLength(1)
  const [line] = lines()
  act(() => propsOf(line).onChange({ target: { value: "First line" } }))
  act(pressSave)

  expect(io.toast.error).not.toHaveBeenCalled()
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, {
    requestId: expect.any(String),
    id: "quiz-1",
    subject: "Quiz",
    questions: [{ ...stored, answers: ["First line"] }],
    expectedUpdatedAt: "v1",
  })
})

it("keeps an unknown cover untouched in a draft and update after undo", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, cover: "rz:future", updatedAt: "v1" }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  act(() => editor.setCover("rz:lab"))
  act(() => editor.undo())
  expect(editor.isDirty).toBe(false)
  act(() => editor.setSubject("Renamed"))
  act(() => { vi.advanceTimersByTime(400) })
  expect(storedDrafts()[0]).not.toHaveProperty("cover")
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE)[0]).not.toHaveProperty("cover")
})

it("saves cover-only changes and explicitly clears the cover", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, cover: "rz:music", updatedAt: "v1" }))
  expect(editor.cover).toBe("rz:music")
  act(() => editor.setCover("rz:lab"))
  expect(editor.isDirty).toBe(true)
  act(pressSave)
  const [update] = sent(EVENTS.QUIZZ.UPDATE)
  expect(update).toMatchObject({ cover: "rz:lab", expectedUpdatedAt: "v1" })
  await act(async () => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, {
    id: "quiz-1", updatedAt: "v2", requestId: update.requestId,
  }))
  expect(editor.isDirty).toBe(false)
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  act(() => editor.setCover(null))
  act(() => { vi.advanceTimersByTime(400) })
  expect(storedDrafts()[0]).toMatchObject({ cover: null })
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE)[1]).toMatchObject({ cover: null, expectedUpdatedAt: "v2" })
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
    requestId: expect.any(String),
    id: "quiz-1", subject: "Renamed", questions: [stored], expectedUpdatedAt: "v1",
  })
})

it("replaces the new URL, retains edits made during the save, and then updates the same quiz", async () => {
  await mount("/manager/config/play", "/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, question)
  })
  const questionId = editor.currentQuestion.id
  act(() => { pressSave(); pressSave() })
  expect(io.emit.mock.calls.filter(([event]) => event === EVENTS.QUIZZ.SAVE)).toHaveLength(1)

  act(() => editor.setSubject("Edited during the save"))
  const [{ requestId }] = sent(EVENTS.QUIZZ.SAVE)
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId }))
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
  const [{ requestId }] = sent(creating ? EVENTS.QUIZZ.SAVE : EVENTS.QUIZZ.UPDATE)
  await act(async () => reply(confirmation, { id: "quiz-1", updatedAt: "v1", requestId }))
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  expect(editor.quizzId).toBe("quiz-1")
  expect(editor.updatedAt).toBe("v1")
  expect(editor.subject).toBe("Edited after the timeout")
  expect(editor.isDirty).toBe(true)
  act(() => { vi.advanceTimersByTime(400) })
  expect(storedDrafts()).toMatchObject([{ subject: "Edited after the timeout", updatedAt: "v1" }])

  act(pressSave)
  expect(io.emit).toHaveBeenCalledTimes(2)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({
    id: "quiz-1", subject: "Edited after the timeout", expectedUpdatedAt: "v1",
  }))
})

it("does not adopt the id of an import that is confirmed during the first save", async () => {
  await mount("/manager/config/play")
  await importQuiz("Import")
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
  const [, { requestId }] = sent(EVENTS.QUIZZ.SAVE)
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "new-quiz", updatedAt: "n1", requestId }))
  expect(editor.quizzId).toBe("new-quiz")
  expect(editor.updatedAt).toBe("n1")
})

it("retries an update that timed out before the connection dropped", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  act(() => editor.setSubject("Sent edit"))
  act(pressSave)
  act(() => { vi.advanceTimersByTime(15_000) })
  expect(io.toast.error).not.toHaveBeenCalled()

  act(() => connection(false))
  expect(hasText("quizz:editor.saveReconciling")).toBe(true)
  act(() => connection(true))
  const [first, second] = sent(EVENTS.QUIZZ.UPDATE)
  expect(second).toMatchObject({
    subject: "Sent edit", expectedUpdatedAt: "v1",
  })
  expect(second).toEqual(first)
})

it("keeps the editor when the connection drops and retries on an older server", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => editor.setSubject("Offline change"))
  const questionId = editor.currentQuestion.id
  act(pressSave)
  act(() => connection(false))
  act(() => connection(true))
  const [first, second] = sent(EVENTS.QUIZZ.UPDATE)
  expect(second).toEqual(first)
  expect(second).not.toHaveProperty("expectedUpdatedAt")
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1" }))
  expect(editor.currentQuestion.id).toBe(questionId)
  expect(editor.subject).toBe("Offline change")
  expect(editor.isDirty).toBe(false)
})

it("accepts a create success without a request ID on the first send", async () => {
  await mount("/manager/quizz/")
  fillNewQuiz("New quiz")
  act(pressSave)

  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1" }))

  expect(editor.quizzId).toBe("quiz-1")
  expect(editor.isDirty).toBe(false)
  expect(storedDrafts()).toEqual([])
  expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)
})

it("shows a create error without a request ID on the first send", async () => {
  await mount("/manager/quizz/")
  fillNewQuiz("New quiz")
  act(pressSave)

  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave"))

  expect(io.toast.error).toHaveBeenCalledWith("errors:quizz.failedToSave")
  expect(editor.quizzId).toBeNull()
  expect(editor.isDirty).toBe(true)
  expect(storedDrafts()).toMatchObject([{ subject: "New quiz", unconfirmedCreate: null }])
  act(pressSave)
  const [first, second] = sent(EVENTS.QUIZZ.SAVE)
  expect(second.requestId).not.toBe(first.requestId)
})

it.each(["create", "update"])("repeats an interrupted %s once with the same request ID", async (kind) => {
  const creating = kind === "create"
  const event = creating ? EVENTS.QUIZZ.SAVE : EVENTS.QUIZZ.UPDATE
  await mount(creating ? "/manager/quizz/" : "/manager/quizz/quiz-1")
  if (!creating) act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v0" }))
  fillNewQuiz("Sent state")
  act(pressSave)
  act(() => connection(false))
  expect(io.toast.error).not.toHaveBeenCalled()
  expect(hasText("quizz:editor.saveReconciling")).toBe(true)
  act(() => editor.setSubject("Typed while offline"))
  act(pressSave)
  expect(sent(event)).toHaveLength(1)

  act(() => connection(true))
  if (creating) {
    expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
    act(() => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "uncorrelated", updatedAt: "other" }))
    expect(editor.quizzId).toBeNull()
  }
  expect(hasText("quizz:editor.saveReconciling")).toBe(false)
  act(() => editor.setSubject("Typed after reconnecting"))
  const [first, second, ...rest] = sent(event)
  expect(first.requestId).toMatch(/^[\w-]{8,64}$/)
  expect(second).toEqual(first)
  expect(rest).toEqual([])

  const success = creating ? EVENTS.QUIZZ.SAVE_SUCCESS : EVENTS.QUIZZ.UPDATE_SUCCESS
  await act(async () => reply(success, { id: "quiz-1", updatedAt: "v1", requestId: first.requestId }))
  expect(editor.quizzId).toBe("quiz-1")
  expect(editor.subject).toBe("Typed after reconnecting")
  expect(editor.isDirty).toBe(true)
  act(pressSave)
  const update = sent(EVENTS.QUIZZ.UPDATE).at(-1)
  expect(update).toMatchObject({ id: "quiz-1", subject: "Typed after reconnecting", expectedUpdatedAt: "v1" })
  expect(update.requestId).not.toBe(first.requestId)
})

it("does not adopt another tab's identical quiz from the quiz list", async () => {
  await mount("/manager/config/play", "/manager/quizz/")
  fillNewQuiz("Sent state")
  act(pressSave)
  const [first] = sent(EVENTS.QUIZZ.SAVE)
  act(() => connection(false))
  act(() => editor.setSubject("Typed while offline"))
  act(() => connection(true))

  act(() => {
    reply(EVENTS.MANAGER.CONFIG, { quizz: [{ id: "tab-b", subject: "Sent state" }] })
    reply(EVENTS.QUIZZ.DATA, { id: "tab-b", subject: "Sent state", questions: [question], updatedAt: "b1" })
    reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "tab-b", updatedAt: "b1", requestId: "other-tab" })
  })
  expect(sent(EVENTS.QUIZZ.GET)).toEqual([])
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([first, first])
  expect(editor.quizzId).toBeNull()
  expect(editor.subject).toBe("Typed while offline")
  expect(editor.isDirty).toBe(true)
  expect(storedDrafts()).toMatchObject([{ unconfirmedCreate: { requestId: first.requestId } }])
})

it("retries a create from the editor when no save or configuration reply arrives", async () => {
  await mount("/manager/quizz/")
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  fillNewQuiz("Sent state")
  act(pressSave)
  const [first] = sent(EVENTS.QUIZZ.SAVE)
  act(() => connection(false))
  act(() => connection(true))
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([first, first])
  act(() => { vi.advanceTimersByTime(15_000) })
  act(() => editor.setSubject("Edited after timeout"))
  act(() => { vi.advanceTimersByTime(400) })
  expect(hasText("quizz:editor.saveRetryPending")).toBe(true)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([first, first])
  expect(storedDrafts()).toMatchObject([{ subject: "Edited after timeout", unconfirmedCreate: { requestId: first.requestId } }])

  await act(async () => click("quizz:editor.retrySave"))
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([first, first, first])
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave"))
  expect(io.toast.error).not.toHaveBeenCalled()
  expect(editor.quizzId).toBeNull()
  expect(storedDrafts()).toMatchObject([{ unconfirmedCreate: { requestId: first.requestId } }])
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "confirmed", updatedAt: "v1", requestId: first.requestId }))
  expect(editor.quizzId).toBe("confirmed")
  expect(editor.subject).toBe("Edited after timeout")
  expect(editor.isDirty).toBe(true)
})

it("offers to save as new when the update reports a deleted quiz", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Rescued"))
  act(pressSave)
  const [{ requestId }] = sent(EVENTS.QUIZZ.UPDATE)
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound", requestId))
  expect(hasText("quizz:editor.deletedTitle")).toBe(true)
  expect(button(container, "quizz:editor.reload")).toBeUndefined()
  act(() => click("quizz:editor.saveAsNew"))
  expect(sent(EVENTS.QUIZZ.SAVE)).toMatchObject([{ subject: "Rescued" }])
})

it.each(["common:save", "quizz:editor.close"])("returns the focus to %s when Escape closes its dialog", async (label) => {
  await mount("/manager/config/play", "/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Edited"))
  const opener = button(container, label)!
  Object.assign(opener, { isConnected: true })
  opener.focus()
  await act(async () => click(label))
  if (label === "common:save") {
    // The browser drops the focus of a button that gets disabled.
    Object.assign(document, { activeElement: document.body })
    act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound"))
  }
  expect(document.activeElement).toBeNull()
  await act(async () => io.pressEscape())
  expect(descendants(container).filter((node) => node.getAttribute("role") === "alertdialog")).toEqual([])
  expect(document.activeElement === (opener as unknown)).toBe(true)
})

it("does nothing from the leave dialog once Escape has cancelled it", async () => {
  await mount("/manager/config/play", "/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Edited"))
  await act(async () => click("quizz:editor.close"))
  const press = (label: string) =>
    act(async () => dispatch(button(container, label) as unknown as DomElement, "click"))
  io.fadeOut = true
  try {
    await act(async () => io.pressEscape())
    for (const label of ["quizz:leave.save", "quizz:leave.keep", "quizz:leave.remove"]) await press(label)
    expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
    expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  } finally {
    io.fadeOut = false
  }
  // The same press counts while the dialog is open.
  await act(async () => click("quizz:editor.close"))
  await press("quizz:leave.save")
  expect(sent(EVENTS.QUIZZ.UPDATE)).toHaveLength(1)
})

it.each([true, false])("shows a conflict on a repeated update (correlated error: %s)", async (correlated) => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v0" }))
  act(() => editor.setSubject("Sent state"))
  act(pressSave)
  act(() => connection(false))
  act(() => editor.setSubject("Typed while offline"))
  act(() => connection(true))
  const [update, repeated] = sent(EVENTS.QUIZZ.UPDATE)
  expect(repeated).toEqual(update)

  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict", correlated ? update.requestId : undefined))
  expect(sent(EVENTS.QUIZZ.GET)).toEqual(["quiz-1"])
  act(() => reply(EVENTS.QUIZZ.DATA, {
    ...quizz, updatedAt: "v1", subject: "Sent state",
  }))
  expect(editor.subject).toBe("Typed while offline")
  expect(editor.isDirty).toBe(true)
  expect(editor.updatedAt).toBe("v0")
  expect(button(container, "quizz:conflict.overwrite")).toBeDefined()
})

it("ignores replies that belong to another request", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave", "foreign-id"))
  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, { requestId: "foreign-id" }))
  expect(button(container, "common:back")).toBeUndefined()
  expect(hasText("errors:quizz.failedToSave")).toBe(false)
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Mine"))
  act(pressSave)
  act(() => {
    reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "foreign", requestId: "foreign-id" })
    reply(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict", "foreign-id")
  })
  expect(editor.isDirty).toBe(true)
  expect(editor.updatedAt).toBe("v1")
  expect(io.toast.success).not.toHaveBeenCalled()
  expect(button(container, "quizz:conflict.overwrite")).toBeUndefined()

  const [{ requestId }] = sent(EVENTS.QUIZZ.UPDATE)
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v2", requestId }))
  expect(editor.isDirty).toBe(false)
  expect(editor.updatedAt).toBe("v2")
})

const importQuiz = async (subject: string) => {
  const files = [new File([JSON.stringify({ subject, questions: [question] })], "quiz.json")]
  await act(async () => quizList.handleImport({
    target: { files, value: "" },
  } as unknown as ChangeEvent<HTMLInputElement>))
  expect(quizList.importPreview?.subject).toBe(subject)
  act(() => quizList.confirmImport())
}

it("does not apply late replies for quiz A to quiz B", async () => {
  await mount("/manager/config/play", "/manager/quizz/")
  fillNewQuiz("Quiz A")
  act(pressSave)
  await leaveTo("/manager/config/play")
  await leaveTo("/manager/quizz")
  act(() => click("quizz:editor.startBlank"))
  fillNewQuiz("Quiz B")
  act(pressSave)
  const [a, b] = sent(EVENTS.QUIZZ.SAVE)
  expect(b).toMatchObject({ subject: "Quiz B" })
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-a", updatedAt: "a1", requestId: a.requestId }))
  expect(editor.quizzId).toBeNull()

  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, { requestId: a.requestId }))
  expect(io.toast.error).not.toHaveBeenCalled()
  expect(router.state.location.pathname).toBe("/manager/quizz")
  expect(editor.subject).toBe("Quiz B")
  await act(async () => {
    reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-a", updatedAt: "a1", requestId: a.requestId })
    reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave", a.requestId)
  })
  expect(editor.quizzId).toBeNull()
  expect(editor.isDirty).toBe(true)
  expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(2)
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-b", updatedAt: "b1", requestId: b.requestId }))
  expect(editor.quizzId).toBe("quiz-b")
  expect(editor.isDirty).toBe(false)
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-b")
  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, { requestId: a.requestId }))
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-b")
})

it.each(["create", "update"])("frees the queue when the editor closes during an unanswered %s", async (kind) => {
  const creating = kind === "create"
  await mount("/manager/config/play", creating ? "/manager/quizz/" : "/manager/quizz/quiz-1")
  if (!creating) act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  fillNewQuiz("Abandoned")
  act(pressSave)
  const [{ requestId }] = sent(creating ? EVENTS.QUIZZ.SAVE : EVENTS.QUIZZ.UPDATE)
  await leaveTo("/manager/config/play")
  act(() => quizList.handleBulkDelete(["other"]))
  expect(sent(EVENTS.QUIZZ.DELETE)).toEqual(["other"])

  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave", requestId))
  expect(io.toast.error).not.toHaveBeenCalled()
  act(() => reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "other" }))
  expect(io.toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.deleted")
})

it("frees the queue without a reconnect when the editor closes after the save timed out", async () => {
  await mount("/manager/config/play", "/manager/quizz/")
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  fillNewQuiz("Abandoned")
  act(pressSave)
  const [{ requestId }] = sent(EVENTS.QUIZZ.SAVE)
  act(() => { vi.advanceTimersByTime(15_000) })
  vi.useRealTimers()
  await leaveTo("/manager/config/play")
  const disconnected = vi.fn()
  io.on("disconnect", disconnected)
  act(() => quizList.handleBulkDelete(["other"]))
  expect(sent(EVENTS.QUIZZ.DELETE)).toEqual(["other"])
  expect(disconnected).not.toHaveBeenCalled()

  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave", requestId))
  expect(io.toast.error).not.toHaveBeenCalled()
  act(() => reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "other" }))
  expect(io.toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.deleted")
})

it("keeps an import open when an abandoned save is refused for its session", async () => {
  await mount("/manager/config/play", "/manager/quizz/")
  fillNewQuiz("Abandoned")
  act(pressSave)
  await leaveTo("/manager/config/play")
  await importQuiz("Imported")
  const [abandoned] = sent(EVENTS.QUIZZ.SAVE)

  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, { requestId: abandoned.requestId }))
  expect(io.toast.error).not.toHaveBeenCalled()
  expect(router.state.location.pathname).toBe("/manager/config/play")
  act(() => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "imported" }))
  expect(io.toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.imported")
})

it("ends an import and leaves for the login when the session is refused", async () => {
  await mount("/manager/config/play")
  await importQuiz("Imported")
  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, []))
  expect(io.toast.error).toHaveBeenCalledExactlyOnceWith("errors:class.unauthorized")
  expect(router.state.location.pathname).toBe("/manager")
})

it("does not adopt the late reply of an older server to an abandoned save", async () => {
  await mount("/manager/config/play", "/manager/quizz/")
  fillNewQuiz("Quiz A")
  act(pressSave)
  await leaveTo("/manager/config/play")
  await leaveTo("/manager/quizz")
  act(() => click("quizz:editor.startBlank"))
  fillNewQuiz("Quiz B")
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(2)

  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-a", updatedAt: "a1" }))
  expect(editor.quizzId).toBeNull()
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-b", updatedAt: "b1" }))
  expect(editor.quizzId).toBe("quiz-b")
})

it.each(["confirmation", "refusal"])("repeats an abandoned create on a new connection and takes its %s", async (outcome) => {
  await mount("/manager/config/play", "/manager/quizz/")
  fillNewQuiz("Abandoned")
  act(pressSave)
  await leaveTo("/manager/config/play")
  await leaveTo("/manager/quizz")
  act(() => click("quizz:draft.restore"))
  // The new connection keeps out the reply to the first send, which has the same ID.
  const sentBefore = vi.fn(() => sent(EVENTS.QUIZZ.SAVE).length)
  io.on("disconnect", sentBefore)
  await act(async () => pressSave())
  expect(sentBefore.mock.results.map(({ value }) => value)).toEqual([1])
  const [first, repeated, ...rest] = sent(EVENTS.QUIZZ.SAVE)
  expect(repeated).toEqual(first)
  expect(rest).toEqual([])

  if (outcome === "refusal") {
    await act(async () => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.storageFailed", first.requestId))
    expect(io.toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.storageFailed")
    expect(editor.isDirty).toBe(true)
    return
  }
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId: first.requestId }))
  expect(editor.quizzId).toBe("quiz-1")
  expect(editor.isDirty).toBe(false)
  expect(io.toast.success).toHaveBeenCalledOnce()
})

it("does not report the late refusal of an abandoned save in the quiz list", async () => {
  await mount("/manager/config/play", "/manager/quizz/")
  fillNewQuiz("Abandoned")
  act(pressSave)
  const [{ requestId }] = sent(EVENTS.QUIZZ.SAVE)
  await leaveTo("/manager/config/play")
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave", requestId))
  expect(io.toast.error).not.toHaveBeenCalled()
})

it.each([true, false])("stores the draft and leaves for the login when the session ends (save open: %s)", async (saving) => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Unsaved edit"))
  if (saving) act(pressSave)
  const requestId = sent(EVENTS.QUIZZ.UPDATE)[0]?.requestId

  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, saving ? { requestId } : undefined))
  expect(io.toast.error).toHaveBeenCalledWith("quizz:editor.sessionExpired")
  expect(router.state.location.pathname).toBe("/manager")
  expect(storedDrafts()).toMatchObject([{ subject: "Unsaved edit", updatedAt: "v1" }])

  await leaveTo("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => click("quizz:draft.restore"))
  expect(editor.subject).toBe("Unsaved edit")
})

it("asks before leaving for the login if the draft cannot be stored", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Unsaved edit"))
  localStorage.setItem = () => { throw new Error("storage unavailable") }
  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, undefined))
  expect(io.toast.error).toHaveBeenCalledWith("quizz:editor.draftPersistFailed")
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  expect(button(container, "quizz:leave.remove")).toBeDefined()
  expect(hasText("quizz:leave.text")).toBe(false)
  expect(editor.subject).toBe("Unsaved edit")
})

it("starts a fresh create after a matching authorization refusal", async () => {
  await mount("/manager/quizz/")
  fillNewQuiz("Sent state")
  act(pressSave)
  const [first] = sent(EVENTS.QUIZZ.SAVE)
  act(() => editor.setSubject("Newer edit"))
  await act(async () => reply(EVENTS.MANAGER.UNAUTHORIZED, { requestId: first.requestId }))
  expect(router.state.location.pathname).toBe("/manager")
  expect(storedDrafts()).toMatchObject([{ subject: "Newer edit", unconfirmedCreate: null }])

  await leaveTo("/manager/quizz")
  act(() => click("quizz:draft.restore"))
  act(pressSave)
  const [, fresh] = sent(EVENTS.QUIZZ.SAVE)
  expect(fresh).toMatchObject({ subject: "Newer edit" })
  expect(fresh.requestId).not.toBe(first.requestId)
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId: fresh.requestId }))
  expect(editor.isDirty).toBe(false)
  expect(storedDrafts()).toEqual([])
})

it("repeats an unconfirmed create after a reload and keeps newer edits unsaved", async () => {
  stubLocks()
  await mount("/manager/quizz/")
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  fillNewQuiz("Sent state")
  act(pressSave)
  const [first] = sent(EVENTS.QUIZZ.SAVE)
  act(() => editor.setSubject("Newer edit"))
  act(() => { vi.advanceTimersByTime(400) })
  await crash()
  openTab()

  await mount("/manager/quizz/")
  act(() => click("quizz:draft.restore"))
  expect(editor.subject).toBe("Newer edit")
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([first, first])
  act(() => editor.setSubject("Typed after replay"))
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId: first.requestId }))
  expect(editor.quizzId).toBe("quiz-1")
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(editor.subject).toBe("Typed after replay")
  expect(editor.isDirty).toBe(true)
  expect(io.toast.success).toHaveBeenCalledOnce()
  act(pressSave)
  const latest = sent(EVENTS.QUIZZ.UPDATE).at(-1)
  expect(latest).toMatchObject({ id: "quiz-1", subject: "Typed after replay", expectedUpdatedAt: "v1" })
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v2", requestId: latest.requestId }))
  expect(editor.isDirty).toBe(false)
  expect(storedDrafts()).toEqual([])
})

const saveStateNode = () => descendants(container).find((node) => node.getAttribute("data-testid") === "editor-save-state")
const shownState = () => Reflect.get(saveStateNode()!, "textContent")
const saveButton = () => propsOf(button(container, "common:save") as unknown as DomElement)

it("always says in the header what is saved", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  expect(saveStateNode()?.getAttribute("role")).toBe("status")
  expect(shownState()).toBe("quizz:status.saved")
  expect(saveButton().disabled).toBe(true)
  expect(saveButton().className).toContain("button-secondary")

  // Typing and its backups change the text every few seconds. Nobody wants to hear that.
  const quiet = () => saveStateNode()?.getAttribute("aria-live") === "off"
  expect(quiet()).toBe(false)
  act(() => editor.setSubject("Changed"))
  expect(shownState()).toBe("quizz:status.unsaved")
  expect(quiet()).toBe(true)
  act(() => { vi.advanceTimersByTime(400) })
  expect(shownState()).toBe("quizz:status.draft")
  expect(quiet()).toBe(true)
  expect(saveButton().disabled).toBe(false)
  expect(saveButton().className).toContain("button-primary")

  act(() => connection(false))
  expect(shownState()).toBe("quizz:status.offline")
  expect(quiet()).toBe(false)
  act(() => connection(true))
  act(pressSave)
  expect(shownState()).toBe("quizz:status.saving")
  act(() => connection(false))
  expect(shownState()).toBe("quizz:status.reconciling")
  act(() => connection(true))
  act(() => { vi.advanceTimersByTime(15_000) })
  expect(shownState()).toBe("quizz:status.unconfirmed")

  const [{ requestId }] = sent(EVENTS.QUIZZ.UPDATE)
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v2", requestId }))
  expect(shownState()).toBe("quizz:status.saved")
})

it.each(["ctrlKey", "metaKey"])("saves with %s+S only when the button could", async (modifier) => {
  const press = () => {
    const preventDefault = vi.fn()
    act(() => keyboard?.({ [modifier]: true, key: "s", preventDefault }))
    // The browser's own dialog never opens.
    expect(preventDefault).toHaveBeenCalledOnce()
  }
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  press()
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(shownState()).toBe("quizz:status.saved")

  act(() => editor.setSubject("Changed"))
  press()
  expect(sent(EVENTS.QUIZZ.UPDATE)).toMatchObject([{ subject: "Changed" }])
})

it("says when the browser stores no draft, also while typing goes on, until one is stored", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("storage full") })
  act(() => editor.setSubject("Changed"))
  act(() => { vi.advanceTimersByTime(400) })
  expect(shownState()).toBe("quizz:status.draftFailed")
  act(() => editor.setSubject("Changed again"))
  expect(shownState()).toBe("quizz:status.draftFailed")

  setItem.mockRestore()
  act(() => editor.setSubject("Changed once more"))
  act(() => { vi.advanceTimersByTime(400) })
  expect(shownState()).toBe("quizz:status.draft")
})

/** Keeps quizzes like the server: one per create request, updates only on the version they were made from. */
const serveQuizzes = (...stored: { id: string; subject: string; questions: Question[]; updatedAt: string }[]) => {
  const quizzes = new Map(stored.map((item) => [item.id, item]))
  const created = new Map<string, string>()
  const server = { quizzes, silent: false }
  let version = 0
  const store = (id: string, { subject, questions }: { subject: string; questions: Question[] }) => {
    version += 1
    quizzes.set(id, { id, subject, questions, updatedAt: `saved-${version}` })
  }
  io.emit.mockImplementation((event, data) => {
    const answer = (name: string, ...args: unknown[]) => { if (!server.silent) queueMicrotask(() => reply(name, ...args)) }
    const confirm = (name: string, id: string) =>
      answer(name, { id, updatedAt: quizzes.get(id)!.updatedAt, requestId: data.requestId })
    if (event === EVENTS.QUIZZ.GET) answer(EVENTS.QUIZZ.DATA, quizzes.get(data))
    else if (event === EVENTS.QUIZZ.SAVE) {
      if (!created.has(data.requestId)) {
        created.set(data.requestId, `quiz-${quizzes.size + 1}`)
        store(created.get(data.requestId)!, data)
      }
      confirm(EVENTS.QUIZZ.SAVE_SUCCESS, created.get(data.requestId)!)
    } else if (event === EVENTS.QUIZZ.UPDATE) {
      if (data.expectedUpdatedAt && data.expectedUpdatedAt !== quizzes.get(data.id)!.updatedAt) {
        return answer(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict", data.requestId)
      }
      store(data.id, data)
      confirm(EVENTS.QUIZZ.UPDATE_SUCCESS, data.id)
    }
  })
  return server
}
const LIST = "/manager/config/play"
const QUIZ = "/manager/quizz/quiz-1"
const mine = { ...quizz, updatedAt: "v1" }
const theirs = { ...quizz, subject: "Other tab", updatedAt: "v2" }
/** My edit meets a version that another tab has saved in the meantime. */
const runIntoConflict = async (subject: string) => {
  const server = serveQuizzes(mine)
  await mount(LIST, QUIZ)
  act(() => editor.setSubject(subject))
  server.quizzes.set("quiz-1", theirs)
  await act(async () => click("common:save"))
  expect(shownState()).toBe("quizz:status.conflict")
  return server
}

it.each(["quizz:leave.keep", "quizz:conflict.view"])("an_older_draft_is_no_backup: %s stays in the editor", async (action) => {
  const server = serveQuizzes(mine)
  await mount(LIST, QUIZ)
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  act(() => editor.setSubject("Draft A"))
  act(() => { vi.advanceTimersByTime(400) })
  const [draftA] = storedDrafts()
  expect(draftA).toMatchObject({ subject: "Draft A" })

  if (action === "quizz:conflict.view") {
    server.quizzes.set("quiz-1", theirs)
    await act(async () => click("common:save"))
  }
  act(() => editor.setSubject("Typed later"))
  vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("storage full") })
  if (action === "quizz:leave.keep") await act(async () => click("quizz:editor.close"))
  await act(async () => click(action))

  expect(router.state.location.pathname).toBe(QUIZ)
  expect(editor.subject).toBe("Typed later")
  expect(editor.isDirty).toBe(true)
  expect(storedDrafts()).toEqual([draftA])
  expect(hasText("quizz:editor.draftPersistFailed")).toBe(true)
  await act(async () => io.pressEscape())
  if (action === "quizz:leave.keep") expect(shownState()).toBe("quizz:status.draftFailed")
  expect(sent(EVENTS.QUIZZ.GET)).toEqual(["quiz-1"])
})

it("lost_reply_after_create: repeats what was sent and keeps later input unsaved", async () => {
  const server = serveQuizzes()
  await mount("/manager/quizz/")
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  fillNewQuiz("Sent")
  server.silent = true
  act(pressSave)
  act(() => editor.setSubject("Typed later"))
  act(() => { vi.advanceTimersByTime(15_000) })
  expect(shownState()).toBe("quizz:status.unconfirmed")

  server.silent = false
  await act(async () => click("quizz:editor.retrySave"))
  const [first, repeated] = sent(EVENTS.QUIZZ.SAVE)
  expect(repeated).toEqual(first)
  expect([...server.quizzes.values()]).toMatchObject([{ subject: "Sent" }])
  expect(editor.subject).toBe("Typed later")
  expect(editor.isDirty).toBe(true)
  act(() => { vi.advanceTimersByTime(400) })
  expect(shownState()).toBe("quizz:status.draft")
  expect(storedDrafts()).toMatchObject([{ subject: "Typed later" }])
})

it("save_and_leave_waits_for_the_latest: input while waiting keeps the editor open", async () => {
  const server = serveQuizzes(mine)
  await mount(LIST, QUIZ)
  act(() => editor.setSubject("First"))
  await act(async () => click("quizz:editor.close"))
  server.silent = true
  await act(async () => click("quizz:leave.save"))
  expect(router.state.location.pathname).toBe(QUIZ)
  act(() => editor.setSubject("Typed while waiting"))
  const { requestId } = sent(EVENTS.QUIZZ.UPDATE)[0]
  await act(async () => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, {
    id: "quiz-1", updatedAt: server.quizzes.get("quiz-1")!.updatedAt, requestId,
  }))
  expect(router.state.location.pathname).toBe(QUIZ)
  expect(editor.subject).toBe("Typed while waiting")
  expect(editor.isDirty).toBe(true)

  server.silent = false
  await act(async () => click("quizz:editor.close"))
  await act(async () => click("quizz:leave.save"))
  expect(router.state.location.pathname).toBe(LIST)
  expect(server.quizzes.get("quiz-1")?.subject).toBe("Typed while waiting")
})

it("keeping_a_draft_leaves_and_returns: an unfinished question comes back", async () => {
  serveQuizzes(mine)
  await mount(LIST, QUIZ)
  act(() => editor.updateQuestion(0, { question: "Half a question", answers: ["", ""], solutions: [] }))
  await act(async () => click("quizz:editor.close"))
  await act(async () => click("quizz:leave.keep"))
  expect(router.state.location.pathname).toBe(LIST)
  expect([...sent(EVENTS.QUIZZ.SAVE), ...sent(EVENTS.QUIZZ.UPDATE)]).toEqual([])

  await leaveTo(QUIZ)
  expect(editor.currentQuestion.question).toBe(question.question)
  expect(hasText("quizz:draft.title")).toBe(true)
  act(() => click("quizz:draft.restore"))
  expect(editor.currentQuestion).toMatchObject({ question: "Half a question", answers: ["", ""], solutions: [] })
})

it("conflict_copy_keeps_both: saves my version as a copy and goes on with it", async () => {
  const server = await runIntoConflict("Mine")
  await act(async () => click("quizz:conflict.copy"))

  expect(sent(EVENTS.QUIZZ.SAVE)).toMatchObject([{ subject: "quizz:conflict.copyTitle Mine" }])
  // Only the refused one from before.
  expect(sent(EVENTS.QUIZZ.UPDATE)).toHaveLength(1)
  expect(server.quizzes.get("quiz-1")).toEqual(theirs)
  expect(server.quizzes.get("quiz-2")).toMatchObject({ subject: "quizz:conflict.copyTitle Mine" })
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-2")
  expect(editor.quizzId).toBe("quiz-2")
  expect(editor.subject).toBe("quizz:conflict.copyTitle Mine")
  expect(shownState()).toBe("quizz:status.saved")
  expect(storedDrafts()).toEqual([])
})

it("shortens a title of the greatest length until the copy can be saved", async () => {
  const server = await runIntoConflict(`${"ä".repeat(254)}🦊`)
  await act(async () => click("quizz:conflict.copy"))

  const [{ subject }] = sent(EVENTS.QUIZZ.SAVE)
  expect([...subject]).toHaveLength(255)
  expect(subject).toMatch(/^quizz:conflict\.copyTitle ä+$/)
  expect(server.quizzes.get("quiz-2")).toMatchObject({ subject })
  expect(editor.subject).toBe(subject)
})

it("keeps the title and the conflict when the server refuses the copy", async () => {
  const server = await runIntoConflict("Mine")
  server.silent = true
  await act(async () => click("quizz:conflict.copy"))
  const [{ requestId }] = sent(EVENTS.QUIZZ.SAVE)
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave", requestId))
  expect(editor.subject).toBe("Mine")
  expect(editor.quizzId).toBe("quiz-1")
  expect(shownState()).toBe("quizz:status.conflict")
})

it("conflict_view_keeps_the_draft: shows the other version and offers mine", async () => {
  const server = await runIntoConflict("Mine")
  await act(async () => click("quizz:conflict.view"))
  expect(editor.subject).toBe("Other tab")
  expect(hasText("quizz:draft.title")).toBe(true)
  expect(storedDrafts()).toMatchObject([{ subject: "Mine", updatedAt: "v1" }])
  act(() => click("quizz:draft.restore"))
  expect(editor.subject).toBe("Mine")
  expect(server.quizzes.get("quiz-1")).toEqual(theirs)
})

it("asks again before it overwrites the other version", async () => {
  const server = await runIntoConflict("Mine")
  await act(async () => click("quizz:conflict.overwrite"))
  expect(server.quizzes.get("quiz-1")).toEqual(theirs)
  await act(async () => click("quizz:editor.overwrite"))
  expect(server.quizzes.get("quiz-1")).toMatchObject({ subject: "Mine" })
  expect(shownState()).toBe("quizz:status.saved")
})

it.each(["quiz-2", "quiz-1"])("saves a deleted quiz as a new one with the ID %s", async (newId) => {
  await mount("/manager/config/play", "/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.updateQuestion(0, { question: "Rescued?" }))
  act(pressSave)
  const [update] = sent(EVENTS.QUIZZ.UPDATE)
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound", update.requestId))
  expect(hasText("quizz:editor.deletedTitle")).toBe(true)
  const dialog = descendants(container).find((node) => node.getAttribute("role") === "alertdialog")
  expect(dialog?.getAttribute("class")?.split(" ")).toContain("bg-surface")
  act(() => click("common:save"))
  expect(sent(EVENTS.QUIZZ.UPDATE)).toHaveLength(1)

  act(() => click("quizz:editor.saveAsNew"))
  const [create] = sent(EVENTS.QUIZZ.SAVE)
  expect(create).toMatchObject({ subject: quizz.subject, questions: [{ question: "Rescued?" }] })
  expect(create.requestId).not.toBe(update.requestId)
  expect(create).not.toHaveProperty("id")
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: newId, updatedAt: "n1", requestId: create.requestId }))
  expect(router.state.location.pathname).toBe(`/manager/quizz/${newId}`)
  expect(editor.quizzId).toBe(newId)
  expect(editor.currentQuestion.question).toBe("Rescued?")
  expect(editor.isDirty).toBe(false)
  act(() => editor.setSubject("Next"))
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE).at(-1)).toMatchObject({ id: newId, subject: "Next", expectedUpdatedAt: "n1" })
})

it("keeps the drafts of new quizzes in two open tabs apart", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  await mount("/manager/quizz/")
  fillNewQuiz("Tab A")
  act(() => { vi.advanceTimersByTime(400) })

  const tabA = openTab()
  await mount("/manager/quizz/")
  act(() => click("quizz:editor.startBlank"))
  fillNewQuiz("Tab B")
  act(() => { vi.advanceTimersByTime(400) })
  expect(storedDrafts().map(({ subject }) => subject)).toEqual(["Tab A", "Tab B"])
  act(pressSave)
  const [b] = sent(EVENTS.QUIZZ.SAVE)
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-b", updatedAt: "b1", requestId: b.requestId }))
  expect(storedDrafts()).toMatchObject([{ subject: "Tab A" }])

  // Restoring copies the draft while its editor is open, also in a duplicated tab.
  await leaveTo("/manager/quizz")
  act(() => click("quizz:draft.restore"))
  expect(editor.subject).toBe("Tab A")
  expect(storedDrafts()).toHaveLength(2)
  act(pressSave)
  const [, c] = sent(EVENTS.QUIZZ.SAVE)
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-c", updatedAt: "c1", requestId: c.requestId }))
  expect(storedDrafts()).toMatchObject([{ subject: "Tab A" }])

  // Once that editor is closed, restoring moves the draft.
  act(() => tabA.unmount())
  await leaveTo("/manager/quizz")
  act(() => click("quizz:draft.restore"))
  expect(storedDrafts()).toMatchObject([{ subject: "Tab A" }])
  act(() => root.render(null))
  await mount("/manager/quizz/")
  act(() => click("quizz:leave.remove"))
  act(() => click("quizz:leave.removeConfirm"))
  expect(storedDrafts()).toEqual([])
})

it("saves a draft copied from an open tab as a quiz of its own", async () => {
  stubLocks()
  await mount("/manager/quizz/")
  fillNewQuiz("Tab A")
  act(pressSave)
  const [a] = sent(EVENTS.QUIZZ.SAVE)

  const tabA = openTab()
  await mount("/manager/quizz/")
  act(() => click("quizz:draft.restore"))
  act(() => editor.setSubject("Tab B"))
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([a])
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-a", updatedAt: "a1", requestId: a.requestId }))
  const [, b, ...rest] = sent(EVENTS.QUIZZ.SAVE)
  expect(rest).toEqual([])
  expect(b.subject).toBe("Tab B")
  expect(b.requestId).not.toBe(a.requestId)
  expect(storedDrafts()).toMatchObject([{ subject: "Tab B", unconfirmedCreate: { requestId: b.requestId } }])
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-b", updatedAt: "b1", requestId: b.requestId }))
  expect(editor.quizzId).toBe("quiz-b")
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  expect(storedDrafts()).toEqual([])
  await act(async () => tabA.unmount())
})

it.each(["the same", "a new"])("replays a create restored in %s tab after the server cache window", async (tab) => {
  stubLocks()
  await mount("/manager/quizz/")
  fillNewQuiz("Crashed")
  act(pressSave)
  const [first] = sent(EVENTS.QUIZZ.SAVE)
  const key = localStorage.key(0)
  const draft = JSON.parse(localStorage.getItem(key!)!)
  localStorage.setItem(key!, JSON.stringify({
    ...draft,
    savedAt: Date.now() - 11 * 60_000,
    unconfirmedCreate: { ...draft.unconfirmedCreate, sentAt: Date.now() - 11 * 60_000 },
  }))
  await crash()
  expect(storedDrafts()).toMatchObject([{ instance: expect.any(String) }])
  if (tab === "a new") sessionStorage.clear()

  openTab()
  await mount("/manager/quizz/")
  act(() => click("quizz:draft.restore"))
  expect(storedDrafts()).toMatchObject([{ subject: "Crashed" }])
  expect(localStorage.key(0) === key).toBe(tab === "the same")
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([first, first])
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId: first.requestId }))
  expect(editor.quizzId).toBe("quiz-1")
  expect(editor.isDirty).toBe(false)
  expect(storedDrafts()).toEqual([])
})

it("keeps the former draft of the tab when starting with a blank quiz", async () => {
  stubLocks()
  await mount("/manager/quizz/")
  fillNewQuiz("Former")
  act(pressSave)
  await crash()
  openTab()
  await mount("/manager/quizz/")
  await act(async () => click("quizz:editor.startBlank"))
  fillNewQuiz("Blank start")
  act(pressSave)
  expect(storedDrafts()).toMatchObject([{ subject: "Former" }, { subject: "Blank start" }])
})

it("takes over the title of a generated quiz without questions", async () => {
  await mount("/manager/config/play")
  const subject = "AI-generated quiz title"
  const aiQuizDraftKey = stageGeneratedQuizDraft({ subject, questions: [] })

  await act(async () => {
    await router.navigate({ to: "/manager/quizz", state: { aiQuizDraftKey } })
  })

  expect(editor.subject).toBe(subject)
  expect(editor.questions).toHaveLength(1)
})

it("shows the draft lock and asks before discarding the draft", async () => {
  const key = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", null])
  localStorage.setItem(key, JSON.stringify({
    subject: "Former draft", themeId: "", questions: [question], savedAt: Date.now(), updatedAt: null,
  }))
  await mount("/manager/quizz/")
  const locked = () => descendants(container).filter((node) => propsOf(node)?.inert)
  expect(locked()).toHaveLength(2)
  for (const node of locked()) expect(propsOf(node).className.split(" ")).toContain("opacity-50")
  act(() => click("quizz:leave.remove"))
  expect(localStorage.getItem(key)).not.toBeNull()
  act(io.pressEscape)
  expect(localStorage.getItem(key)).not.toBeNull()
  act(() => click("quizz:leave.remove"))
  act(() => click("quizz:leave.removeConfirm"))
  expect(localStorage.getItem(key)).toBeNull()
  expect(locked()).toHaveLength(0)
})

it("keeps a pending sequencing item with its slide and adds it on Enter", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, {
    ...quizz, questions: [{ ...question, type: "sequencing", items: [], correctOrder: [] }, question],
  }))
  const placeholder = "quizz:sequencing.newItemPlaceholder"
  typeInto(placeholder, "First")
  act(() => editor.setCurrentIndex(1))
  act(() => editor.setCurrentIndex(0))
  expect(inputs("placeholder", placeholder)[0].value).toBe("First")
  const input = descendants(container).find((node) => propsOf(node)?.placeholder === placeholder)!
  act(() => dispatch(input, "keydown", { key: "Enter", keyCode: 13 }))
  expect(editor.currentQuestion.items?.map(({ label }) => label)).toEqual(["First"])
  expect(inputs("placeholder", placeholder)[0].value).toBe("")
})

const openStored = async (stored: Partial<Question>) => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, {
    ...quizz, questions: [{ question: "Q", cooldown: 5, time: 20, ...stored }],
  }))
}
const expectHint = async (testId: string, message: string) => {
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  const field = descendants(container).find((node) => node.getAttribute("data-testid") === testId)!
  expect(field.getAttribute("aria-invalid")).toBe("true")
  expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe(message)
  await vi.waitFor(() => expect(document.activeElement).toBe(field))
}
const NEW_ITEM = "quizz:sequencing.newItemPlaceholder"
const SENTENCE = "quizz:sentenceBuilder.sentencePlaceholder"
const sequence = (...labels: string[]): Partial<Question> => ({
  type: "sequencing",
  items: labels.map((label) => ({ id: `id-${label}`, label })),
  correctOrder: labels.map((label) => `id-${label}`),
})

it("saves a typed sequencing item that was not added yet and shows it as an item", async () => {
  await openStored(sequence("First", "Second"))
  typeInto(NEW_ITEM, " Third ")
  act(pressSave)

  const [update] = sent(EVENTS.QUIZZ.UPDATE)
  const { items, correctOrder } = update.questions[0]
  expect(items.map(({ label }: { label: string }) => label)).toEqual(["First", "Second", "Third"])
  expect(correctOrder).toEqual(items.map(({ id }: { id: string }) => id))
  await act(async () => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId: update.requestId }))
  expect(editor.currentQuestion.items).toEqual(items)
  expect(inputs("placeholder", NEW_ITEM)[0].value).toBe("")
  expect(editor.isDirty).toBe(false)
})

it.each([
  ["a repeated", sequence("First", "Second"), "First ", "errors:quizz.sequencingDuplicateLabel"],
  ["a 17th", sequence(...Array.from({ length: 16 }, (_, i) => `Item ${i}`)), "One more", "errors:quizz.sequencingMaxItems"],
])("points at %s sequencing item instead of saving without it", async (_name, stored, typed, message) => {
  await openStored(stored)
  typeInto(NEW_ITEM, typed)
  act(pressSave)
  await expectHint("sequencing-new-item", message)
  expect(inputs("placeholder", NEW_ITEM)[0].value).toBe(typed)
})

it.each([
  ["empty chunks", ["", ""]],
  ["chunks made from the former sentence", ["Der", "Hund", "belt"]],
])("splits a typed sentence on save over %s", async (_name, chunks) => {
  await openStored({ type: "sentence-builder", chunks })
  typeInto(SENTENCE, "Der Hund bellt")
  act(pressSave)

  const [update] = sent(EVENTS.QUIZZ.UPDATE)
  expect(update.questions[0].chunks).toEqual(["Der", "Hund", "bellt"])
  expect(update.questions[0]).not.toHaveProperty("sentenceDraft")
  await act(async () => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId: update.requestId }))
  expect(editor.currentQuestion.chunks).toEqual(["Der", "Hund", "bellt"])
  expect(editor.isDirty).toBe(false)
})

it.each([
  ["would replace chunks cut by hand", ["Der Hund", "bellt"], "Der Hund bellt laut", "errors:quizz.sentenceDraftPending"],
  ["has a single word", ["", ""], "Hund", "errors:quizz.tooFewChunks"],
])("points at a typed sentence that %s", async (_name, chunks, typed, message) => {
  await openStored({ type: "sentence-builder", chunks })
  typeInto(SENTENCE, typed)
  act(pressSave)
  await expectHint("sentence-builder-sentence", message)
  expect(editor.currentQuestion.chunks).toEqual(chunks)
})

it("saves chunks cut by hand when their sentence is typed as well", async () => {
  await openStored({ type: "sentence-builder", chunks: ["", ""] })
  typeInto(SENTENCE, "Der Hund bellt")
  act(() => editor.updateQuestion(0, { chunks: ["Der Hund", "bellt"] }))
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE)[0].questions[0].chunks).toEqual(["Der Hund", "bellt"])
})

it("keeps an open sentence across selection and warns before losing changed chunks", async () => {
  await openStored({ type: "sentence-builder", chunks: ["Der", "Hund", "bellt"] })
  act(() => editor.insertQuestions(1, [question]))
  act(() => editor.setCurrentIndex(0))
  const draft = "Morgen wird es wieder schneien."
  typeInto(SENTENCE, draft)
  typeInto("quizz:sentenceBuilder.chunkPlaceholder", "Katze")
  act(() => editor.setCurrentIndex(1))
  act(() => editor.setCurrentIndex(0))
  expect(inputs("placeholder", SENTENCE)[0].value).toBe(draft)
  act(pressSave)
  await expectHint("sentence-builder-sentence", "errors:quizz.sentenceDraftPending")
  expect(editor.currentQuestion.chunks).toEqual(["Katze", "Hund", "bellt"])

  typeInto(SENTENCE, "")
  act(pressSave)
  expect(sent(EVENTS.QUIZZ.UPDATE)[0].questions[0].chunks).toEqual(["Katze", "Hund", "bellt"])
})

it("still finds a new quiz draft stored under the former key", async () => {
  const key = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", null])
  localStorage.setItem(key, JSON.stringify({
    subject: "Former draft", themeId: "", questions: [question], savedAt: Date.now(), updatedAt: null,
  }))
  await mount("/manager/quizz/")
  act(() => click("quizz:draft.restore"))
  expect(editor.subject).toBe("Former draft")
  expect(localStorage.getItem(key)).toBeNull()
  expect(storedDrafts()).toMatchObject([{ subject: "Former draft" }])
})

it("stores the latest draft before retrying an update with a missing reply", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })

  act(() => editor.setSubject("Sent edit"))
  act(pressSave)
  const [first] = sent(EVENTS.QUIZZ.UPDATE)
  act(() => { vi.advanceTimersByTime(15_000) })
  act(() => editor.setSubject("Latest edit"))
  const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new Error("storage unavailable")
  })
  await act(async () => click("quizz:editor.retrySave"))
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([first, first])
  expect(io.toast.error).toHaveBeenCalledWith("quizz:editor.draftPersistFailed")
  expect(editor.subject).toBe("Latest edit")

  setItem.mockRestore()
  act(() => { vi.advanceTimersByTime(15_000) })
  await act(async () => click("quizz:editor.retrySave"))
  expect(io.reload).not.toHaveBeenCalled()
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([first, first, first])
  expect(storedDrafts()).toMatchObject([{ subject: "Latest edit", updatedAt: "v1" }])

  act(() => root.render(null))
  // The reloaded page starts on a connection of its own.
  connection(false)
  connection(true)
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v2" }))
  act(() => click("quizz:draft.restore"))
  act(pressSave)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({ subject: "Latest edit", expectedUpdatedAt: "v1" }))
})

it("blocks navigation until changes are discarded through the leave dialog", async () => {
  await mount("/manager/config/play", "/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => editor.setSubject("Unsaved"))
  await act(async () => { void router.navigate({ to: "/manager/config/$tab", params: { tab: "play" } }) })
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  await act(async () => click("quizz:leave.remove"))
  expect(router.state.location.pathname).toBe("/manager/quizz/quiz-1")
  await act(async () => click("quizz:leave.removeConfirm"))
  expect(router.state.location.pathname).toBe("/manager/config/play")
  expect(storedDrafts()).toEqual([])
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
    requestId: expect.any(String),
  })
})

it("only removes the expected version after an explicit conflict overwrite", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  act(() => editor.setSubject("Conflicting edit"))
  act(pressSave)
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict"))
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v2" }))
  expect(editor.isDirty).toBe(true)
  act(() => click("quizz:conflict.overwrite"))
  act(() => click("quizz:editor.overwrite"))
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, {
    id: "quiz-1", subject: "Conflicting edit", questions: [expect.objectContaining(question)],
    requestId: expect.any(String),
  })
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v3" }))
  expect(editor.updatedAt).toBe("v3")
  expect(editor.isDirty).toBe(false)
})

it("restores a local draft with its original expected version and removes it on save", async () => {
  const key = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", "quiz-1"])
  localStorage.setItem(key, JSON.stringify({
    ...quizz, subject: "Draft", themeId: "", cover: "rz:books", savedAt: Date.now(), updatedAt: "v1",
  }))
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v2" }))
  act(() => click("quizz:draft.restore"))
  expect(editor.subject).toBe("Draft")
  expect(editor.cover).toBe("rz:books")
  expect(editor.isDirty).toBe(true)
  // Moved to the key of this editor, which the save has to clear as well.
  expect(localStorage.getItem(key)).toBeNull()
  expect(storedDrafts()).toHaveLength(1)
  act(pressSave)
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.UPDATE, expect.objectContaining({ expectedUpdatedAt: "v1" }))
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v3" }))
  expect(storedDrafts()).toEqual([])
})

it("preserves a newer stored quiz draft when an earlier snapshot is acknowledged", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, updatedAt: "v1" }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  act(() => editor.setSubject("First edit"))
  act(pressSave)
  act(() => editor.setSubject("Second edit"))
  act(() => { vi.advanceTimersByTime(400) })
  expect(storedDrafts()).toMatchObject([{ subject: "Second edit", updatedAt: "v1" }])

  const [{ requestId }] = sent(EVENTS.QUIZZ.UPDATE)
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v2", requestId }))
  expect(storedDrafts()).toMatchObject([{ subject: "Second edit", updatedAt: "v2" }])
  expect(editor.isDirty).toBe(true)
})

it.each([false, true])("cannot discard another tab's draft (open: %s)", async (held) => {
  if (held) stubLocks()
  const key = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", null, "other"])
  const original = { subject: "Earlier", themeId: "", questions: [question], savedAt: Date.now(), updatedAt: null }
  let release: (() => void) | undefined
  if (held) {
    void navigator.locks.request("razzoozle:editor:other", { ifAvailable: true }, () => new Promise<void>((resolve) => { release = resolve }))
  }
  try {
    const draft = held ? { ...original, instance: "other" } : original
    localStorage.setItem(key, JSON.stringify(draft))
    await mount("/manager/quizz/")
    act(() => click("quizz:leave.remove"))
    const current = held ? draft : { ...draft, subject: "Later", savedAt: draft.savedAt + 1 }
    localStorage.setItem(key, JSON.stringify(current))
    await act(async () => click("quizz:leave.removeConfirm"))
    expect(storedDrafts()).toEqual([current])
    expect(io.toast.error).toHaveBeenCalledExactlyOnceWith(held ? "quizz:draft.removeOpen" : "quizz:draft.removeChanged")
  } finally {
    release?.()
  }
})

it("still discards a draft when the browser refuses locks", async () => {
  vi.stubGlobal("navigator", { locks: { request: async () => { throw new Error("SecurityError") } } })
  localStorage.setItem(JSON.stringify(["razzoozle:editor-draft", "test", "quiz", null, "gone"]), JSON.stringify({
    subject: "Earlier", themeId: "", questions: [question], savedAt: Date.now(), updatedAt: null, instance: "gone",
  }))
  await mount("/manager/quizz/")
  act(() => click("quizz:leave.remove"))
  await act(async () => click("quizz:leave.removeConfirm"))
  expect(storedDrafts()).toEqual([])
  expect(io.toast.error).not.toHaveBeenCalled()
})

it.each([[2, 2], [undefined, 0], [9, 2]])("restored_draft_opens_the_last_question: %s opens %s", async (currentIndex, open) => {
  localStorage.setItem(JSON.stringify(["razzoozle:editor-draft", "test", "quiz", "quiz-1"]), JSON.stringify({
    subject: "Draft", themeId: "", savedAt: Date.now(), updatedAt: null, currentIndex,
    questions: ["A", "B", "C"].map((text) => ({ ...question, question: text })),
  }))
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  act(() => click("quizz:draft.restore"))
  expect(editor.currentIndex).toBe(open)
  expect(editor.currentQuestion.question).toBe("ABC"[open])
})

it("stores the open question with the draft, also when only the question changes", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quizz, questions: [question, question, question] }))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  act(() => editor.setSubject("Changed"))
  act(() => { vi.advanceTimersByTime(400) })
  expect(storedDrafts()).toMatchObject([{ subject: "Changed", currentIndex: 0 }])
  act(() => editor.setCurrentIndex(2))
  act(() => { vi.advanceTimersByTime(400) })
  expect(storedDrafts()).toMatchObject([{ subject: "Changed", currentIndex: 2 }])
})

it("says without a connection where the changes are once the version on screen is written", async () => {
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, quizz))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  const saysWhere = () => descendants(container).some((node) =>
    Reflect.get(node, "textContent") === "quizz:draft.offlineTitle" &&
    !node.getAttribute("class")?.split(" ").includes("invisible"))
  const type = (subject: string) => typeInto("quizz:titleQuizzPlaceholder", subject)
  const write = () => act(() => { vi.advanceTimersByTime(400) })

  act(() => connection(false))
  // Nothing is changed yet, so there is nothing in this browser.
  expect(saysWhere()).toBe(false)
  expect(hasText("quizz:draft.offlineText")).toBe(true)

  type("Offline")
  expect(editor.subject).toBe("Offline")
  expect(saysWhere()).toBe(false)
  write()
  expect(storedDrafts()).toMatchObject([{ subject: "Offline" }])
  expect(saysWhere()).toBe(true)

  // An older version in the browser does not count for what was typed since.
  const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("storage full") })
  type("Offline, later")
  expect(saysWhere()).toBe(false)
  write()
  expect(saysWhere()).toBe(false)
  type("Offline, later still")
  expect(saysWhere()).toBe(false)

  setItem.mockRestore()
  write()
  expect(storedDrafts()).toMatchObject([{ subject: "Offline, later still" }])
  expect(saysWhere()).toBe(true)
})

it("ends a missing quiz lookup with a route back to the list", async () => {
  await mount("/manager/quizz/missing")
  expect(io.emit).toHaveBeenCalledWith(EVENTS.QUIZZ.GET, "missing")
  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound"))
  await act(async () => click("common:back"))
  expect(router.state.location.pathname).toBe("/manager/config/play")
})

it("attributes overlapping import and editor load replies to their own requests", async () => {
  await mount("/manager/config/play")
  // The open dialog takes no second file while it saves; a list opened anew does.
  await importQuiz("Import A")
  await leaveTo("/manager/quizz/")
  await leaveTo("/manager/config/play")
  await importQuiz("Import B")
  expect(sent(EVENTS.QUIZZ.SAVE).map(({ subject }) => subject)).toContain("Import A")

  await act(async () => router.navigate({ to: "/manager/quizz/$quizzId", params: { quizzId: "missing" } }))
  expect(io.emit).not.toHaveBeenCalledWith(EVENTS.QUIZZ.GET, "missing")
  act(() => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "import-a", updatedAt: "a1" }))
  expect(io.toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.imported")
  expect(io.emit).not.toHaveBeenCalledWith(EVENTS.QUIZZ.GET, "missing")

  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave"))
  expect(io.toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.failedToSave")
  expect(io.emit).toHaveBeenLastCalledWith(EVENTS.QUIZZ.GET, "missing")
  expect(button(container, "common:back")).toBeUndefined()

  act(() => reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound"))
  expect(button(container, "common:back")).toBeDefined()
  expect(io.toast.error).toHaveBeenCalledOnce()
})

it("blocks a stale word list in template mode and accepts the shipped punctuation-free tokens", async () => {
  const { questions, ...template } = wortartenTemplate
  const meta = { ...template, questionCount: questions.length, etag: '"v1"' }
  let resolve!: () => void
  io.updateTemplate.mockImplementationOnce(() => new Promise((done) => { resolve = () => done({ etag: '"v2"' }) }))
  const route = createRootRoute({
    component: () => (
      <QuizzEditorProvider initialData={{ id: meta.id, subject: meta.name, questions: questions as Question[] }}>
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
  act(() => editor.updateQuestion(1, { sentence: "Sie schreiben heute." }))
  act(pressSave)
  expect(io.updateTemplate).not.toHaveBeenCalled()
  expect(editor.currentIndex).toBe(1)
  expect(hasText("quizz:wortarten.tokensMismatch")).toBe(true)
  expect(io.toast.error).not.toHaveBeenCalled()

  act(() => editor.updateQuestion(1, { sentence: questions[1].sentence }))
  act(pressSave)
  expect(io.updateTemplate).toHaveBeenCalledWith(meta.id, expect.objectContaining({ name: "Renamed", questions }), '"v1"')
  expect(io.emit).not.toHaveBeenCalled()
  act(() => editor.setSubject("Edited again"))
  await act(async () => resolve())
  expect(editor.isDirty).toBe(true)
  expect(storedDrafts()).toMatchObject([{ subject: "Edited again", templateEtag: '"v2"' }])
  io.updateTemplate.mockResolvedValueOnce({ etag: '"v3"' })
  await act(async () => pressSave())
  expect(io.updateTemplate).toHaveBeenLastCalledWith(meta.id, expect.objectContaining({ name: "Edited again" }), '"v2"')
})

it("offers no copy of a template, keeps the draft when the other version is opened and overwrites only on purpose", async () => {
  const { questions, ...template } = wortartenTemplate
  let meta = { ...template, questionCount: questions.length, etag: '"v1"' }
  const key = "errors:quizz.conflict"
  io.updateTemplate.mockRejectedValueOnce(new TemplateApiError(key, key))
  const onReload = vi.fn(() => {
    meta = { ...meta, name: "Other tab", etag: '"v2"' }
  })
  const route = createRootRoute({
    component: () => (
      <QuizzEditorProvider key={meta.etag} initialData={{ id: meta.id, subject: meta.name, questions: questions as Question[] }}>
        <QuizzEditorShell templateMode={{ templateId: meta.id, meta }} onReload={onReload} />
      </QuizzEditorProvider>
    ),
  })
  const templateRouter = createRouter({ routeTree: route, history: createMemoryHistory(), isServer: false })
  await act(async () => {
    root.render(<RouterProvider router={templateRouter} />)
    await templateRouter.load()
  })
  expect(button(container, "quizz:canvas.options")).toBeUndefined()
  act(() => editor.setSubject("Mine"))
  await act(async () => click("common:save"))

  expect(hasText("manager:templates.conflictTitle")).toBe(true)
  expect(button(container, "quizz:conflict.copy")).toBeUndefined()
  await act(async () => click("quizz:conflict.view"))
  expect(storedDrafts()).toMatchObject([{ subject: "Mine", templateEtag: '"v1"' }])
  expect(onReload).toHaveBeenCalledOnce()
  await act(async () => {
    root.render(<RouterProvider key={meta.etag} router={templateRouter} />)
  })
  expect(editor.subject).toBe("Other tab")
  act(() => click("quizz:draft.restore"))
  io.updateTemplate.mockRejectedValueOnce(new TemplateApiError(key, key))
  await act(async () => click("common:save"))
  expect(io.updateTemplate).toHaveBeenLastCalledWith(meta.id, expect.objectContaining({ name: "Mine" }), '"v1"')
  expect(hasText("manager:templates.conflictTitle")).toBe(true)

  // The draft would conflict with every later save as well. This is its way out.
  const calls = io.updateTemplate.mock.calls.length
  io.updateTemplate.mockResolvedValueOnce({ etag: '"v3"' })
  await act(async () => click("quizz:conflict.overwrite"))
  expect(io.updateTemplate).toHaveBeenCalledTimes(calls)
  expect(hasText("quizz:conflict.overwriteText")).toBe(true)
  await act(async () => click("quizz:editor.overwrite"))
  expect(io.updateTemplate).toHaveBeenLastCalledWith(meta.id, expect.objectContaining({ name: "Mine" }), "")
  expect(editor.isDirty).toBe(false)
  expect(storedDrafts()).toEqual([])
  act(() => editor.setSubject("Mine, later"))
  io.updateTemplate.mockResolvedValueOnce({ etag: '"v4"' })
  await act(async () => click("common:save"))
  expect(io.updateTemplate).toHaveBeenLastCalledWith(meta.id, expect.objectContaining({ name: "Mine, later" }), '"v3"')
})

it("disables the editor while a draft is offered", async () => {
  stubLocks()
  await mount("/manager/quizz/")
  fillNewQuiz("Tab A")
  act(pressSave)
  const tabA = openTab()
  await mount("/manager/quizz/")

  expect(button(container, "quizz:draft.restore")).toBeDefined()
  const locked = descendants(container)
    .filter((node) => node.tagName === "FIELDSET")
    .map(propsOf)
  expect(locked.length).toBeGreaterThan(0)
  expect(locked.every((props) => props.disabled === true)).toBe(true)
  await act(async () => tabA.unmount())
})

it.each(["pointer", "keyboard"])("blocks %s movement of a drop-pin zone while a draft is offered", async (input) => {
  const zone = { x: 0.2, y: 0.2, w: 0.2, h: 0.2 }
  const quiz = { ...quizz, questions: [{
    type: "drop-pin", question: "Where?", time: 20, cooldown: 5,
    media: { type: "image", url: "/map.webp" }, hotspotSpace: "image", hotspots: [zone],
  }] }
  const key = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", "quiz-1"])
  localStorage.setItem(key, JSON.stringify({
    ...quiz, subject: "Draft", themeId: "", savedAt: Date.now(), updatedAt: "v1",
  }))
  await mount("/manager/quizz/quiz-1")
  act(() => reply(EVENTS.QUIZZ.DATA, { ...quiz, updatedAt: "v2" }))
  expect(button(container, "quizz:draft.restore")).toBeDefined()

  const sendTo = (id: string, type: string, event: object) => {
    const target = descendants(container).find((node) => node.getAttribute("data-testid") === id)!
    act(() => dispatch(target, type, event))
  }
  const moveZone = () => {
    if (input === "pointer") {
      const canvas = descendants(container).find((node) => node.getAttribute("data-testid") === "drop-pin-canvas")!
      Object.assign(canvas, {
        setPointerCapture: vi.fn(),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }),
      })
      sendTo("drop-pin-zone-0-move", "pointerdown", { clientX: 150, clientY: 150, pointerId: 1 })
      sendTo("drop-pin-canvas", "pointermove", { clientX: 200, clientY: 150, pointerId: 1 })
      sendTo("drop-pin-canvas", "pointerup", { clientX: 200, clientY: 150, pointerId: 1 })
    } else {
      sendTo("drop-pin-zone-0", "keydown", { key: "ArrowRight" })
      sendTo("drop-pin-zone-0", "keydown", { key: "Enter" })
    }
  }

  moveZone()
  expect(editor.currentQuestion.hotspots).toEqual([zone])

  act(() => click("quizz:draft.restore"))
  moveZone()
  expect(editor.currentQuestion.hotspots?.[0].x).toBeGreaterThan(zone.x)
})

it("opens an empty template draft with an editable first question", async () => {
  const meta = { id: "draft", name: "Template", category: "custom", description: "", tags: [], questionCount: 0, etag: '"v1"' }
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
  }), '"v1"')
})

it("focuses the duplicate answer input even around an empty slot", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, {
      ...question,
      type: "multiple-select",
      answers: ["Igel", "", " Igel ", ""],
      solutions: [0],
    })
  })

  act(pressSave)

  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  const duplicateInput = descendants(container).find(
    (node) => node.getAttribute("data-testid") === "answer-input-2",
  )!
  expect(duplicateInput.getAttribute("aria-invalid")).toBe("true")
  const desc = document.getElementById(duplicateInput.getAttribute("aria-describedby")!)
  expect(desc?.textContent).toBe("errors:quizz.duplicateAnswer")
  await vi.waitFor(() => expect(document.activeElement).toBe(duplicateInput))
})

it("focuses answer time after the slider's other number fields", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, {
      type: "slider", question: "How far?", cooldown: 5, time: 4,
      min: 0, max: 10, correct: 5, step: 1,
    })
  })

  act(pressSave)

  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  const time = descendants(container).find((node) => propsOf(node)?.name === "time")!
  expect(time).toBeDefined()
  await vi.waitFor(() => expect(document.activeElement).toBe(time))
  expect(time.getAttribute("aria-invalid")).toBe("true")
})

it("focuses the duplicate sequencing item even after reordering", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, {
      ...question,
      type: "sequencing",
      items: [
        { id: "a", label: "Mai" },
        { id: "b", label: "Januar" },
        { id: "c", label: " Mai " },
      ],
      correctOrder: ["b", "a", "c"],
    })
  })

  act(pressSave)

  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  const duplicateInput = descendants(container).find(
    (node) => node.getAttribute("data-testid") === "sequencing-item-2",
  )!
  expect(duplicateInput.getAttribute("aria-invalid")).toBe("true")
  const desc = document.getElementById(duplicateInput.getAttribute("aria-describedby")!)
  expect(desc?.textContent).toBe("errors:quizz.sequencingDuplicateLabel")
  await vi.waitFor(() => expect(document.activeElement).toBe(duplicateInput))
})

it("focuses an untagged active Wortarten word on save and normalizes disabled words to 0", async () => {
  await mount("/manager/quizz/")
  act(() => {
    editor.setSubject(quizz.subject)
    editor.updateQuestion(0, {
      type: "wortarten",
      question: "Bestimme",
      sentence: "Die kleine Katze",
      tokens: ["Die", "kleine", "Katze"],
      posSet: ["Nomen", "Verb", "Adjektiv", "Artikel"],
      solutions: [-1, -1, 0],
      disabledTokens: [0],
      cooldown: 5,
      time: 30,
    })
  })

  act(pressSave)

  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  const missingSelect = descendants(container).find(
    (node) => node.getAttribute("data-testid") === "wortarten-editor-pos-1",
  )!
  expect(missingSelect.getAttribute("aria-invalid")).toBe("true")
  const desc = document.getElementById(missingSelect.getAttribute("aria-describedby")!)
  expect(desc?.textContent).toBe("errors:quizz.wortartenMissingPos")
  await vi.waitFor(() => expect(document.activeElement).toBe(missingSelect))

  act(() => propsOf(missingSelect).onChange({ target: { value: "2" } }))
  act(pressSave)

  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([
    expect.objectContaining({
      questions: [
        expect.objectContaining({
          type: "wortarten",
          solutions: [0, 2, 0],
          disabledTokens: [0],
        }),
      ],
    }),
  ])
})

it("repeats an unconfirmed create when resumed from the quiz list after a crash", async () => {
  stubLocks()
  await mount("/manager/quizz/")
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  Object.assign(window, { setTimeout, clearTimeout })
  fillNewQuiz("Sent state")
  act(pressSave)
  const [first] = sent(EVENTS.QUIZZ.SAVE)
  act(() => editor.setSubject("Edited before crash"))
  act(() => { vi.advanceTimersByTime(400) })
  vi.useRealTimers()
  Object.assign(window, { setTimeout, clearTimeout })
  await crash()
  openTab()
  sessionStorage.clear()

  await mount("/manager/config/play")
  expect(hasText("Edited before crash")).toBe(true)
  await act(async () => {
    click("quizz:draft.resume")
    await new Promise((resolve) => { setTimeout(resolve, 10) })
  })
  expect(router.state.location.pathname).toBe("/manager/quizz")
  expect(editor.subject).toBe("Edited before crash")

  act(pressSave)
  expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([first, first])
  expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
  await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId: first.requestId }))
  expect(editor.quizzId).toBe("quiz-1")
  expect(editor.subject).toBe("Edited before crash")
  expect(editor.isDirty).toBe(true)

  act(pressSave)
  const latest = sent(EVENTS.QUIZZ.UPDATE).at(-1)
  expect(latest).toMatchObject({ id: "quiz-1", subject: "Edited before crash", expectedUpdatedAt: "v1" })
  act(() => reply(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", updatedAt: "v2", requestId: latest.requestId }))
  expect(editor.isDirty).toBe(false)
  expect(storedDrafts()).toEqual([])
})

it("resumes a draft from the quiz list as a separate copy while the old editor stays open", async () => {
  stubLocks()
  await mount("/manager/quizz/")
  fillNewQuiz("Tab A")
  act(pressSave)
  const [first] = sent(EVENTS.QUIZZ.SAVE)

  const tabA = openTab()
  try {
    sessionStorage.clear()
    await mount("/manager/config/play")
    await act(async () => {
      click("quizz:draft.resume")
      await new Promise((resolve) => { setTimeout(resolve, 10) })
    })
    expect(router.state.location.pathname).toBe("/manager/config/play")
    await act(async () => {
      click("quizz:draft.openCopy")
      await new Promise((resolve) => { setTimeout(resolve, 10) })
    })
    expect(router.state.location.pathname).toBe("/manager/quizz")
    expect(storedDrafts()).toMatchObject([
      { subject: "Tab A", unconfirmedCreate: { requestId: first.requestId } },
      { subject: "Tab A", unconfirmedCreate: null },
    ])
    act(() => editor.setSubject("Tab B"))
    act(pressSave)
    // Tab A's in-flight save still owns the shared queue until its confirmation arrives.
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([first])
    await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-a", updatedAt: "a1", requestId: first.requestId }))

    const [, second, ...rest] = sent(EVENTS.QUIZZ.SAVE)
    expect(rest).toEqual([])
    expect(second.subject).toBe("Tab B")
    expect(second.requestId).not.toBe(first.requestId)
    expect(storedDrafts()).toMatchObject([{ subject: "Tab B", unconfirmedCreate: { requestId: second.requestId } }])
    await act(async () => reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-b", updatedAt: "b1", requestId: second.requestId }))
    expect(editor.quizzId).toBe("quiz-b")
    expect(sent(EVENTS.QUIZZ.UPDATE)).toEqual([])
    expect(storedDrafts()).toEqual([])
  } finally {
    await act(async () => tabA.unmount())
  }
})
