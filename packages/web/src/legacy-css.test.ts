import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

it("gives the round banner a plain colour before the color-mix() gradient", () => {
  const css = readFileSync(new URL("index.css", import.meta.url), "utf8")
  const gradient = css.indexOf("@supports (color: color-mix(in srgb, black, white)) {\n  .tier-banner")
  const plain = css.indexOf(".tier-banner { background-color: var(--banner); }")
  expect(plain).toBeGreaterThan(-1)
  expect(gradient).toBeGreaterThan(plain)
})

it.each([
  ["index.css", ":root"],
  ["features/manager/components/console/tokens.css", "\\.console-shell"],
])(
  "backs up every color-mix token in %s for older browsers",
  (path, scope) => {
    const css = readFileSync(new URL(path, import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      // Tokens inside this block override a plain base value and need no backup.
      .replace(/@supports \(color: color-mix\([\s\S]*?\n\}/g, "")
    const mixedTokens = Array.from(css.matchAll(/(--[\w-]+):\s*color-mix\(/g), ([, token]) => token)
    const block = css.split("@supports not (color: color-mix(in srgb, red, blue)) {")[1] ?? ""
    const fallback = new RegExp(`^\\s*${scope}\\s*\\{([^{}]*)\\}`).exec(block)?.[1] ?? ""

    expect(mixedTokens.length).toBeGreaterThan(0)
    expect(fallback).not.toBe("")
    for (const token of mixedTokens) {
      const value = new RegExp(`${token}:([^;]+);`).exec(fallback)?.[1].trim()
      expect(value, token).toBeTruthy()
      expect(value, token).not.toContain("color-mix(")
    }
  },
)
