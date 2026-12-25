// Backdrop while theme.json is on its way: real store, real fetchTheme, the real
// root route. Only the router, the socket and the browser globals are stand-ins.
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import {
  createDomDocument,
  type DomElement,
  flushAct,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act, type ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let pathname = "/"
const outlet = vi.fn(() => null)
let pushTheme: (theme: Theme) => void = () => {}

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (opts: unknown) => opts,
  Outlet: outlet,
  useRouterState: () => pathname,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  SocketProvider: ({ children }: { children: unknown }) => children,
  useSocket: () => ({ isConnected: true, connect: () => {} }),
  useEvent: (_event: string, callback: (theme: Theme) => void) => {
    pushTheme = callback
  },
}))

// Let a render error fail the test instead of painting the error page.
vi.mock("@razzoozle/web/components/ErrorBoundary", () => ({
  default: ({ children }: { children: unknown }) => children,
}))

const { Route } = await import("../__root")
const App = (Route as unknown as { component: ComponentType }).component

const classesIn = (node: DomElement): string[] => [
  node.getAttribute?.("class") ?? "",
  ...(node.children ?? []).flatMap((child) => classesIn(child as DomElement)),
]

describe("backdrop while the theme loads", () => {
  let container: DomElement
  let root: Root
  let answer: (response: object) => void

  const backdrop = () => classesIn(container).join(" ").includes("cream-backdrop")
  const open = async (path: string) => {
    pathname = path
    await flushAct(() => root.render(<App />))
  }

  beforeEach(() => {
    outlet.mockClear()
    useThemeStore.setState(useThemeStore.getInitialState(), true)
    const doc = createDomDocument()
    vi.stubGlobal("document", Object.assign(doc, {
      documentElement: Object.assign(doc.createElement("html"), { dataset: {} }),
      createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
      getElementById: () => null,
    }))
    vi.stubGlobal("window", doc.defaultView)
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
    ["/", false],
    ["/manager", false],
    ["/manager/", false],
    ["/party/game-a", true],
    ["/quizz/abc/solo", true],
    ["/quizz/abc/practice", true],
    ["/quizz/abc/assignment/a1", true],
  ] as const)(
    "keeps %s plain while loading and shows the backdrop after theme.json: %s",
    async (path, showBackdrop) => {
      await open(path)
      expect(backdrop()).toBe(false)

      await act(async () => {
        answer({ ok: true, json: async () => ({ appTitle: "Schule" }) })
        await vi.waitFor(() => expect(useThemeStore.getState().loaded).toBe(true))
      })
      expect(useThemeStore.getState().theme.appTitle).toBe("Schule")
      expect(backdrop()).toBe(showBackdrop)
    },
  )

  it.each(["/party/manager/game-a", "/display/play", "/manager/config"])(
    "paints the backdrop on %s at once",
    async (path) => {
      await open(path)
      expect(backdrop()).toBe(true)
    },
  )

  it("combines the first theme.json response with a newer sound upload", async () => {
    await open("/party/game-a")
    act(() => useThemeStore.getState().setSound("show", "/theme/new.mp3"))
    expect(backdrop()).toBe(false)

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
    expect(backdrop()).toBe(true)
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

  it.each([false, true])("releases just the backdrop at 4s and respects a newer socket theme (pushed: %s)", async (pushed) => {
    vi.useFakeTimers()
    pathname = "/party/game-a"
    await act(async () => root.render(<App />))
    expect(outlet).toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(3999) })
    expect(backdrop()).toBe(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(backdrop()).toBe(true)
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
