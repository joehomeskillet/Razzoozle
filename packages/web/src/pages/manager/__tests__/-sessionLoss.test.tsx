// Losing the session: the login says why it is there and leads back to the page
// that was open. Real routes, login form and class tab; the socket is a fake.
import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { CompactIconBarProps } from "@razzoozle/web/components/ui/ActionFooter.compact.types"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import ConfigKlassen from "@razzoozle/web/features/manager/components/configurations/klassen/ConfigKlassen"
import {
  button, cleanup, click, emit, emitted, find, findAll, fire, hasText, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { Route as LoginRoute } from "@razzoozle/web/pages/(auth)/manager/index"
import { Route as ConfigRoute } from "@razzoozle/web/pages/manager/config"
import {
  createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider,
  type AnyRoute,
} from "@tanstack/react-router"
import { act, type ReactElement, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
}))
vi.mock("@razzoozle/web/components/ui/ActionFooter.compact", () => ({
  ActionFooterCompact: ({ actions }: CompactIconBarProps) => actions.map((action) => (
    <button key={action.key} onClick={action.onClick}>{action.label}</button>
  )),
}))

const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 5) }) })

const openRouter = async (path: string, tabComponent: () => ReactElement | null = ConfigKlassen) => {
  const rootRoute = createRootRoute({ component: Outlet })
  // As the generated route tree wires the file routes.
  const wire = (route: unknown, id: string, parent: AnyRoute) =>
    (route as { update: (options: object) => AnyRoute })
      .update({ id, path: id, getParentRoute: () => parent })
  const config = wire(ConfigRoute, "/manager/config", rootRoute)
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      wire(LoginRoute, "/manager/", rootRoute),
      config.addChildren([
        createRoute({ getParentRoute: () => config, path: "$tab", component: tabComponent }),
      ]),
      createRoute({ getParentRoute: () => rootRoute, path: "party/manager/$gameId" }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
    isServer: false,
  })
  render(<RouterProvider router={router} />)
  await settle()
  return router
}

const open = async (path: string) => {
  const router = await openRouter(path)
  return () => router.state.location.pathname
}

const input = (id: string) => find((props) => props.id === id)
const classNameInput = () =>
  findAll((props) => props.placeholder === "manager:classes.classNamePlaceholder")[0]
const type = (props: ReturnType<typeof find>, value: string) =>
  perform(() => props.onChange({ target: { value } }))

const submitForm = () =>
  perform(() => find((props) => !!props.onSubmit).onSubmit({ preventDefault: () => {} }))

let accountId: string

const signIn = async (username: string, id = "7") => {
  accountId = id
  vi.stubGlobal("fetch", async () => ({
    ok: true, json: async () => ({ token: "new-token", role: "user", username }),
  }))
  type(input("manager-username"), username)
  type(input("manager-password"), "secret")
  await act(async () => find((props) => !!props.onSubmit).onSubmit({ preventDefault: () => {} }))
  fire(EVENTS.MANAGER.CONFIG, {})
  await settle()
}

beforeEach(() => {
  setupDom()
  accountId = "7"
  emit.mockImplementation((event, ack) => {
    if (accountId && event === EVENTS.MANAGER.GET_CONFIG && typeof ack === "function") {
      ack(true, accountId)
    }
  })
  const items = new Map<string, string>()
  Object.assign(window, {
    sessionStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => { items.set(key, value) },
      removeItem: (key: string) => { items.delete(key) },
    },
    location: { origin: "http://localhost", pathname: "/", search: "", hash: "" },
  })
  vi.stubGlobal("self", window)
  vi.stubGlobal("scrollTo", vi.fn())
  useManagerStore.setState({
    token: "old-token", username: "anna", role: "user", config: {} as ManagerConfig,
  })
})
afterEach(cleanup)

it("loads the console after an unanswered config request", async () => {
  vi.stubGlobal("__APP_VERSION__", "test")
  useManagerStore.setState({ config: null })
  emit.mockImplementation(() => {})
  const config = {} as ManagerConfig
  const path = await open("/manager/config/classes")

  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(1)
  expect(hasText("manager:classes.create")).toBe(false)
  const timeOut = emitted(EVENTS.MANAGER.GET_CONFIG)[0]
  expect(timeOut).toBeTypeOf("function")
  perform(() => timeOut(new Error("operation has timed out")))
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(2)
  const acknowledge = emitted(EVENTS.MANAGER.GET_CONFIG)[1]
  perform(() => acknowledge(null, true, "7"))
  fire(EVENTS.MANAGER.CONFIG, config)

  expect(useManagerStore.getState().config).toBe(config)
  expect(hasText("manager:classes.create")).toBe(true)
  expect(path()).toBe("/manager/config/classes")
})

it("explains the lost session and returns to the running game after the login", async () => {
  const path = await open("/manager?redirect=/party/manager/game-a")
  expect(hasText("manager:auth.signedOut")).toBe(false)
  fire(EVENTS.MANAGER.UNAUTHORIZED, [])
  expect(find((props) => props.role === "alert").children).toBe("manager:auth.signedOut")

  await signIn("anna")
  expect(path()).toBe("/party/manager/game-a")
})

it("greets a visitor who was never signed in without that explanation", async () => {
  useManagerStore.setState({ token: null, username: null, role: null })
  await open("/manager")
  fire(EVENTS.MANAGER.UNAUTHORIZED, [])
  expect(hasText("manager:auth.signedOut")).toBe(false)
  expect(hasText("common:entry.teachers")).toBe(true)
})

