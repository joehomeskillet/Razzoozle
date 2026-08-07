// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { attachPyramidPixiApplication } from "../attachPyramidPixiApplication"
import type { PyramidSceneLoadedAssets } from "../assets/loadPyramidSceneAssets"

// pyw-1: production default loads the vendor bundle via loadPyramidSceneAssets
// (garden loader precedent) — mocked here to keep the run synchronous/hermetic
// and to assert the attach path never blocks/throws on load outcome.
const mocks = vi.hoisted(() => ({
  loadAssets: vi.fn<() => Promise<PyramidSceneLoadedAssets>>(),
}))

vi.mock("../assets/loadPyramidSceneAssets", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../assets/loadPyramidSceneAssets")>()
  return { ...original, loadPyramidSceneAssets: mocks.loadAssets }
})

function makeLoadedAssets(
  release: () => void = vi.fn(),
): PyramidSceneLoadedAssets {
  return {
    layers: {},
    figures: {},
    jungle: {},
    stone: {},
    clouds: {},
    fauna: {},
    texturesByAlias: {},
    diagnostics: {
      requiredAliases: [],
      loadedAliases: [],
      missingAliases: [],
      failedUrls: [],
    },
    complete: true,
    release,
  }
}

/** Fake app satisfying both the attach-layer and PyramidScene.ts's narrower handle. */
function makeFakePixiApp(canvas: HTMLCanvasElement) {
  return {
    canvas,
    renderer: { resize: vi.fn(), width: 800, height: 600 },
    stage: { addChild: vi.fn() },
    ticker: { start: vi.fn(), stop: vi.fn(), add: vi.fn(), remove: vi.fn() },
    destroy: vi.fn(),
  }
}

function makeFakeCanvas(): HTMLCanvasElement {
  return {
    clientWidth: 800,
    clientHeight: 600,
  } as unknown as HTMLCanvasElement
}

function makeFakeEnvironment() {
  const listeners: Record<string, EventListenerOrEventListenerObject[]> = {}
  return {
    devicePixelRatio: 1,
    matchMedia: vi.fn().mockReturnValue({ matches: false }),
    ResizeObserver: class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    },
    document: {
      visibilityState: "visible" as DocumentVisibilityState,
      addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        listeners[type] = listeners[type] || []
        listeners[type].push(listener)
      },
      removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        if (listeners[type]) {
          listeners[type] = listeners[type].filter((l) => l !== listener)
        }
      },
    },
  }
}

describe("attachPyramidPixiApplication", () => {
  it("attaches and disposes cleanly", async () => {
    const canvas = makeFakeCanvas()
    const env = makeFakeEnvironment()

    const mockApp = {
      canvas,
      renderer: { resize: vi.fn(), width: 800, height: 600 },
      stage: { addChild: vi.fn() },
      ticker: { start: vi.fn(), stop: vi.fn(), add: vi.fn(), remove: vi.fn() },
      destroy: vi.fn(),
    }

    const mockScene = {
      root: { scale: { set: vi.fn() }, position: { set: vi.fn() } } as any,
      updateSnapshot: vi.fn(),
      getE2EIdentity: vi.fn(),
      areClimbersSettled: vi.fn().mockReturnValue(true),
      destroy: vi.fn(),
      updateLayout: vi.fn(),
    }

    const result = await attachPyramidPixiApplication(
      canvas,
      {
        background: 0x7fd4c5,
        createApplication: async () => mockApp as any,
        createScene: () => mockScene as any,
      },
      env as any,
    )

    expect(result.app).toBe(mockApp)
    expect(result.scene).toBe(mockScene)
    expect(result.prefersReducedMotion).toBe(false)
    expect(typeof result.dispose).toBe("function")

    result.dispose()
    expect(mockScene.destroy).toHaveBeenCalled()
    expect(mockApp.destroy).toHaveBeenCalled()
  })
})

