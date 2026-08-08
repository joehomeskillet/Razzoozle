/**
 * ClimberView — climber figure ensemble with team marker (pyr-p5-d / Contract
 * §7; redrawn pyrpol-6 as a vector cartoon figure).
 *
 * The vendor sheets (`figur_*` sprites) draw a Maya ceremonial figure with
 * fine garment ornament, feathers and jewelry — detail that was authored for
 * a 768px frame and cannot survive a 44px on-screen height, no matter which
 * half of the sheet is keyed or tinted (pyrpol-2 + its follow-up tried both
 * directions). The figure is instead drawn directly as a handful of closed,
 * team-tinted shapes — head, torso, two arms, two legs — with a dark ink
 * contour, matching the flat-cartoon idiom of the backdrop (Design §1: flat
 * fills, dark edge contour, no gradients, no pixel art). `sheets` stays on
 * `ClimberViewOptions` for source compatibility with `climberSlots.ts`'s
 * asset-loader plumbing but is no longer consulted for rendering.
 *
 * Team affiliation also gets a small, deliberately understated colored base
 * ellipse at the figure's feet (never a caller-resolved `--team-*` color, but
 * never the palette fill channels either — Grün-Token-Falle) plus a ground
 * shadow so the figure reads as standing on the step. Stack order, top to
 * bottom: team symbol, name label, figure, team base, shadow — the figure's
 * feet sit exactly at the shared y = 0 baseline the base and shadow anchor
 * below (pyrpol-6: previously derived from sprite crop metadata, which left
 * the base floating mid-figure instead of under the feet).
 *
 * Maya adornments (feathered headdress, gold accent, loincloth) enhance the
 * ceremonial look via palette channels (gold, jade, torch) — never team-tinted,
 * keeping the figure silhouette readable at 44px. Feathers fan above the head;
 * gold is a small accent; loincloth darkens the base team-tint below the torso.
 *
 * Pose switches are caller-driven (P3-C edge triggers); this view has no
 * state machine — `POSE_CONFIG` only supplies a rotation/scale/offset
 * transform applied to the whole figure container.
 */

import { Container, Graphics, Text } from "pixi.js"
import type { TextStyleOptions, Texture } from "pixi.js"

import type { PyramidFigureAssetAlias } from "../assets/climber-figure-aliases"
import type { ClimberPose } from "./climberSlots"
import type { PyramidPalette } from "./pyramidPalette"

/** On-screen figure height, head top to feet baseline (Design §5). */
const FIGURE_DISPLAY_HEIGHT = 44

/** Dark contour width on every figure shape (Design §1 — flat cartoon, dark edge kontur). */
const FIGURE_STROKE_WIDTH = 2

/** Head — a single circle at the top of the figure box. */
const HEAD_R = 6
const HEAD_TOP_Y = -FIGURE_DISPLAY_HEIGHT
const HEAD_CENTER_Y = HEAD_TOP_Y + HEAD_R

/** Torso — a rounded rect, overlapping the head by 1px so there's no seam. */
const TORSO_WIDTH = 16
const TORSO_HEIGHT = 17
const TORSO_RADIUS = 4
const TORSO_TOP_Y = HEAD_CENTER_Y + HEAD_R - 1
const TORSO_BOTTOM_Y = TORSO_TOP_Y + TORSO_HEIGHT

/**
 * Legs — two rounded rects reaching exactly to the feet baseline (y = 0),
 * the shared anchor the team base and shadow sit below.
 */
const LEG_WIDTH = 5.5
const LEG_HEIGHT = 17
const LEG_GAP = 3
const LEG_RADIUS = 2
const LEG_TOP_Y = TORSO_BOTTOM_Y - 1

/** Arms — two rounded rects flush against the torso's sides. */
const ARM_WIDTH = 4.5
const ARM_HEIGHT = 15
const ARM_RADIUS = 2
const ARM_TOP_Y = TORSO_TOP_Y + 2

