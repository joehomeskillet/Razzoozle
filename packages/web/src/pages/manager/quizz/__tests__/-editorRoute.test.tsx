import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  button, choice, cleanup, click, emitted, fire, hasText, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { stageGeneratedQuizDraft } from "@razzoozle/web/features/quizz/drafts"
import {
  createBrowserHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider,
} from "@tanstack/react-router"
import { act, type PropsWithChildren } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Route as QuizLayout } from "../layout"

let editor: ReturnType<typeof useQuizzEditor>

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }))
// The shim has no portals. An open dialog stands in the editor instead.
vi.mock("@radix-ui/react-alert-dialog", () => {
  const Part = ({ children }: PropsWithChildren) => <div>{children}</div>
  return {
    Root: ({ open, children }: PropsWithChildren<{ open: boolean }>) => open ? children : null,
    Portal: Part, Overlay: () => null, Content: Part, Title: Part, Description: Part, Cancel: Part, Trigger: Part, Action: Part,
  }
})
vi.mock("@razzoozle/web/features/quizz/components/QuizzEditorSidebar", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor", () => ({
  default: function EditorProbe() {
    editor = useQuizzEditor()
    return null
  },
}))

/** Session history like a browser's: traversal lands in a later task and fires popstate. */
const installBrowser = (...paths: string[]) => {
  const entries = paths.map((path, index) => ({
    path, state: { __TSR_key: `entry-${index}`, __TSR_index: index } as unknown,
  }))
  let index = entries.length - 1
  const listeners = new Map<string, Set<() => void>>()
  const go = (delta: number) => {
    setTimeout(() => {
      if (!entries[index + delta]) return
      index += delta
      for (const listener of [...(listeners.get("popstate") ?? [])]) listener()
    }, 0)
  }
  const items = new Map<string, string>()
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value) },
    removeItem: (key: string) => { items.delete(key) },
    key: (position: number) => [...items.keys()][position] ?? null,
    get length() { return items.size },
  }
  Object.assign(window, {
    setTimeout, clearTimeout,
    addEventListener: (event: string, listener: () => void) => {
      listeners.set(event, (listeners.get(event) ?? new Set()).add(listener))
    },
    removeEventListener: (event: string, listener: () => void) => listeners.get(event)?.delete(listener),
    location: {
      origin: "http://localhost", search: "", hash: "",
      get pathname() { return entries[index].path },
    },
    history: {
      get state() { return entries[index].state },
      get length() { return entries.length },
      pushState: (state: unknown, _title: string, path: string) => {
        entries.splice(index + 1, Infinity, { path, state })
        index += 1
      },
      replaceState: (state: unknown, _title: string, path?: string) => {
        entries[index] = { path: path ?? entries[index].path, state }
      },
      go, back: () => go(-1), forward: () => go(1),
    },
  })
  vi.stubGlobal("self", window)
  vi.stubGlobal("scrollTo", vi.fn())
  vi.stubGlobal("localStorage", storage)
  return {
    paths: () => entries.map(({ path }) => path),
    current: () => entries[index].path,
    // The page is gone afterwards; React does not unmount anything that could still write.
    closePage: () => {
      for (const listener of [...(listeners.get("pagehide") ?? [])]) listener()
      const stored = [...items]
      render(null)
      fire("disconnect")
      items.clear()
      for (const [key, value] of stored) items.set(key, value)
    },
  }
}

const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 5) }) })

const mount = async () => {
  const rootRoute = createRootRoute({ component: Outlet })
  const layout = createRoute({
    getParentRoute: () => rootRoute, path: "manager/quizz", component: QuizLayout.options.component,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      layout.addChildren([
        createRoute({ getParentRoute: () => layout, path: "/" }),
        createRoute({ getParentRoute: () => layout, path: "$quizzId" }),
      ]),
      createRoute({ getParentRoute: () => rootRoute, path: "manager/config/$tab", component: () => <p>Quiz list</p> }),
      createRoute({ getParentRoute: () => rootRoute, path: "manager", component: () => <p>Login</p> }),
    ]),
    history: createBrowserHistory(),
    isServer: false,
  })
  render(<RouterProvider router={router} />)
  await settle()
  return router
}

const fillQuiz = () => act(() => {
  editor.setSubject("New quiz")
  editor.updateQuestion(0, choice("Which answer?"))
})

beforeEach(() => {
  setupDom()
  useManagerStore.setState({ username: "test", role: "admin", config: {} as ManagerConfig })
})
afterEach(cleanup)

it("loads the requested quiz after an unanswered config request", async () => {
  useManagerStore.setState({ config: null })
  installBrowser("/manager/quizz/quiz-1")
  await mount()

  expect(emitted(EVENTS.QUIZZ.GET)).toEqual([])
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(1)
  const firstAck = emitted(EVENTS.MANAGER.GET_CONFIG)[0]
  expect(firstAck).toBeTypeOf("function")
  act(() => firstAck(new Error("operation has timed out")))

  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(2)
  const secondAck = emitted(EVENTS.MANAGER.GET_CONFIG)[1]
  act(() => secondAck(null, true, "7"))
  fire(EVENTS.MANAGER.CONFIG, {})
  expect(emitted(EVENTS.QUIZZ.GET)).toEqual(["quiz-1"])
})

