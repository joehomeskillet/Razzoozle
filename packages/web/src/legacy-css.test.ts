import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

it.each(["index.css", "features/manager/components/console/tokens.css"])(
  "backs up every color-mix token in %s for older browsers",
  (path) => {
    const css = readFileSync(new URL(path, import.meta.url), "utf8")
    const mixedTokens = Array.from(css.matchAll(/(--[\w-]+):\s*color-mix\(/g), ([, token]) => token)
    const fallback = css.split("@supports not (color: color-mix(in srgb, red, blue)) {")[1]

    expect(mixedTokens.length).toBeGreaterThan(0)
    expect(fallback).toBeDefined()
    for (const token of mixedTokens) {
      const value = new RegExp(`${token}:([^;]+);`).exec(fallback)?.[1].trim()
      expect(value, token).toBeTruthy()
      expect(value, token).not.toContain("color-mix(")
    }
  },
)