const loseSessionWhileCreating = async (name: string) => {
  const path = await open("/manager/config/classes")
  click(button("manager:classes.create"))
  type(classNameInput(), name)
  submitForm()
  expect(emitted(EVENTS.CLASS.CREATE)).toEqual([{ name }])
  // Every request that was open is refused, not only the new class.
  fire(EVENTS.MANAGER.UNAUTHORIZED, [])
  fire(EVENTS.MANAGER.UNAUTHORIZED, [])
  await settle()
  expect(path()).toBe("/manager")
  return path
}

it("brings the class name back after the login", async () => {
  const path = await loseSessionWhileCreating("7b")
  await signIn("anna")
  expect(path()).toBe("/manager/config/classes")
  expect(classNameInput()?.value).toBe("7b")
})

it("keeps the class name for its account when another one signs in first", async () => {
  await loseSessionWhileCreating("7b")
  await signIn("berta", "8")
  expect(classNameInput()).toBeUndefined()

  fire(EVENTS.MANAGER.UNAUTHORIZED, [])
  await settle()
  await signIn("anna")
  expect(classNameInput()?.value).toBe("7b")
})

it("hides a draft when a deleted username belongs to a new account", async () => {
  await loseSessionWhileCreating("7b")
  await signIn("anna", "42")
  expect(classNameInput()).toBeUndefined()
})

it("does not restore a draft before the server confirms the account", async () => {
  await loseSessionWhileCreating("7b")
  await signIn("anna", "")
  expect(classNameInput()).toBeUndefined()
  const confirmAccount = emitted(EVENTS.MANAGER.GET_CONFIG).at(-1)
  perform(() => confirmAccount(true, "7"))
  expect(classNameInput()?.value).toBe("7b")
})

/** Reloading the page mounts everything anew; the tab keeps its storage. */
const reload = async () => {
  render(null)
  await open("/manager/config/classes")
}

it("keeps the restored class name over a reload until the class exists", async () => {
  await loseSessionWhileCreating("7b")
  await signIn("anna")
  await reload()
  expect(classNameInput()?.value).toBe("7b")

  type(classNameInput(), "7c")
  submitForm()
  await reload()
  expect(classNameInput()?.value).toBe("7c")
  fire(EVENTS.CLASS.CREATE_SUCCESS, { id: 1, name: "7c" })
  await reload()
  expect(classNameInput()).toBeUndefined()
})

it("forgets the restored class name when the host cancels", async () => {
  await loseSessionWhileCreating("7b")
  await signIn("anna")
  click(button("common:cancel"))
  await reload()
  expect(classNameInput()).toBeUndefined()
})

it("says why a login is refused while every session leads a game", async () => {
  useManagerStore.setState({ token: null, username: null, role: null })
  const path = await open("/manager")
  vi.stubGlobal("fetch", async () => ({ ok: false, status: 409 }))
  type(input("manager-username"), "anna")
  type(input("manager-password"), "secret")
  await act(async () => find((props) => !!props.onSubmit).onSubmit({ preventDefault: () => {} }))

  expect(find((props) => props.id === "manager-login-error").role).toBe("alert")
  expect(hasText("manager:auth.sessionsFull")).toBe(true)
  expect(useManagerStore.getState().token).toBeNull()
  expect(path()).toBe("/manager")
})

it("forgets the class name once the class exists", async () => {
  const path = await open("/manager/config/classes")
  click(button("manager:classes.create"))
  type(classNameInput(), "7b")
  submitForm()
  fire(EVENTS.CLASS.CREATE_SUCCESS, { id: 1, name: "7b" })
  fire(EVENTS.MANAGER.UNAUTHORIZED, [])
  await settle()
  await signIn("anna")
  expect(path()).toBe("/manager/config/classes")
  expect(classNameInput()).toBeUndefined()
})

it("requests fresh config once when switching to play, quiz, or results without clearing the list", async () => {
  vi.stubGlobal("__APP_VERSION__", "test")
  const initialConfig: ManagerConfig = {
    quizz: [{ id: "q1", subject: "Geo", questionCount: 1 }],
    results: [],
    submissions: [],
  }
  useManagerStore.setState({ config: initialConfig })
  const router = await openRouter("/manager/config/classes", () => null)

  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(0)

  await act(async () => router.navigate({ to: "/manager/config/$tab", params: { tab: "results" } }))
  await settle()
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(1)
  expect(useManagerStore.getState().config).toBe(initialConfig)

  const updated: ManagerConfig = {
    ...initialConfig,
    quizz: [{ id: "q1", subject: "Geo", questionCount: 2 }],
    results: [{ id: "r1", subject: "Geo", date: "2026-12-24T11:00:00Z", playerCount: 1 }],
  }
  fire(EVENTS.MANAGER.CONFIG, updated)
  await settle()
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(1)
  expect(useManagerStore.getState().config).toEqual(updated)

  await act(async () => router.navigate({ to: "/manager/config/$tab", params: { tab: "play" } }))
  await settle()
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(2)

  await act(async () => router.navigate({ to: "/manager/config/$tab", params: { tab: "quiz" } }))
  await settle()
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(2)

  await act(async () => router.navigate({ to: "/manager/config/$tab", params: { tab: "classes" } }))
  await settle()
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(2)

  await act(async () => router.navigate({ to: "/manager/config/$tab", params: { tab: "play" } }))
  await settle()
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(3)
})

it("does not emit a duplicate config request on cold load of the play tab", async () => {
  vi.stubGlobal("__APP_VERSION__", "test")
  useManagerStore.setState({ config: null })
  emit.mockImplementation(() => {})
  const config: ManagerConfig = { quizz: [], results: [], submissions: [] }
  await openRouter("/manager/config/play", () => null)

  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(1)
  fire(EVENTS.MANAGER.CONFIG, config)
  await settle()
  expect(emitted(EVENTS.MANAGER.GET_CONFIG)).toHaveLength(1)
})
