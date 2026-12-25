import {
  cleanup,
  findAll,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { Ticker } from "pixi.js"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ExperienceCanvasHost } from "../ExperienceCanvasHost"
import type {
  ExperienceAttachFn,
  ExperienceRenderQuality,
  ExperienceScene,
} from "../experience-pixi.types"
import { experienceRenderQualitySession } from "../experienceRenderQuality"

const scene: ExperienceScene<null> = { updateLayout() {}, destroy() {} }

const sceneRunning = () => document.body.hasAttribute("data-scene-running")

const hostQuality = () =>
  findAll((props) => props["data-testid"] === "host")[0]?.["data-quality"] as
    | ExperienceRenderQuality
    | undefined

afterEach(() => {
  cleanup()
  experienceRenderQualitySession.slowFramesDetected = false
})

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

describe("ExperienceCanvasHost adaptive quality for weak devices", () => {
  const renderAutoHost = (
    attach: ExperienceAttachFn<ExperienceScene<null>, unknown, unknown>,
    phase?: string,
    quality?: ExperienceRenderQuality,
  ) => (
    <ExperienceCanvasHost
      quality={quality}
      phase={phase}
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
      label: "weak CPU without deviceMemory (Safari / older mobile)",
      navigator: { hardwareConcurrency: 4 },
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

      await flushAct(() => render(renderAutoHost(attach, "intro")))

      expect(hostQuality()).toBe(expected)
      expect(qualities).toEqual([expected])
    },
  )

  const pumpFrames = async (
    ticker: Ticker,
    frameMs: number,
    count: number,
  ): Promise<void> => {
    await flushAct(() => {
      for (let i = 0; i < count; i += 1) {
        const base = ticker.lastTime < 0 ? 0 : ticker.lastTime
        ticker.update(base + frameMs)
      }
    })
  }

  it("defers the one-time downgrade during a running question and applies it once after", async () => {
    setupDom()
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 })
    const attachCalls: ExperienceRenderQuality[] = []
    const canvases: HTMLCanvasElement[] = []
    const disposes: ReturnType<typeof vi.fn>[] = []
    const tickers: Ticker[] = []

    const attach: ExperienceAttachFn<
      ExperienceScene<null>,
      unknown,
      unknown
    > = async (canvas, opts) => {
      attachCalls.push(opts.quality)
      canvases.push(canvas)
      const ticker = new Ticker()
      tickers.push(ticker)
      const dispose = vi.fn(() => ticker.destroy())
      disposes.push(dispose)
      opts.onReady({ ticker }, scene)
      return { scene, dispose }
    }

    await flushAct(() => render(renderAutoHost(attach, "question")))
    expect(attachCalls).toEqual(["high"])
    expect(hostQuality()).toBe("high")

    // 45 ms per frame for 2.25 s -> clearly > 30 ms over >= 2 s, but MUST NOT jump during "question"
    await pumpFrames(tickers[0]!, 45, 50)
    expect(attachCalls).toEqual(["high"])
    expect(disposes[0]).not.toHaveBeenCalled()
    expect(hostQuality()).toBe("high")

    // Question ends -> moves to answers_locked -> downgrade applies once
    await flushAct(() => render(renderAutoHost(attach, "answers_locked")))
    expect(attachCalls).toEqual(["high", "low"])
    expect(disposes[0]).toHaveBeenCalledTimes(1)
    expect(hostQuality()).toBe("low")
    expect(canvases[1]).not.toBe(canvases[0])

    // Even with more slow frames across another round, never downgrades a second time
    await flushAct(() => render(renderAutoHost(attach, "question")))
    await pumpFrames(tickers[1]!, 60, 45)
    await flushAct(() => render(renderAutoHost(attach, "world_transition")))
    expect(attachCalls).toEqual(["high", "low"])
    expect(disposes[1]).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    "remounts at low quality after detecting slow frames (applied before unmount: %s)",
    async (applyBeforeUnmount) => {
      setupDom()
      vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 })
      const tickers: Ticker[] = []
      const attach = vi.fn<ExperienceAttachFn<ExperienceScene<null>, unknown, unknown>>(
        async (_canvas, { onReady }) => {
          const ticker = new Ticker()
          tickers.push(ticker)
          onReady({ ticker }, scene)
          return { scene, dispose: () => ticker.destroy() }
        },
      )

      await flushAct(() => render(renderAutoHost(attach, "question")))
      await pumpFrames(tickers[0]!, 45, 50)
      expect(hostQuality()).toBe("high")

      if (applyBeforeUnmount) {
        await flushAct(() => render(renderAutoHost(attach, "answers_locked")))
        expect(hostQuality()).toBe("low")
      }
      await flushAct(() => render(null))
      await flushAct(() => render(renderAutoHost(attach, "question")))

      expect(attach.mock.lastCall?.[1].quality).toBe("low")
    },
  )

  it("ignores fast frames, 30 ms frames, single spikes, and tab-pause gaps", async () => {
    setupDom()
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 })
    const attachCalls: ExperienceRenderQuality[] = []
    const ticker = new Ticker()

    const attach: ExperienceAttachFn<
      ExperienceScene<null>,
      unknown,
      unknown
    > = async (_canvas, opts) => {
      attachCalls.push(opts.quality)
      opts.onReady({ ticker }, scene)
      return { scene, dispose: () => ticker.destroy() }
    }

    await flushAct(() => render(renderAutoHost(attach, "world_transition")))

    // Single 150 ms startup spike + 2.5 s of smooth 16 ms frames
    await pumpFrames(ticker, 150, 1)
    await pumpFrames(ticker, 16, 160)
    // 2.5 s of 30 ms frames (not clearly above 30 ms)
    await pumpFrames(ticker, 30, 85)
    // Single 2500 ms tab-suspend gap
    await pumpFrames(ticker, 2500, 1)
    // Another 2 s of 16 ms frames
    await pumpFrames(ticker, 16, 125)

    expect(attachCalls).toEqual(["high"])
    expect(hostQuality()).toBe("high")
  })

  it("downgrades immediately when slow frames happen outside a running question", async () => {
    setupDom()
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 4 })
    const attachCalls: ExperienceRenderQuality[] = []
    const ticker = new Ticker()

    const attach: ExperienceAttachFn<
      ExperienceScene<null>,
      unknown,
      unknown
    > = async (_canvas, opts) => {
      attachCalls.push(opts.quality)
      opts.onReady({ ticker }, scene)
      return { scene, dispose() {} }
    }

    await flushAct(() => render(renderAutoHost(attach, "world_transition")))
    expect(attachCalls).toEqual(["medium"])

    // Slow frames over 2.2 s -> drops from medium -> low directly
    await pumpFrames(ticker, 45, 50)
    expect(attachCalls).toEqual(["medium", "low"])
    expect(hostQuality()).toBe("low")
  })

  it("does not interrupt game_complete finale when a downgrade was pending", async () => {
    setupDom()
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 })
    const attachCalls: ExperienceRenderQuality[] = []
    const ticker = new Ticker()

    const attach: ExperienceAttachFn<
      ExperienceScene<null>,
      unknown,
      unknown
    > = async (_canvas, opts) => {
      attachCalls.push(opts.quality)
      opts.onReady({ ticker }, scene)
      return { scene, dispose: () => ticker.destroy() }
    }

    await flushAct(() => render(renderAutoHost(attach, "question")))
    await pumpFrames(ticker, 45, 50)
    await flushAct(() => render(renderAutoHost(attach, "game_complete")))

    expect(attachCalls).toEqual(["high"])
    expect(hostQuality()).toBe("high")
  })

  it("never monitors or reattaches when already started on low quality", async () => {
    setupDom()
    vi.stubGlobal("navigator", { hardwareConcurrency: 4, deviceMemory: 2 })
    const attachCalls: ExperienceRenderQuality[] = []
    const ticker = new Ticker()

    const attach: ExperienceAttachFn<
      ExperienceScene<null>,
      unknown,
      unknown
    > = async (_canvas, opts) => {
      attachCalls.push(opts.quality)
      opts.onReady({ ticker }, scene)
      return { scene, dispose: () => ticker.destroy() }
    }

    await flushAct(() => render(renderAutoHost(attach, "world_transition")))
    await pumpFrames(ticker, 60, 50)

    expect(attachCalls).toEqual(["low"])
    expect(hostQuality()).toBe("low")
  })
})
