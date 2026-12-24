/**
 * Tests for the canvas HUD: entry factories plus the on-screen placement,
 * type size and contrast of the chips after the cover-fit scene transform.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Container } from "pixi.js"

import {
  PresenterHud,
  createGardenHudEntries,
  createDeepSeaHudEntries,
  ensureReadableColor,
  pixiContrastRatio,
} from "../presenter-hud"
import { fitLogicalViewport } from "../viewport"

// Pixi measures Text through a real 2d canvas, which node does not have. The
// stand-in keeps the scene-graph behaviour and derives its size from the font.
vi.mock("pixi.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("pixi.js")>()
  class MeasuredText extends actual.Container {
    text: string
    style: { fontSize: number; fontFamily: string; fill: number }
    constructor(options: { text: string; style: MeasuredText["style"] }) {
      super()
      this.text = options.text
      this.style = options.style
    }
    override get width() {
      return this.text.length * this.style.fontSize * 0.55
    }
    override get height() {
      return this.style.fontSize * 1.2
    }
  }
  return { ...actual, Text: MeasuredText }
})

describe("createGardenHudEntries", () => {
  it("maps teams to HudEntry with growth stage as value", () => {
    const teams = [
      { name: "Team A", growthStage: 3 },
      { name: "Team B", growthStage: 5 },
    ]
    const entries = createGardenHudEntries(teams)

    expect(entries).toHaveLength(2)
    // Note: sorted by growth stage descending, so Team B (5) comes first
    expect(entries[0]).toMatchObject({
      label: "Team B",
      value: 5,
      id: "Team B",
    })
    expect(entries[1]).toMatchObject({
      label: "Team A",
      value: 3,
      id: "Team A",
    })
  })

  it("sorts teams by growth stage descending", () => {
    const teams = [
      { name: "Slow", growthStage: 1 },
      { name: "Fast", growthStage: 5 },
      { name: "Medium", growthStage: 3 },
    ]
    const entries = createGardenHudEntries(teams)

    expect(entries[0]!.label).toBe("Fast")
    expect(entries[1]!.label).toBe("Medium")
    expect(entries[2]!.label).toBe("Slow")
  })
})

describe("createDeepSeaHudEntries", () => {
  it("maps players to HudEntry with rank and progress", () => {
    const players = [
      { id: "p1", name: "Alice", rank: 1, score: 100, progress: 0.5 },
      { id: "p2", name: "Bob", rank: 2, score: 80, progress: 0.3 },
    ]
    const entries = createDeepSeaHudEntries(players)

    expect(entries).toHaveLength(2)
    // Sorted by rank ascending, so rank 1 comes first
    expect(entries[0]).toMatchObject({
      label: "Alice",
      value: 1,
      score: 100,
      progress: 50,
    })
    expect(entries[1]).toMatchObject({
      label: "Bob",
      value: 2,
      score: 80,
      progress: 30,
    })
  })

  it("converts progress fraction to percent", () => {
    const players = [
      { id: "p1", name: "Player", rank: 1, progress: 0.75 },
    ]
    const entries = createDeepSeaHudEntries(players)

    expect(entries[0]!.progress).toBe(75)
  })

  it("handles missing progress gracefully", () => {
    const players = [
      { id: "p1", name: "Player", rank: 1, score: 100 },
    ]
    const entries = createDeepSeaHudEntries(players)

    expect(entries[0]!.progress).toBeUndefined()
  })

  it("sorts players by rank ascending", () => {
    const players = [
      { id: "p1", name: "Third", rank: 3 },
      { id: "p2", name: "First", rank: 1 },
      { id: "p3", name: "Second", rank: 2 },
    ]
    const entries = createDeepSeaHudEntries(players)

    expect(entries[0]!.label).toBe("First")
    expect(entries[1]!.label).toBe("Second")
    expect(entries[2]!.label).toBe("Third")
  })
})

const LOGICAL = { width: 1920, height: 1080 }
/** Deep-sea scene colors (index.css --deep-sea-*), as TrenchScene passes them. */
const WATER_MID = 0x16324f
const ACCENT_CYAN = 0x3ddad7
const LIGHT_RAY = 0x2e6f8e

interface RenderedText extends Container {
  text: string
  style: { fontSize: number; fontFamily: string; fill: number }
}

function fitScene(scene: Container, width: number, height: number): void {
  const fit = fitLogicalViewport(width, height, LOGICAL.width, LOGICAL.height)
  scene.scale.set(fit.scale)
  scene.position.set(fit.offsetX, fit.offsetY)
}

