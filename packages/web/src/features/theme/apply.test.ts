// Unit tests for fetchTheme (apply.ts). fetchTheme NEVER rejects: every failure
// path — non-2xx response, malformed/non-object JSON, validator rejection, or a
// network throw — resolves to the bundled DEFAULT_THEME. Only the happy path
// returns a validated, default-backfilled theme. We exercise this by stubbing
// the global `fetch` per case (vi.stubGlobal), so no real network or DOM is
// touched; the file runs under the package's default `node` vitest env.
//
// DEFAULT_THEME is imported from the SAME module apply.ts pulls it from
// (@razzoozle/common/types/theme, see apply.ts line 1) so the success
// round-trip asserts against the exact object the implementation falls back to.
// Mirrors the package's vitest conventions (describe/it/expect, 2-space indent,
// no semicolons).

import { afterEach, describe, expect, it, vi } from "vitest"
import live from "@razzoozle/common/fixtures/theme-live-2026-12-30.json"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { contrastRatio } from "@razzoozle/web/features/manager/components/console/contrast"
import { applyTheme, fetchTheme, parseTheme } from "./apply"

afterEach(() => {
  vi.unstubAllGlobals()
})

it("maps only the stored 16px default to the standard corner", () => {
  const setProperty = vi.fn()
  vi.stubGlobal("document", {
    documentElement: { dataset: {}, style: { setProperty } },
    getElementById: () => null,
  })
  for (const [radius, css] of [[0, "0px"], [20, "20px"], [16, ".25rem"]] as const) {
    applyTheme({ ...DEFAULT_THEME, radius })
    expect(setProperty).toHaveBeenCalledWith("--radius-theme", css)
  }
})

it("keeps the countdown legible when switching between light and dark accents", () => {
  const tokens = new Map<string, string>()
  vi.stubGlobal("document", {
    documentElement: {
      dataset: {},
      style: { setProperty: (name: string, value: string) => tokens.set(name, value) },
    },
    getElementById: () => null,
  })

  for (const [accentColor, textColor] of [
    [DEFAULT_THEME.accentColor, "black"],
    ["#001A33", "white"],
    ["#fff", "black"],
  ] as const) {
    applyTheme({ ...DEFAULT_THEME, accentColor })
    expect(tokens.get("--color-accent")).toBe(accentColor)
    expect(tokens.get("--accent-contrast-text-computed")).toBe(textColor)
  }
})

it("keeps the primary foreground readable at rest, on hover and when pressed", () => {
  const tokens = new Map<string, string>()
  vi.stubGlobal("document", {
    documentElement: {
      dataset: {},
      style: { setProperty: (name: string, value: string) => tokens.set(name, value) },
    },
    getElementById: () => null,
  })

  for (const [colorPrimary, textColor] of [
    [DEFAULT_THEME.colorPrimary, "white"],
    ["#ff9900", "black"],
    ["#fff", "black"],
    ["#ffe860", "black"],
    ["#000000", "white"],
    ["#767676", "black"],
    ["#757575", "white"],
    [DEFAULT_THEME.colorPrimary, "white"],
  ] as const) {
    applyTheme({ ...DEFAULT_THEME, colorPrimary })
    expect(tokens.get("--color-primary")).toBe(colorPrimary)
    expect(tokens.get("--primary-contrast-text"), colorPrimary).toBe(textColor)
    for (const state of ["--primary-hover", "--primary-pressed"]) {
      const rgb = tokens.get(state)!.match(/\d+/g)!.map(Number)
      const fill = rgb.map(channel => channel.toString(16).padStart(2, "0")).join("")
      expect(contrastRatio(textColor === "black" ? "#000" : "#fff", fill), `${colorPrimary} ${state}`)
        .toBeGreaterThanOrEqual(4.5)
    }
  }

  applyTheme({ ...DEFAULT_THEME, colorPrimary: "#000000" })
  expect(tokens.get("--primary-readable")).toBe("var(--color-primary)")
  expect(tokens.get("--accent-contrast-fallback")).toBe("initial")
  applyTheme({ ...DEFAULT_THEME, colorPrimary: "#ffe860" })
  expect(tokens.get("--primary-readable")).toBe("var(--color-field-ink)")
  expect(tokens.get("--accent-contrast-fallback")).toBe("var(--color-field-ink)")
  applyTheme({ ...DEFAULT_THEME, colorPrimary: "#15803d" })
  expect(tokens.get("--primary-readable")).toBe("rgb(14, 84, 40)")
  expect(tokens.get("--accent-contrast-fallback")).toBe("initial")
  // Darkened to rgb(15, 108, 49) it is readable on every light ground but the podium.
  applyTheme({ ...DEFAULT_THEME, colorPrimary: "#16a34a" })
  expect(tokens.get("--primary-readable")).toBe("var(--color-field-ink)")
})

