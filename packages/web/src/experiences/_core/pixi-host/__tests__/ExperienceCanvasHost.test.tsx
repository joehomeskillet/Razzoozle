import {
  cleanup,
  findAll,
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

  it("uses the static scene and releases the canvas after WebGL context loss", async () => {
    setupDom()
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 })
    const events = new EventTarget()
    const removeEventListener = vi.fn(events.removeEventListener.bind(events))
    const createElement = document.createElement.bind(document)
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const element = createElement(tag)
      return tag === "canvas"
        ? Object.assign(element, {
            addEventListener: events.addEventListener.bind(events),
            removeEventListener,
          })
        : element
    })
    const dispose = vi.fn()
    const attach: ExperienceAttachFn<ExperienceScene<null>, unknown, unknown> = async (_canvas, { onReady }) => {
      onReady({}, scene)
      return { scene, dispose }
    }

    await flushAct(() => render(renderAutoHost(attach, <div data-testid="static-fallback" />)))
    expect(sceneRunning()).toBe(true)
    await flushAct(() => { events.dispatchEvent(new Event("webglcontextlost")) })

    expect(hostQuality()).toBe("static")
    expect(sceneRunning()).toBe(false)
    expect(findAll((props) => props["data-testid"] === "canvas")).toHaveLength(0)
    expect(findAll((props) => props["data-testid"] === "static-fallback")).toHaveLength(1)
    expect(removeEventListener).toHaveBeenCalledWith("webglcontextlost", expect.any(Function))
    expect(dispose).toHaveBeenCalledTimes(1)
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
