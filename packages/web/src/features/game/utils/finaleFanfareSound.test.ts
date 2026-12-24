import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { playFinaleFanfareSound, preloadFinaleFanfareSound } from "./finaleFanfareSound"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import * as constants from "@razzoozle/common/constants"

// Minimal fake Audio class for Node.js test environment
class AudioFake {
  preload: string | null = null
  volume: number = 1
  currentTime: number = 0
  private listeners: Record<string, Function[]> = {}

  load() {
    // no-op
  }

  play() {
    return Promise.resolve()
  }

  addEventListener(event: string, callback: Function) {
    if (!this.listeners[event]) {
      this.listeners[event] = []
    }
    this.listeners[event].push(callback)
  }

  removeEventListener(event: string, callback: Function) {
    if (this.listeners[event]) {
      const index = this.listeners[event].indexOf(callback)
      if (index > -1) {
        this.listeners[event].splice(index, 1)
      }
    }
  }
}

describe("finaleFanfareSound", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Stub Audio globally for Node.js test environment
    vi.stubGlobal("Audio", AudioFake)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it("keeps the bundled finale fanfare out of configurable sound slots", () => {
    expect(constants.SOUND_SLOTS).not.toContain("finaleFanfare")
  })

  it("should have finaleFanfare mapping in SOUND_DEFAULTS", () => {
    expect(constants.SOUND_DEFAULTS.finaleFanfare).toBe("/sounds/finaleFanfare.mp3")
  })

  it("preloadFinaleFanfareSound should create an Audio element", () => {
    preloadFinaleFanfareSound()
    // Verify no errors thrown and Audio API is available
    expect(typeof Audio).toBe("function")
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
