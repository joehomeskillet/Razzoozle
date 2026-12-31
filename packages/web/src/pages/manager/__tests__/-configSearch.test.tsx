import { EVENTS } from "@razzoozle/common/constants"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  cleanup, emitted, fire, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { Route as LoginRoute } from "@razzoozle/web/pages/(auth)/manager/index"
import { Route as ConfigTabRoute } from "@razzoozle/web/pages/manager/config.$tab"
import { Route as ConfigRoute } from "@razzoozle/web/pages/manager/config"
import {
  createMemoryHistory, createRootRoute, createRoute, createRouter, defaultParseSearch,
  Outlet, RouterProvider, type AnyRoute,
} from "@tanstack/react-router"
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("@razzoozle/web/features/manager/components/configurations", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/ManagerPassword", () => ({ default: () => null }))

const config = { quizz: [], results: [], submissions: [], klassenEnabled: false }
const open = async (path: string) => {
  const root = createRootRoute({ component: Outlet })
  const wire = (route: unknown, path: string, parent: AnyRoute) =>
    (route as { update: (options: object) => AnyRoute })
      .update({ id: path, path, getParentRoute: () => parent })
  const layout = wire(ConfigRoute, "/manager/config", root)
  const router = createRouter({
    routeTree: root.addChildren([
      wire(LoginRoute, "/manager/", root),
      layout.addChildren([wire(ConfigTabRoute, "$tab", layout)]),
      createRoute({ getParentRoute: () => root, path: "party/manager/$gameId" }),
      createRoute({ getParentRoute: () => root, path: "manager/quizz/$quizzId" }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
    isServer: false,
  })
  await act(async () => {
    await router.load()
    render(<RouterProvider router={router} />)
  })
  return router
}

const fireAndNavigate = async (router: Awaited<ReturnType<typeof open>>, to: string, event: string, ...args: unknown[]) => {
  await act(async () => {
    fire(event, ...args)
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(to))
  })
}

beforeEach(() => {
  setupDom()
  vi.stubGlobal("self", window)
  vi.stubGlobal("scrollTo", vi.fn())
  useManagerStore.setState({ token: "old-token", role: "user", config, gameId: null, status: null })
})
afterEach(cleanup)

it.each(["user", "admin"] as const)("checks aliases, direct links and Back as %s", async (role) => {
  useManagerStore.setState({ role })
  const router = await open("/manager/config/quizz?again=q-1&ended=&result=r-1")
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/manager/config/play"))
  expect(router.state.location.search).toEqual({ ended: "", result: "r-1" })
  await act(async () => { await router.navigate({ to: "/manager/config/$tab", params: { tab: "quiz" }, search: { again: "q-1" } }) })
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/manager/config/play"))
  expect(router.state.location.search.again).toBeUndefined()
  await act(async () => { await router.navigate({ to: "/manager/config/$tab", params: { tab: "running" } }) })
  const destination = role === "admin" ? "running" : "play"
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/manager/config/${destination}`))
  await act(async () => { await router.navigate({ to: "/manager/config/$tab", params: { tab: "results" } }) })
  await act(async () => { router.history.back() })
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/manager/config/${destination}`))
  expect(emitted(EVENTS.GAME.CREATE)).toHaveLength(0)
})

it('?again=x&foo=1 wird zu { again: "x" }', () => {
  const validate = ConfigTabRoute.options.validateSearch
  if (typeof validate !== "function") throw new Error("Missing route search validator")
  expect(validate(defaultParseSearch("?again=x&foo=1"))).toStrictEqual({ again: "x" })
  expect(validate(defaultParseSearch("?result={}&person=[]&ended=true&view=blatt"))).toStrictEqual({})
})

it("preserves finite numeric IDs from raw links as text", () => {
  const validate = ConfigTabRoute.options.validateSearch
  if (typeof validate !== "function") throw new Error("Missing route search validator")
  expect(validate(defaultParseSearch("?again=2&ended=3&result=4&person=5&view=personen")))
    .toStrictEqual({ again: "2", ended: "3", result: "4", person: "5", view: "personen" })
  expect(validate({ again: Infinity, ended: -Infinity, result: NaN, person: 0 }))
    .toStrictEqual({ person: "0" })
})

it.each(["fehlende Anmeldung", "abgelaufene Anmeldung"])("Rücksprung mit erlaubten Suchwerten nach Login (%s)", async (reason) => {
  if (reason === "fehlende Anmeldung") useManagerStore.setState({ token: null })
  const path = "/manager/config/results?result=r-1&person=p%2B1&view=personen&ended=g-1&again=q-1&foo=1"
  const router = await open(path)
  if (reason === "abgelaufene Anmeldung") {
    await fireAndNavigate(router, "/manager", EVENTS.MANAGER.UNAUTHORIZED)
  }
  expect(router.state.location.pathname).toBe("/manager")
  expect(router.state.location.search.redirect).toBe(path)

  act(() => { useManagerStore.setState({ token: "new-token" }) })
  await fireAndNavigate(router, "/manager/config/results", EVENTS.MANAGER.CONFIG, config)
  expect(router.state.location.search).toEqual({ result: "r-1", person: "p+1", view: "personen", ended: "g-1" })
  expect(emitted(EVENTS.GAME.CREATE)).toHaveLength(0)
})

it("öffnet den Standardreiter mit den erlaubten Suchwerten", async () => {
  useManagerStore.setState({ token: null })
  const router = await open("/manager/config?ended=g-1&again=q-1")
  expect(router.state.location.search.redirect).toBe("/manager/config?ended=g-1&again=q-1")

  act(() => { useManagerStore.setState({ token: "new-token" }) })
  await fireAndNavigate(router, "/manager/config/play", EVENTS.MANAGER.CONFIG, config)
  expect(router.state.location.search).toEqual({ ended: "g-1" })
})

it("öffnet den Standardreiter bei einem fehlerhaft kodierten Ziel", async () => {
  const router = await open("/manager?redirect=%2Fmanager%2Fconfig%2F%25ZZ")
  await fireAndNavigate(router, "/manager/config/play", EVENTS.MANAGER.CONFIG, config)
})

it("login_returns_to_the_quiz", async () => {
  const router = await open("/manager?redirect=%2Fmanager%2Fquizz%2Fquiz-1")
  await fireAndNavigate(router, "/manager/quizz/quiz-1", EVENTS.MANAGER.CONFIG, config)
})

it.each([
  "//example.org",
  "/manager/quizz/../x",
  "/manager/quizz/%2e%2e%2fx",
  "/manager/quizz/",
])("unsicheres redirect %s führt zur Übersicht", async (unsafe) => {
  const router = await open(`/manager?redirect=${encodeURIComponent(unsafe)}`)
  await fireAndNavigate(router, "/manager/config/play", EVENTS.MANAGER.CONFIG, config)
})
