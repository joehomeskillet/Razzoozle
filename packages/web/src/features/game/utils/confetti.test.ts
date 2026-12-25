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

describe("fireFullScreenBurst physics variance", () => {
  beforeEach(() => {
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
    expect(mockFireFn.mock.calls.map(([opts]) => opts.particleCount)).toEqual([32, 48])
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

  it("creates worker-backed confetti instance", async () => {
    await fireFullScreenBurst(false)
    expect(mockCreate).toHaveBeenCalledWith(null, { useWorker: true })
  })

  it("fires 3 burst layers with distinct physics parameters (mass variance)", async () => {
    await fireFullScreenBurst(false, { colors: ["#ff0000"] })

    // Should make 3 separate fire() calls for heavy/medium/light particles
    expect(mockFireFn).toHaveBeenCalledTimes(3)

    // Extract calls
    const calls = mockFireFn.mock.calls.map((args) => args[0])

    // Verify heavy layer (first call)
    expect(calls[0]).toMatchObject({
      particleCount: 60,
      spread: 160,
      startVelocity: 35,
      ticks: 300,
      gravity: 1.0, // High gravity → fast fall
      decay: 0.99, // High decay → lingers longer
      scalar: 1.0, // Largest size
      origin: { x: 0.5, y: -0.05 },
    })

    // Verify medium layer (second call)
    expect(calls[1]).toMatchObject({
      particleCount: 80,
      spread: 160,
      startVelocity: 45, // Balanced velocity
      ticks: 300,
      gravity: 0.6, // Moderate gravity
      decay: 0.95, // Moderate decay
      scalar: 0.8, // Medium size
      origin: { x: 0.5, y: -0.1 },
    })

    // Verify light layer (third call)
    expect(calls[2]).toMatchObject({
      particleCount: 60,
      spread: 160,
      startVelocity: 25, // Lower velocity
      ticks: 300,
      gravity: 0.3, // Low gravity → slow fall, longer linger
      decay: 0.92, // Faster decay → flutter effect
      drift: 1.5, // Horizontal drift
      scalar: 0.5, // Smallest size (half scale)
      origin: { x: 0.5, y: -0.15 },
    })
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

  it("creates distinct velocity and gravity combinations for mass simulation", async () => {
    await fireFullScreenBurst(false)

    const calls = mockFireFn.mock.calls.map((args) => args[0])

    // Verify gravity variance (light → medium → heavy)
    const gravities = calls.map((c) => c.gravity)
    expect(gravities).toEqual([1.0, 0.6, 0.3])

    // Verify velocity variance (light falls slower, heavy faster)
    const velocities = calls.map((c) => c.startVelocity)
    expect(velocities).toEqual([35, 45, 25])

    // Verify decay variance (heavy lingers, light flutters)
    const decays = calls.map((c) => c.decay)
    expect(decays).toEqual([0.99, 0.95, 0.92])

    // Verify size variance (3 distinct classes)
    const scalars = calls.map((c) => c.scalar)
    expect(scalars).toEqual([1.0, 0.8, 0.5])
  })
})
