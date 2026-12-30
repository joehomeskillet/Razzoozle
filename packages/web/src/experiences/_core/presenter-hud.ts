/**
 * Unified Presenter HUD component (WP-1 Presenter-HUD / Issue #1380).
 *
 * The standings strip of the deep sea: name, rank, score and progress.
 * Pyramid and garden have no canvas strip: their standings are HTML
 * (PyramidPresenterHud, PlantTeamCard).
 *
 * Uses Graphics for pill backgrounds + Pixi v8 Text for labels/values.
 * Mounted into the scene's `layer-presenter-hud` (empty Container in all scenes).
 *
 * Pattern: Payload (snapshot data) → Store (internal HUD state) →
 * Render (Graphics + Text objects on layer).
 */

import { Container, Graphics, Matrix, Text } from "pixi.js"

import { ensureReadableColor } from "./color/contrast"
import { FALLBACK_FONT, FONT_FAMILY, wallFontSize } from "./display-text"
import { computeVisibleLogicalRect } from "./viewport"

/** One chip of the strip. */
export interface HudEntry {
  /** Player name. */
  label: string
  /** Rank. */
  value: number
  /** Optional player identifier. */
  id?: string
  /** Optional progress percent (0–100), e.g. Deep-Sea race completion. */
  progress?: number
  /** Optional score (for Deep-Sea feature parity). */
  score?: number
}

/** The scene knows its palette, viewport, and how to format entries. */
export interface PresenterHudConfig {
  /** Viewport width (logical px). */
  width: number
  /** Viewport height (logical px). */
  height: number
  /** Background color (from scene palette). */
  bgColor: number
  /**
   * Primary line (name + rank/value) — brightest readable palette color
   * for the chip background (WP-15 / #1380 hierarchy).
   */
  textColor: number
  /**
   * Border / decorative accent. Not used for primary body text.
   * May be brighter than secondaryTextColor (e.g. deep-sea cyan stroke).
   */
  accentColor: number
  /**
   * Secondary line (score · percent). One step darker than textColor so
   * hierarchy stays primary > secondary in brightness. Defaults to
   * textColor when omitted.
   */
  secondaryTextColor?: number
  /** Maximum entries to display (4 by default). */
  maxEntries?: number
  /** The text for everyone beyond `maxEntries`. */
  moreLabel?: (count: number) => string
  /** Optional printf-style value label (scenes pass for diagnostics; unused by draw). */
  valueFormat?: string
}

/** Chip metrics in CSS px — see PresenterHud.placeRoot for the scale. */
const CHIP_WIDTH = 280
/** Five names and the count share one line even on a 1024px projector. */
const MIN_CHIP_WIDTH = 104
/** Room for "weitere" below its number. */
const MORE_WIDTH = 72
const CHIP_HEIGHT = 56
const CHIP_GAP = 6
const CHIP_PADDING = 5
const CHIP_LINE_INSET = 5
/** A name that is too long takes more lines before it gets an ellipsis. */
const NAME_LINE_HEIGHT = 20
const MAX_NAME_LINES = 3
/** Chip units. The strip scales them for the last row of the classroom. */
const FONT_SIZE = 18
/**
 * Fraction slash: as tall as the digits, so centred on a zero it gives the
 * slashed zero of design.md §4. Rubik has no OpenType `zero` feature. The
 * slash overhangs its advance; the spaces keep Pixi from cropping or shifting it.
 */
const ZERO_SLASH = " \u2044 "

/**
 * Screen inset in CSS px, mirroring the `--experience-safe-left/top` defaults
 * (0.75rem / 4.75rem): below the presenter toolbar.
 */
const SAFE_LEFT = 12
const SAFE_TOP = 76
const TOP_OVERLAYS = [
  '[data-toolbar-variant="overlay"]',
  '[data-testid="deep-sea-event-banner"]',
].join(", ")

function wrapText(text: Text, maxWidth: number): void {
  Object.assign(text.style, {
    wordWrap: true,
    breakWords: true,
    wordWrapWidth: maxWidth,
    lineHeight: NAME_LINE_HEIGHT,
  })
}

