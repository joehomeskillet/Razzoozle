import {
  cleanup,
  findAll,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ExperienceCanvasHost } from "../ExperienceCanvasHost"
import type {
  ExperienceAttachFn,
  ExperienceRenderQuality,
  ExperienceScene,
} from "../experience-pixi.types"

const scene: ExperienceScene<null> = { updateLayout() {}, destroy() {} }

const sceneRunning = () => document.body.hasAttribute("data-scene-running")

const hostQuality = () =>
  findAll((props) => props["data-testid"] === "host")[0]?.["data-quality"] as
    | ExperienceRenderQuality
    | undefined

afterEach(cleanup)

// index.css pauses the backdrop on this attribute; Chrome 100 has no :has().
it("tells the page while a scene is running", async () => {
  setupDom()
  vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 })
  let ready = () => {}
  const attach: ExperienceAttachFn<ExperienceScene<null>, unknown, unknown> = async (
    _canvas,
    { onReady },
  ) => {
    ready = () => onReady({}, scene)
    return { scene, dispose() {} }
  }
  const host = (quality: "high" | "static") => (
    <ExperienceCanvasHost
      quality={quality}
      testId="host"
      canvasTestId="canvas"
      ariaLabel="Scene"
      defaultRecipeVersion={1}
      fallback={null}
      backgroundToken="--color-field-cream"
      attach={attach}
      snapshot={null}
      e2eProbeQueryParam="probe"
      e2eProbePropertyName="__probe"
      collectLayoutDiagnostics={() => null}
    />
  )

  render(host("high"))
  expect(sceneRunning()).toBe(false)
  await flushAct(() => ready())
  expect(sceneRunning()).toBe(true)
  render(host("static"))
  expect(sceneRunning()).toBe(false)

  render(host("high"))
  await flushAct(() => ready())
  expect(sceneRunning()).toBe(true)
  render(null)
  expect(sceneRunning()).toBe(false)
})