function mountDeepSeaHud(width: number, height: number) {
  const scene = new Container()
  fitScene(scene, width, height)
  const hud = new PresenterHud({
    sceneName: "deepSea",
    ...LOGICAL,
    bgColor: WATER_MID,
    textColor: ACCENT_CYAN,
    accentColor: ACCENT_CYAN,
    secondaryTextColor: LIGHT_RAY,
  })
  hud.mount(scene)
  hud.update(
    createDeepSeaHudEntries(
      ["Maximiliane-Charlotte von Hohenberg", "Ben", "Cleo", "Dana"].map(
        (name, index) => ({
          id: name,
          name,
          rank: index + 1,
          score: 12_345,
          progress: 0.5,
        }),
      ),
    ),
  )
  const chips = scene.getChildByLabel("presenter-hud-graphics", true)!
  const texts = scene.getChildByLabel("presenter-hud-text", true)!
    .children as RenderedText[]
  return { scene, root: scene.children[0]!, chips, texts }
}

/** Screen-space box of a text, including the scene and HUD transforms. */
function screenBox(text: RenderedText) {
  const { a: scale, tx, ty } = text.getGlobalTransform()
  return {
    left: tx,
    right: tx + text.width * scale,
    top: ty,
    bottom: ty + text.height * scale,
    fontSize: text.style.fontSize * scale,
  }
}

describe("PresenterHud on screen", () => {
  beforeEach(() => {
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => ({}) }),
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    [1920, 1080],
    [1366, 768],
    [1280, 800],
    [1024, 768],
    [3840, 2160],
  ])("keeps every chip visible and readable at %ix%i", (width, height) => {
    const { chips, texts } = mountDeepSeaHud(width, height)

    const bounds = chips.getBounds()
    expect(bounds.minX).toBeGreaterThanOrEqual(0)
    expect(bounds.maxX).toBeLessThanOrEqual(width)
    // Below the presenter toolbar (--experience-safe-top: 4.75rem).
    expect(bounds.minY).toBeGreaterThanOrEqual(75)

    // Name, rank and "score · percent" for each of the four players.
    expect(texts).toHaveLength(12)
    for (const text of texts) {
      const box = screenBox(text)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(width)
      expect(box.fontSize).toBeGreaterThanOrEqual(17.99)
      expect(text.style.fontFamily).toContain("Rubik Variable")
      expect(
        pixiContrastRatio(text.style.fill, WATER_MID),
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("shortens long names instead of running into the score", () => {
    const { texts } = mountDeepSeaHud(1024, 768)
    const name = texts.find((text) => text.label.startsWith("hud-name-Max"))!
    const detail = texts.find((text) =>
      text.label.startsWith("hud-score-progress-Max"),
    )!

    expect(name.text).toMatch(/^Max.*…$/)
    expect(screenBox(name).right).toBeLessThan(screenBox(detail).left)
  })

  it("stacks rank and score without overlap", () => {
    const { texts } = mountDeepSeaHud(1366, 768)
    const rank = texts.find((text) => text.label === "hud-value-Ben")!
    const detail = texts.find((text) => text.label === "hud-score-progress-Ben")!

    expect(screenBox(rank).bottom).toBeLessThanOrEqual(screenBox(detail).top)
  })

  it("follows a resize on the next rendered frame", () => {
    const { scene, root, chips } = mountDeepSeaHud(1920, 1080)
    fitScene(scene, 1024, 768)
    root.onRender!({} as never)

    const bounds = chips.getBounds()
    expect(bounds.minX).toBeGreaterThanOrEqual(0)
    expect(bounds.maxX).toBeLessThanOrEqual(1024)
  })
})

describe("ensureReadableColor", () => {
  it("leaves colors alone that already pass", () => {
    expect(ensureReadableColor(ACCENT_CYAN, WATER_MID)).toBe(ACCENT_CYAN)
  })

  it.each([
    ["deep-sea light ray on dark water", LIGHT_RAY, WATER_MID],
    ["garden foreground on cloud", 0x59832c, 0xfefbf2],
    ["identical colors", 0x808080, 0x808080],
  ])("lifts %s to WCAG AA", (_name, color, background) => {
    expect(pixiContrastRatio(color, background)).toBeLessThan(4.5)
    expect(
      pixiContrastRatio(ensureReadableColor(color, background), background),
    ).toBeGreaterThanOrEqual(4.5)
  })
})
