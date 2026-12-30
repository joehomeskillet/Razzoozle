/**
 * Tests for the canvas HUD: entry factory plus the on-screen placement,
 * type size and contrast of the chips after the cover-fit scene transform.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Container } from "pixi.js"

import { ensureReadableColor, pixiContrastRatio } from "../color/contrast"
import { displayFontSize } from "../display-text"
import { PresenterHud, createDeepSeaHudEntries } from "../presenter-hud"
import { fitLogicalViewport } from "../viewport"

// Pixi measures Text through a real 2d canvas, which node does not have. The
// stand-in keeps the scene-graph behaviour and derives its size from the font.
vi.mock("pixi.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("pixi.js")>()
  class MeasuredText extends actual.Container {
    text: string
    style: { fontSize: number; fontFamily: string; fill: number; wordWrap?: boolean; wordWrapWidth?: number }
    constructor(options: { text: string; style: MeasuredText["style"] }) {
      super()
      this.text = options.text
      this.style = options.style
    }
    override get width() {
      // Like Rubik, the default "1" is narrower than the other digits.
      const ones = this.text.split("1").length - 1
      const width = (this.text.length - ones * 0.3) * this.style.fontSize * 0.55
      return this.style.wordWrap ? Math.min(width, this.style.wordWrapWidth!) : width
    }
    override get height() {
      return this.style.fontSize * 1.2
    }
  }
  return { ...actual, Text: MeasuredText }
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

  it("keeps the 0 % everyone has at the start of the race", () => {
    const entries = createDeepSeaHudEntries([
      { id: "p1", name: "Player", rank: 1, score: 0, progress: 0 },
    ])

    expect(entries[0]).toMatchObject({ score: 0, progress: 0 })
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

const NAMES = ["Maximiliane-Charlotte von Hohenberg", "Ben", "Cleo", "Dana"]

function raceEntries(
  names: string[],
  scoreOf: (index: number) => number,
  progress: number,
) {
  return createDeepSeaHudEntries(
    names.map((name, index) => ({
      id: String(index),
      name,
      rank: index + 1,
      score: scoreOf(index),
      progress,
    })),
  )
}

function mountDeepSeaHud(
  width: number,
  height: number,
  scoreOf: (index: number) => number = () => 12_345,
  progress = 0.5,
) {
  const scene = new Container()
  fitScene(scene, width, height)
  const hud = new PresenterHud({
    ...LOGICAL,
    bgColor: WATER_MID,
    textColor: ACCENT_CYAN,
    accentColor: ACCENT_CYAN,
    secondaryTextColor: LIGHT_RAY,
    maxEntries: 5,
    moreLabel: (count) => `und ${count} weitere`,
  })
  hud.mount(scene)
  hud.update(raceEntries(NAMES, scoreOf, progress))
  const chips = scene.getChildByLabel("presenter-hud-graphics", true)!
  const items = scene.getChildByLabel("presenter-hud-text", true)!
  return { hud, scene, root: scene.children[0]!, chips, items }
}

/** The texts of one HUD item: a name is one text, a number one per digit. */
function textsOf(item: Container): RenderedText[] {
  return (item.children.length > 0 ? item.children : [item]) as RenderedText[]
}

const isZeroSlash = (text: Container) => text.label === "hud-zero-slash"

/** What a HUD item reads, without the slashes drawn onto its zeros. */
function contentOf(item: Container): string {
  return textsOf(item)
    .filter((text) => !isZeroSlash(text))
    .map((text) => text.text)
    .join("")
}

