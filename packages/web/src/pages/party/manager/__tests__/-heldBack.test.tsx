// Browser Back on a running game, against the real router and its browser
// history: the host's answer must leave address bar, page and history in step.
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  button, cleanup, click, emit, emitted, fire, hasText, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { Route as HostRoute } from "@razzoozle/web/pages/party/manager/$gameId"
import { validateConsoleSearch } from "@razzoozle/web/pages/manager/-configSearch"
import { Route as AppRoot } from "@razzoozle/web/pages/__root"
import {
  createBrowserHistory, createRootRoute, createRoute, createRouter, RouterProvider,
  type AnyRoute,
} from "@tanstack/react-router"
import { act, cloneElement, type ReactElement, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => ({
  ...(await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
  SocketProvider: ({ children }: { children: ReactNode }) => children,
  useClockSync: vi.fn(),
}))
vi.mock("react-i18next", async (original) => ({
  ...(await original<object>()),
  ...(await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
}))
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }))
vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ children, toolbarAction }: { children?: ReactNode; toolbarAction?: ReactNode }) => (
    <>{toolbarAction}{children}</>
  ),
}))
vi.mock("@razzoozle/web/features/game/components/display/ExperienceDisplay", () => ({
  ExperienceDisplay: () => null,
}))
vi.mock("@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning",
  () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/utils/presenterStates", async (original) => ({
  ...(await original<object>()),
  GAME_STATE_COMPONENTS_MANAGER: {
    SHOW_ROOM: () => null,
    SHOW_PREPARED: () => null,
    SHOW_LEADERBOARD: () => null,
    PAUSED: () => null,
    FINISHED: () => null,
    SELECT_ANSWER: () => null,
    SHOW_RESPONSES: () => null,
  },
}))
vi.mock("@radix-ui/react-alert-dialog", () => {
  type Props = { children?: ReactNode; open: boolean; onOpenChange: (open: boolean) => void }
  const Pass = ({ children }: { children?: ReactNode }) => children
  let close = () => {}
  const Action = ({ children, disabled, onClick }: {
    children: ReactElement<{ disabled?: boolean; onClick: () => void }>
    disabled?: boolean
    onClick?: () => void
  }) => cloneElement(children, {
    disabled,
    onClick: () => { onClick?.(); close() },
  })

  return {
    Root: ({ children, open, onOpenChange }: Props) => {
      close = () => onOpenChange(false)

      return open ? children : null
    },
    Portal: Pass, Overlay: () => null, Content: Pass, Title: Pass, Description: Pass,
    Cancel: Action, Action,
  }
})

const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 10) }) })
const acknowledge = (event: string, answer: boolean | string | null, error: Error | null = null) =>
  act(async () => {
    const call = emit.mock.calls.find(([name]) => name === event)
    expect(call, event).toBeDefined()
    call?.[2](error, answer)
  })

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
      origin: "http://localhost", hash: "",
      get pathname() { return new URL(entries[index].href, this.origin).pathname },
      get search() { return new URL(entries[index].href, this.origin).search },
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
  Object.assign(document, { documentElement: Object.assign(document.createElement("html"), { dataset: {} }) })
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }))
  pages = installBrowserHistory()
  vi.stubGlobal("self", window)
  vi.stubGlobal("scrollTo", vi.fn())
  useManagerStore.getState().setGameId("game-a")
  useManagerStore.getState().setExperienceTransition(null)
  useManagerStore.getState().setStatus(STATUS.SHOW_ROOM, { text: "x", inviteCode: "123456" })

  const rootRoute = createRootRoute({ component: AppRoot.options.component })
  const page = (to: string) =>
    createRoute({ getParentRoute: () => rootRoute, path: to, component: () => null })
  // As the generated route tree wires the file route.
  const host = (HostRoute as unknown as { update: (options: object) => AnyRoute }).update({
    id: "/party/manager/$gameId", path: "/party/manager/$gameId", getParentRoute: () => rootRoute,
  })
  const consoleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "manager/config/$tab",
    validateSearch: validateConsoleSearch,
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([page("start"), page("manager/config"), consoleRoute, host]),
    history: createBrowserHistory({ window }),
    isServer: false,
  })
  path = () => router.state.location.pathname
  render(<RouterProvider router={router} />)
  await settle()
  await act(async () => router.navigate({ to: "/party/manager/game-a" as string }))
  await settle()
})
afterEach(cleanup)

