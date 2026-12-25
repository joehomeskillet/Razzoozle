import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { lazyRouteComponent } from "@tanstack/react-router"
import { act, lazy, type ReactNode, Suspense } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({
  default: () => <p>error page</p>,
}))

const { ExperienceCanvasHost } = await import(
  "@razzoozle/web/experiences/_core/pixi-host/ExperienceCanvasHost"
)
const { default: ErrorBoundary } = await import("@razzoozle/web/components/ErrorBoundary")
const { ExperienceDisplay } = await import(
  "@razzoozle/web/features/game/components/display/ExperienceDisplay"
)
const { reloadForOptionalPart, trackChunkFailures } = await import("./chunkRecovery")

const reload = vi.fn()
const CHUNK = "https://quiz.example/assets/stage.js"
const OPTIONAL_GAP_MS = 10 * 60_000
const location = { pathname: "", search: "", hash: "", reload }
const fetchPage = vi.fn(async (_url: string) => ({ status: 200 }))
let storage: Map<string, string>
let root: Root | undefined

/** Fails like a built import: Vite reports the error and then rethrows it. */
const failedImport = async (): Promise<never> => {
  const error = new TypeError("Failed to fetch dynamically imported module: /assets/stage.js")
  window.dispatchEvent(Object.assign(new Event("vite:preloadError"), { payload: error }))
  throw error
}

const render = async (node: ReactNode) => {
  const container = document.createElement("div")
  root = createRoot(container, { onCaughtError: () => {} })
  await act(async () => root?.render(<ErrorBoundary><Suspense>{node}</Suspense></ErrorBoundary>))
  return container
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
  trackChunkFailures()
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it("recovers a route whose preload failed although the router never imports it again", async () => {
  const importer = vi.fn(failedImport)
  const Game = lazyRouteComponent(importer as () => Promise<{ default: () => null }>)
  // The router's own reload is already used up in this tab.
  storage.set("tanstack_router_reload:Failed to fetch dynamically imported module: /assets/stage.js", "1")

  await Game.preload?.()
  await render(<Game />)

  expect(importer).toHaveBeenCalledTimes(1)
  // Without this request WebKit gives the new page the failed response again.
  expect(fetchPage.mock.calls.map(([url]) => url)).toEqual(["/", CHUNK])
  expect(reload).toHaveBeenCalledTimes(1)
})

it("waits for the server before it reloads a stage that did not load", async () => {
  fetchPage.mockRejectedValueOnce(new TypeError("offline"))
  const Stage = lazy(failedImport)
  await render(<Stage />)
  expect(reload).not.toHaveBeenCalled()

  fetchPage.mockResolvedValueOnce({ status: 503 })
  await act(async () => vi.advanceTimersByTimeAsync(3_000))
  expect(reload).not.toHaveBeenCalled()

  await act(async () => window.dispatchEvent(new Event("online")))
  expect(reload).toHaveBeenCalledTimes(1)

  // A chunk that stays broken must not turn into a reload loop.
  await act(async () => vi.advanceTimersByTimeAsync(25_000))
  expect(reload).toHaveBeenCalledTimes(1)
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(reload).toHaveBeenCalledTimes(2)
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
  await act(async () => vi.advanceTimersByTimeAsync(OPTIONAL_GAP_MS))
  expect(reload.mock.calls.length > 0).toBe(reloads)
})

const text = (node: unknown): string => {
  const { nodeValue, textContent, children = [] } = node as {
    nodeValue?: string
    textContent?: string
    children?: unknown[]
  }
  return nodeValue ?? ((textContent ?? "") + children.map(text).join(""))
}

it("keeps a code-paired display running without its stage", async () => {
  Object.assign(location, { pathname: "/display/play", search: "?gameId=game-1" })
  vi.doMock("@razzoozle/web/experiences/deep-sea/DeepSeaDisplay", () => ({
    get DeepSeaDisplay() {
      const error = new TypeError("offline")
      window.dispatchEvent(Object.assign(new Event("vite:preloadError"), { payload: error }))
      throw error
    },
  }))
  const container = await render(
    <ExperienceDisplay data={{ mode: "deepSeaEscape", phase: "question", answered: 2, total: 5 }} />,
  )
  await act(async () => vi.dynamicImportSettled())
  await act(async () => vi.advanceTimersByTimeAsync(OPTIONAL_GAP_MS))
  expect(text(container)).toContain("40%")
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

it("reloads for optional parts at most once in ten minutes and stops on request", async () => {
  reloadForOptionalPart()?.()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(reload).not.toHaveBeenCalled()

  const stop = reloadForOptionalPart()
  await vi.advanceTimersByTimeAsync(OPTIONAL_GAP_MS - 5_000)
  expect(reload).toHaveBeenCalledTimes(1)
  stop?.()
})
