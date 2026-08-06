import { describe, expect, it } from "vitest"

import {
  PYRAMID_PALETTE_TOKENS,
  resolvePyramidPalette,
} from "../pyramidPalette"

describe("pyramidPalette", () => {
  it("maps every key to a --pyramid token", () => {
    for (const token of Object.values(PYRAMID_PALETTE_TOKENS)) {
      expect(token.startsWith("--pyramid-")).toBe(true)
    }
  })

  it("resolves through the injected resolver", () => {
    const palette = resolvePyramidPalette(() => 0x123456)
    expect(palette.sky).toBe(0x123456)
    expect(palette.ink).toBe(0x123456)
  })

  it("keeps the dedicated ink channel", () => {
    expect(PYRAMID_PALETTE_TOKENS.ink).toBe("--pyramid-ink")
  })
})