describe("a stored design", () => {
  it("round-trips a design with a custom team color, sound and SVG logo, adding only the modes", async () => {
    const { soundMode: _soundMode, motionMode: _motionMode, ...oldTheme } = DEFAULT_THEME
    const saved = {
      ...oldTheme,
      teamColors: { ...oldTheme.teamColors, blue: "#123456" },
      sounds: { ...oldTheme.sounds, answersMusic: "/media/sounds/custom.mp3" },
      logo: "/theme/school.svg",
    }
    const parsed = await parseTheme(saved)
    expect(JSON.parse(JSON.stringify(parsed))).toEqual({ ...saved, soundMode: "normal", motionMode: "normal" })
  })

  it("updates data-motion when the active design changes", async () => {
    const dataset: DOMStringMap = {}
    vi.stubGlobal("document", {
      documentElement: { dataset, style: { setProperty: vi.fn() } },
      getElementById: () => null,
    })
    for (const motionMode of ["off", "calm", "normal"] as const) {
      const theme = await parseTheme({ ...DEFAULT_THEME, motionMode })
      applyTheme(theme!)
      expect(dataset.motion).toBe(motionMode)
    }
  })
  it("swaps old defaults for the bundled ones and keeps own values", async () => {
    await expect(parseTheme({ ...live, colorPrimary: "#7C3AED" })).resolves.toEqual(DEFAULT_THEME)
    await expect(parseTheme({ ...live, colorPrimary: "#AA0000", radius: 20, colorText: "#F5F3FF" }))
      .resolves.toEqual({ ...DEFAULT_THEME, colorPrimary: "#AA0000", radius: 20, colorText: "#F5F3FF" })
  })

  it("fills a gap of an old design with the default it was saved under", async () => {
    // The old text belongs to this ground; the new light one would be unreadable on it.
    await expect(parseTheme({ footerColors: { bg: "#FFE0B2" } }))
      .resolves.toEqual({ ...DEFAULT_THEME, footerColors: { bg: "#FFE0B2", text: "#1f2937" } })
    await expect(parseTheme({ footerColors: null })).resolves.toEqual(DEFAULT_THEME)
    await expect(parseTheme({ colorPrimary: "#AA0000" }))
      .resolves.toEqual({ ...DEFAULT_THEME, colorPrimary: "#AA0000" })
  })

  it("keeps every value saved since the redesign", async () => {
    const saved = { ...DEFAULT_THEME, colorPrimary: "#7c3aed" }
    await expect(parseTheme(saved)).resolves.toEqual(saved)
    await expect(parseTheme({ designVersion: 2, colorPrimary: "#7c3aed" })).resolves.toEqual(saved)
  })
})

describe("fetchTheme", () => {
  it("falls back to DEFAULT_THEME on a non-2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }))

    await expect(fetchTheme()).resolves.toEqual(DEFAULT_THEME)
  })

  it("falls back to DEFAULT_THEME when the JSON body is null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => null }),
    )

    await expect(fetchTheme()).resolves.toEqual(DEFAULT_THEME)
  })

  it("falls back to DEFAULT_THEME when the JSON body is an array", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => [1, 2] }),
    )

    await expect(fetchTheme()).resolves.toEqual(DEFAULT_THEME)
  })

  it("never rejects on a network error and resolves to DEFAULT_THEME", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("net")))

    await expect(fetchTheme()).resolves.toEqual(DEFAULT_THEME)
  })

  it("still validates a theme that takes five seconds to arrive", async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn((_input: unknown, init?: RequestInit) => {
          return new Promise((resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))
            setTimeout(() => resolve({ ok: true, json: async () => ({ appTitle: "Schule" }) }), 5000)
          })
        }),
      )

      const pending = fetchTheme()
      await vi.advanceTimersByTimeAsync(5000)
      await expect(pending).resolves.toMatchObject({ appTitle: "Schule" })
    } finally {
      vi.useRealTimers()
    }
  })

  it("validates and returns the parsed theme on a success round-trip", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => DEFAULT_THEME }),
    )

    // Deep-equal (not identity) — the value flows through the merge + zod
    // validator, proving the success path ran rather than a fallback return.
    await expect(fetchTheme()).resolves.toEqual(DEFAULT_THEME)
  })
})
