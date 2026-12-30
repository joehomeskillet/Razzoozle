import { afterEach, expect, it, vi } from "vitest"

import { isMotionReduced, soundGain } from "./preferences"
import { useThemeStore } from "./store"

const initial = useThemeStore.getInitialState()

afterEach(() => {
  useThemeStore.setState(initial)
  vi.unstubAllGlobals()
})

it("w0_sound_gain_defaults_to_one", () => {
  expect(soundGain()).toBe(1)
})

it("w0_motion_follows_system_setting", () => {
  const media = { matches: true }
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)" && media.matches,
  }))

  expect(isMotionReduced()).toBe(true)
  media.matches = false
  expect(isMotionReduced()).toBe(false)
})

it("w0_motion_is_not_reduced_without_match_media", () => {
  vi.stubGlobal("matchMedia", undefined)

  expect(isMotionReduced()).toBe(false)
})

it("calm reduces motion even on a device with normal motion", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }))
  useThemeStore.setState({ theme: { ...initial.theme, motionMode: "calm" }, loaded: true })
  expect(isMotionReduced()).toBe(true)
})

it("uses the effective theme and defaults to gain 1 before it loads", () => {
  useThemeStore.setState({ theme: { ...initial.theme, soundMode: "off" } })
  expect(soundGain()).toBe(1)
  useThemeStore.getState().initializeTheme({ ...initial.theme, soundMode: "quiet" })
  expect(soundGain()).toBe(0.3)
  useThemeStore.getState().setPlayTheme({ ...initial.theme, soundMode: "off" })
  expect(soundGain()).toBe(0)
  useThemeStore.getState().setPlayTheme(null)
  expect(soundGain()).toBe(0.3)
})
