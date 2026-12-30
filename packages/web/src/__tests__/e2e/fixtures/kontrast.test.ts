import { describe, expect, it } from "vitest"
import { contrastRatio } from "../../../features/manager/components/console/contrast"
import { MIN_CONTRAST, MIN_STAGE_PX, rateSamples, type SampledText } from "./kontrast"

const packRgb = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b

describe("rateSamples", () => {
  it("delegates WCAG ratio checks to contrastRatio including alpha blending", () => {
    const black = [0, 0, 0, 1]
    const translucentBlack = [0, 0, 0, 0.5]
    const whiteGround = packRgb(255, 255, 255)
    const subtleGrayGround = packRgb(112, 112, 112)

    const samples: SampledText[] = [
      {
        text: "Good contrast",
        where: "h1",
        color: black,
        grounds: [[whiteGround, 10]],
      },
      {
        text: "Translucent fails",
        where: "p",
        color: translucentBlack,
        grounds: [[whiteGround, 10]],
      },
      {
        text: "Gray fails",
        where: "span",
        color: black,
        grounds: [[subtleGrayGround, 10]],
      },
    ]

    const result = rateSamples(samples, MIN_CONTRAST, MIN_STAGE_PX)
    expect(result.texts).toEqual(["Good contrast", "Translucent fails", "Gray fails"])
    expect(result.findings).toEqual([
      {
        kind: "contrast",
        value: Math.round(contrastRatio({ r: 127.5, g: 127.5, b: 127.5 }, { r: 255, g: 255, b: 255 }) * 100) / 100,
        text: "Translucent fails",
        where: "p",
        color: "#808080",
        ground: "#ffffff",
      },
      {
        kind: "contrast",
        value: Math.round(contrastRatio("#000000", "#707070") * 100) / 100,
        text: "Gray fails",
        where: "span",
        color: "#000000",
        ground: "#707070",
      },
    ])
  })

  it("evaluates the worst tenth of sampled pixels and stage size threshold", () => {
    const whiteText = [255, 255, 255, 1]
    const darkGround = packRgb(12, 49, 73) // #0c3149
    const midGround = packRgb(180, 180, 180) // low contrast against white

    // 20 pixels total -> Math.ceil(20 / 10) - 1 = index 1 (0-based), so 2 bad pixels surface at worst tenth.
    const samples: SampledText[] = [
      {
        text: "Tiny stage text",
        where: "stage-label",
        color: whiteText,
        size: 25.9,
        grounds: [
          [darkGround, 18],
          [midGround, 2],
        ],
      },
      {
        text: "Empty sample",
        where: "hidden",
        color: whiteText,
        grounds: [],
      },
    ]

    const result = rateSamples(samples, MIN_CONTRAST, MIN_STAGE_PX)
    expect(result.texts).toEqual(["Tiny stage text"])
    expect(result.findings).toEqual([
      {
        kind: "contrast",
        value: Math.round(contrastRatio("#ffffff", "#b4b4b4") * 100) / 100,
        text: "Tiny stage text",
        where: "stage-label",
        color: "#ffffff",
        ground: "#b4b4b4",
      },
      {
        kind: "size",
        value: 25.9,
        text: "Tiny stage text",
        where: "stage-label",
        color: "#ffffff",
        ground: "#b4b4b4",
      },
    ])
  })

  it("checks contrast using unrounded RGB channels before hex rounding", () => {
    // 0.534 black on #fefefe blends to 118.364 -> #767676.
    // Rounded #767676 on #fefefe passes (4.504:1), while unrounded 118.364 fails (4.48:1).
    expect(contrastRatio("#767676", "#fefefe")).toBeGreaterThanOrEqual(MIN_CONTRAST)

    const result = rateSamples(
      [
        {
          text: "Boundary text",
          where: "p",
          color: [0, 0, 0, 0.534],
          grounds: [[packRgb(254, 254, 254), 10]],
        },
      ],
      MIN_CONTRAST,
      MIN_STAGE_PX,
    )

    expect(result.findings).toEqual([
      {
        kind: "contrast",
        value: 4.48,
        text: "Boundary text",
        where: "p",
        color: "#767676",
        ground: "#fefefe",
      },
    ])
  })
})
