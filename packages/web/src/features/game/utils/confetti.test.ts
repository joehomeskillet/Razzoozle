// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireFullScreenBurst } from "./confetti"

// Mock canvas-confetti module
const mockFireFn = Object.assign(vi.fn(), { reset: vi.fn() })
const mockCreate = vi.fn(() => mockFireFn)

vi.mock("canvas-confetti", () => ({
  default: {
    create: mockCreate,
  },
}))

const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock("@razzoozle/web/features/theme/preferences", async (original) => ({
  ...(await original<object>()),
  isMotionReduced: () => motion.reduced,
}))

describe("fireFullScreenBurst", () => {
  beforeEach(() => {
    motion.reduced = false
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 })
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("caps particles on weak devices and resets by two seconds", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 2 })
    await fireFullScreenBurst(false)
    expect(mockFireFn.mock.calls.map(([opts]) => opts.particleCount)).toEqual([16, 16, 24, 24])
    expect(mockFireFn.mock.calls.every(([opts]) => opts.ticks === 120)).toBe(true)
    vi.advanceTimersByTime(2000)
    expect(mockFireFn.reset).toHaveBeenCalledOnce()
  })

  it("rechecks visibility after loading the chunk", async () => {
    const pending = fireFullScreenBurst(false)
    vi.stubGlobal("document", { hidden: true })
    await pending
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it("stops a burst on screen change and removes its deadline", async () => {
    const controller = new AbortController()
    await fireFullScreenBurst(false, { signal: controller.signal })
    controller.abort()
    vi.advanceTimersByTime(2000)
    expect(mockFireFn.reset).toHaveBeenCalledOnce()
  })

  it("fires from both sides on a canvas that fills the window", async () => {
    await fireFullScreenBurst(false)
    expect(mockCreate).toHaveBeenCalledWith(null, { resize: true, useWorker: true })
    const sides = mockFireFn.mock.calls.map(([{ origin, angle }]) => [origin.x, angle])
    expect(sides).toEqual([[0, 60], [1, 120], [0, 60], [1, 120], [0, 60], [1, 120]])
    vi.advanceTimersByTime(3999)
    expect(mockFireFn.reset).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(mockFireFn.reset).toHaveBeenCalledOnce()
  })

  it("applies color and z-index options to all bursts", async () => {
    const testColors = ["#ff0000", "#00ff00"]
    const testZIndex = 50

    await fireFullScreenBurst(false, { colors: testColors, zIndex: testZIndex })

    const calls = mockFireFn.mock.calls.map((args) => args[0])

    calls.forEach((call) => {
      expect(call.colors).toEqual(testColors)
      expect(call.zIndex).toBe(testZIndex)
    })
  })

  it("early-returns when reduced motion is enabled (no-op)", async () => {
    await fireFullScreenBurst(true)

    // Should not create confetti or fire any bursts
    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockFireFn).not.toHaveBeenCalled()
  })

  it("follows the motion setting of the page, also after loading the chunk", async () => {
    motion.reduced = true
    await fireFullScreenBurst(false)
    expect(mockCreate).not.toHaveBeenCalled()

    motion.reduced = false
    const pending = fireFullScreenBurst(false)
    motion.reduced = true
    await pending
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it("takes the reduced-motion path when the device reports 2 GB or less", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 2 })
    await fireFullScreenBurst(false)

    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockFireFn).not.toHaveBeenCalled()
  })

  it("uses default z-index when not provided", async () => {
    await fireFullScreenBurst(false)

    const calls = mockFireFn.mock.calls.map((args) => args[0])

    calls.forEach((call) => {
      expect(call.zIndex).toBe(40) // CONFETTI_Z_INDEX
    })
  })
})