/** Shorten a label with an ellipsis until it fits the free chip width, or as many lines of it. */
function fitText(text: Text, maxWidth: number, maxLines = 1): void {
  if (maxLines > 1 && text.width > maxWidth) wrapText(text, maxWidth)
  const tooLong = () => text.style.wordWrap
    ? text.height > (maxLines + 0.5) * NAME_LINE_HEIGHT
    : text.width > maxWidth
  const chars = Array.from(text.text)
  while (tooLong() && chars.length > 1) {
    chars.pop()
    text.text = `${chars.join("").trimEnd()}…`
  }
}

type RankedEntry = HudEntry & { score: number; progress: number }
const hasDetail = (entry: HudEntry): entry is RankedEntry =>
  entry.score !== undefined && entry.progress !== undefined
const detailParts = ({ score, progress }: RankedEntry): string[] =>
  [String(Math.round(score)), `${Math.round(progress)}%`]

/**
 * Pixi Text needs a real canvas 2d context to measure glyphs.
 * `typeof document` alone is not enough — vitest DOM shims stub document
 * without a working getContext, which would throw on Text.height.
 */
function canRenderHudText(): boolean {
  if (typeof document === "undefined") return false
  try {
    const canvas = document.createElement("canvas")
    return typeof canvas.getContext === "function" && canvas.getContext("2d") != null
  } catch {
    return false
  }
}

/**
 * PresenterHud — mounts into the layer-presenter-hud Container of each scene.
 * Manages Graphics layer (pill backgrounds) + Text objects (labels and values).
 * Call `update(entries)` every frame to sync the display.
 */
export class PresenterHud {
  private root: Container
  private graphics: Graphics
  private textContainer: Container
  private config: PresenterHudConfig
  private textColor: number
  private secondaryTextColor: number
  private lastEntries: HudEntry[] = []
  private parentTransform = new Matrix()
  /** Width available to the chip row, in chip units. */
  private rowWidth = 0
  /** Lines the chips wrap to. */
  private rows = 0
  /** Lines of the longest name beyond the first, and one for the percent if it has its own. */
  private extraLines = 0
  private splitDetail = false
  private overlayBottom: number
  /** Texture pixels per chip unit; undefined leaves it to the renderer. */
  private textResolution?: number
  private fontFamily = FONT_FAMILY
  private fontSample = ""

  constructor(config: PresenterHudConfig) {
    this.config = config
    this.overlayBottom = SAFE_TOP
    this.textColor = ensureReadableColor(config.textColor, config.bgColor)
    this.secondaryTextColor = ensureReadableColor(
      config.secondaryTextColor ?? config.textColor,
      config.bgColor,
    )
    this.root = new Container()
    this.root.label = "presenter-hud"
    this.graphics = new Graphics()
    this.graphics.label = "presenter-hud-graphics"
    this.textContainer = new Container()
    this.textContainer.label = "presenter-hud-text"
    this.root.addChild(this.graphics, this.textContainer)
    // Hosts refit the scene root and HTML overlays independently of the HUD.
    this.root.onRender = ({ canvas, resolution }) => {
      if (
        typeof HTMLCanvasElement !== "undefined" &&
        canvas instanceof HTMLCanvasElement
      ) {
        const stage =
          canvas.closest('[data-audience][data-presenter-layout="experience-immersive"]')
          ?? canvas.closest('[data-testid="deep-sea-display"]')
        const overlays = stage?.querySelectorAll(TOP_OVERLAYS)
        // A measured race stage needs no toolbar reserve above the first lane.
        this.overlayBottom = stage ? CHIP_GAP : SAFE_TOP
        if (overlays?.length) {
          const canvasTop = canvas.getBoundingClientRect().top
          for (const overlay of overlays) {
            const { bottom, height } = overlay.getBoundingClientRect()
            if (height > 0) {
              this.overlayBottom = Math.max(this.overlayBottom, bottom - canvasTop + CHIP_GAP)
            }
          }
        }
      }
      if (this.placeRoot(resolution)) this.draw()
    }
  }

