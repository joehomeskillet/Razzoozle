/**
 * Trench atmosphere controller tests (WP dsatm-1).
 *
 * Minimal suite: construction, stats API, update cycle, destroy.
 */

import { Container } from "pixi.js"
import { describe, it, expect } from "vitest"

import { createTrenchAtmosphere } from "../TrenchAtmosphereController"
import type { DeepSeaPalette } from "../../deepSeaPalette"

describe("TrenchAtmosphereController", () => {
  // Mock palette for tests (no theme tokens needed)
  const mockPalette: DeepSeaPalette = {
    waterTop: 0x001a33,
    waterBottom: 0x000a1a,
    lightRay: 0x99ccff,
    bioGlow: 0x00ff88,
    bubble: 0x66ccff,
    predator: 0xff3333,
  }

  const createTestAtmosphere = (quality: "high" | "medium" | "low" | "static" = "high", reducedMotion = false) => {
    const bubbles = new Container()
    const foreground = new Container()
    return createTrenchAtmosphere({
      bubbles,
      foreground,
      palette: mockPalette,
      quality,
      reducedMotion,
    })
  }

  it("constructs with high quality", () => {
    const atm = createTestAtmosphere("high")

    expect(atm).toBeDefined()
    expect(atm.getBubbleCount()).toBeGreaterThan(0)
    expect(atm.getPlanktonCount()).toBeGreaterThan(0)
    expect(atm.getLightRayCount()).toBeGreaterThan(0)
    expect(atm.getKelpCount()).toBeGreaterThan(0)
  })

  it("constructs with medium quality", () => {
    const atm = createTestAtmosphere("medium")

    expect(atm.getBubbleCount()).toBeGreaterThan(0)
    expect(atm.getPlanktonCount()).toBeGreaterThan(0)
    expect(atm.getLightRayCount()).toBeGreaterThan(0)
  })

  it("constructs with static quality (noop)", () => {
    const atm = createTestAtmosphere("static")

    expect(atm.getBubbleCount()).toBe(0)
    expect(atm.getPlanktonCount()).toBe(0)
    expect(atm.getLightRayCount()).toBe(0)
    expect(atm.getKelpCount()).toBe(0)
  })

  it("updates without error", () => {
    const atm = createTestAtmosphere("high")

    atm.update(16)
    expect(atm.getElapsedSeconds()).toBeGreaterThan(0)

    atm.update(16)
    expect(atm.getElapsedSeconds()).toBeGreaterThan(0.01)
  })

  it("destroys cleanly", () => {
    const atm = createTestAtmosphere("high")

    atm.destroy()
    atm.update(16) // Should be no-op after destroy
    expect(atm.getElapsedSeconds()).toBe(0)
  })

  it("respects reducedMotion (pools still render)", () => {
    const atm = createTestAtmosphere("high", true)

    atm.update(16)
    // Pools should exist but update should be no-op
    expect(atm.getBubbleCount()).toBeGreaterThan(0)
    expect(atm.getElapsedSeconds()).toBeGreaterThan(0) // Time passes but no animation
  })

  it("clamps delta time", () => {
    const atm = createTestAtmosphere("high")

    atm.update(1000) // Massive delta
    // Should be clamped to 50ms internally
    expect(atm.getElapsedSeconds()).toBeLessThan(0.1)
  })
})
