import { TextureSource } from "pixi.js"
import { afterEach, expect, it, vi } from "vitest"
import { attachTrenchPixiApplication } from "../deep-sea/attachTrenchPixiApplication"
import { attachGardenPixiApplication } from "../flower-battle/attachGardenPixiApplication"
import { attachPyramidPixiApplication } from "../pyramid/attachPyramidPixiApplication"

const app = vi.hoisted(() => ({
  init: vi.fn(),
  render: vi.fn(),
  ticker: { start: vi.fn(), stop: vi.fn() },
  destroy: vi.fn(),
}))

vi.mock("pixi.js", async (original) => ({
  ...await original<typeof import("pixi.js")>(),
  Application: vi.fn(function ApplicationStub() { return app }),
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  ["garden", attachGardenPixiApplication],
  ["pyramid", attachPyramidPixiApplication],
  ["trench", attachTrenchPixiApplication],
] as const)("paints the %s background before loading and cancels stalled textures without starting the ticker", async (mode, attach) => {
  const abort = new AbortController()
  const onReady = vi.fn()
  const removeAttribute = vi.fn()
  const release = vi.spyOn(TextureSource.prototype, "destroy")
  const framesAtRequest: number[] = []
  let requests = 0
  function ImageStub(this: HTMLImageElement) {
    this.removeAttribute = removeAttribute
    Object.defineProperty(this, "src", {
      set: () => {
        framesAtRequest.push(app.render.mock.calls.length)
        if (++requests === 1) this.onload?.(new Event("load"))
      },
    })
  }
  class Canvas {
    getContext() { return { clearRect() {}, drawImage() {} } }
  }
  const fetchSvg = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: true, text: async () => '<svg viewBox="0 0 1 1"></svg>',
  }))
  vi.stubGlobal("fetch", fetchSvg)
  vi.stubGlobal("Image", ImageStub)
  vi.stubGlobal("HTMLCanvasElement", Canvas)
  vi.stubGlobal("document", { documentElement: {}, createElement: () => new Canvas() })
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) })
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "rgb(10, 20, 30)" }))
  const pending = attach({} as HTMLCanvasElement, { signal: abort.signal, onReady })
  await vi.waitFor(() => expect(requests).toBe(2))
  expect(app.init).toHaveBeenCalledWith(expect.objectContaining({ autoStart: false }))
  if (mode === "garden") expect(fetchSvg.mock.calls[0][1]?.signal).toBe(abort.signal)
  abort.abort()
  expect(removeAttribute).toHaveBeenCalledWith("src")
  expect(app.destroy).toHaveBeenCalledOnce()
  await expect(pending).rejects.toMatchObject({ name: "AbortError" })
  expect(release).toHaveBeenCalledOnce()
  expect(requests).toBe(2)
  expect(framesAtRequest).toEqual([1, 1])
  expect(onReady).not.toHaveBeenCalled()
  expect(app.ticker.start).not.toHaveBeenCalled()
})
