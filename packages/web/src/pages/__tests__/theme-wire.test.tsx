// Both ways a saved design reaches the app, through the real root route, store and
// parseTheme. Only the router, the socket and the browser globals are stand-ins.
import { EVENTS } from "@razzoozle/common/constants"
import live from "@razzoozle/common/fixtures/theme-live-2026-12-30.json"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { parseTheme } from "@razzoozle/web/features/theme/apply"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act, type ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fields } from "../../../../../design.tokens.json"

let pushTheme: (value: unknown) => void

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (opts: unknown) => opts,
  Outlet: () => null,
  useRouterState: ({ select }: { select: (state: unknown) => string }) =>
    select({ location: { pathname: "/", search: {} } }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  SocketProvider: ({ children }: { children: unknown }) => children,
  useSocket: () => ({ socket: {}, isConnected: true, connect: () => {} }),
  useEvent: (event: string, callback: typeof pushTheme) => {
    if (event === EVENTS.MANAGER.THEME) pushTheme = callback
  },
}))

vi.mock("@razzoozle/web/features/theme/apply", async (importOriginal) => {
  const original = await importOriginal<typeof import("@razzoozle/web/features/theme/apply")>()
  return { ...original, parseTheme: vi.fn(original.parseTheme) }
})

const { Route } = await import("../__root")
const App = (Route as unknown as { component: ComponentType }).component

const theme = () => useThemeStore.getState().theme

describe("w0_theme_http_and_socket_agree", () => {
  const bundled = DEFAULT_THEME.colorPrimary
  const next = fields.cream.$value
  let root: Root
  let answer: (body: unknown) => Promise<void>

  const push = (value: unknown) => act(async () => {
    pushTheme(value)
    await vi.dynamicImportSettled()
  })

  beforeEach(async () => {
    // Stands in for the release that changes the bundled design.
    DEFAULT_THEME.colorPrimary = next
    useThemeStore.setState(useThemeStore.getInitialState(), true)
    const doc = createDomDocument()
    vi.stubGlobal("document", Object.assign(doc, {
      documentElement: Object.assign(doc.createElement("html"), { dataset: {} }),
      getElementById: () => null,
    }))
    vi.stubGlobal("window", doc.defaultView)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    let respond: (response: object) => void
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { respond = resolve })))
    answer = (body) => act(async () => {
      respond({ ok: true, json: async () => body })
      await vi.dynamicImportSettled()
    })
    root = createRoot(doc.createElement("div") as unknown as HTMLElement)
    await act(async () => root.render(<App />))
  })

  afterEach(() => {
    act(() => root.unmount())
    DEFAULT_THEME.colorPrimary = bundled
    vi.unstubAllGlobals()
  })

  it("stores the same normalised design from theme.json and manager:theme", async () => {
    await answer(live)
    await vi.waitFor(() => expect(useThemeStore.getState().loaded).toBe(true))
    const fromHttp = theme()
    expect(fromHttp.colorPrimary).toBe(next)

    useThemeStore.setState(useThemeStore.getInitialState(), true)
    await push(live)

    await vi.waitFor(() => expect(useThemeStore.getState().loaded).toBe(true))
    expect(theme()).toEqual(fromHttp)
  })

  it("keeps the last valid design after an invalid push", async () => {
    await push({ ...live, appTitle: "Schule" })
    await push({ ...live, colorPrimary: "bad" })

    expect(theme()).toMatchObject({ appTitle: "Schule", colorPrimary: next })
  })

  it("ignores a theme.json answer that arrives after a push", async () => {
    await push({ ...live, appTitle: "Vom Socket" })
    await answer({ ...live, appTitle: "Vom Start" })

    expect(theme().appTitle).toBe("Vom Socket")
    expect(document.title).toBe("Vom Socket")
  })

  it("ignores an older push that is parsed after a newer one", async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    const parse = vi.mocked(parseTheme)
    const real = parse.getMockImplementation()!
    parse.mockImplementationOnce(async (value) => {
      await gate
      return real(value)
    })

    await push({ ...live, appTitle: "Alt" })
    await push({ ...live, appTitle: "Neu" })
    await act(async () => {
      release()
      await gate
      await vi.dynamicImportSettled()
    })

    expect(theme().appTitle).toBe("Neu")
    expect(document.title).toBe("Neu")
  })

  it("still takes an older valid push when the newer one is invalid", async () => {
    await act(async () => {
      pushTheme({ ...live, appTitle: "Gültig" })
      pushTheme({ ...live, colorPrimary: "bad" })
      await vi.dynamicImportSettled()
    })

    await vi.waitFor(() => expect(theme().appTitle).toBe("Gültig"))
  })
})