/**
 * Maya ornaments: feathered headdress, gold accent, loincloth.
 * Feathers fan above the head (palette jade/torch); gold is accent near ear;
 * loincloth sits below torso (darkened team-tint).
 */
const FEATHER_COUNT = 4
const FEATHER_HEIGHT = 8
const FEATHER_WIDTH = 2.5
const FEATHER_TOP_Y = HEAD_TOP_Y - 4
const FEATHER_SPREAD = 11

const GOLD_WIDTH = 2.5
const GOLD_HEIGHT = 3
const GOLD_X_OFFSET = 8
const GOLD_Y = HEAD_CENTER_Y - 2

const SKIRT_WIDTH = 10
const SKIRT_HEIGHT = 5
const SKIRT_TOP_Y = TORSO_BOTTOM_Y + 1

/**
 * Ornament height clearance for label positioning — feathers extend
 * above the head and need clearance from the label.
 */
const ORNAMENT_HEIGHT = 10

/**
 * Label/symbol/marker vertical stack, anchored off the figure height — the
 * figure is the primary element, these are secondary and must clear its top
 * without overlapping each other (pyrpol-2 follow-up).
 */
const LABEL_Y = -(FIGURE_DISPLAY_HEIGHT + 6 + ORNAMENT_HEIGHT)
const LABEL_BLOCK_HEIGHT = 18
const SYMBOL_GAP = 4
const SYMBOL_Y = LABEL_Y - LABEL_BLOCK_HEIGHT - SYMBOL_GAP
const MARKER_R = 9
// SYMBOL_SIZE (10, below) + MARKER_R + a few px of clearance.
const MARKER_OFFSET_Y = SYMBOL_Y - 22

/** Ground shadow ellipse — anchors the figure to the step instead of floating. */
const SHADOW_RX = 16
const SHADOW_RY = 4
const SHADOW_OFFSET_Y = 3

/**
 * Team-color base ellipse (Design §5 — team marker at the figure's feet).
 * Deliberately understated: the figure itself now carries the team tint, so
 * the base only needs to read as a ground anchor, not compete with it. Sits
 * just below the feet baseline (y = 0), above the shadow.
 */
const TEAM_BASE_RX = 9
const TEAM_BASE_RY = 2.5
const TEAM_BASE_OFFSET_Y = 1

/**
 * Team symbol drawn as a vector shape (triangle/diamond/circle/square),
 * same idiom as `AnswerButton`'s `ShapeIcon` — avoids Canvas Tofu-Kästchen
 * risk from `▲ ◆ ● ■` glyphs in an unloaded font (Design §5). Sized as
 * secondary decoration, well under the figure height.
 */
const SYMBOL_SIZE = 10
const SYMBOL_GLYPH_SHAPE: Record<string, number> = {
  "▲": 0,
  "◆": 1,
  "●": 2,
  "■": 3,
}

type PoseConfig = {
  rotation: number
  scaleX: number
  scaleY: number
  offsetY: number
}

/** Visual offsets only — not a pose state machine. */
const POSE_CONFIG: Record<ClimberPose, PoseConfig> = {
  idle: { rotation: 0, scaleX: 1, scaleY: 1, offsetY: 0 },
  ready: { rotation: -0.08, scaleX: 1, scaleY: 1, offsetY: 1 },
  climb: { rotation: -0.2, scaleX: 1.02, scaleY: 1.02, offsetY: 2 },
  rest: { rotation: 0.14, scaleX: 0.96, scaleY: 0.96, offsetY: 2 },
  cheer: { rotation: 0, scaleX: 1.08, scaleY: 1.04, offsetY: -2 },
  final: { rotation: 0, scaleX: 1.06, scaleY: 1.02, offsetY: -1 },
}