it("keeps the host on the lobby stage during an experience intro", () => {
  const html = document.documentElement
  fire(EVENTS.GAME.STATUS, { name: STATUS.SHOW_PREPARED, data: { totalAnswers: 0, questionNumber: 0 } })
  expect(html.getAttribute("data-scene")).toBe("question")

  fire(EVENTS.EXPERIENCE.TRANSITION, { mode: "pyramidClimb", phase: "intro" })
  expect(html.getAttribute("data-scene")).toBe("lobby")
  expect(html.getAttribute("data-surface")).toBe("stage")
})

it("goes to the console, not to the page before the game", async () => {
  const scene = () => [
    document.documentElement.getAttribute("data-scene"),
    document.documentElement.getAttribute("data-surface"),
  ]
  expect(scene()).toEqual(["lobby", "stage"])
  fire(EVENTS.GAME.STATUS, { name: STATUS.SHOW_LEADERBOARD, data: { oldLeaderboard: [], leaderboard: [] } })
  expect(scene()).toEqual(["ranking", "stage"])
  fire(EVENTS.GAME.STATUS, { name: STATUS.PAUSED, data: {} })
  expect(scene()).toEqual(["lobby", "stage"])

  await back()
  click(button("manager:after.keepRunning"))
  await settle()

  expect(emitted(EVENTS.MANAGER.LEAVE)).toEqual([{ detachGameId: "game-a" }])
  expect(path()).toBe("/party/manager/game-a")
  await acknowledge(EVENTS.MANAGER.LEAVE, true)
  await settle()
  expect(path()).toBe("/manager/config")
  expect(scene()).toEqual(["work", "console"])
  expect(pages()).toEqual(["/start", "/party/manager/game-a", "[/manager/config]"])
  expect(emitted(EVENTS.MANAGER.END_GAME)).toEqual([])

  // The next Back is not swallowed.
  await back()
  expect(path()).toBe("/party/manager/game-a")
})

it.each([
  [STATUS.SHOW_RESPONSES, "result-a"],
  [STATUS.SELECT_ANSWER, null],
] as const)("ends from %s and asks for the saved result only after confirmation", async (status, resultId) => {
  fire(EVENTS.GAME.STATUS, { name: status, data: {} })
  await back()
  expect(hasText("manager:after.exitTitle")).toBe(true)
  expect(hasText("manager:after.exitText")).toBe(true)
  click(button("manager:after.exit"))
  await settle()
  expect(emitted(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: "game-a" }])
  expect(emitted(EVENTS.MANAGER.GET_RESULT_ID)).toEqual([])
  expect(pages()).toEqual(["/start", "[/party/manager/game-a]"])

  fire(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-a")
  expect(path()).toBe("/party/manager/game-a")
  await acknowledge(EVENTS.MANAGER.END_GAME, true)
  expect(emitted(EVENTS.MANAGER.GET_RESULT_ID)).toEqual([{ gameId: "game-a" }])
  expect(path()).toBe("/party/manager/game-a")
  if (resultId) await back()
  await acknowledge(EVENTS.MANAGER.GET_RESULT_ID, resultId)
  await settle()
  expect(pages()).toEqual([
    "/start", "/party/manager/game-a", `[/manager/config/play?ended=${resultId ?? ""}]`,
  ])
})

it.each(["before replay", "while ending"] as const)(
  "replays once after a double click and Browser Back %s",
  async (when) => {
    fire(EVENTS.GAME.STATUS, { name: STATUS.FINISHED, data: { quizId: "quiz-a" } })
    if (when === "before replay") {
      await back()
      click(button("common:cancel"))
    }
    const replay = button("manager:after.again")
    click(replay)
    click(replay)
    await settle()
    if (when === "while ending") await back()
    expect(emitted(EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: "game-a" }])
    expect(path()).toBe("/party/manager/game-a")

    fire(EVENTS.GAME.RESET, "errors:game.managerDisconnected", "game-a")
    expect(path()).toBe("/party/manager/game-a")
    await acknowledge(EVENTS.MANAGER.END_GAME, true)
    await settle()
    expect(pages()).toEqual(["/start", "/party/manager/game-a", "[/manager/config/play?again=quiz-a]"])
    expect(emitted(EVENTS.MANAGER.END_GAME)).toHaveLength(1)
  },
)