  /**
   * Canvas text does not follow a webfont swap by itself, so the standings
   * start in the fallback font and are redrawn once Rubik is there. Naming
   * Rubik earlier would make Pixi cache the fallback metrics under its name.
   */
  private loadFont(): void {
    if (
      typeof document === "undefined" ||
      !document.fonts ||
      this.lastEntries.length === 0
    ) return
    // Fontsource divides Rubik into Unicode subsets. Use the visible names
    // plus numeric glyphs, and ignore rank/score changes that keep the same names.
    const names = this.lastEntries
      .slice(0, this.config.maxEntries ?? 4)
      .map(({ label }) => label)
    const more = this.config.moreLabel?.(names.length) ?? ""
    const sample = `${names.sort().join(" ")} ${more} 0123456789 ·%⁄…`
    if (sample === this.fontSample) return
    this.fontSample = sample
    this.fontFamily = FALLBACK_FONT
    document.fonts.load(`600 ${FONT_SIZE}px "Rubik Variable"`, sample).then(
      () => {
        if (this.root.destroyed || this.fontSample !== sample) return
        this.fontFamily = FONT_FAMILY
        this.draw()
      },
      () => {
        // Rubik is unavailable: the fallback font stays.
      },
    )
  }

  /**
   * Mount this HUD into a Pixi Container (usually the layer-presenter-hud).
   * The HUD graphics will render above all other layer content due to
   * z-order (the host places this layer above the playfield).
   */
  mount(parent: Container): void {
    parent.addChild(this.root)
  }

  /**
   * Lower edge of the standings in the units of the scene. The second name line
   * counts even while no name needs it, so the edge rarely moves with the leaders.
   */
  bottom(): number {
    const chipHeight = CHIP_HEIGHT + Math.max(1, this.extraLines) * NAME_LINE_HEIGHT
    const height = Math.max(0, this.rows * (chipHeight + CHIP_GAP) - CHIP_GAP)
    return this.root.y + height * this.root.scale.y
  }

  /**
   * Update the HUD display from a list of entries.
   * Diffing is light — if entries are identical, redraw is skipped.
   * Otherwise, clear graphics and redraw chip layout.
   */
  update(entries: HudEntry[]): void {
    // Light diffing: if entry list is identical, skip redraw.
    if (this.entriesAreEqual(entries, this.lastEntries)) {
      return
    }

    this.lastEntries = [...entries] // shallow copy for diffing
    this.loadFont()
    this.placeRoot()
    this.draw()
  }

  /**
   * Pin the strip to the visible top-left corner. The scene root is cover-fit
   * (viewport.ts), so on 16:10 and 4:3 hosts the logical frame starts outside
   * the screen, and below 1920x1080 it shrinks. The HUD root undoes a
   * down-scale so chip units never drop below one CSS px.
   *
   * @returns true when the row width or text resolution changed and chips need a redraw.
   */
  private placeRoot(rendererResolution?: number): boolean {
    const parent = this.root.parent
    if (!parent) return false
    const { width, height } = this.config
    const {
      a: scale,
      tx: offsetX,
      ty: offsetY,
    } = parent.getGlobalTransform(this.parentTransform, false)
    if (!(scale > 0)) return false

    // Cover-fit centres the frame, so the offsets also give the screen size.
    const visible = computeVisibleLogicalRect({
      scale,
      offsetX,
      offsetY,
      screen: {
        width: width * scale + 2 * offsetX,
        height: height * scale + 2 * offsetY,
      },
      logical: { width, height },
    })
    const growth = wallFontSize(visible.width * scale, visible.height * scale) / FONT_SIZE
    const chipScale = Math.max(1, growth, scale)
    const hudScale = chipScale / scale
    this.root.scale.set(hudScale)
    this.root.position.set(
      visible.x + SAFE_LEFT / scale,
      visible.y + this.overlayBottom / scale,
    )

    const rowWidth = (visible.width - (2 * SAFE_LEFT) / scale) / hudScale
    const textResolution = rendererResolution
      ? Math.ceil(chipScale * rendererResolution)
      : this.textResolution
    const changed = Math.abs(rowWidth - this.rowWidth) > 0.5 || textResolution !== this.textResolution
    if (changed) {
      this.rowWidth = rowWidth
      this.textResolution = textResolution
    }
    return changed
  }

