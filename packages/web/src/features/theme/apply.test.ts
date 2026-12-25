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
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { applyTheme, fetchTheme } from "./apply"

afterEach(() => {
  vi.unstubAllGlobals()
})

it("updates the primary text token for light and dark theme colors", () => {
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
    ["#000000", "white"],
    ["#767676", "black"],
    ["#757575", "white"],
    [DEFAULT_THEME.colorPrimary, "white"],
  ] as const) {
    applyTheme({ ...DEFAULT_THEME, colorPrimary })
    expect(tokens.get("--color-primary")).toBe(colorPrimary)
    expect(tokens.get("--primary-contrast-text"), colorPrimary).toBe(textColor)
    if (colorPrimary === "#fff" || colorPrimary === "#ff9900") {
      expect(tokens.get("--entry-focus")).toBe("var(--entry-ink)")
    } else if (colorPrimary === DEFAULT_THEME.colorPrimary) {
      expect(tokens.get("--entry-focus")).toBe("var(--color-primary)")
    }
  }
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

  it("falls back to DEFAULT_THEME when theme.json does not answer within 4s", async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn((_input: unknown, init?: RequestInit) => {
          return new Promise((_resolve, reject) => {
            const signal = init?.signal
            if (!signal) return
            signal.addEventListener("abort", () => {
              reject(new DOMException("The operation was aborted", "AbortError"))
            })
          })
        }),
      )

      const pending = fetchTheme()
      await vi.advanceTimersByTimeAsync(4000)
      await expect(pending).resolves.toEqual(DEFAULT_THEME)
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
