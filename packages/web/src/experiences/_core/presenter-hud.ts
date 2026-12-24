/**
 * Unified Presenter HUD component (WP-1 Presenter-HUD / Issue #1380).
 *
 * Manages a dynamic, scene-agnostic HUD strip that displays:
 * - Garden: Team standings (name + growth stage as score proxy)
 * - Deep-Sea: Player rankings (name + rank; score + progress on right)
 * - Pyramid: Team standings (name + steps climbed) with progress bar indicator
 *
 * Uses Graphics for pill backgrounds + Pixi v8 Text for labels/values.
 * Mounted into the scene's `layer-presenter-hud` (empty Container in all three scenes).
 *
 * Pattern: Payload (snapshot data) → Store (internal HUD state) →
 * Render (Graphics + Text objects on layer).
 */

import { Container, Graphics, Text } from "pixi.js"

/** Base HUD entry — common shape across all scenes. */
export interface HudEntry {
  /** Team/Player name. */
  label: string
  /** Numeric score/rank/progress. */
  value: number
  /** Optional team/player identifier (used for sorting, identity). */
  id?: string
  /** Optional progress percent (0–100), e.g. Deep-Sea race completion or Pyramid climb. */
  progress?: number
  /** Optional score (for Deep-Sea feature parity). */
  score?: number
}

/**
 * HUD configuration per scene.
 * Each scene knows its palette, viewport, and how to format entries.
 */
export interface PresenterHudConfig {
  /** Scene name (garden / deepSea / pyramid) for diagnostics. */
  sceneName: "garden" | "deepSea" | "pyramid"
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
   * textColor when omitted (garden/pyramid have no secondary line).
   */
  secondaryTextColor?: number
  /** Maximum entries to display (usually 4 or fewer). */
  maxEntries?: number
  /** Optional printf-style value label (scenes pass for diagnostics; unused by draw). */
  valueFormat?: string
}

/**
 * Represents one rendered HUD chip/pill with its Graphics and Text objects.
 */
interface HudChip {
  label: string
  value: number
  score?: number
  progress?: number
  x: number
  y: number
  width: number
  height: number
  labelText?: Text
  valueText?: Text
  scoreProgressText?: Text
}

/** Fixed chip width (logical px) — can grow moderately for Deep-Sea score+progress. */
const CHIP_WIDTH = 280
const CHIP_HEIGHT = 44
const CHIP_GAP = 12
const TOP_MARGIN = 12
const LEFT_MARGIN = 12

