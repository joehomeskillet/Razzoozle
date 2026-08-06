import { describe, it, expect } from "vitest"

import {
  bakeSvgForPixi,
  ensureSvgIntrinsicSize,
  hexToCssColor,
  normalizeSvgViewBox,
  parseSvgViewBox,
  targetRasterSize,
  toDataUri,
} from "../svg-bake"
import {
  FLOWER_BATTLE_RASTER_BUDGET,
  FLOWER_BATTLE_TOKEN_MAP,
  PYRAMID_RASTER_BUDGET,
  PYRAMID_TOKEN_MAP,
} from "../configs"

describe("svg-bake", () => {
  describe("hexToCssColor", () => {
    it("converts hex values to CSS color strings", () => {
      expect(hexToCssColor(0xff0000)).toBe("#ff0000")
      expect(hexToCssColor(0x00ff00)).toBe("#00ff00")
      expect(hexToCssColor(0x0000ff)).toBe("#0000ff")
      expect(hexToCssColor(0xffffff)).toBe("#ffffff")
    })

    it("pads with leading zeros", () => {
      expect(hexToCssColor(0x000001)).toBe("#000001")
      expect(hexToCssColor(0x0f0f0f)).toBe("#0f0f0f")
    })

    it("clamps to 24-bit range", () => {
      // 0x1000000 exceeds 24-bit, clamps to 0xffffff
      expect(hexToCssColor(0x1000000)).toBe("#ffffff")
      // Negative clamps to 0
      expect(hexToCssColor(-1)).toBe("#000000")
    })
  })

  describe("parseSvgViewBox", () => {
    it("parses valid viewBox", () => {
      const result = parseSvgViewBox(
        `<svg viewBox="0 0 100 200"></svg>`
      )
      expect(result).toEqual({ minX: 0, minY: 0, width: 100, height: 200 })
    })

    it("handles negative origins", () => {
      const result = parseSvgViewBox(
        `<svg viewBox="-50 -100 200 300"></svg>`
      )
      expect(result).toEqual({ minX: -50, minY: -100, width: 200, height: 300 })
    })

    it("returns null for missing viewBox", () => {
      expect(parseSvgViewBox(`<svg></svg>`)).toBeNull()
    })

    it("returns null for invalid dimensions", () => {
      expect(parseSvgViewBox(`<svg viewBox="0 0 0 100"></svg>`)).toBeNull()
      expect(parseSvgViewBox(`<svg viewBox="0 0 100 -50"></svg>`)).toBeNull()
    })

    it("handles quoted and single-quoted viewBox", () => {
      const dq = parseSvgViewBox(`<svg viewBox="10 20 30 40"></svg>`)
      const sq = parseSvgViewBox(`<svg viewBox='10 20 30 40'></svg>`)
      expect(dq).toEqual(sq)
    })
  })

  describe("normalizeSvgViewBox", () => {
    it("leaves positive viewBox unchanged", () => {
      const svg = `<svg viewBox="0 0 100 200"><rect/></svg>`
      expect(normalizeSvgViewBox(svg)).toBe(svg)
    })

    it("normalizes negative origin with translate wrapper", () => {
      const svg = `<svg viewBox="-50 -100 200 300"><rect/></svg>`
      const result = normalizeSvgViewBox(svg)
      expect(result).toContain(`viewBox="0 0 200 300"`)
      expect(result).toContain(`translate(50 100)`)
    })
  })

  describe("ensureSvgIntrinsicSize", () => {
    it("adds width and height to SVG", () => {
      const svg = `<svg viewBox="0 0 100 200"><rect/></svg>`
      const result = ensureSvgIntrinsicSize(svg, 100, 200)
      expect(result).toContain(`width="100"`)
      expect(result).toContain(`height="200"`)
    })

    it("replaces existing width/height", () => {
      const svg = `<svg width="50" height="100" viewBox="0 0 100 200"><rect/></svg>`
      const result = ensureSvgIntrinsicSize(svg, 200, 400)
      expect(result).toContain(`width="200"`)
      expect(result).toContain(`height="400"`)
      expect(result).not.toContain(`width="50"`)
    })

    it("enforces minimum 1×1", () => {
      const svg = `<svg></svg>`
      const result = ensureSvgIntrinsicSize(svg, 0, -10)
      expect(result).toContain(`width="1"`)
      expect(result).toContain(`height="1"`)
    })
  })

  describe("bakeSvgForPixi", () => {
    it("removes HTML comments", () => {
      const svg = `<!-- Comment --><svg><rect/></svg>`
      const result = bakeSvgForPixi(svg, { fill: "#ff0000", ink: "#000000" })
      expect(result).not.toContain("<!--")
    })

    it("replaces CSS variables with provided colors (Flower Battle)", () => {
      const svg = `<svg><rect fill="var(--flower-battle-sky)"/></svg>`
      const result = bakeSvgForPixi(
        svg,
        { fill: "#7a9db6", ink: "#2d1f0f" },
        FLOWER_BATTLE_TOKEN_MAP
      )
      // Token map maps --flower-battle-sky to #7a9db6, so it should replace
      expect(result).toContain("#7a9db6")
    })

    it("replaces CSS variables with fallback variants", () => {
      const svg = `<svg><rect fill="var(--flower-battle-sky, #fallback)"/></svg>`
      const result = bakeSvgForPixi(
        svg,
        { fill: "#7a9db6", ink: "#2d1f0f" },
        FLOWER_BATTLE_TOKEN_MAP
      )
      expect(result).toContain("#7a9db6")
      expect(result).not.toContain("fallback")
    })

    it("replaces currentColor with fill", () => {
      const svg = `<svg><rect fill="currentColor"/></svg>`
      const result = bakeSvgForPixi(svg, {
        fill: "#ff0000",
        ink: "#000000",
      })
      expect(result).toContain("#ff0000")
      expect(result).not.toContain("currentColor")
    })

    it("uses different token maps for different experiences", () => {
      const flbSvg = `<svg><rect fill="var(--flower-battle-sky)"/></svg>`
      const pyrSvg = `<svg><rect fill="var(--pyramid-sky)"/></svg>`

      const flbResult = bakeSvgForPixi(
        flbSvg,
        { fill: "#7a9db6", ink: "#2d1f0f" },
        FLOWER_BATTLE_TOKEN_MAP
      )
      const pyrResult = bakeSvgForPixi(
        pyrSvg,
        { fill: "#7fd4c5", ink: "#2b1a12" },
        PYRAMID_TOKEN_MAP
      )
      // Both should have replaced their own tokens
      expect(flbResult).not.toContain("var(--flower-battle-sky)")
      expect(pyrResult).not.toContain("var(--pyramid-sky)")
    })

    it("normalizes negative viewBox as side effect", () => {
      const svg = `<svg viewBox="-50 -50 100 100"><rect/></svg>`
      const result = bakeSvgForPixi(svg, { fill: "#ff0000", ink: "#000000" })
      expect(result).toContain(`viewBox="0 0 100 100"`)
      expect(result).toContain("translate(50 50)")
    })
  })

  describe("targetRasterSize", () => {
    it("returns fixed size when specified", () => {
      const vb = { minX: 0, minY: 0, width: 100, height: 200 }
      const result = targetRasterSize("plant_stem_01", vb, FLOWER_BATTLE_RASTER_BUDGET)
      expect(result).toEqual({ width: 256, height: 512 })
    })

    it("scales to maxSide when no fixed size", () => {
      const vb = { minX: 0, minY: 0, width: 100, height: 100 }
      // bg_tree_ should scale to 280*3 = 840
      const result = targetRasterSize("bg_tree_01", vb, FLOWER_BATTLE_RASTER_BUDGET)
      const expectedMaxSide = Math.min(280 * 3, 2048)
      const expectedSize = expectedMaxSide
      expect(result.width).toBe(expectedSize)
      expect(result.height).toBe(expectedSize)
    })

    it("preserves aspect ratio", () => {
      const vb = { minX: 0, minY: 0, width: 200, height: 100 }
      const result = targetRasterSize("bg_tree_01", vb, FLOWER_BATTLE_RASTER_BUDGET)
      const ratio = vb.width / vb.height
      const resultRatio = result.width / result.height
      expect(Math.abs(ratio - resultRatio)).toBeLessThan(0.01)
    })

    it("uses pyramid budget when provided", () => {
      const vb = { minX: 0, minY: 0, width: 100, height: 100 }
      const result = targetRasterSize(
        "pyramid_stone",
        vb,
        PYRAMID_RASTER_BUDGET
      )
      // Should match pyramid_ rule
      expect(result).toBeDefined()
      expect(result.width).toBeGreaterThan(0)
      expect(result.height).toBeGreaterThan(0)
    })

    it("matches longest pattern first", () => {
      const vb = { minX: 0, minY: 0, width: 100, height: 100 }
      // plant_head_ should match before generic plant_
      const result = targetRasterSize(
        "plant_head_round",
        vb,
        FLOWER_BATTLE_RASTER_BUDGET
      )
      expect(result).toEqual({ width: 512, height: 512 })
    })
  })

  describe("toDataUri", () => {
    it("encodes SVG as data URI", () => {
      const svg = `<svg><rect/></svg>`
      const result = toDataUri(svg)
      expect(result).toMatch(/^data:image\/svg\+xml;charset=utf-8,/)
      expect(result).toContain(encodeURIComponent(svg))
    })

    it("handles special characters", () => {
      const svg = `<svg><text>Café</text></svg>`
      const result = toDataUri(svg)
      expect(result).toContain(encodeURIComponent("Café"))
    })
  })

  describe("integration: Flower Battle → Pyramid migration", () => {
    it("FLB token map produces correct colors", () => {
      const svg = `<svg><rect fill="var(--flower-battle-sky)"/></svg>`
      const result = bakeSvgForPixi(
        svg,
        { fill: "#7a9db6", ink: "#2d1f0f" },
        FLOWER_BATTLE_TOKEN_MAP
      )
      expect(result).not.toContain("var(--flower-battle")
    })

    it("Pyramid token map is usable (placeholder)", () => {
      const svg = `<svg><rect fill="var(--pyramid-sky)"/></svg>`
      const result = bakeSvgForPixi(
        svg,
        { fill: "#7fd4c5", ink: "#2b1a12" },
        PYRAMID_TOKEN_MAP
      )
      expect(result).not.toContain("var(--pyramid-sky)")
      expect(result).toContain("#7fd4c5")
    })
  })
})
