/**
 * Unified Presenter HUD component (WP-1 Presenter-HUD / Issue #1380).
 *
 * Manages a dynamic, scene-agnostic HUD strip that displays:
 * - Garden: Team standings (name + growth stage as score proxy)
 * - Deep-Sea: Player rankings (name + race position / lap count)
 * - Pyramid: Team standings (name + steps climbed)
 *
 * Uses a single Graphics container with tabular text rendering and
 * contrasting palette fields from each scene's resolver. Mounted into
 * the scene's `layer-presenter-hud` (empty Container in all three scenes).
 *
 * Pattern: Payload (snapshot data) → Store (internal HUD state) →
 * Render (Graphics + text on layer).
 */

import { Container, Graphics } from "pixi.js"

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
  /** Format for the score/value (e.g., "Stage %d", "Rank %d", "Step %d"). */
  valueFormat: string
  /** Maximum entries to display (usually 4 or fewer). */
  maxEntries?: number
}

/**
 * Represents one rendered HUD chip/pill.
 * Stores geometry so updates can clear and redraw efficiently.
 */
interface HudChip {
  label: string
  value: number
  x: number
  y: number
  width: number
  height: number
}

/**
 * PresenterHud — mounts into the layer-presenter-hud Container of each scene.
 * Internally manages a Graphics layer + optional text overlay.
 * Call `update(entries)` every frame to sync the display.
 */
export class PresenterHud {
  private graphics: Graphics
  private chips: HudChip[] = []
  private config: PresenterHudConfig
  private lastEntries: HudEntry[] = []

  constructor(config: PresenterHudConfig) {
    this.config = config
    this.graphics = new Graphics()
    this.graphics.label = "presenter-hud-graphics"
  }

  /**
   * Mount this HUD into a Pixi Container (usually the layer-presenter-hud).
   * The HUD graphics will render above all other layer content due to
   * z-order (presenter-hud is the second-to-last layer in all scenes).
   */
  mount(parent: Container): void {
    parent.addChild(this.graphics)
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
        entry.label,
        entry.value,
        x,
        y,
        chipWidth,
        chipHeight,
      )

      this.chips.push({
        label: entry.label,
        value: entry.value,
        x,
        y,
        width: chipWidth,
        height: chipHeight,
      })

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

    // Text rendering would be added here in a full implementation.
    // For now, the chip container is drawn and ready for text overlay.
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
 * Factory: Create a deep-sea HUD from snapshot players + race progress.
 * For now, uses player index as a proxy for ranking;
 * a real implementation would track progress/lane position.
 */
export function createDeepSeaHudEntries(
  players: Array<{ id: string; name: string }>,
): HudEntry[] {
  // Placeholder: rank by array index (race position).
  // In a full implementation, this would read player.progress or similar.
  return players.map((player, index) => ({
    label: player.name,
    value: index + 1, // Rank 1, 2, 3, ...
    id: player.id,
  }))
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
