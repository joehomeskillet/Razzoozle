// Browser Back on a running game, against the real router and its browser
// history: the host's answer must leave address bar, page and history in step.
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  button, cleanup, click, emit, emitted, fire, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { Route as HostRoute } from "@razzoozle/web/pages/party/manager/$gameId"
import {
  createBrowserHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider,
  type AnyRoute,
} from "@tanstack/react-router"
import { act, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => ({
  ...(await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
  useClockSync: vi.fn(),
}))
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }))
vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ children }: { children?: ReactNode }) => children,
}))
vi.mock("@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning",
  () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/utils/presenterStates", async (original) => ({
  ...(await original<object>()),
  GAME_STATE_COMPONENTS_MANAGER: { SHOW_ROOM: () => null },
}))
vi.mock("@radix-ui/react-alert-dialog", () => {
  type Props = { children?: ReactNode; open: boolean; onOpenChange: (open: boolean) => void }
  const Pass = ({ children }: { children?: ReactNode }) => children
  let close = () => {}

  return {
    Root: ({ children, open, onOpenChange }: Props) => {
      close = () => onOpenChange(false)

      return open ? children : null
    },
    Portal: Pass, Overlay: () => null, Content: Pass, Title: Pass, Description: Pass, Cancel: Pass,
    // Like Radix, the action also closes the dialog.
    Action: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
      <button onClick={() => { onClick(); close() }}>{children}</button>
    ),
  }
})

const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 10) }) })
const confirm = (event: string) =>
  act(async () => emit.mock.calls.find(([name]) => name === event)?.[2](null, true))

/** A session history that, as in browsers, moves later and then reports it. */
const installBrowserHistory = () => {
  const entries: { href: string; state: unknown }[] = [{ href: "/start", state: null }]
  const listeners = new Map<string, Set<() => void>>()
  let index = 0
  const go = (steps: number) => {
    setTimeout(() => {
      if (!entries[index + steps]) return
      index += steps
      for (const listener of [...(listeners.get("popstate") ?? [])]) listener()
    }, 0)
  }
  Object.assign(window, {
    location: {
      origin: "http://localhost", search: "", hash: "",
      get pathname() { return entries[index]?.href },
    },
    history: {
      get state() { return entries[index]?.state },
      get length() { return entries.length },
      pushState: (state: unknown, _title: string, href: string) => {
        entries.splice(index + 1, Infinity, { href, state })
        index += 1
      },
      replaceState: (state: unknown, _title: string, href?: string) => {
        entries[index] = { href: href ?? entries[index]?.href ?? "", state }
      },
      go,
      back: () => go(-1),
    },
    addEventListener: (type: string, listener: () => void, options?: { once?: boolean }) => {
      const set = listeners.get(type) ?? new Set()
      const call = options?.once ? () => { set.delete(call); listener() } : listener
      listeners.set(type, set.add(call))
    },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener)
    },
  })

  return () => entries.map((entry, at) => (at === index ? `[${entry.href}]` : entry.href))
}

let pages: () => string[]
let path: () => string

const back = async () => {
  window.history.back()
  await settle()
}

beforeEach(async () => {
  setupDom()
  pages = installBrowserHistory()
  vi.stubGlobal("self", window)
  vi.stubGlobal("scrollTo", vi.fn())
  useManagerStore.getState().setGameId("game-a")
  useManagerStore.getState().setStatus(STATUS.SHOW_ROOM, { text: "x", inviteCode: "123456" })

  const rootRoute = createRootRoute({ component: Outlet })
  const page = (to: string) =>
    createRoute({ getParentRoute: () => rootRoute, path: to, component: () => null })
  // As the generated route tree wires the file route.
  const host = (HostRoute as unknown as { update: (options: object) => AnyRoute }).update({
    id: "/party/manager/$gameId", path: "/party/manager/$gameId", getParentRoute: () => rootRoute,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([page("start"), page("manager/config"), host]),
    history: createBrowserHistory({ window }),
    isServer: false,
  })
  path = () => router.state.location.pathname
  render(<RouterProvider router={router} />)
  await settle()
  await act(async () => router.navigate({ to: "/party/manager/game-a" as string }))
  await settle()
  await back()
  expect(button("manager:exit.keepRunning")).toBeDefined()
})
afterEach(cleanup)

it("goes to the console, not to the page before the game", async () => {
  click(button("manager:exit.keepRunning"))
  await settle()

  expect(emitted(EVENTS.MANAGER.LEAVE)).toEqual([{ detachGameId: "game-a" }])
  expect(path()).toBe("/party/manager/game-a")
  await confirm(EVENTS.MANAGER.LEAVE)
  await settle()
  expect(path()).toBe("/manager/config")
  expect(pages()).toEqual(["/start", "/party/manager/game-a", "[/manager/config]"])
  expect(emitted(EVENTS.MANAGER.END_GAME)).toEqual([])

  // The next Back is not swallowed.
  await back()
  expect(path()).toBe("/party/manager/game-a")
})

it("stays in the game until the server has ended it, then goes to the console", async () => {
  click(button("manager:exit.confirm"))
  await settle()
  expect(emitted(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: "game-a" }])
  expect(path()).toBe("/party/manager/game-a")
  expect(pages()).toEqual(["/start", "[/party/manager/game-a]"])

  fire(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-a")
  expect(path()).toBe("/party/manager/game-a")
  await confirm(EVENTS.MANAGER.END_GAME)
  await settle()
  expect(path()).toBe("/manager/config")
  expect(pages()).toEqual(["/start", "/party/manager/game-a", "[/manager/config]"])
})