export interface ClimberViewOptions {
  /**
   * Pre-resolved `--team-*` tint (via `resolveThemeTokenColor`). Drawn on
   * the figure's shapes and the team base ellipse (Design §5) — never a
   * palette fill channel.
   */
  teamTint: number
  teamName: string
  /** Non-color a11y marker (Design §3 — label/symbol beyond tint). */
  teamSymbol: string
  /** `--pyramid-ink` / palette.ink for strokes + label. */
  ink: number
  /**
   * Optional pyramid palette for Maya ornament colors (feathers, gold, loincloth).
   * If provided, `palette.gold`, `palette.jade`, `palette.torch` are used for
   * adornments. If omitted, ornaments draw with ink (fallback, less colorful).
   */
  palette?: PyramidPalette
  /**
   * Retained for source compatibility with `climberSlots.ts`'s asset-loader
   * plumbing. The figure is drawn as vector shapes (pyrpol-6), so this is
   * accepted but no longer consulted for rendering.
   */
  sheets?: Partial<Record<PyramidFigureAssetAlias, Texture>>
}

export class ClimberView {
  readonly root: Container
  private readonly shadow: Graphics
  private readonly teamBase: Graphics
  private readonly figure: Container
  private readonly body: Graphics
  private readonly head: Graphics
  private readonly feathers: Graphics
  private readonly gold: Graphics
  private readonly skirt: Graphics
  private readonly label: Text
  private readonly symbol: Graphics
  private readonly marker: Graphics
  private pose: ClimberPose = "idle"
  private teamTint: number
  private readonly ink: number
  private readonly palette?: PyramidPalette
  private symbolGlyph: string

  constructor(options: ClimberViewOptions) {
    this.teamTint = options.teamTint
    this.ink = options.ink
    this.palette = options.palette
    this.symbolGlyph = options.teamSymbol

    this.root = new Container()
    this.root.label = "climber-view"

    this.shadow = new Graphics()
    this.shadow.label = "climber-shadow"
    this.teamBase = new Graphics()
    this.teamBase.label = "climber-team-base"

    this.figure = new Container()
    this.figure.label = "climber-figure"

    this.body = new Graphics()
    this.body.label = "climber-body"
    this.head = new Graphics()
    this.head.label = "climber-head"
    this.feathers = new Graphics()
    this.feathers.label = "climber-feathers"
    this.gold = new Graphics()
    this.gold.label = "climber-gold"
    this.skirt = new Graphics()
    this.skirt.label = "climber-skirt"

    this.figure.addChild(this.feathers, this.body, this.head, this.skirt, this.gold)

    this.label = new Text({
      text: options.teamName,
      style: {
        fontFamily: "sans-serif",
        // Secondary to the figure (Design §5 follow-up) — was 18/2.5, which
        // read larger than the 44px figure itself.
        fontSize: 12,
        fontWeight: "700",
        fill: options.ink,
        stroke: { color: options.ink, width: 1.5 },
        align: "center",
      } satisfies TextStyleOptions,
    })
    this.label.label = "climber-label"
    this.label.anchor.set(0.5, 1)
    this.label.position.set(0, LABEL_Y)

    this.symbol = new Graphics()
    this.symbol.label = "climber-symbol"
    this.symbol.position.set(0, SYMBOL_Y)

    this.marker = new Graphics()
    this.marker.label = "climber-marker"
    this.marker.visible = false

    this.root.addChild(
      this.shadow,
      this.teamBase,
      this.figure,
      this.label,
      this.symbol,
      this.marker,
    )
    this.redrawFigure()
    this.redrawTeamMarkers()
    this.redrawSymbolShape()
    this.syncPoseVisual()
  }

  getPose(): ClimberPose {
    return this.pose
  }

  /** Caller-driven pose switch (P3-C edge trigger) — no internal FSM. */
  setPose(pose: ClimberPose): void {
    if (pose === this.pose) {
      this.syncPoseVisual()
      return
    }
    this.pose = pose
    this.syncPoseVisual()
  }

