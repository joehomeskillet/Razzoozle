import { describe, it, expect } from "vitest"
import { themeValidator } from "./theme"
import { DEFAULT_THEME } from "../types/theme"
import themeDefault from "./__fixtures__/theme-default.json"

// public.rs compares the default of the server with the same file.
it("DEFAULT_THEME = fixture = validator defaults", () => {
  expect(DEFAULT_THEME).toEqual(themeDefault)

  const { colorPrimary, colorSecondary, answerColors, backgrounds } = DEFAULT_THEME
  const { auth, managerGame, playerGame } = backgrounds
  const parsed = themeValidator.parse({
    colorPrimary, colorSecondary, answerColors, backgrounds: { auth, managerGame, playerGame },
  })
  // A design without the version is an old one: the validator must not add it.
  expect(parsed).not.toHaveProperty("designVersion")
  expect({ ...parsed, designVersion: 2 }).toEqual(themeDefault)
})

describe("themeValidator", () => {
  // validate.rs has the same cases: what the server stores, every client must read.
  it("takes a whole number as designVersion, or none", () => {
    const accepts = (version: string) =>
      themeValidator.safeParse({ ...DEFAULT_THEME, designVersion: JSON.parse(version) }).success
    expect(["2", "3", "2.0"].filter(accepts)).toEqual(["2", "3", "2.0"])
    expect(["null", '"2"', "2.5", "true", "[2]", "1e300"].filter(accepts)).toEqual([])
  })

  it("validates a complete valid theme", () => {
    const result = themeValidator.safeParse(DEFAULT_THEME)
    expect(result.success).toBe(true)
  })

  it("keeps a character choice optional and accepts only the three modes", () => {
    expect(themeValidator.parse(DEFAULT_THEME)).not.toHaveProperty("characterMode")
    for (const characterMode of ["off", "reduced", "full"]) {
      const theme = { ...DEFAULT_THEME, characterMode }
      expect(themeValidator.parse(theme)).toEqual(theme)
    }
    for (const characterMode of ["still", null, true, 0]) {
      expect(themeValidator.safeParse({ ...DEFAULT_THEME, characterMode }).success).toBe(false)
    }
  })

  it("accepts a stored theme and strips its obsolete style field", () => {
    const storedTheme = {
      ...DEFAULT_THEME,
      style: "glass",
    }
    const result = themeValidator.safeParse(storedTheme)
    expect(result.success).toBe(true)
    if (!result.success) return
    expect("style" in result.data).toBe(false)
  })

  it("omits the style property when parsing a stored theme", () => {
    const storedTheme = {
      ...DEFAULT_THEME,
      style: "glass",
    }
    const result = themeValidator.safeParse(storedTheme)
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data).not.toHaveProperty("style")
  })

  it("rejects invalid color values", () => {
    const invalidTheme = {
      ...DEFAULT_THEME,
      colorPrimary: "not-a-color",
    }
    const result = themeValidator.safeParse(invalidTheme)
    expect(result.success).toBe(false)
  })

  it("adds normal modes to a complete saved theme and preserves its custom team color and sound", () => {
    const { soundMode: _soundMode, motionMode: _motionMode, ...oldTheme } = themeDefault
    const saved = {
      ...oldTheme,
      teamColors: { ...oldTheme.teamColors, blue: "#123456" },
      sounds: { ...oldTheme.sounds, answersMusic: "/media/sounds/custom.mp3" },
    }
    expect(themeValidator.parse(saved)).toEqual({ ...saved, soundMode: "normal", motionMode: "normal" })
  })

  it.each(["soundMode", "motionMode"])("rejects an unknown %s", (field) => {
    expect(themeValidator.safeParse({ ...DEFAULT_THEME, [field]: "unknown" }).success).toBe(false)
  })
})

  it("accepts new flower-battle sound slots in theme.sounds", () => {
    const themeWithFlowerSounds = {
      ...DEFAULT_THEME,
      sounds: {
        ...DEFAULT_THEME.sounds,
        flowerFertilizer: null,
        flowerSunbeam: null,
        flowerAcidRain: null,
      },
    }
    const result = themeValidator.safeParse(themeWithFlowerSounds)
    expect(result.success).toBe(true)
  })

  it("validates new flower-battle sound slots with asset refs", () => {
    const themeWithFlowerAssets = {
      ...DEFAULT_THEME,
      sounds: {
        ...DEFAULT_THEME.sounds,
        flowerFertilizer: "/theme/flower-custom-1.mp3",
        flowerSunbeam: "/media/audio/sunbeam.mp3",
        flowerAcidRain: null,
      },
    }
    const result = themeValidator.safeParse(themeWithFlowerAssets)
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.sounds.flowerFertilizer).toBe("/theme/flower-custom-1.mp3")
    expect(result.data.sounds.flowerSunbeam).toBe("/media/audio/sunbeam.mp3")
    expect(result.data.sounds.flowerAcidRain).toBeNull()
  })
