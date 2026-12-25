import de from "@razzoozle/web/locales/de/experience_hud.json"
import en from "@razzoozle/web/locales/en/experience_hud.json"
import es from "@razzoozle/web/locales/es/experience_hud.json"
import fr from "@razzoozle/web/locales/fr/experience_hud.json"
import it_ from "@razzoozle/web/locales/it/experience_hud.json"
import zh from "@razzoozle/web/locales/zh/experience_hud.json"
import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { lazyRouteComponent } from "@tanstack/react-router"
import { createInstance } from "i18next"
import { act, lazy, type ReactNode, Suspense } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({
  default: () => <p>error page</p>,
}))

vi.mock("@razzoozle/web/experiences/deep-sea/DeepSeaDisplay", () => ({
  get DeepSeaDisplay() {
    throw new TypeError(MESSAGE)
  },
}))

const { ExperienceCanvasHost } = await import(
  "@razzoozle/web/experiences/_core/pixi-host/ExperienceCanvasHost"
)
const { default: ErrorBoundary } = await import("@razzoozle/web/components/ErrorBoundary")
const { ExperienceDisplay } = await import(
  "@razzoozle/web/features/game/components/display/ExperienceDisplay"
)

const { takeOverRouterReload } = await import("./chunkRecovery")

const reload = vi.fn()
const CHUNK = "https://quiz.example/assets/stage.js"
const location = { pathname: "", search: "", hash: "", reload }
const fetchPage = vi.fn(async (_url: string, _options?: RequestInit) => ({ ok: true, status: 200 }))
let storage: Map<string, string>
let root: Root | undefined

const MESSAGE = "Failed to fetch dynamically imported module: /assets/stage.js"
const failedImport = async (): Promise<never> => {
  throw new TypeError(MESSAGE)
}

/** Vite's import wrapper reports the failure before it passes the error on. */
const failedRoute = async (): Promise<never> => {
  const payload = new TypeError(MESSAGE)
  window.dispatchEvent(Object.assign(new Event("vite:preloadError", { cancelable: true }), { payload }))
  throw payload
}

const render = async (node: ReactNode) => {
  const container = document.createElement("div")
  root = createRoot(container, { onCaughtError: () => {} })
  await act(async () => root?.render(<ErrorBoundary><Suspense>{node}</Suspense></ErrorBoundary>))
  return container
}

const unmount = async () => {
  await act(async () => root?.unmount())
  root = undefined
}

const text = (node: unknown): string => {
  const { nodeValue, textContent, children = [] } = node as {
    nodeValue?: string
    textContent?: string
    children?: unknown[]
  }
  return nodeValue ?? ((textContent ?? "") + children.map(text).join(""))
}

const canvasHost = (onError?: () => void) => (
  <ExperienceCanvasHost
    snapshot={null}
    attach={failedImport}
    attachOptions={{}}
    environment={{}}
    backgroundToken="--surface"
    defaultRecipeVersion="1"
    e2eProbeQueryParam="probe"
    e2eProbePropertyName="__probe"
    collectLayoutDiagnostics={() => null}
    testId="stage"
    canvasTestId="stage-canvas"
    ariaLabel="Stage"
    fallback={null}
    onError={onError}
  />
)

beforeEach(() => {
  vi.useFakeTimers()
  storage = new Map()
  Object.assign(location, { pathname: "/party/manager/game-1", search: "", hash: "" })
  const doc = createDomDocument()
  const page = Object.assign(new EventTarget(), {
    document: doc,
    HTMLIFrameElement: EventTarget,
    location,
  })
  vi.stubGlobal("document", Object.assign(doc, { defaultView: page, querySelectorAll: () => [{ href: CHUNK }] }))
  vi.stubGlobal("window", page)
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
  vi.stubGlobal("fetch", fetchPage)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
})

