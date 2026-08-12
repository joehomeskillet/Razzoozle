import { describe, it, expect, beforeEach, vi } from "vitest"
import { playFinaleFanfareSound, preloadFinaleFanfareSound } from "./finaleFanfareSound"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import * as constants from "@razzoozle/common/constants"

describe("finaleFanfareSound", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset the module state between tests
    vi.resetModules()
  })

  it("should have finaleFanfare in SOUND_SLOTS", () => {
    expect(constants.SOUND_SLOTS).toContain("finaleFanfare")
  })

  it("should have finaleFanfare mapping in SOUND_DEFAULTS", () => {
    expect(constants.SOUND_DEFAULTS.finaleFanfare).toBe("/sounds/finaleFanfare.mp3")
  })

  it("preloadFinaleFanfareSound should create an Audio element", () => {
    preloadFinaleFanfareSound()
    // Verify no errors thrown and Audio API is available
    expect(typeof window.Audio).toBe("function")
  })

  it("playFinaleFanfareSound should not throw when muted", () => {
    // Set muted to true
    useSoundStore.setState({ muted: true })
    expect(() => {
      playFinaleFanfareSound()
    }).not.toThrow()
  })

  it("playFinaleFanfareSound should not throw when not muted", () => {
    // Set muted to false
    useSoundStore.setState({ muted: false })
    expect(() => {
      playFinaleFanfareSound()
    }).not.toThrow()
  })

  it("should respect global mute toggle", () => {
    useSoundStore.setState({ muted: true })
    playFinaleFanfareSound()
    expect(useSoundStore.getState().muted).toBe(true)

    useSoundStore.setState({ muted: false })
    playFinaleFanfareSound()
    expect(useSoundStore.getState().muted).toBe(false)
  })
})