/** Progress bar dimensions (Pyramid HUD). */
const PROGRESS_BAR_HEIGHT = 3
const PROGRESS_BAR_MARGIN_BOTTOM = 4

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
  private graphics: Graphics
  private textContainer: Container
  private chips: HudChip[] = []
  private config: PresenterHudConfig
  private lastEntries: HudEntry[] = []

  constructor(config: PresenterHudConfig) {
    this.config = config
    this.graphics = new Graphics()
    this.graphics.label = "presenter-hud-graphics"
    this.textContainer = new Container()
    this.textContainer.label = "presenter-hud-text"
  }

  /**
   * Mount this HUD into a Pixi Container (usually the layer-presenter-hud).
   * The HUD graphics will render above all other layer content due to
   * z-order (presenter-hud is the second-to-last layer in all scenes).
   */
  mount(parent: Container): void {
    parent.addChild(this.graphics)
    parent.addChild(this.textContainer)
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
    this.graphics.clear()
    this.textContainer.removeChildren()
    this.chips = []

    if (entries.length === 0) {
      return
    }

    // Compact left-aligned chips — fixed width, not stretched to fill viewport.
    const maxChipsPerRow = this.config.maxEntries ?? 4
    const chipWidth = CHIP_WIDTH
    const chipHeight = CHIP_HEIGHT
    const chipGap = CHIP_GAP

    let x = LEFT_MARGIN
    const y = TOP_MARGIN

    for (let i = 0; i < Math.min(entries.length, maxChipsPerRow); i++) {
      const entry = entries[i]
      if (!entry) continue

      this.drawChip(
        this.graphics,
        this.textContainer,
        entry.label,
        entry.value,
        entry.score,
        entry.progress,
        x,
        y,
        chipWidth,
        chipHeight,
      )

      x += chipWidth + chipGap
    }
  }

  /**
   * Draw a single HUD chip (pill shape with rounded corners).
   * Chip contains:
   * - Rounded rect background (scene bgColor with 0.92 alpha)
   * - Left: Team/player name + value (e.g., "1 Fisch 01")
   * - Right: Score and progress if provided (Deep-Sea: "329 · 32%"; Pyramid: progress bar)
   */
  private drawChip(
    g: Graphics,
    textContainer: Container,
    label: string,
    value: number,
    score: number | undefined,
    progress: number | undefined,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    // Background pill shape (rounded corners).
    g.roundRect(x, y, w, h, 6)
    g.fill({
      color: this.config.bgColor,
      alpha: 0.92,
    })

    // Border — accent color, subtle contrast.
    g.roundRect(x, y, w, h, 6)
    g.stroke({
      color: this.config.accentColor,
      width: 1,
      alpha: 0.5,
    })

    // Pyramid progress bar (only when progress exists but score doesn't).
    // Rendered as a horizontal bar at the bottom of the chip.
    if (progress !== undefined && score === undefined && progress > 0) {
      const barWidth = (w - 16) * (Math.min(progress, 100) / 100)
      const barX = x + 8
      const barY = y + h - PROGRESS_BAR_HEIGHT - PROGRESS_BAR_MARGIN_BOTTOM

      g.rect(barX, barY, barWidth, PROGRESS_BAR_HEIGHT)
      g.fill({
        color: this.config.accentColor,
        alpha: 0.7,
      })
    }

    // Text rendering: name (left) + value (right), optionally score·progress.
    // Skip when no real canvas 2d (node / vitest DOM shim) — pills still draw.
    let labelText: Text | undefined
    let valueText: Text | undefined
    let scoreProgressText: Text | undefined

    if (canRenderHudText()) {
      // Pixi v8: Text takes a single options object, not (string, style).
      labelText = new Text({
        text: label,
        style: {
          fontSize: 13,
          fontWeight: "600",
          fontFamily: "Plus Jakarta Sans, -apple-system, sans-serif",
          fill: this.config.textColor,
          wordWrap: false,
        },
      })
      labelText.x = x + 8
      labelText.y = y + (h - labelText.height) / 2
      labelText.label = `hud-name-${label}`
      textContainer.addChild(labelText)

      // Right-side value (rank/score).
      valueText = new Text({
        text: String(value),
        style: {
          fontSize: 12,
          fontFamily: "Plus Jakarta Sans, -apple-system, sans-serif",
          fill: this.config.textColor,
          wordWrap: false,
        },
      })
      valueText.x = x + w - valueText.width - 8
      valueText.y = y + (h - valueText.height) / 2
      valueText.label = `hud-value-${label}`
      textContainer.addChild(valueText)

      // Optional score·progress display (Deep-Sea only).
      // Secondary is deliberately dimmer than primary (WP-15 / #1380).
      if (score !== undefined && progress !== undefined) {
        const scoreProgressStr = `${Math.round(score)} · ${Math.round(progress)}%`
        const secondaryFill =
          this.config.secondaryTextColor ?? this.config.textColor
        scoreProgressText = new Text({
          text: scoreProgressStr,
          style: {
            fontSize: 11,
            fontFamily: "Plus Jakarta Sans, -apple-system, sans-serif",
            fill: secondaryFill,
            wordWrap: false,
          },
        })
        // Position below the rank value, right-aligned.
        scoreProgressText.x = x + w - scoreProgressText.width - 8
        scoreProgressText.y = y + h - scoreProgressText.height - 4
        scoreProgressText.label = `hud-score-progress-${label}`
        textContainer.addChild(scoreProgressText)
      }
    }

    this.chips.push({
      label,
      value,
      score,
      progress,
      x,
      y,
      width: w,
      height: h,
      labelText,
      valueText,
      scoreProgressText,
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
    this.graphics.destroy()
    this.textContainer.destroy()
    this.chips = []
    this.lastEntries = []
  }
}

/**
 * Factory: Create a garden HUD from palette + snapshot teams.
 * Returns HudEntry[] sorted by growth stage (descending, so highest first).
 */
export function createGardenHudEntries(
  teams: Array<{ name: string; displayName?: string; growthStage: number }>,
): HudEntry[] {
  return teams
    .map((team) => ({
      label: team.displayName ?? team.name,
      value: team.growthStage,
      id: team.name,
    }))
    .sort((a, b) => b.value - a.value) // Sort by growth descending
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
      progress: player.progress ? Math.round(player.progress * 100) : undefined,
      score: player.score,
    }))
    .sort((a, b) => a.value - b.value) // Sort by rank ascending
}

/**
 * Factory: Create a pyramid HUD from snapshot teams with progress calculation.
 * Returns HudEntry[] sorted by steps climbed (descending, so highest first).
 * Progress is calculated as (stepsClimbed / stepCount) * 100 percent.
 *
 * @param teams Array of teams with name, stepsClimbed, and optional stepCount for progress calculation
 * @param stepCount Total steps in the pyramid (used to calculate progress percent)
 * @returns HudEntry[] with progress indicator for each team
 */
export function createPyramidHudEntries(
  teams: Array<{ name: string; stepsClimbed: number }>,
  stepCount?: number,
): HudEntry[] {
  return teams
    .map((team) => ({
      label: team.name,
      value: team.stepsClimbed,
      id: team.name,
      progress:
        stepCount && stepCount > 0
          ? Math.round((team.stepsClimbed / stepCount) * 100)
          : undefined,
    }))
    .sort((a, b) => b.value - a.value) // Sort by steps descending
}