describe("attachPyramidPixiApplication asset wiring (pyw-1)", () => {
  beforeEach(() => {
    mocks.loadAssets.mockReset()
    mocks.loadAssets.mockResolvedValue(makeLoadedAssets())
    // resolvePyramidPalette() (default scene path) reads theme tokens via
    // resolveThemeTokenColor — stub the DOM surface it needs (garden
    // precedent, flower-battle/__tests__/attachGardenPixiApplication.quality.test.ts).
    vi.stubGlobal("document", { documentElement: {} })
    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: () => "#223344",
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("loads the vendor bundle by default and releases it on dispose", async () => {
    const canvas = makeFakeCanvas()
    const env = makeFakeEnvironment()
    const release = vi.fn()
    mocks.loadAssets.mockResolvedValue(makeLoadedAssets(release))

    const result = await attachPyramidPixiApplication(
      canvas,
      {
        background: 0x7fd4c5,
        createApplication: async () => makeFakePixiApp(canvas) as any,
      },
      env as any,
    )

    expect(mocks.loadAssets).toHaveBeenCalledTimes(1)
    expect(release).not.toHaveBeenCalled()
    result.dispose()
    expect(release).toHaveBeenCalledTimes(1)
    // release stays idempotent under repeat dispose calls.
    result.dispose()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it("prefers injected assets over the loader", async () => {
    const canvas = makeFakeCanvas()
    const env = makeFakeEnvironment()
    const release = vi.fn()

    const result = await attachPyramidPixiApplication(
      canvas,
      {
        background: 0x7fd4c5,
        createApplication: async () => makeFakePixiApp(canvas) as any,
        assets: makeLoadedAssets(release),
      },
      env as any,
    )

    expect(mocks.loadAssets).not.toHaveBeenCalled()
    result.dispose()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it("skips loading when loadAssets is false", async () => {
    const canvas = makeFakeCanvas()
    const env = makeFakeEnvironment()

    const result = await attachPyramidPixiApplication(
      canvas,
      {
        background: 0x7fd4c5,
        createApplication: async () => makeFakePixiApp(canvas) as any,
        loadAssets: false,
      },
      env as any,
    )

    expect(mocks.loadAssets).not.toHaveBeenCalled()
    expect(result.scene).toBeDefined()
    result.dispose()
  })

  it("never throws when the loader rejects — falls back to the procedural scene", async () => {
    const canvas = makeFakeCanvas()
    const env = makeFakeEnvironment()
    mocks.loadAssets.mockRejectedValueOnce(new Error("network down"))

    const result = await attachPyramidPixiApplication(
      canvas,
      {
        background: 0x7fd4c5,
        createApplication: async () => makeFakePixiApp(canvas) as any,
      },
      env as any,
    )

    expect(result.scene).toBeDefined()
    result.dispose()
  })

  it("does not call the loader when a custom createScene is injected", async () => {
    const canvas = makeFakeCanvas()
    const env = makeFakeEnvironment()
    const mockScene = {
      root: { scale: { set: vi.fn() }, position: { set: vi.fn() } } as any,
      updateSnapshot: vi.fn(),
      getE2EIdentity: vi.fn(),
      areClimbersSettled: vi.fn().mockReturnValue(true),
      destroy: vi.fn(),
      updateLayout: vi.fn(),
    }

    const result = await attachPyramidPixiApplication(
      canvas,
      {
        background: 0x7fd4c5,
        createApplication: async () => makeFakePixiApp(canvas) as any,
        createScene: () => mockScene as any,
      },
      env as any,
    )

    expect(mocks.loadAssets).not.toHaveBeenCalled()
    result.dispose()
  })
})

// pyrfix-1: `reducedMotion` was read from `environment.matchMedia` but never
// forwarded past `createHostedPyramidScene` — the real scene's atmosphere
// controllers always saw `reducedMotion: false` regardless of the host's
// prefers-reduced-motion state. This exercises the real (unmocked)
// `createHostedPyramidScene` → `createPyramidScene` path end to end.
describe("attachPyramidPixiApplication reducedMotion wiring (pyrfix-1)", () => {
  function findLayer(container: any, label: string): any {
    return container.children.find((c: any) => c.label === label)
  }

  beforeEach(() => {
    // resolvePyramidPalette() (default scene path) reads theme tokens via
    // resolveThemeTokenColor — stub the DOM surface it needs (same stub as
    // the "asset wiring" describe block above).
    vi.stubGlobal("document", { documentElement: {} })
    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: () => "#223344",
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("forwards host prefers-reduced-motion into the atmosphere controllers", async () => {
    const canvas = makeFakeCanvas()
    const env = { ...makeFakeEnvironment(), matchMedia: vi.fn().mockReturnValue({ matches: true }) }
    const app = makeFakePixiApp(canvas)

    const result = await attachPyramidPixiApplication(
      canvas,
      {
        background: 0x7fd4c5,
        createApplication: async () => app as any,
        // Procedural path only — the reducedMotion signal under test lives
        // in the atmosphere controllers, not the asset loader.
        loadAssets: false,
      },
      env as any,
    )

    expect(result.prefersReducedMotion).toBe(true)

    const sky = findLayer(result.scene.root, "layer-sky")
    const cloud = sky.children.find((c: any) => c.label?.startsWith("pyramid-cloud-"))
    const xBefore = cloud.position.x

    // Drive the scene's ticker directly (mockApp.ticker.add records the
    // handler PyramidScene registered — nothing auto-ticks a fake app).
    const onTick = app.ticker.add.mock.calls[0]![0] as (t: { deltaTime: number }) => void
    for (let i = 0; i < 20; i += 1) onTick({ deltaTime: 3 })

    // reducedMotion ⇒ pools mount + render but update() no-ops (contract
    // §4) — the cloud must still be exactly where it was constructed at,
    // never having drifted. Before pyrfix-1 this would fail: reducedMotion
    // never reached the scene, so the cloud drifted regardless of the
    // host's setting.
    expect(cloud.position.x).toBe(xBefore)

    result.dispose()
  })
})