  setTeamTint(tint: number): void {
    this.teamTint = tint
    this.redrawFigure()
    this.redrawTeamMarkers()
  }

  setLabel(name: string): void {
    this.label.text = name
  }

  setTeamSymbol(symbol: string): void {
    this.symbolGlyph = symbol
    this.redrawSymbolShape()
  }

  setMarkerVisible(on: boolean): void {
    this.marker.visible = on
  }

  destroy(): void {
    this.root.destroy({ children: true })
  }

  /**
   * The figure — head, torso, two arms, two legs — as closed, team-tinted
   * shapes with a dark ink contour (Design §1). Feet sit exactly at y = 0,
   * the shared baseline the team base and shadow anchor below (pyrpol-6).
   * Maya ornaments (feathers, gold, loincloth) drawn with palette channels.
   */
  private redrawFigure(): void {
    this.body.clear()
    this.body.roundRect(-TORSO_WIDTH / 2, TORSO_TOP_Y, TORSO_WIDTH, TORSO_HEIGHT, TORSO_RADIUS)
    this.body.fill({ color: this.teamTint })
    this.body.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })

    this.body.roundRect(-(LEG_GAP / 2 + LEG_WIDTH), LEG_TOP_Y, LEG_WIDTH, LEG_HEIGHT, LEG_RADIUS)
    this.body.fill({ color: this.teamTint })
    this.body.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })
    this.body.roundRect(LEG_GAP / 2, LEG_TOP_Y, LEG_WIDTH, LEG_HEIGHT, LEG_RADIUS)
    this.body.fill({ color: this.teamTint })
    this.body.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })

    this.body.roundRect(
      -(TORSO_WIDTH / 2 + ARM_WIDTH),
      ARM_TOP_Y,
      ARM_WIDTH,
      ARM_HEIGHT,
      ARM_RADIUS,
    )
    this.body.fill({ color: this.teamTint })
    this.body.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })
    this.body.roundRect(TORSO_WIDTH / 2, ARM_TOP_Y, ARM_WIDTH, ARM_HEIGHT, ARM_RADIUS)
    this.body.fill({ color: this.teamTint })
    this.body.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })

    this.head.clear()
    this.head.circle(0, HEAD_CENTER_Y, HEAD_R)
    this.head.fill({ color: this.teamTint })
    this.head.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })

    this.redrawMayaOrnaments()

    this.marker.clear()
    this.marker.circle(0, MARKER_OFFSET_Y, MARKER_R)
    this.marker.fill({ color: this.ink, alpha: 0.2 })
    this.marker.stroke({ color: this.teamTint, width: 2.5 })
  }

  /**
   * Maya ornaments: feathered headdress (fan above head), gold accent (small
   * rectangle), and loincloth (darkened trapezoid below torso). Uses palette
   * channels (gold, jade, torch) if available; falls back to ink if not.
   */
  private redrawMayaOrnaments(): void {
    const ornamentColor = this.palette?.jade ?? this.ink
    const goldColor = this.palette?.gold ?? this.ink
    const torchColor = this.palette?.torch ?? this.ink

    // Darken team-tint for loincloth via alpha blending effect (mixed with darker tone)
    const skirtColor = this.darktenColor(this.teamTint)

    this.feathers.clear()
    this.gold.clear()
    this.skirt.clear()

    // Draw feathers: fan above head with alternating colors
    const featherSpacing = FEATHER_SPREAD / (FEATHER_COUNT - 1)
    for (let i = 0; i < FEATHER_COUNT; i++) {
      const xOffset = (i - (FEATHER_COUNT - 1) / 2) * featherSpacing
      const featherColor = i % 2 === 0 ? ornamentColor : torchColor
      this.drawFeather(this.feathers, xOffset, FEATHER_TOP_Y, featherColor)
    }

    // Draw gold accent: small rectangle near ear
    this.gold.rect(-GOLD_WIDTH / 2 + GOLD_X_OFFSET, GOLD_Y, GOLD_WIDTH, GOLD_HEIGHT)
    this.gold.fill({ color: goldColor })
    this.gold.stroke({ color: this.ink, width: 1 })

    // Draw loincloth: trapezoid below torso
    const skirtLeftX = -SKIRT_WIDTH / 2
    const skirtRightX = SKIRT_WIDTH / 2
    const skirtBottomX = SKIRT_WIDTH / 3
    this.skirt.poly([
      skirtLeftX, SKIRT_TOP_Y,
      skirtRightX, SKIRT_TOP_Y,
      skirtBottomX / 2, SKIRT_TOP_Y + SKIRT_HEIGHT,
      -skirtBottomX / 2, SKIRT_TOP_Y + SKIRT_HEIGHT,
    ])
    this.skirt.fill({ color: skirtColor })
    this.skirt.stroke({ color: this.ink, width: 1 })
  }

  /**
   * Draw a single feather as a thin triangle pointing up from the given position.
   */
  private drawFeather(graphics: Graphics, x: number, y: number, color: number): void {
    graphics.poly([
      x, y,
      x - FEATHER_WIDTH / 2, y + FEATHER_HEIGHT,
      x + FEATHER_WIDTH / 2, y + FEATHER_HEIGHT,
    ])
    graphics.fill({ color })
    graphics.stroke({ color: this.ink, width: 1 })
  }

  /**
   * Darken a color by reducing saturation/brightness (simulate shadow).
   * Simplified approach: reduce each channel by ~25%, keeping proportions.
   */
  private darktenColor(color: number): number {
    const r = (color >> 16) & 0xff
    const g = (color >> 8) & 0xff
    const b = color & 0xff
    const darkened = Math.floor(r * 0.75) | (Math.floor(g * 0.75) << 8) | (Math.floor(b * 0.75) << 16)
    return darkened
  }

  /**
   * Ground shadow + team-color base ellipse (Design §5) — drawn on `root`,
   * not `figure`, so they stay grounded through the figure's pose rotation.
   */
  private redrawTeamMarkers(): void {
    this.shadow.clear()
    this.shadow.ellipse(0, SHADOW_OFFSET_Y, SHADOW_RX, SHADOW_RY)
    this.shadow.fill({ color: this.ink, alpha: 0.24 })

    this.teamBase.clear()
    this.teamBase.ellipse(0, TEAM_BASE_OFFSET_Y, TEAM_BASE_RX, TEAM_BASE_RY)
    this.teamBase.fill({ color: this.teamTint })
    this.teamBase.stroke({ color: this.ink, width: 1.5 })
  }

  /**
   * Vector team-symbol shape (triangle/diamond/circle/square) instead of a
   * Text glyph — see Design §5 / SYMBOL_GLYPH_SHAPE.
   */
  private redrawSymbolShape(): void {
    this.symbol.clear()
    const half = SYMBOL_SIZE / 2
    switch (SYMBOL_GLYPH_SHAPE[this.symbolGlyph] ?? 0) {
      case 0: // triangle, point up
        this.symbol.poly([0, -SYMBOL_SIZE, half, 0, -half, 0])
        break
      case 1: // diamond
        this.symbol.poly([0, -SYMBOL_SIZE, half, -half, 0, 0, -half, -half])
        break
      case 2: // circle
        this.symbol.circle(0, -half, half)
        break
      default: // square
        this.symbol.rect(-half, -SYMBOL_SIZE, SYMBOL_SIZE, SYMBOL_SIZE)
    }
    this.symbol.fill({ color: this.ink })
    this.symbol.stroke({ color: this.ink, width: 1 })
  }

  private syncPoseVisual(): void {
    const cfg = POSE_CONFIG[this.pose]
    this.figure.rotation = cfg.rotation
    this.figure.scale.set(cfg.scaleX, cfg.scaleY)
    this.figure.position.set(0, cfg.offsetY)
  }
}