describe("ExperienceCanvasHost quality", () => {
  const renderAutoHost = (
    attach: ExperienceAttachFn<ExperienceScene<null>, unknown, unknown>,
    fallback: ReactNode = null,
  ) => (
    <ExperienceCanvasHost
      testId="host"
      canvasTestId="canvas"
      ariaLabel="Scene"
      defaultRecipeVersion={1}
      fallback={fallback}
      backgroundToken="--color-field-cream"
      attach={attach}
      snapshot={null}
      e2eProbeQueryParam="probe"
      e2eProbePropertyName="__probe"
      collectLayoutDiagnostics={() => null}
    />
  )

  describe("when the browser takes the WebGL context", () => {
    const shown = (testId: string) => findAll((props) => props["data-testid"] === testId).length

    /** Runs a scene on a canvas that delivers events, then stops the clock. */
    async function runScene({ reduced = false } = {}) {
      setupDom()
      vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 })
      if (reduced) vi.stubGlobal("matchMedia", () => ({ matches: true }))
      const events = new EventTarget()
      const createElement = document.createElement.bind(document)
      vi.spyOn(document, "createElement").mockImplementation((tag) => {
        const element = createElement(tag)
        return tag === "canvas"
          ? Object.assign(element, {
              addEventListener: events.addEventListener.bind(events),
              removeEventListener: events.removeEventListener.bind(events),
            })
          : element
      })
      const dispose = vi.fn()
      const draw = vi.fn()
      await flushAct(() => render(renderAutoHost(async (_canvas, { onReady }) => {
        onReady({ render: draw }, scene)
        return { scene, dispose }
      }, <div data-testid="static-fallback" />)))
      expect(sceneRunning()).toBe(true)
      draw.mockClear()
      vi.useFakeTimers()
      const send = (type: string) => {
        const event = new Event(type, { cancelable: true })
        perform(() => { events.dispatchEvent(event) })
        return event
      }
      const wait = (ms: number) => perform(() => { vi.advanceTimersByTime(ms) })
      return { dispose, draw, send, wait }
    }

    afterEach(() => { vi.useRealTimers() })

    it("keeps the scene when the context comes back in time", async () => {
      const { dispose, draw, send, wait } = await runScene()
      // Without this the browser never gives the context back.
      expect(send("webglcontextlost").defaultPrevented).toBe(true)
      wait(1_000)
      send("webglcontextrestored")
      wait(10_000)

      expect(shown("canvas")).toBe(1)
      expect(shown("static-fallback")).toBe(0)
      expect(sceneRunning()).toBe(true)
      expect(dispose).not.toHaveBeenCalled()
      // The ticker draws the next frame.
      expect(draw).not.toHaveBeenCalled()
    })

    it("draws once after the return when reduced motion has no ticker", async () => {
      const { draw, send, wait } = await runScene({ reduced: true })
      send("webglcontextlost")
      wait(1_000)
      send("webglcontextrestored")
      expect(draw).not.toHaveBeenCalled()
      wait(0)
      expect(draw).toHaveBeenCalledOnce()
    })

    it("uses the static scene and releases the canvas after three seconds without it", async () => {
      const { dispose, send, wait } = await runScene()
      send("webglcontextlost")
      wait(2_999)
      expect(shown("canvas")).toBe(1)
      wait(1)

      expect(hostQuality()).toBe("static")
      expect(sceneRunning()).toBe(false)
      expect(shown("canvas")).toBe(0)
      expect(shown("static-fallback")).toBe(1)
      expect(dispose).toHaveBeenCalledOnce()
    })

    it("forgets the wait when the host leaves", async () => {
      const { dispose, draw, send, wait } = await runScene({ reduced: true })
      send("webglcontextlost")
      expect(vi.getTimerCount()).toBe(1)
      render(null)
      expect(vi.getTimerCount()).toBe(0)
      // Pixi loses the context of its own accord while it is torn down.
      send("webglcontextlost")
      send("webglcontextrestored")
      expect(vi.getTimerCount()).toBe(0)
      wait(10_000)
      expect(draw).not.toHaveBeenCalled()
      expect(dispose).toHaveBeenCalledOnce()
    })
  })

  it("aborts a pending attach as soon as the host leaves", async () => {
    setupDom()
    const abort = vi.fn()
    render(renderAutoHost(async (_canvas, { signal }) => {
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => {
        abort()
        resolve()
      }))
      return { scene, dispose() {} }
    }))
    render(null)
    expect(abort).toHaveBeenCalledOnce()
    await flushAct(() => {})
  })

  it.each([
    {
      label: "strong desktop",
      navigator: { hardwareConcurrency: 8, deviceMemory: 8 },
      expected: "high",
    },
    {
      label: "Safari / iPhone 8 without deviceMemory or connection",
      navigator: { hardwareConcurrency: 6 },
      expected: "high",
    },
    {
      label: "missing navigator fallback",
      navigator: undefined,
      expected: "high",
    },
    {
      label: "four cores without deviceMemory (iPad, school laptop)",
      navigator: { hardwareConcurrency: 4 },
      expected: "medium",
    },
    {
      label: "two reported cores without deviceMemory",
      navigator: { hardwareConcurrency: 2 },
      expected: "medium",
    },
    {
      label: "two cores with plenty of memory",
      navigator: { hardwareConcurrency: 2, deviceMemory: 8 },
      expected: "low",
    },
    {
      label: "2 GB deviceMemory (Android 2018 Chrome 100)",
      navigator: { hardwareConcurrency: 8, deviceMemory: 2 },
      expected: "low",
    },
    {
      label: "4 GB deviceMemory mid-tier",
      navigator: { hardwareConcurrency: 8, deviceMemory: 4 },
      expected: "medium",
    },
    {
      label: "saveData enabled",
      navigator: {
        hardwareConcurrency: 8,
        deviceMemory: 8,
        connection: { saveData: true },
      },
      expected: "low",
    },
  ] as const)(
    "selects initial quality '$expected' for $label",
    async ({ navigator: nav, expected }) => {
      setupDom()
      vi.stubGlobal("navigator", nav)
      const qualities: ExperienceRenderQuality[] = []
      const attach: ExperienceAttachFn<
        ExperienceScene<null>,
        unknown,
        unknown
      > = async (_canvas, opts) => {
        qualities.push(opts.quality)
        opts.onReady({}, scene)
        return { scene, dispose() {} }
      }

      await flushAct(() => render(renderAutoHost(attach)))

      expect(hostQuality()).toBe(expected)
      expect(qualities).toEqual([expected])
    },
  )
})