afterEach(async () => {
  await unmount()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it("waits for the server when a route fails to load for the first time", async () => {
  takeOverRouterReload()
  fetchPage.mockRejectedValueOnce(new TypeError("offline"))
  const importer = vi.fn(failedRoute)
  const Game = lazyRouteComponent(importer as () => Promise<{ default: () => null }>)

  const container = await render(<Game />)
  expect(text(container)).toBe("error page")
  expect(reload).not.toHaveBeenCalled()

  fetchPage.mockClear()
  await act(async () => window.dispatchEvent(new Event("online")))
  expect(importer).toHaveBeenCalledTimes(1)
  // Without this request WebKit gives the new page the failed response again.
  expect(fetchPage.mock.calls.map(([url]) => url)).toEqual(["/", CHUNK])
  expect(reload).toHaveBeenCalledTimes(1)
})

it("keeps a code-paired display connected when its route fails for the first time", async () => {
  Object.assign(location, { pathname: "/display/play", search: "?gameId=game-1" })
  takeOverRouterReload()
  const Play = lazyRouteComponent(failedRoute as () => Promise<{ default: () => null }>)

  const container = await render(<Play />)
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(text(container)).toBe("error page")
  expect(reload).not.toHaveBeenCalled()
})

it("waits for the server before it reloads a stage that did not load", async () => {
  fetchPage.mockRejectedValueOnce(new TypeError("offline"))
  const Stage = lazy(failedImport)
  await render(<Stage />)
  expect(reload).not.toHaveBeenCalled()

  fetchPage.mockResolvedValueOnce({ ok: false, status: 503 })
  await act(async () => vi.advanceTimersByTimeAsync(3_000))
  expect(reload).not.toHaveBeenCalled()

  await act(async () => window.dispatchEvent(new Event("online")))
  expect(reload).toHaveBeenCalledTimes(1)
})

it("reloads when the new page is available and the old chunk returns 503", async () => {
  fetchPage.mockResolvedValueOnce({ ok: true, status: 200 })
  fetchPage.mockResolvedValueOnce({ ok: false, status: 503 })
  const Stage = lazy(failedImport)
  await render(<Stage />)

  expect(fetchPage.mock.calls.map(([url]) => url)).toEqual(["/", CHUNK])
  expect(reload).toHaveBeenCalledTimes(1)
})

it("gives up on a hanging old chunk after a short deadline", async () => {
  fetchPage.mockResolvedValueOnce({ ok: true, status: 200 })
  fetchPage.mockImplementationOnce(() => new Promise(() => {}))
  const Stage = lazy(failedImport)
  await render(<Stage />)
  expect(reload).not.toHaveBeenCalled()

  await act(async () => vi.advanceTimersByTimeAsync(1_000))
  expect(fetchPage.mock.calls[1][1]?.signal?.aborted).toBe(true)
  expect(reload).toHaveBeenCalledTimes(1)
})

it("reloads a page at most three times for a chunk that stays broken", async () => {
  for (let visit = 1; visit <= 5; visit += 1) {
    const Stage = lazy(failedImport)
    await render(<Stage />)
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(reload).toHaveBeenCalledTimes(Math.min(visit, 3))
    await unmount()
  }

  location.pathname = "/party/manager/game-2"
  const Stage = lazy(failedImport)
  await render(<Stage />)
  expect(reload).toHaveBeenCalledTimes(4)
})

it("does not reload for a module that loads and then throws", async () => {
  const Stage = lazy(async (): Promise<never> => {
    throw new TypeError("Cannot read properties of undefined (reading 'theme')")
  })
  const container = await render(<Stage />)
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(text(container)).toBe("error page")
  expect(fetchPage).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()
})

it("keeps the static stage until the renderer can load again", async () => {
  fetchPage.mockRejectedValueOnce(new TypeError("offline"))
  const onError = vi.fn()
  await render(canvasHost(onError))
  expect(onError).toHaveBeenCalledTimes(1)
  expect(reload).not.toHaveBeenCalled()

  await act(async () => window.dispatchEvent(new Event("online")))
  expect(reload).toHaveBeenCalledTimes(1)
})

it.each([
  ["a code", "/display/play", "?gameId=game-1", "", false],
  ["a removed kiosk token", "/satellite/game-1", "?satellite=true", "", false],
  ["a stored PIN", "/display/play", "", "", true],
  ["a PIN link", "/satellite/game-1", "", "#pin=123456", true],
])("reloads a display paired by %s only if it pairs again", async (_, pathname, search, hash, reloads) => {
  Object.assign(location, { pathname, search, hash })
  await render(canvasHost())
  await unmount()
  const Route = lazy(failedImport)
  await render(<Route />)
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(reload).toHaveBeenCalledTimes(reloads ? 2 : 0)
})

it.each([
  ["de", de],
  ["en", en],
  ["es", es],
  ["fr", fr],
  ["it", it_],
  ["zh", zh],
])("keeps a code-paired display running without its stage (%s)", async (lng, experience_hud) => {
  const i18n = createInstance({ lng, resources: { [lng]: { experience_hud } } })
  await i18n.init()
  Object.assign(location, { pathname: "/display/play", search: "?gameId=game-1" })
  const container = await render(
    <I18nextProvider i18n={i18n}>
      <ExperienceDisplay data={{ mode: "deepSeaEscape", phase: "question", answered: 2, total: 5 }} />
    </I18nextProvider>,
  )
  await act(async () => vi.dynamicImportSettled())
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  const { label, unit } = experience_hud.roundProgress
  expect(text(container)).toBe(`${label}2 / 540 ${unit}`)
  expect(reload).not.toHaveBeenCalled()
})

it("stops the stage recovery when the host can see the final standings", async () => {
  fetchPage.mockImplementationOnce(() => new Promise(() => {}))
  const i18n = createInstance({ lng: "en", resources: { en: { experience_hud: en } } })
  await i18n.init()
  const container = await render(
    <I18nextProvider i18n={i18n}>
      <ExperienceDisplay data={{ mode: "deepSeaEscape", phase: "question", answered: 2, total: 5 }} />
    </I18nextProvider>,
  )
  await act(async () => vi.dynamicImportSettled())
  expect(text(container)).toContain(en.roundProgress.label)
  const signal = fetchPage.mock.calls[0]?.[1]?.signal
  expect(signal?.aborted).toBe(false)

  await act(async () => root?.render(
    <ErrorBoundary><Suspense><I18nextProvider i18n={i18n}>
      <ExperienceDisplay data={{
        mode: "deepSeaEscape",
        phase: "finale",
        terminalView: "recap_leaderboard",
        resultsProjection: { displayResults: [{ username: "Ada", rank: 1, points: 120 }] },
      }} />
    </I18nextProvider></Suspense></ErrorBoundary>,
  ))
  expect(text(container)).toContain("Ada")
  expect(signal?.aborted).toBe(true)

  await act(async () => window.dispatchEvent(new Event("online")))
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(reload).not.toHaveBeenCalled()
})

it("shows the error page when a loaded stage crashes", async () => {
  vi.doMock("@razzoozle/web/experiences/pyramid/PyramidDisplay", () => ({
    PyramidDisplay: () => {
      throw new Error("stage bug")
    },
  }))
  const container = await render(
    <ExperienceDisplay data={{ mode: "pyramidClimb", phase: "question", answered: 2, total: 5 }} />,
  )
  await act(async () => vi.dynamicImportSettled())
  expect(text(container)).toBe("error page")
})

it("leaves other render errors on the error page", async () => {
  const Broken = (): never => {
    throw new Error("render bug")
  }
  await render(<Broken />)
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(fetchPage).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()
})

it("stops waiting for the server when the page goes on without the part", async () => {
  fetchPage.mockRejectedValueOnce(new TypeError("offline"))
  await render(canvasHost())
  await unmount()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(reload).not.toHaveBeenCalled()
})
