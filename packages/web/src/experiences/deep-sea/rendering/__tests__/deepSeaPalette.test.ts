import { describe, expect, it } from "vitest"

import {
  DEEP_SEA_PALETTE_TOKENS,
  resolveDeepSeaPalette,
} from "../deepSeaPalette"

describe("deepSeaPalette", () => {
  it("maps every key to a --deep-sea token", () => {
    for (const token of Object.values(DEEP_SEA_PALETTE_TOKENS)) {
      expect(token.startsWith("--deep-sea-")).toBe(true)
    }
  })

  it("resolves through the injected resolver", () => {
    const palette = resolveDeepSeaPalette(() => 0x123456)
    expect(palette.waterTop).toBe(0x123456)
    expect(palette.ink).toBe(0x123456)
  })

  it("keeps the dedicated ink channel", () => {
    expect(DEEP_SEA_PALETTE_TOKENS.ink).toBe("--deep-sea-ink")
  })
})
