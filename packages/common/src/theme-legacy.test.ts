import { describe, expect, it } from "vitest"
import live from "./fixtures/theme-live-2026-12-30.json"
import { renderSkeletonDemo } from "./skeleton-demo"
import { renderSkeletonCss } from "./skeleton-doc"
import { dropLegacyDefaults, LEGACY_THEME_DEFAULTS } from "./theme-legacy"
import { DEFAULT_THEME, type Theme } from "./types/theme"
import { themeValidator } from "./validators/theme"

const liveTheme = (third = "#3DBFA0"): Theme => {
  const theme = themeValidator.parse(structuredClone(live))
  theme.answerColors[2] = third
  return theme
}

it.each([[16, ".25rem"], [0, "0px"], [20, "20px"]] as const)("exports the game radius for a saved %i", (radius, expected) => {
  const theme = { ...DEFAULT_THEME, radius }
  const declaration = `--radius-theme: ${expected};`
  expect(renderSkeletonCss(theme)).toContain(declaration)
  const files = renderSkeletonDemo(theme)
  for (const name of ["phone-game", "lobby", "presentation"]) {
    expect(files.find(file => file.path === `demo/${name}.html`)?.content).toContain(declaration)
  }
})

describe("w0_live_theme_and_custom_sibling", () => {
  it("knows the values stored on the live instance as old defaults", () => {
    expect(live).toMatchObject({ colorPrimary: "#7c3aed", colorSecondary: "#2e1065", accentColor: "#ff9900" })
    expect(live.answerColors[2]).toBe("#3DBFA0")
    expect({ ...LEGACY_THEME_DEFAULTS, answerColors: live.answerColors }).toEqual(live)
  })

  it.each(["#3DBFA0", "#009E73", "#3dbfa0"])("turns the old design (%s) into the bundled one", (third) => {
    const theme = dropLegacyDefaults(liveTheme(third))

    expect(theme).toEqual(DEFAULT_THEME)
    expect(dropLegacyDefaults(theme)).toEqual(DEFAULT_THEME)
  })

  it("migrates a shorthand spelling of the old accent as the same colour", () => {
    expect(dropLegacyDefaults({ ...liveTheme(), accentColor: "#F90" })).toEqual(DEFAULT_THEME)
    expect(dropLegacyDefaults({ ...liveTheme(), accentColor: "#f80" }).accentColor).toBe("#f80")
    expect(dropLegacyDefaults({ ...DEFAULT_THEME, accentColor: "#f90" }).accentColor).toBe("#f90")
  })

  it("keeps own values of an old design next to replaced defaults", () => {
    const custom = liveTheme("#009E73")
    custom.colorPrimary = "#AA0000"
    custom.radius = 20
    custom.colorText = "#F5F3FF"
    custom.answerColors[1] = "#112233"
    custom.backgrounds.auth = "/theme/eigen.webp"
    custom.sounds.answersMusic = "/theme/eigen.mp3"

    const theme = dropLegacyDefaults(custom)

    expect(theme).toMatchObject({ colorPrimary: "#AA0000", radius: 20, colorText: "#F5F3FF" })
    expect(theme.accentColor).toBe("#FFD264")
    expect(theme.answerColors).toEqual(["#E69F00", "#112233", "#22B189", "#CC79A7"])
    expect(theme.backgrounds.auth).toBe("/theme/eigen.webp")
    expect(theme.sounds.answersMusic).toBe("/theme/eigen.mp3")
    expect(dropLegacyDefaults(theme)).toEqual(theme)
  })

  it("keeps an old colour somebody chose after the redesign", () => {
    const chosen = { ...DEFAULT_THEME, colorPrimary: "#7c3aed", footerColors: { bg: "#ffffff", text: "#1f2937" } }

    expect(dropLegacyDefaults(chosen)).toEqual(chosen)
  })

  it.each([
    ["ground", { bg: "#FFE0B2", text: "#1f2937" }],
    ["text", { bg: "#ffffff", text: "#333333" }],
  ])("keeps both footer colours when the %s is an own one", (_name, footerColors) => {
    const theme = dropLegacyDefaults({ ...liveTheme(), footerColors })

    expect(theme.footerColors).toEqual(footerColors)
    expect(theme.colorPrimary).toBe(DEFAULT_THEME.colorPrimary)
  })
})