/** Screen-space box of a HUD item, including the scene and HUD transforms. */
function screenBox(item: Container) {
  const boxes = textsOf(item).map((text) => {
    const { a: scale, tx, ty } = text.getGlobalTransform()
    return {
      left: tx,
      right: tx + text.width * scale,
      top: ty,
      bottom: ty + text.height * scale,
      fontSize: text.style.fontSize * scale,
    }
  })
  return {
    left: Math.min(...boxes.map((box) => box.left)),
    right: Math.max(...boxes.map((box) => box.right)),
    top: Math.min(...boxes.map((box) => box.top)),
    bottom: Math.max(...boxes.map((box) => box.bottom)),
    fontSize: Math.min(...boxes.map((box) => box.fontSize)),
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
    const { chips, items } = mountDeepSeaHud(width, height)

    const bounds = chips.getBounds()
    expect(bounds.minX).toBeGreaterThanOrEqual(0)
    expect(bounds.maxX).toBeLessThanOrEqual(width)
    // Below the presenter toolbar (--experience-safe-top: 4.75rem), less half of the border.
    expect(bounds.minY).toBeGreaterThanOrEqual(73.9)

    // Name, rank and "score · percent" for each of the four players.
    expect(items.children).toHaveLength(12)
    for (const item of items.children) {
      const box = screenBox(item)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(width)
      expect(box.fontSize).toBeGreaterThanOrEqual(displayFontSize(width, height) - 0.01)
      for (const text of textsOf(item)) {
        expect(text.style.fontFamily).toContain("Rubik Variable")
        expect(
          pixiContrastRatio(text.style.fill, WATER_MID),
        ).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it.each([
    [440, 956, 3],
    [820, 1180, 4],
    [1366, 768, 4],
    [1920, 1080, 4],
  ])("keeps race names readable at %ix%i in %i columns", (width, height, columns) => {
    const { hud, items } = mountDeepSeaHud(width, height)
    const names = ["DZ-Alessandra", "DZ-Ben", "DZ-Hans", "DZ-Iris"]
    hud.update(raceEntries(names, () => 12345, 0.75))
    const labels = names.map((name) => items.getChildByLabel(`hud-name-${name}`)!)
    expect(contentOf(labels[0]!)).toBe(names[0])
    expect(new Set(labels.map((label) => label.x)).size).toBe(columns)
    expect(new Set(labels.map((label) => label.y)).size).toBe(Math.ceil(4 / columns))
    hud.destroy()
  })

  it.each([1024, 1366, 1920])("names five players and counts the others at width %i", (width) => {
    const { hud, items } = mountDeepSeaHud(width, 768)
    const names = Array.from({ length: 20 }, (_, i) => `Child ${i}`)
    hud.update(raceEntries(names, () => 100, 0.5))
    const more = items.getChildByLabel("hud-overflow")!
    expect(more).toBeTruthy()
    expect(contentOf(more)).toBe("und 15 weitere")
    expect(items.children.filter((item) => item.label.startsWith("hud-name-")).map(contentOf)).toEqual(names.slice(0, 5))
    expect(items.getChildByLabel("hud-value-Child 4")!.y).toBe(items.getChildByLabel("hud-value-Child 0")!.y)
    expect(screenBox(more).left).toBeGreaterThan(screenBox(items.getChildByLabel("hud-score-progress-Child 4")!).right)
    hud.update(raceEntries(NAMES, () => 100, 0.5))
    expect(items.getChildByLabel("hud-overflow")).toBeFalsy()
    hud.destroy()
  })

  it.each([
    [1920, 1080, false],
    [1366, 768, false],
    [1024, 768, true],
    [390, 844, true],
  ])("shows points and percent of all five at %ix%i, on two lines: %s", (width, height, twoLines) => {
    const { hud, scene, chips, items } = mountDeepSeaHud(width, height)
    const names = Array.from({ length: 20 }, (_, i) => `Child ${i}`)
    hud.update(raceEntries(names, () => 12_345, 0.5))
    for (const name of names.slice(0, 5)) {
      const [rank, points, percent] = ["value", "score-progress", "score-percent"].map((part) => items.getChildByLabel(`hud-${part}-${name}`))
      expect(contentOf(points!)).toBe(twoLines ? "12345" : "12345 · 50%")
      expect(screenBox(rank!).right).toBeLessThan(screenBox(points!).left)
      expect(Boolean(percent)).toBe(twoLines)
      if (!percent) continue
      expect(contentOf(percent)).toBe("50%")
      expect(screenBox(percent).top).toBeGreaterThanOrEqual(screenBox(points!).bottom - 0.01)
      expect(screenBox(percent).right).toBeCloseTo(screenBox(points!).right)
      expect(screenBox(items.getChildByLabel(`hud-name-${name}`)!).bottom).toBeLessThanOrEqual(screenBox(points!).top)
    }
    // The first lane starts below the taller chips.
    expect(hud.bottom() * scene.scale.y + scene.y).toBeGreaterThanOrEqual(chips.getBounds().maxY - 1)
    hud.destroy()
  })

  it("gives the name its own line above rank and score", () => {
    const { items } = mountDeepSeaHud(1366, 768)
    const [name, rank, detail] = ["name", "value", "score-progress"].map((part) =>
      screenBox(items.getChildByLabel(`hud-${part}-Ben`)!))

    expect(name!.bottom).toBeLessThanOrEqual(Math.min(rank!.top, detail!.top))
    expect(rank!.right).toBeLessThan(detail!.left)
  })

  it("keeps digits in equal cells when the score changes", () => {
    const digitCentres = (score: number) => {
      const { items } = mountDeepSeaHud(1920, 1080, () => score)
      return textsOf(items.getChildByLabel("hud-score-progress-Ben")!)
        .filter((text) => !isZeroSlash(text))
        .map((text) => text.x + text.width / 2)
    }

    const narrow = digitCentres(11_111)
    expect(narrow).toHaveLength(9) // "11111", " · ", "50", "%"
    digitCentres(80_808).forEach((centre, index) => {
      expect(centre).toBeCloseTo(narrow[index]!, 5)
    })
  })

  it("puts a slash in the centre of every zero", () => {
    const { items } = mountDeepSeaHud(1920, 1080, () => 1_050)
    const texts = textsOf(items.getChildByLabel("hud-score-progress-Ben")!)
    const centresOf = (matches: (text: RenderedText) => boolean) =>
      texts.filter(matches).map((text) => text.x + text.width / 2)

    const zeros = centresOf((text) => text.text === "0")
    const slashes = centresOf(isZeroSlash)
    expect(zeros).toHaveLength(3) // "1050 · 50%"
    expect(slashes).toHaveLength(3)
    slashes.forEach((centre, index) => {
      expect(centre).toBeCloseTo(zeros[index]!, 5)
    })
    // Without the spaces Pixi crops and shifts the overhanging glyph.
    for (const slash of texts.filter(isZeroSlash)) {
      expect(slash.text).toBe(" \u2044 ")
    }
  })

  it("shows score and progress at the start of the race", () => {
    const { items } = mountDeepSeaHud(1920, 1080, () => 0, 0)

    expect(contentOf(items.getChildByLabel("hud-score-progress-Ben")!)).toBe(
      "0 · 0%",
    )
  })

  describe("while Rubik is loading", () => {
    const fontsOf = (items: Container) => [
      ...new Set(
        items.children.flatMap((item) =>
          textsOf(item).map((text) => text.style.fontFamily),
        ),
      ),
    ]
    const mountWithFontLoading = () => {
      let resolve = () => {}
      let reject = () => {}
      const loading = new Promise<void>((onLoad, onError) => {
        resolve = onLoad
        reject = () => onError(new Error("offline"))
      })
      const load = vi.fn((_font: string, _text: string) => loading)
      vi.stubGlobal("document", {
        createElement: () => ({ getContext: () => ({}) }),
        fonts: { load },
      })
      return { loading, resolve, reject, load, ...mountDeepSeaHud(1920, 1080) }
    }

    it("shows the standings in the fallback font, then in Rubik", async () => {
      const { loading, resolve, items } = mountWithFontLoading()
      expect(items.children).toHaveLength(12)
      expect(contentOf(items.getChildByLabel("hud-name-Ben")!)).toBe("Ben")
      expect(contentOf(items.getChildByLabel("hud-value-Ben")!)).toBe("2")
      expect(contentOf(items.getChildByLabel("hud-score-progress-Ben")!)).toBe(
        "12345 · 50%",
      )
      expect(fontsOf(items)).toEqual(["sans-serif"])

      resolve()
      await loading
      expect(items.children).toHaveLength(12)
      expect(fontsOf(items)).toEqual(["Rubik Variable, sans-serif"])
    })

    it("loads Rubik for the visible name text when a new script enters the ranking", async () => {
      const { hud, loading, resolve, load, items } = mountWithFontLoading()
      expect(load).toHaveBeenLastCalledWith(
        expect.stringContaining("Rubik Variable"),
        expect.stringContaining("Ben"),
      )
      resolve()
      await loading

      const names = ["Ірина", "Lea", ...NAMES]
      hud.update(raceEntries(names, () => 0, 0))
      expect(load).toHaveBeenCalledTimes(2)
      expect(load).toHaveBeenLastCalledWith(
        expect.stringContaining("Rubik Variable"),
        expect.stringContaining("Ірина"),
      )
      expect(load.mock.lastCall?.[1]).not.toContain("Dana")
      expect(fontsOf(items)).toEqual(["sans-serif"])
      await loading
      expect(fontsOf(items)).toEqual(["Rubik Variable, sans-serif"])

      hud.update(raceEntries(names, () => 24, 0.5))
      expect(load).toHaveBeenCalledTimes(2)
    })

    it("keeps the fallback font when Rubik fails", async () => {
      const { loading, reject, items } = mountWithFontLoading()
      reject()
      await loading.catch(() => {})

      expect(items.children).toHaveLength(12)
      expect(fontsOf(items)).toEqual(["sans-serif"])
    })
  })

  it("clears the first fish lane when there is no floating toolbar", () => {
    const { root, chips } = mountDeepSeaHud(1334, 668)
    const Canvas = class {
      closest() { return { querySelectorAll: () => [] } }
    }
    vi.stubGlobal("HTMLCanvasElement", Canvas)
    root.onRender!({ canvas: new Canvas() } as never)
    // The name above the fish in the first lane starts at 113px.
    expect(chips.getBounds().maxY).toBeLessThan(113)
  })

  it("follows the lowest top overlay relative to the canvas on the next frame", () => {
    const { root, chips } = mountDeepSeaHud(1024, 768)
    let bannerBottom = 184
    const Canvas = class {
      closest() {
        return {
          querySelectorAll: () => [
            { getBoundingClientRect: () => ({ bottom: 148, height: 100 }) },
            { getBoundingClientRect: () => ({ bottom: bannerBottom, height: 36 }) },
          ],
        }
      }
      getBoundingClientRect() {
        return { top: 48 }
      }
    }
    vi.stubGlobal("HTMLCanvasElement", Canvas)
    const renderer = { canvas: new Canvas() } as never

    root.onRender!(renderer)
    expect(chips.getBounds().minY).toBeGreaterThan(184 - 48)

    bannerBottom = 214
    root.onRender!(renderer)
    expect(chips.getBounds().minY).toBeGreaterThan(214 - 48)
  })

  /** A canvas inside GameWrapper with the given data-audience. */
  function renderFor(audience: "display" | "presenter", root: Container) {
    const stage = { querySelectorAll: () => [] }
    const Canvas = class {
      closest(selector: string) {
        return selector.includes('"display"') && audience !== "display" ? null : stage
      }
    }
    vi.stubGlobal("HTMLCanvasElement", Canvas)
    root.onRender!({ canvas: new Canvas(), resolution: 1 } as never)
  }

  it.each([
    [1280, 720],
    [1920, 1080],
    [3840, 2160],
    [1600, 1200],
  ])("fills 3.4% of a display at %ix%i and gives a long name the first line", (width, height) => {
    const { root, items, hud } = mountDeepSeaHud(width, height)
    // More than five players, so the chips are at their narrowest.
    hud.update(raceEntries(["DZ-Harald Zimmermann", ...NAMES, "Elif"], () => 12_345, 1))
    renderFor("display", root)
    const name = items.getChildByLabel("hud-name-DZ-Harald Zimmermann")!
    const detail = items.getChildByLabel("hud-score-progress-DZ-Harald Zimmermann")!
    expect(contentOf(name)).toBe("DZ-Harald Zimmermann")
    expect(screenBox(name).bottom).toBeLessThanOrEqual(screenBox(detail).top)
    for (const item of items.children) {
      expect(screenBox(item).fontSize).toBeGreaterThanOrEqual(0.0339 * height)
    }
  })

  it("shows the host the race as large as the paired screen", () => {
    const { root, items } = mountDeepSeaHud(3840, 2160)
    renderFor("presenter", root)
    expect(screenBox(items.getChildByLabel("hud-name-Ben")!).fontSize).toBeCloseTo(displayFontSize(3840, 2160))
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
