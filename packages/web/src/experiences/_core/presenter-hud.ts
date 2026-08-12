/**
 * Unified Presenter HUD component (WP-1 Presenter-HUD / Issue #1380).
 *
 * Manages a dynamic, scene-agnostic HUD strip that displays:
 * - Garden: Team standings (name + growth stage as score proxy)
 * - Deep-Sea: Player rankings (name + race rank)
 * - Pyramid: Team standings (name + steps climbed)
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
  /** Text color (from scene palette). */
  textColor: number
  /** Accent color (for rank badge, if used). */
  accentColor: number
  /** Maximum entries to display (usually 4 or fewer). */
  maxEntries?: number
}

/**
 * Represents one rendered HUD chip/pill with its Graphics and Text objects.
 */
interface HudChip {
  label: string
  value: number
  x: number
  y: number
  width: number
  height: number
  labelText?: Text
  valueText?: Text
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

    // Layout chips horizontally at the top of the viewport.
    // Each chip is a rounded pill with name + score.
    const topMargin = 12
    const chipHeight = 44
    const chipGap = 16
    const maxChipsPerRow = this.config.maxEntries ?? 4
    const availableWidth = this.config.width - 24 // 12px left + right margin
    const chipWidth = Math.max(
      120,
      (availableWidth - chipGap * Math.max(0, Math.min(entries.length, maxChipsPerRow) - 1)) /
        Math.min(entries.length, maxChipsPerRow),
    )

    // Row layout (single row, left-aligned with margin).
    let x = 12
    const y = topMargin

    for (let i = 0; i < Math.min(entries.length, maxChipsPerRow); i++) {
      const entry = entries[i]
      if (!entry) continue

      this.drawChip(
        this.graphics,
        this.textContainer,
        entry.label,
        entry.value,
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
   * - Team/player name (left-aligned, small bold text)
   * - Score/rank value (right-aligned, tabular-nums monospace)
   */
  private drawChip(
    g: Graphics,
    textContainer: Container,
    label: string,
    value: number,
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

    // Text rendering: name (left) + value (right).
    // Guard against test environments where document doesn't exist.
    // Text objects fail to initialize without DOM context, so wrap in try/catch.
    let labelText: Text | undefined
    let valueText: Text | undefined

    try {
      labelText = new Text(label, {
        fontSize: 13,
        fontWeight: 600,
        fontFamily: "Plus Jakarta Sans, -apple-system, sans-serif",
        fill: this.config.textColor,
        wordWrap: false,
      })
      labelText.x = x + 8
      labelText.y = y + (h - labelText.height) / 2
      labelText.label = `hud-name-${label}`
      textContainer.addChild(labelText)

      valueText = new Text(String(value), {
        fontSize: 12,
        fontFamily: "'Courier New', 'Menlo', monospace",
        fill: this.config.textColor,
        wordWrap: false,
      })
      valueText.x = x + w - valueText.width - 8
      valueText.y = y + (h - valueText.height) / 2
      valueText.label = `hud-value-${label}`
      textContainer.addChild(valueText)
    } catch {
      // Test environment or no document context: skip text rendering.
      // Pills are still drawn; tests verify data flow via snapshot introspection.
    }

    this.chips.push({
      label,
      value,
      x,
      y,
      width: w,
      height: h,
      labelText,
      valueText,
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
      if (ae.label !== be.label || ae.value !== be.value || ae.id !== be.id) {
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
  teams: Array<{ name: string; growthStage: number }>,
): HudEntry[] {
  return teams
    .map((team) => ({
      label: team.name,
      value: team.growthStage,
      id: team.name,
    }))
    .sort((a, b) => b.value - a.value) // Sort by growth descending
}

/**
 * Factory: Create a deep-sea HUD from snapshot players + actual race rank.
 * Uses player.rank (wire value) for real ranking, not array index.
 */
export function createDeepSeaHudEntries(
  players: Array<{ id: string; name: string; rank: number }>,
): HudEntry[] {
  return players
    .map((player) => ({
      label: player.name,
      value: player.rank,
      id: player.id,
    }))
    .sort((a, b) => a.value - b.value) // Sort by rank ascending (1, 2, 3, ...)
}

/**
 * Factory: Create a pyramid HUD from snapshot teams + step counts.
 * Sorted by steps climbed (descending).
 */
export function createPyramidHudEntries(
  teams: Array<{ id: string; steps: number }>,
  teamNames: Map<string, string>,
): HudEntry[] {
  return teams
    .map((team) => ({
      label: teamNames.get(team.id) ?? `Team ${team.id}`,
      value: team.steps,
      id: team.id,
    }))
    .sort((a, b) => b.value - a.value) // Sort by steps descending
}