  /** Redraw all chips; they wrap once they would get narrower than the minimum. */
  private draw(): void {
    this.graphics.clear()
    for (const child of this.textContainer.removeChildren()) {
      child.destroy({ children: true })
    }

    const entries = this.lastEntries.slice(0, this.config.maxEntries ?? 4)
    this.rows = 0
    if (entries.length === 0) return

    const extra = this.lastEntries.length - entries.length
    const available = this.rowWidth - (extra > 0 ? MORE_WIDTH + CHIP_GAP : 0)
    const columns = Math.min(
      entries.length,
      Math.max(
        1,
        Math.floor((available + CHIP_GAP) / (MIN_CHIP_WIDTH + CHIP_GAP)),
      ),
    )
    const chipWidth = Math.min(
      CHIP_WIDTH,
      (available - CHIP_GAP * (columns - 1)) / columns,
    )
    this.rows = Math.ceil(entries.length / columns)
    // Skip text when no real canvas 2d (node / vitest DOM shim) — pills still draw.
    const withText = canRenderHudText()
    // Rubik's tabular digits all share the advance of its zero.
    const digitWidth = withText ? this.measureWidth("0") : 0
    const nameLines = withText
      ? Math.max(...entries.map((entry) => hasDetail(entry) ? this.countNameLines(entry.label, chipWidth) : 1))
      : 1
    // Five chips on a 4:3 beamer have no room for the percent beside the points.
    this.splitDetail = withText && entries.some((entry) => hasDetail(entry) &&
      this.measureWidth(`${entry.value} ${detailParts(entry).join(" · ")}`.replace(/\d/g, "0")) + 3 * CHIP_PADDING > chipWidth)
    this.extraLines = nameLines - 1 + (this.splitDetail ? 1 : 0)
    const chipHeight = CHIP_HEIGHT + this.extraLines * NAME_LINE_HEIGHT
    entries.forEach((entry, index) => {
      const x = (index % columns) * (chipWidth + CHIP_GAP)
      const y = Math.floor(index / columns) * (chipHeight + CHIP_GAP)
      this.drawChipBackground(x, y, chipWidth, chipHeight)
      if (withText) this.drawChipText(entry, x, y, chipWidth, chipHeight, digitWidth)
    })
    if (extra > 0) {
      const x = columns * (chipWidth + CHIP_GAP)
      this.drawChipBackground(x, 0, MORE_WIDTH, chipHeight)
      if (withText) {
        const more = this.createText(this.moreText(extra), this.textColor)
        more.label = "hud-overflow"
        more.style.align = "center"
        wrapText(more, MORE_WIDTH - CHIP_PADDING)
        more.position.set(x + (MORE_WIDTH - more.width) / 2, (chipHeight - more.height) / 2)
        this.textContainer.addChild(more)
      }
    }
  }

  private drawChipBackground(x: number, y: number, w: number, h: number): void {
    // Opaque, so the text contrast does not depend on the scene behind it.
    this.graphics.roundRect(x, y, w, h, 6)
    this.graphics.fill({ color: this.config.bgColor })

    // Border — accent color, subtle contrast.
    this.graphics.roundRect(x, y, w, h, 6)
    this.graphics.stroke({
      color: this.config.accentColor,
      width: 1,
      alpha: 0.5,
    })
  }

  /**
   * Left: player name, shortened to the free width.
   * Right: value (rank). With a score the name has the full width, and the
   * rank stands below it on the left of "score · percent". A narrow chip has the
   * percent below the score.
   */
  private drawChipText(
    entry: HudEntry,
    x: number,
    y: number,
    w: number,
    h: number,
    digitWidth: number,
  ): void {
    const right = x + w - CHIP_PADDING
    const value = this.addNumber(
      `hud-value-${entry.label}`,
      String(entry.value),
      this.textColor,
      digitWidth,
    )
    value.node.x = right - value.width
    value.node.y = y + (h - value.height) / 2
    let nameWidth = w - 3 * CHIP_PADDING - value.width
    let nameLine: number | undefined

    // Secondary line, one step behind the primary (#1380).
    if (hasDetail(entry)) {
      const parts = detailParts(entry)
      const [score, percent] = this.splitDetail ? parts : [parts.join(" · ")]
      let bottom = y + h - CHIP_LINE_INSET
      for (const [label, content] of [["percent", percent], ["progress", score]] as const) {
        if (!content) continue
        const detail = this.addNumber(`hud-score-${label}-${entry.label}`, content, this.secondaryTextColor, digitWidth)
        bottom -= detail.height
        detail.node.position.set(right - detail.width, bottom)
      }
      value.node.position.set(x + CHIP_PADDING, bottom)
      nameLine = y + CHIP_LINE_INSET
      nameWidth = w - 2 * CHIP_PADDING
    }

    const name = this.createText(entry.label, this.textColor, "600")
    name.label = `hud-name-${entry.label}`
    this.textContainer.addChild(name)
    fitText(name, nameWidth, MAX_NAME_LINES)
    name.x = x + CHIP_PADDING
    name.y = nameLine ?? y + (h - name.height) / 2
  }

