import FirstLoad from "@razzoozle/web/components/FirstLoad"
import { cleanup, hasText, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import {
  createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider,
} from "@tanstack/react-router"
import { act, useEffect } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)

beforeEach(() => {
  setupDom()
  vi.stubGlobal("self", window)
  vi.stubGlobal("scrollTo", vi.fn())
})
afterEach(cleanup)

const pass = (ms: number) => act(async () => { await new Promise((resolve) => { setTimeout(resolve, ms) }) })

it("shows a loader while the first route waits, but keeps the page on a later navigation", async () => {
  let open!: () => void
  const connected = vi.fn()
  const disconnected = vi.fn()
  const Root = () => {
    useEffect(() => {
      connected()
      return disconnected
    }, [])
    return <Outlet />
  }
  const root = createRootRoute({
    beforeLoad: () => new Promise<void>((resolve) => { open = resolve }),
    component: Root,
  })
  const page = (path: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => <p>{`page ${path}`}</p> })
  const router = createRouter({
    routeTree: root.addChildren([page("/first"), page("/second")]),
    history: createMemoryHistory({ initialEntries: ["/first"] }),
    InnerWrap: FirstLoad,
    isServer: false,
  })

  render(<RouterProvider router={router} />)
  await pass(100)
  expect(hasText("common:loading")).toBe(false)
  await pass(600)
  expect(hasText("common:loading")).toBe(true)
  open()
  await pass(50)
  expect(hasText("common:loading")).toBe(false)
  expect(hasText("page /first")).toBe(true)

  act(() => { router.history.push("/second") })
  // Longer than the router waits before it would show a pending view.
  await pass(1_300)
  expect(hasText("common:loading")).toBe(false)
  expect(hasText("page /first")).toBe(true)
  open()
  await pass(50)
  expect(hasText("page /second")).toBe(true)
  expect(connected).toHaveBeenCalledTimes(1)
  expect(disconnected).not.toHaveBeenCalled()
})
