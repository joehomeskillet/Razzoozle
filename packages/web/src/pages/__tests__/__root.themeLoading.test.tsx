// The landscape behind the pages, also while theme.json is on its way: real store, real
// fetchTheme, the real root route. Only the router, the socket and the browser globals are
// stand-ins.
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { EVENTS } from "@razzoozle/common/constants"
import {
  createDomDocument,
  type DomElement,
  flushAct,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useLandscapeFit, type LandscapeFit } from "@razzoozle/web/components/landscapeFit"
import { registerScene } from "@razzoozle/web/features/theme/apply"
import { useScene, type Scene, type Surface } from "@razzoozle/web/features/theme/scene"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act, type ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let pathname = "/"
let isConnected = true
/** What the page of the current path reports, like a real route. */
let view: { scene: Scene; surface: Surface; fit?: LandscapeFit } | undefined
const Page = ({ scene, surface, fit = "full" }: NonNullable<typeof view>) => {
  useScene(scene, surface)
  useLandscapeFit(fit)
  return null
}
const outlet = vi.fn(() => view ? <Page {...view} /> : null)
let pushTheme: (theme: Theme) => void = () => {}
let pairDisplay: (payload: { gameId: string }) => void
let gameReply: (_err: Error | null, theme?: Theme) => void
const emit = vi.fn((_event: string, _gameId: string, reply: typeof gameReply) => { gameReply = reply })
const socket = { timeout: () => ({ emit }) }
const soloTheme = vi.fn()
vi.mock("@razzoozle/web/lib/api", () => ({ fetchWithAuth: (...args: unknown[]) => soloTheme(...args) }))

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (opts: unknown) => opts,
  Outlet: outlet,
  useRouterState: ({ select }: { select: (state: unknown) => string }) =>
    select({ location: { pathname, search: {} } }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  SocketProvider: ({ children }: { children: unknown }) => children,
  useSocket: () => ({ socket, isConnected, connect: () => {} }),
  useEvent: (event: string, callback: typeof pushTheme & typeof pairDisplay) => {
    if (event === EVENTS.MANAGER.THEME) pushTheme = callback
    if (event === EVENTS.DISPLAY.PAIR_SUCCESS) pairDisplay = callback
  },
}))

// Let a render error fail the test instead of painting the error page.
vi.mock("@razzoozle/web/components/ErrorBoundary", () => ({
  default: ({ children }: { children: unknown }) => children,
}))

const { Route } = await import("../__root")
const App = (Route as unknown as { component: ComponentType }).component

const nodesIn = (node: DomElement): DomElement[] =>
  [node, ...(node.children ?? []).flatMap((child) => nodesIn(child as DomElement))]
const classesIn = (node: DomElement) => nodesIn(node).map((el) => el.getAttribute?.("class") ?? "")

