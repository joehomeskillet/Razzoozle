import { afterEach, expect, it, vi } from "vitest"

import { isMotionReduced, soundGain } from "./preferences"

afterEach(() => {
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
