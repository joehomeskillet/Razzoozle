import { relativeLuminance, hexToRgb } from "@razzoozle/web/features/manager/components/console/contrast"
import { describe, expect, it } from "vitest"

import { effectiveMainColor, MAIN_TONES } from "./mainColor"

const contrastToWhite = (hex: string) => 1.05 / (relativeLuminance(hexToRgb(hex)!) + 0.05)

describe("effectiveMainColor", () => {
  it("darkens #FFCC5E until white text has 7:1", () => {
    const { hex, darkened } = effectiveMainColor("#FFCC5E")
    expect(darkened).toBe(true)
    expect(contrastToWhite(hex)).toBeGreaterThanOrEqual(7)
    // Not further than needed: one percent lighter is too light.
    const { r, g, b } = hexToRgb(hex)!
    expect(contrastToWhite(`#${[r, g, b].map((channel, i) =>
      Math.ceil(channel + [0xff, 0xcc, 0x5e][i]! / 100).toString(16).padStart(2, "0")).join("")}`)).toBeLessThan(7)
  })

  it("keeps #004F52 and every tone on offer", () => {
    expect(effectiveMainColor("#004F52")).toEqual({ hex: "#004F52", darkened: false })
    for (const { hex } of MAIN_TONES) expect(effectiveMainColor(hex)).toEqual({ hex, darkened: false })
  })
})