describe("landscape behind the pages", () => {
  let container: DomElement
  let root: Root
  let answer: (response: object) => void

  const landscapes = () => classesIn(container).filter((name) => name.split(" ").includes("landscape")).length
  const drawings = () => nodesIn(container).map((el) => el.getAttribute?.("viewBox")).filter(Boolean)
  const styles = () => nodesIn(container).filter((el) => el.tagName === "STYLE")
    .map((el) => (el as unknown as { textContent: string }).textContent)
  let reserved: string | undefined
  const open = async (path: string, page?: typeof view) => {
    pathname = path
    view = page
    await flushAct(() => root.render(<App />))
  }
  const pushStored = (theme: Theme) => useThemeStore.getState().setTheme(theme)
  const setAnimated = (slot: "auth" | "managerGame" | "playerGame", type: "none" | "creamBackdrop") => {
    const { backgrounds } = DEFAULT_THEME
    act(() => pushStored({ ...DEFAULT_THEME, backgrounds: {
      ...backgrounds, animated: { ...backgrounds.animated, [slot]: { ...backgrounds.animated[slot], type } },
    } }))
  }

  beforeEach(() => {
    isConnected = true
    view = undefined
    reserved = undefined
    emit.mockClear()
    soloTheme.mockReset().mockResolvedValue({ ok: false })
    outlet.mockClear()
    useThemeStore.setState(useThemeStore.getInitialState(), true)
    const doc = createDomDocument()
    vi.stubGlobal("document", Object.assign(doc, {
      documentElement: Object.assign(doc.createElement("html"), {
        dataset: {},
        style: { setProperty: (name: string, value: string) => { if (name === "--landscape-h") reserved = value } },
      }),
      createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
      getElementById: () => null,
    }))
    vi.stubGlobal("window", Object.assign(doc.defaultView, { innerWidth: 390, innerHeight: 844 }))
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) =>
      new Promise((resolve, reject) => {
        answer = resolve
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")))
      })))
    container = doc.createElement("div")
    root = createRoot(container as unknown as HTMLElement)
  })

  afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each([
    ["/", "start", "phone"],
    ["/manager", "start", "phone"],
    ["/manager/", "start", "phone"],
    ["/manager/config", "work", "console"],
    ["/manager/quizz/new", "work", "console"],
    ["/display", "work", "stage"],
    ["/party/manager/game-a", "work", "stage"],
    ["/satellite/game-a", "work", "stage"],
    ["/party/game-a", "work", "phone"],
    ["/quizz/abc/solo", "work", "phone"],
    ["/quizz/abc/practice", "work", "phone"],
  ])("provides the root scene and surface for %s", async (path, scene, surface) => {
    await open(path)
    expect(document.documentElement.getAttribute("data-scene")).toBe(scene)
    expect(document.documentElement.getAttribute("data-surface")).toBe(surface)
  })

  /** The validator is loaded with the first design. */
  const reply = (to: typeof gameReply, theme: Partial<typeof DEFAULT_THEME>) => act(async () => {
    to(null, theme as typeof DEFAULT_THEME)
    await vi.dynamicImportSettled()
  })

  const lobby = { scene: "lobby", surface: "phone" } as const

  it.each([
    ["/", undefined],
    ["/party/game-a", lobby],
  ] as const)(
    "keeps the place free on %s while loading and draws the landscape after theme.json",
    async (path, page) => {
      await open(path, page)
      expect(landscapes()).toBe(1)
      expect(drawings()).toEqual([])
      expect(parseFloat(reserved!)).toBeCloseTo(214, 0)

      await act(async () => {
        answer({ ok: true, json: async () => ({ appTitle: "Schule" }) })
        await vi.waitFor(() => expect(useThemeStore.getState().loaded).toBe(true))
      })
      expect(useThemeStore.getState().theme.appTitle).toBe("Schule")
      expect(drawings()).toEqual(["0 0 390 214"])
      expect(parseFloat(reserved!)).toBeCloseTo(214, 0)
    },
  )

  const beamer = () => vi.stubGlobal("window", Object.assign(window, { innerWidth: 1366, innerHeight: 768 }))

  it.each(["/party/manager/game-a", "/display/play", "/satellite/game-a"])(
    "draws exactly one landscape in the waiting room on %s at once",
    async (path) => {
      beamer()
      await open(path, { scene: "lobby", surface: "stage" })
      expect(drawings()).toEqual(["0 0 1366 176"])
      expect(parseFloat(reserved!)).toBeCloseTo(123.3, 0)
    },
  )

  it.each(["/", "/manager"])("shows the picture of the waiting room on %s in a wide window", async (path) => {
    beamer()
    useThemeStore.getState().setTheme(DEFAULT_THEME)
    await open(path)
    expect(drawings()).toEqual(["0 0 1366 176"])
    expect(parseFloat(reserved!)).toBeCloseTo(123.3, 0)
  })

  it.each(["/manager/config", "/manager/config/media", "/manager/quizz/new", "/trophies", "/submit"])(
    "has no landscape on %s", async (path) => {
      beamer()
      useThemeStore.getState().setTheme(DEFAULT_THEME)
      await open(path)
      expect(landscapes()).toBe(0)
      expect(reserved).toBeUndefined()
    },
  )

  it.each(["/quizz/abc/solo", "/quizz/abc/practice"])(
    "draws the landscape on the name screen of %s", async (path) => {
      useThemeStore.getState().setTheme(DEFAULT_THEME)
      await open(path, { scene: "start", surface: "phone" })
      expect(landscapes()).toBe(1)
      expect(parseFloat(reserved!)).toBeCloseTo(214, 0)
    },
  )

  it("waits on the assignment until the page keeps the place free", async () => {
    useThemeStore.getState().setTheme(DEFAULT_THEME)
    await open("/quizz/abc/assignment/a1", { scene: "start", surface: "phone" })
    expect(landscapes()).toBe(0)
    expect(reserved).toBeUndefined()
  })

  it("follows the scene and gives its place back", async () => {
    beamer()
    const path = "/party/manager/game-a"
    await open(path, { scene: "lobby", surface: "stage" })
    expect(landscapes()).toBe(1)
    await open(path, { scene: "question", surface: "stage" })
    expect(landscapes()).toBe(0)
    expect(reserved).toBe("0px")
    await open(path, { scene: "ranking", surface: "stage" })
    expect(parseFloat(reserved!)).toBeCloseTo(95.1, 0)
    await open("/manager/config")
    expect(landscapes()).toBe(0)
    expect(reserved).toBe("0px")
  })

  it("a page without room reports it only while it is mounted", async () => {
    beamer()
    const path = "/party/manager/game-a"
    await open(path, { scene: "lobby", surface: "stage", fit: "side" })
    expect(parseFloat(reserved!)).toBeCloseTo(95.1, 0)
    await open(path, { scene: "lobby", surface: "stage", fit: "none" })
    expect(landscapes()).toBe(0)
    expect(reserved).toBe("0px")
    await open("/display/play")
    act(() => { registerScene(["lobby", "stage"]) })
    expect(parseFloat(reserved!)).toBeCloseTo(123.3, 0)
  })

  it.each([
    ["managerGame", "/party/manager/game-a", { scene: "lobby", surface: "stage" }],
    ["managerGame", "/display/play", { scene: "podium", surface: "stage" }],
    ["playerGame", "/", undefined],
    ["playerGame", "/party/game-a", lobby],
  ] as const)("the %s switch removes the landscape on %s, the others do not", async (slot, path, page) => {
    if (page?.surface === "stage") beamer()
    await open(path, page)
    for (const other of ["auth", "managerGame", "playerGame"] as const) {
      setAnimated(other, "none")
      expect([other, landscapes()]).toEqual([other, other === slot ? 0 : 1])
      expect(reserved === "0px").toBe(other === slot)
      setAnimated(other, "creamBackdrop")
    }
  })

  it.each([
    ["/party/game-a", true], ["/party/manager/game-a", true], ["/display/play", true], ["/quizz/abc/solo", true],
    ["/manager/config/dev", true], ["/", false], ["/manager", false], ["/manager/", false],
  ])("adds the CSS of the development tab on %s: %s, whatever the landscape switches say", async (path, added) => {
    const { animated } = DEFAULT_THEME.backgrounds
    const animatedCss = ".own { opacity: 0.5 }"
    const off = { managerGame: { ...animated.managerGame, type: "none" }, playerGame: { ...animated.playerGame, type: "none" } } as const
    for (const switches of [{}, off]) {
      act(() => pushStored({ ...DEFAULT_THEME, backgrounds: {
        ...DEFAULT_THEME.backgrounds, animatedCss, animated: { ...animated, ...switches },
      } }))
      await open(path)
      expect(styles()).toEqual(added ? [animatedCss] : [])
    }
  })

  it.each(["/party/a", "/party/manager/a", "/satellite/a", "/display/play"])(
    "scopes the selected design to %s and restores the newest global theme", async (path) => {
      await open(path)
      if (path === "/display/play") act(() => pairDisplay({ gameId: "a" }))
      expect(emit).toHaveBeenCalledWith("game:theme", "a", expect.any(Function))
      await reply(gameReply, { ...DEFAULT_THEME, appTitle: "Map" })
      act(() => pushTheme({ ...DEFAULT_THEME, appTitle: "Global" }))
      expect(document.title).toBe("Map")
      expect(useThemeStore.getState().theme.appTitle).toBe("Map")
      await open("/manager")
      expect(document.title).toBe("Global")
      expect(useThemeStore.getState().theme.appTitle).toBe("Global")
    },
  )

  it("uses the solo design while playing and returns to the global theme on exit", async () => {
    soloTheme.mockResolvedValue({ ok: true, json: async () => ({ ...DEFAULT_THEME, appTitle: "Map" }) })
    await open("/quizz/abc/solo")
    expect(soloTheme).toHaveBeenCalledWith("/api/quizz/abc/solo-theme", expect.anything())
    isConnected = false
    await open("/quizz/abc/solo")
    expect(soloTheme).toHaveBeenCalledTimes(1)
    act(() => pushTheme({ ...DEFAULT_THEME, appTitle: "School" }))
    expect(document.title).toBe("Map")
    await open("/")
    expect(document.title).toBe("School")
  })

  it("retries an unavailable solo design until it loads or the player leaves", async () => {
    vi.useFakeTimers()
    const unavailable = { ok: false, status: 503 }
    soloTheme.mockResolvedValue(unavailable)
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ appTitle: "Map" }) })
    pathname = "/quizz/abc/solo"
    await act(async () => root.render(<App />))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
      await vi.dynamicImportSettled()
    })
    expect(soloTheme).toHaveBeenCalledTimes(2)
    expect(document.title).toBe("Map")
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(soloTheme).toHaveBeenCalledTimes(2)
    pathname = "/quizz/xyz/practice"
    await act(async () => root.render(<App />))
    pathname = "/manager"
    await act(async () => root.render(<App />))
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(soloTheme).toHaveBeenCalledTimes(3)
  })

  it("retries a timed-out theme request only while playing the same game", async () => {
    await open("/party/manager/a")
    vi.useFakeTimers()
    act(() => gameReply(new Error("timeout")))
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(emit).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenLastCalledWith("game:theme", "a", expect.any(Function))
    await reply(gameReply, { ...DEFAULT_THEME, appTitle: "Map" })
    expect(document.title).toBe("Map")

    pathname = "/party/b"
    await act(async () => root.render(<App />))
    act(() => gameReply(new Error("disconnected")))
    isConnected = false
    await act(async () => root.render(<App />))
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(emit).toHaveBeenCalledTimes(3)
    isConnected = true
    await act(async () => root.render(<App />))
    expect(emit).toHaveBeenLastCalledWith("game:theme", "b", expect.any(Function))
    const late = gameReply
    pathname = "/manager"
    await act(async () => root.render(<App />))
    act(() => late(new Error("timeout")))
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(emit).toHaveBeenCalledTimes(4)
  })

  it("fills an older quiz design with the defaults", async () => {
    await open("/party/a")
    await reply(gameReply, { appTitle: "Map" })
    expect(useThemeStore.getState().theme).toMatchObject({ appTitle: "Map", answerColors: DEFAULT_THEME.answerColors })
  })

  it("ignores a late reply from the previous game", async () => {
    await open("/party/a")
    expect(emit).toHaveBeenCalled()
    const first = gameReply
    await open("/party/b")
    await reply(gameReply, { ...DEFAULT_THEME, appTitle: "New" })
    await reply(first, { ...DEFAULT_THEME, appTitle: "Old" })
    expect(document.title).toBe("New")
  })

  it("combines the first theme.json response with a newer sound upload", async () => {
    await open("/party/game-a")
    act(() => useThemeStore.getState().setSound("show", "/theme/new.mp3"))

    await act(async () => {
      answer({
        ok: true,
        json: async () => ({
          appTitle: "Schule",
          sounds: { ...DEFAULT_THEME.sounds, show: "/theme/old.mp3", results: "/theme/results.mp3" },
        }),
      })
      await vi.waitFor(() => expect(useThemeStore.getState().loaded).toBe(true))
    })

    const { theme } = useThemeStore.getState()
    expect(theme.appTitle).toBe("Schule")
    expect(theme.sounds.show).toBe("/theme/new.mp3")
    expect(theme.sounds.results).toBe("/theme/results.mp3")
  })

  it.each(["/manager/config/design", "/manager/config/dev"])("waits for the saved theme before mounting %s", async (path) => {
    vi.useFakeTimers()
    pathname = path
    await act(async () => root.render(<App />))
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(outlet).not.toHaveBeenCalled()

    vi.useRealTimers()
    await act(async () => {
      answer({ ok: true, json: async () => ({ appTitle: "Schule" }) })
      await vi.waitFor(() => expect(useThemeStore.getState().loaded).toBe(true))
    })
    expect(outlet).toHaveBeenCalled()
    expect(useThemeStore.getState().theme.appTitle).toBe("Schule")
  })

  it.each([false, true])("draws the landscape after 4 s and respects a newer socket theme (pushed: %s)", async (pushed) => {
    vi.useFakeTimers()
    pathname = "/party/game-a"
    view = lobby
    await act(async () => root.render(<App />))
    expect(outlet).toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(3999) })
    expect(drawings()).toEqual([])
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(drawings()).toEqual(["0 0 390 214"])
    expect(useThemeStore.getState().loaded).toBe(false)

    if (pushed) act(() => pushTheme({ ...DEFAULT_THEME, appTitle: "Vom Socket" }))
    vi.useRealTimers()
    await act(async () => {
      answer({ ok: true, json: async () => ({ appTitle: "Schule" }) })
      await vi.dynamicImportSettled()
    })
    expect(useThemeStore.getState().theme.appTitle).toBe(pushed ? "Vom Socket" : "Schule")
    expect(document.title).toBe(pushed ? "Vom Socket" : "Schule")
  })
})
