// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { attachPyramidPixiApplication } from "../attachPyramidPixiApplication"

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