it("replaces the editor entry only after a blocked Back has returned to it", async () => {
  const browser = installBrowser("/manager/config/quiz", "/manager/quizz")
  await mount()
  fillQuiz()
  click(button("common:save"))
  expect(hasText("quizz:leave.title")).toBe(false)
  window.history.back()
  await settle()
  expect(browser.current()).toBe("/manager/config/quiz")
  expect(hasText("quizz:leave.title")).toBe(true)

  const [{ requestId }] = emitted(EVENTS.QUIZZ.SAVE)
  fire(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-1", updatedAt: "v1", requestId })
  await settle()
  await settle()
  expect(browser.current()).toBe("/manager/quizz/quiz-1")
  expect(browser.paths()).toEqual(["/manager/config/quiz", "/manager/quizz/quiz-1"])
  expect(editor.quizzId).toBe("quiz-1")
})

it("keeps the list entry when the session ends during a blocked Back", async () => {
  const browser = installBrowser("/manager/config/quiz", "/manager/quizz")
  await mount()
  fillQuiz()
  click(button("common:save"))
  window.history.back()
  await settle()

  const [{ requestId }] = emitted(EVENTS.QUIZZ.SAVE)
  fire(EVENTS.MANAGER.UNAUTHORIZED, { requestId })
  await settle()
  await settle()
  expect(browser.paths()).toEqual(["/manager/config/quiz", "/manager/quizz", "/manager"])
  expect(browser.current()).toBe("/manager")
})

it("opens the generated quiz as an editable draft with existing and missing answers", async () => {
  installBrowser("/manager/config/ai")
  const router = await mount()
  const aiQuizDraftKey = stageGeneratedQuizDraft({
    subject: "Generated quiz",
    questions: [choice("Needs an answer", undefined, { type: "choice", solutions: [] }), choice("Already marked")],
  })
  await act(async () => router.navigate({ to: "/manager/quizz", state: { aiQuizDraftKey } }))
  expect(editor.quizzId).toBeNull()
  expect(editor.subject).toBe("Generated quiz")
  expect(editor.currentQuestion).toMatchObject({ question: "Needs an answer", solutions: [] })
  expect(editor.questions[1]).toMatchObject({ question: "Already marked", solutions: [0] })
  expect(emitted(EVENTS.QUIZZ.SAVE)).toEqual([])
  act(() => editor.updateQuestion(0, { solutions: [1] }))
  click(button("common:save"))
  expect(emitted(EVENTS.QUIZZ.SAVE)).toHaveLength(1)
})

it("opens the local draft of a deleted quiz as a new quiz", async () => {
  const browser = installBrowser("/manager/config/quiz", "/manager/quizz/gone")
  localStorage.setItem(JSON.stringify(["razzoozle:editor-draft", "test", "quiz", "gone"]), JSON.stringify({
    subject: "Rescued", themeId: "", questions: [choice("Which answer?")], savedAt: 1, updatedAt: "v1",
  }))
  await mount()
  expect(hasText("quizz:editor.openDraftAsNew")).toBe(false)
  fire(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
  click(button("quizz:editor.openDraftAsNew"))
  expect(editor.quizzId).toBeNull()
  expect(editor.subject).toBe("Rescued")
  expect(editor.questions).toHaveLength(1)
  await settle()
  expect(browser.current()).toBe("/manager/quizz")

  // The draft and its unconfirmed request survive a reload at the current URL.
  click(button("common:save"))
  browser.closePage()
  await mount()
  click(button("quizz:draft.restore"))
  expect(editor.subject).toBe("Rescued")
  expect(localStorage.length).toBe(1)
  click(button("common:save"))
  const [create, repeated] = emitted(EVENTS.QUIZZ.SAVE)
  expect(create).toMatchObject({ subject: "Rescued" })
  expect(repeated).toEqual(create)
  expect(emitted(EVENTS.QUIZZ.UPDATE)).toEqual([])
  fire(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "quiz-2", updatedAt: "n1", requestId: create.requestId })
  await settle()
  expect(browser.paths()).toEqual(["/manager/config/quiz", "/manager/quizz/quiz-2"])
  expect(localStorage.length).toBe(0)
})

it("shows only the way back for a missing quiz without a draft", async () => {
  installBrowser("/manager/quizz/gone")
  await mount()
  fire(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
  expect(hasText("common:back")).toBe(true)
  expect(hasText("quizz:editor.openDraftAsNew")).toBe(false)
})

it("login_returns_to_the_quiz: forwards the open quiz id when the session expires", async () => {
  installBrowser("/manager/quizz/quiz-1")
  const router = await mount()
  fire(EVENTS.MANAGER.UNAUTHORIZED)
  await settle()
  expect(router.state.location.pathname).toBe("/manager")
  expect(router.state.location.search).toEqual({ redirect: "/manager/quizz/quiz-1" })
})