  private measureWidth(content: string): number {
    const text = this.createText(content, this.textColor)
    const { width } = text
    text.destroy()
    return width
  }

  private countNameLines(label: string, chipWidth: number): number {
    const text = this.createText(label, this.textColor, "600")
    fitText(text, chipWidth - 2 * CHIP_PADDING, MAX_NAME_LINES)
    const lines = text.style.wordWrap ? Math.round(text.height / NAME_LINE_HEIGHT) : 1
    text.destroy()
    return lines
  }

  private moreText(count: number): string {
    return this.config.moreLabel?.(count) ?? `+${count}`
  }

  /**
   * Canvas text has no `font-variant-numeric`, so tabular, slashed-zero
   * numerals (design.md §4) are laid out here: every digit sits centred in a
   * cell of equal width, and a zero gets its slash on top.
   */
  private addNumber(
    label: string,
    content: string,
    fill: number,
    digitWidth: number,
  ): { node: Container; width: number; height: number } {
    const node = new Container()
    node.label = label
    let width = 0
    let height = 0
    for (const part of content.match(/\d|\D+/g) ?? []) {
      const text = this.createText(part, fill)
      const cell = /\d/.test(part) ? digitWidth : text.width
      text.x = width + (cell - text.width) / 2
      node.addChild(text)
      if (part === "0") {
        const slash = this.createText(ZERO_SLASH, fill)
        slash.label = "hud-zero-slash"
        slash.x = width + (cell - slash.width) / 2
        node.addChild(slash)
      }
      width += cell
      height = Math.max(height, text.height)
    }
    this.textContainer.addChild(node)
    return { node, width, height }
  }

  private createText(
    content: string,
    fill: number,
    fontWeight: "400" | "600" = "400",
  ): Text {
    // Pixi v8: Text takes a single options object, not (string, style).
    return new Text({
      text: content,
      resolution: this.textResolution,
      style: {
        fontSize: FONT_SIZE,
        fontWeight,
        fontFamily: this.fontFamily,
        fill,
        wordWrap: false,
      },
    })
  }

  /**
   * Check if two entry lists are structurally identical.
   * Used for diffing to avoid unnecessary redraws.
   */
  private entriesAreEqual(a: HudEntry[], b: HudEntry[]): boolean {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      const ae = a[i]
      const be = b[i]
      if (!ae || !be) return false
      if (
        ae.label !== be.label ||
        ae.value !== be.value ||
        ae.id !== be.id ||
        ae.progress !== be.progress ||
        ae.score !== be.score
      ) {
        return false
      }
    }
    return true
  }

  /**
   * Clean up resources when the scene is destroyed.
   */
  destroy(): void {
    this.root.destroy({ children: true })
    this.lastEntries = []
  }
}

/**
 * Factory: Create a deep-sea HUD from snapshot players + actual race rank.
 * Uses player.rank (wire value) for real ranking, not array index.
 * Includes score and progress for feature parity (Rank + Name | Score · Percent).
 */
export function createDeepSeaHudEntries(
  players: Array<{ id: string; name: string; rank: number; progress?: number; score?: number }>,
): HudEntry[] {
  return players
    .map((player) => ({
      label: player.name,
      value: player.rank,
      id: player.id,
      // 0 is a real value: everyone starts the race there.
      progress:
        player.progress === undefined
          ? undefined
          : Math.round(player.progress * 100),
      score: player.score,
    }))
    .sort((a, b) => a.value - b.value) // Sort by rank ascending
}
