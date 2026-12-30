/**
 * ClimberView — climber figure ensemble with team marker (pyr-p5-d / Contract
 * §7; redrawn pyrpol-6 as a vector cartoon figure; mayafig-3 sprite option).
 *
 * The vendor sheets (`figur_*` sprites) draw a Maya ceremonial figure with
 * fine garment ornament, feathers and jewelry — detail that was authored for
 * a 768px frame and cannot survive a 68px on-screen height, no matter which
 * half of the sheet is keyed or tinted (pyrpol-2 + its follow-up tried both
 * directions). The figure is instead drawn directly as a handful of closed,
 * team-tinted shapes — head, torso, two arms, two legs — with a dark ink
 * contour, matching the flat-cartoon idiom of the backdrop (Design §1: flat
 * fills, dark edge contour, no gradients, no pixel art). `sheets` stays on
 * `ClimberViewOptions` for source compatibility with `climberSlots.ts`'s
 * asset-loader plumbing.
 *
 * MAYAFIG-3: Vorgefärbte Maya-Sprite-Varianten (12 Team-Colored Assets)
 * ersetzen Tint-Multiplikation. ClimberView wählt die Textur nach Pose +
 * teamIndex (0-3 = red/blue/green/yellow) und rendert ohne sprite.tint
 * (0xFFFFFF). Festfarben (Kopfschmuck) bleiben unangetastet. Falls keine
 * Sprites verfügbar, Fallback auf Vektor-Rendering.
 *
 * MAYAMASK-1: Masken-Sprite-Variante (4 Team-Masken, pose-unabhängig).
 * ClimberView mit figureMode==='mask' wählt die Textur nur nach teamIndex
 * (maya-mask-{team}.png) und rendert ohne sprite.tint (0xFFFFFF).
 * Ornaments + Label-Clearance wie beim Sprite-Pfad.
 *
 * MAYAMASK-2: Masked-Sprite-Variante (12 Ganzkörper-Varianten, pose-abhängig).
 * ClimberView mit figureMode==='masked' wählt die Textur nach Pose + teamIndex
 * (maya-climber-masked-{pose}-{team}.png) — funktioniert wie mayafig-3 mit
 * masked-Assets statt regular Sprites. Rendert ohne sprite.tint (0xFFFFFF).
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
 * Maya adornments (feathered headdress, gold necklace, loincloth) enhance the
 * ceremonial look via palette channels (jade, gold, stoneDeep) — never team-tinted,
 * keeping the figure silhouette readable at 68px. Feathers are filled ellipses
 * above the head; gold is a necklace band; loincloth uses earth/stone tone below torso.
 *
 * Geometry contract: head + torso + legs + 2px of overlap total
 * FIGURE_DISPLAY_HEIGHT (12 + 17 + 17 - 2 = 44 baseline; 18 + 26 + 26 - 2 = 68
 * scaled). Feet land at y = 0 so the team base and shadow anchor correctly
 * under the figure (R4: Payload→Render; the previous 44→68 constant bump
 * only scaled the sprite/labels but left the vector path 44px tall with feet
 * at y = -24, which made the `rest` pose float above its base).
 *
 * Pose switches are caller-driven (P3-C edge triggers); this view has no
 * state machine — `POSE_CONFIG` only supplies a rotation/scale/offset
 * transform applied to the whole figure container.
 *
 * Aura ring (WP pyrmech-1) — a subtle glow rendered when lastRatio is defined
 * (post-reveal), with intensity based on the ratio value (high ratio = brighter
 * aura, indicating team is answering correctly). Provides non-intrusive visual
 * feedback at the climber level without disturbing the primary composition.
 *
 * P2-6: Pose transitions use a cubic-bezier Tween (300ms default).
 * reducedMotion preference (prefers-reduced-motion) immediately applies the end
 * state without animation.
 */

import { Container, Graphics, Sprite, Text } from "pixi.js"
import { ensureReadableColor } from "../../_core/color/contrast"
import { displayFontSize, FALLBACK_FONT, setNameText, sharpenText, textWidth } from "../../_core/display-text"
import type { TextStyleOptions, Texture } from "pixi.js"

import type { PyramidFigureAssetAlias } from "../assets/climber-figure-aliases"
import {
  getMayaMaskAlias,
  getMayaSpriteAlias,
  getMayaMaskedSpriteAlias,
} from "../assets/climber-figure-aliases"
import type { ClimberPose } from "./climberSlots"
import { CLIMB_ANIMATION_DURATION_MS } from "./climberReaction"
import type { PyramidPalette } from "./pyramidPalette"
import { isMotionReduced } from "@razzoozle/web/features/theme/preferences"
import { PYRAMID_LOGICAL } from "./stepMath"
import {
  TweenController,
  EASING,
} from "@razzoozle/web/features/motion/TweenController"

/** On-screen figure height, head top to feet baseline (Design §5). */
const FIGURE_DISPLAY_HEIGHT = 68

/** Dark contour width on every figure shape (Design §1 — flat cartoon, dark edge kontur). */
const FIGURE_STROKE_WIDTH = 2

/** Head — a single circle at the top of the figure box. */
const HEAD_R = 9
const HEAD_TOP_Y = -FIGURE_DISPLAY_HEIGHT
const HEAD_CENTER_Y = HEAD_TOP_Y + HEAD_R

/** Torso — a rounded rect, overlapping the head by 1px so there's no seam. */
const TORSO_WIDTH = 16
const TORSO_HEIGHT = 26
const TORSO_RADIUS = 4
const TORSO_TOP_Y = HEAD_CENTER_Y + HEAD_R - 1
const TORSO_BOTTOM_Y = TORSO_TOP_Y + TORSO_HEIGHT

/**
 * Legs — two rounded rects reaching exactly to the feet baseline (y = 0),
 * the shared anchor the team base and shadow sit below.
 */
const LEG_WIDTH = 5.5
const LEG_HEIGHT = 26
const LEG_GAP = 3
const LEG_RADIUS = 2
const LEG_TOP_Y = TORSO_BOTTOM_Y - 1

/** Arms — two rounded rects flush against the torso's sides. */
const ARM_WIDTH = 4.5
const ARM_HEIGHT = 15
const ARM_RADIUS = 2
const ARM_TOP_Y = TORSO_TOP_Y + 2

/**
 * Maya ornaments: feathered headdress (3 filled ellipses fanning above head),
 * gold necklace (band between head and torso), loincloth (earth-tone trapezoid).
 */
const FEATHER_COUNT = 3
const FEATHER_RX = 2
const FEATHER_RY = 5
const FEATHER_TOP_Y = HEAD_TOP_Y - 3
const FEATHER_SPREAD = 9

const NECKLACE_WIDTH = TORSO_WIDTH + 1
const NECKLACE_HEIGHT = 2
const NECKLACE_Y = HEAD_CENTER_Y + HEAD_R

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
/** The symbol and the marker leave this much room for the name; a taller one lifts them. */
const LABEL_FONT_SIZE = 20
const LABEL_BLOCK_HEIGHT = 28
const SYMBOL_GAP = 4
const SYMBOL_Y = LABEL_Y - LABEL_BLOCK_HEIGHT - SYMBOL_GAP
/** The name stands on a plate in the team colour: the stone behind it is light and dark. */
const PLATE_PAD_X = 10
const PLATE_PAD_Y = 3
const PLATE_RADIUS = 8
const MARKER_R = 9
// SYMBOL_SIZE (10, below) + MARKER_R + a few px of clearance.
const MARKER_OFFSET_Y = SYMBOL_Y - 22

/** Aura ring — three concentric strokes with gold idiom, no team tint. */
const AURA_RADIUS = 30
const AURA_OUTER_HALO_WIDTH = 9.5
const AURA_OUTER_HALO_ALPHA = 0.08
const AURA_MIDDLE_WIDTH = 5.5
const AURA_MIDDLE_ALPHA = 0.12
const AURA_CORE_WIDTH = 2.6
const AURA_CORE_ALPHA = 0.24
const AURA_GLINT_RADIUS = 2.4
const AURA_PULSE_MIN = 0.55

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

/**
 * Sprite display scale: sprites are sized directly via sprite.height = FIGURE_DISPLAY_HEIGHT
 * for precise baseline alignment (anchor.set(0.5, 1), y=0) — no separate scale factor.
 */

const POSE_TWEEN_DURATION_MS = 300
const CHEER_TWEEN_DURATION_MS = 500

/** Climb jump squash/stretch phases (WP-34). Times in ms, scales as decimals. */
const JUMP_STRETCH_DURATION_MS = 60
const JUMP_STRETCH_SCALE_Y = 1.08
const JUMP_STRETCH_SCALE_X = 0.94
const JUMP_SQUASH_START_MS = 300
const JUMP_SQUASH_SCALE_Y = 0.9
const JUMP_SQUASH_SCALE_X = 1.06
const SQUASH_RETURN_DURATION_MS = 60
/** Peak scaleY during elastic return (~110% of neutral). */
const JUMP_RETURN_OVERSHOOT_Y = 1.1

type PoseConfig = {
  rotation: number
  scaleX: number
  scaleY: number
  offsetY: number
}

/** Visual offsets only — not a pose state machine. */
export const POSE_CONFIG: Record<ClimberPose, PoseConfig> = {
  idle: { rotation: 0, scaleX: 1, scaleY: 1, offsetY: 0 },
  ready: { rotation: -0.08, scaleX: 1, scaleY: 1, offsetY: 1 },
  climb: { rotation: -0.2, scaleX: 1, scaleY: 1, offsetY: 2 },
  rest: { rotation: 0.14, scaleX: 0.96, scaleY: 0.96, offsetY: 2 },
  cheer: { rotation: 0, scaleX: 1.08, scaleY: 1.04, offsetY: -2 },
  final: { rotation: 0, scaleX: 1.06, scaleY: 1.02, offsetY: -1 },
}

/**
 * Render mode for the climber figure (pyr-p5-d + mayafig-3 + mayamask-1 + mayamask-2).
 * - 'sprite': pre-colored whole-body Maya sprite (mayafig-3 default) — pose + team.
 * - 'mask': pre-colored Maya mask sprite (mayamask-1) — pose-independent, team only.
 * - 'masked': pre-colored masked whole-body Maya sprite (mayamask-2) — pose + team.
 * - 'vector': closed team-tinted vector shapes (pyrpol-6 fallback).
 *
 * Each mode is mutually exclusive per render: mask / sprite / masked / vector never
 * composite. Construction time is the only point that selects the mode —
 * callers that want a different mode rebuild the slot.
 */
export type ClimberFigureMode = "vector" | "sprite" | "mask" | "masked"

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
   * If provided, uses jade/torch for feathers, gold for necklace, stoneDeep for skirt.
   * If omitted, ornaments draw with ink (fallback, less colorful).
   */
  palette?: PyramidPalette
  /**
   * Optional sprite textures for the maya climber. If provided and the
   * current pose maps to a sprite (based on teamIndex), the pre-tinted team
   * sprite renders without tint; otherwise the figure draws as vector shapes
   * (pyrpol-6 + mayafig-1 ornaments). Sprite and vector rendering are
   * mutually exclusive per pose (R11).
   */
  sheets?: Partial<Record<PyramidFigureAssetAlias, Texture>>
  /**
   * Team index (0-3 = red/blue/green/yellow) for maya sprite variant selection.
   * If undefined, vector rendering is used as fallback.
   */
  teamIndex?: number
  /**
   * Render mode for the figure. Defaults to 'masked' (mayamask-2 production).
   * 'sprite' selects the pose-dependent whole-body sprite path (mayafig-3).
   * 'masked' selects the pose-dependent masked sprite path (mayamask-2).
   * 'vector' forces the closed-shape fallback regardless of available sheets.
   */
  figureMode?: ClimberFigureMode
  /**
   * If true, all motion is disabled instantly (poses snap to their end
   * state, no breathing/cheer loops, no climb spring). Falls back to the
   * browser's `prefers-reduced-motion` media query when omitted.
   */
  reducedMotion?: boolean
  /** Font size of the name in the units of the scene. Defaults to that of a 16:9 screen. */
  nameSize?: number
}

export class ClimberView {
  readonly root: Container
  private readonly shadow: Graphics
  private readonly teamBase: Graphics
  private readonly figure: Container
  private readonly body: Graphics
  private readonly head: Graphics
  private readonly feathers: Graphics
  private readonly necklace: Graphics
  private readonly skirt: Graphics
  private readonly plate: Graphics
  private readonly label: Text
  private readonly symbol: Graphics
  private readonly marker: Graphics
  private readonly aura: Graphics
  private pose: ClimberPose = "idle"
  private teamTint: number
  private teamContrast: number
  private readonly ink: number
  private readonly palette?: PyramidPalette
  private symbolGlyph: string
  private readonly sheets?: Partial<Record<PyramidFigureAssetAlias, Texture>>
  private readonly teamIndex?: number
  private readonly figureMode: ClimberFigureMode
  private lastRatio: number | undefined
  private tweenController = new TweenController()
  private reducedMotion = false
  private cheerMode = false
  private cheerStartMs: number | undefined
  private animationNowMs = 0
  private climb: { from: PoseConfig; startMs: number } | undefined
  private motionQuery: MediaQueryList | undefined
  private motionChangeListener: (() => void) | undefined

  constructor(options: ClimberViewOptions) {
    this.teamTint = options.teamTint
    this.ink = options.ink
    this.teamContrast = ensureReadableColor(options.ink, options.teamTint)
    this.palette = options.palette
    this.symbolGlyph = options.teamSymbol
    this.sheets = options.sheets
    this.teamIndex = options.teamIndex
    this.figureMode = options.figureMode ?? "masked"
    this.reducedMotion =
      options.reducedMotion ?? this.bindReducedMotionPreference()

    this.root = new Container()
    this.root.label = "climber-view"

    this.shadow = new Graphics()
    this.shadow.label = "climber-shadow"
    this.teamBase = new Graphics()
    this.teamBase.label = "climber-team-base"

    this.figure = new Container()
    this.figure.label = "climber-figure"
    // Foot baseline: feet sit at local y=0; pivot at origin so scale grows
    // upward (stretch/squash) without lifting the ground contact point.
    // (Container uses pivot; Sprite equivalent would be anchor (0.5, 1).)
    this.figure.pivot.set(0, 0)

    this.body = new Graphics()
    this.body.label = "climber-body"
    this.head = new Graphics()
    this.head.label = "climber-head"
    this.feathers = new Graphics()
    this.feathers.label = "climber-feathers"
    this.necklace = new Graphics()
    this.necklace.label = "climber-necklace"
    this.skirt = new Graphics()
    this.skirt.label = "climber-skirt"

    this.figure.addChild(
      this.feathers,
      this.body,
      this.head,
      this.necklace,
      this.skirt,
    )

    this.plate = new Graphics()
    this.plate.label = "climber-label-plate"
    this.label = new Text({
      text: "",
      style: {
        fontFamily: FALLBACK_FONT,
        fontWeight: "700",
        align: "center",
      } satisfies TextStyleOptions,
    })
    this.label.label = "climber-label"
    this.label.anchor.set(0.5, 1)
    this.label.position.set(0, LABEL_Y)
    sharpenText(this.label)

    this.symbol = new Graphics()
    this.symbol.label = "climber-symbol"

    this.marker = new Graphics()
    this.marker.label = "climber-marker"
    this.marker.visible = false

    this.aura = new Graphics()
    this.aura.label = "climber-aura"
    this.aura.visible = false

    this.root.addChild(
      this.shadow,
      this.teamBase,
      this.aura,
      this.figure,
      this.plate,
      this.label,
      this.symbol,
      this.marker,
    )
    this.redrawFigure()
    this.redrawTeamMarkers()
    this.setNameSize(options.nameSize ?? displayFontSize(PYRAMID_LOGICAL.width, PYRAMID_LOGICAL.height))
    this.setLabel(options.teamName)
    this.redrawSymbolShape()
    this.syncPoseVisual()
    this.redrawAura()
  }

  getPose(): ClimberPose {
    return this.pose
  }

  /** Caller-driven pose switch (P3-C edge trigger) — animates via Tween. */
  setPose(
    pose: ClimberPose,
    durationMs: number = POSE_TWEEN_DURATION_MS,
  ): void {
    if (pose === this.pose) return

    const from: PoseConfig = {
      rotation: this.figure.rotation,
      scaleX: this.figure.scale.x,
      scaleY: this.figure.scale.y,
      offsetY: this.figure.position.y,
    }
    this.tweenController.destroy()
    this.pose = pose
    this.redrawFigure()

    // Leaving a moment pose: clean up its transient FX before starting new ones.
    this.climb = undefined
    this.cheerStartMs = undefined
    this.resetTransientFx()

    if (this.reducedMotion || pose === "final") {
      this.syncPoseVisual()
      return
    }

    if (pose === "climb") {
      this.climb = { from, startMs: this.animationNowMs }
      return
    }

    const effectiveDurationMs =
      pose === "cheer" ? CHEER_TWEEN_DURATION_MS : durationMs
    if (pose === "cheer") {
      this.cheerMode = true
      this.cheerStartMs = this.animationNowMs
      this.redrawAura()
    }

    this.startPoseTween(pose, effectiveDurationMs)
  }

  private startPoseTween(pose: ClimberPose, durationMs: number): void {
    const from: PoseConfig = {
      rotation: this.figure.rotation,
      scaleX: this.figure.scale.x,
      scaleY: this.figure.scale.y,
      offsetY: this.figure.position.y,
    }
    const to = POSE_CONFIG[pose]

    this.tweenController.start({
      from,
      to,
      durationMs,
      easing: EASING.pose,
      startMs: this.animationNowMs,
      onUpdate: (current) => {
        if (current.rotation !== undefined)
          this.figure.rotation = current.rotation
        if (current.scaleX !== undefined && current.scaleY !== undefined) {
          this.figure.scale.set(current.scaleX, current.scaleY)
        }
        if (current.offsetY !== undefined)
          this.figure.position.set(0, current.offsetY)
      },
    })
  }

  /** `contrast` is the text on the team colour; without it the ink is shaded until it reads there. */
  setTeamTint(tint: number, contrast = ensureReadableColor(this.ink, tint)): void {
    this.teamTint = tint
    this.teamContrast = contrast
    this.redrawFigure()
    this.redrawTeamMarkers()
    this.redrawPlate()
    this.redrawAura()
  }

  setLabel(name: string): void {
    setNameText(this.label, name, () => this.redrawPlate())
    this.redrawPlate()
  }

  /** A taller name pushes the symbol and marker above it up. */
  setNameSize(size: number): void {
    this.label.style.fontSize = size
    const lift = Math.ceil((size - LABEL_FONT_SIZE) * 1.25)
    this.symbol.y = SYMBOL_Y - lift
    this.marker.y = -lift
    this.redrawPlate()
  }

  setTeamSymbol(symbol: string): void {
    this.symbolGlyph = symbol
    this.redrawSymbolShape()
  }

  setMarkerVisible(on: boolean): void {
    this.marker.visible = on
  }

  setLastRatio(ratio: number | undefined): void {
    if (ratio === this.lastRatio) return
    this.lastRatio = ratio
    this.redrawAura()
  }

  updateTweens(nowMs: number): void {
    this.animationNowMs = nowMs
    this.tweenController.update(nowMs)
    this.updateClimb(nowMs)
    this.updateCheer(nowMs)
  }

  destroy(): void {
    this.climb = undefined
    this.cheerStartMs = undefined
    this.tweenController.destroy()
    if (this.motionQuery && this.motionChangeListener) {
      this.motionQuery.removeEventListener("change", this.motionChangeListener)
    }
    this.root.destroy({ children: true })
  }

  /**
   * Get maya sprite texture for current pose + team (vorgefärbte Variante).
   * Returns null if no sprite is available; fallback is vector rendering.
   */
  private getMayaSpriteTexture(): Texture | null {
    if (!this.sheets || this.teamIndex === undefined) return null

    const alias = getMayaSpriteAlias(this.pose === "rest" ? "idle" : this.pose, this.teamIndex)
    if (!alias) return null

    const texture = this.sheets[alias]
    return texture ?? null
  }

  /**
   * Get maya masked sprite texture for current pose + team (mayamask-2).
   * Returns null if no masked sprite is available; fallback is vector rendering.
   */
  private getMayaMaskedSpriteTexture(): Texture | null {
    if (!this.sheets || this.teamIndex === undefined) return null

    const alias = getMayaMaskedSpriteAlias(this.pose === "rest" ? "idle" : this.pose, this.teamIndex)
    if (!alias) return null

    const texture = this.sheets[alias]
    return texture ?? null
  }

  /**
   * Get maya mask texture for current team (pose-unabhängig, mayamask-1).
   * Returns null when no mask sheet is available or teamIndex is unset;
   * the caller falls back to vector rendering.
   */
  private getMayaMaskTexture(): Texture | null {
    if (!this.sheets || this.teamIndex === undefined) return null

    const alias = getMayaMaskAlias(this.teamIndex)
    if (!alias) return null

    const texture = this.sheets[alias]
    return texture ?? null
  }

  /**
   * Render the figure — as a pre-colored team sprite when one exists for this
   * pose + team (no tint, 0xFFFFFF — R11: mutually exclusive with vector), or
   * as closed team-tinted vector shapes with a dark ink contour and Maya
   * ornaments (feathers, necklace, loincloth) drawn from palette channels
   * (pyrpol-6 + mayafig-1). Feet sit exactly at y = 0, the shared baseline
   * the team base and shadow anchor below.
   *
   * `figureMode` selects the active path (R11 — sprite and vector paths are
   * mutually exclusive):
   *   - 'mask'   — pose-independent team mask sprite (mayamask-1); falls
   *                back to vector when no mask sheet is loaded.
   *   - 'sprite' — pose+team whole-body sprite (mayafig-3); falls back to
   *                vector when no sprite sheet is loaded for current pose.
   *   - 'masked' — pose+team masked whole-body sprite (mayamask-2); falls back to
   *                vector when no masked sprite sheet is loaded for current pose.
   *   - 'vector' — closed-shape team-tinted vector figure (pyrpol-6 fallback).
   *
   * Mask, sprite, and masked share the same baseline layout: height =
   * FIGURE_DISPLAY_HEIGHT, anchor (0.5, 1), position y = 0, tint 0xffffff
   * (pre-colored, no tint multiplication). Maya ornaments (feathers,
   * necklace, loincloth) remain drawn regardless of mode.
   */
  private redrawFigure(): void {
    // Decide which texture (if any) drives the sprite layer.
    const maskTexture =
      this.figureMode === "mask" ? this.getMayaMaskTexture() : null
    const spriteTexture =
      this.figureMode === "sprite" ? this.getMayaSpriteTexture() : null
    const maskedSpriteTexture =
      this.figureMode === "masked" ? this.getMayaMaskedSpriteTexture() : null
    const activeTexture = maskTexture ?? spriteTexture ?? maskedSpriteTexture

    // Clear vector rendering graphics, then hide them when a sprite/mask
    // path is active. Clearing alone leaves the empty Graphics on the
    // figure — `visible = false` is what actually keeps the vector body
    // and head out of the rendered output (R11 mutual exclusivity).
    this.body.clear()
    this.head.clear()

    if (activeTexture) {
      // SPRITE/MASK/MASKED RENDERING PATH: pre-colored team variant, no tint.
      this.body.visible = false
      this.head.visible = false

      const existingSprite = this.figure.children.find(
        (c) => c instanceof Sprite,
      ) as Sprite | undefined
      if (existingSprite && existingSprite.texture === activeTexture) {
        // Sprite already exists with correct texture; ensure sizing + tint.
        existingSprite.height = FIGURE_DISPLAY_HEIGHT
        existingSprite.scale.x = existingSprite.scale.y
        existingSprite.tint = 0xffffff
      } else {
        // Create new sprite.
        if (existingSprite) {
          this.figure.removeChild(existingSprite)
          existingSprite.destroy()
        }

        const newSprite = new Sprite(activeTexture)
        newSprite.label = "climber-sprite"
        // Scale to match vector figure height (88px → 68px display).
        newSprite.height = FIGURE_DISPLAY_HEIGHT
        newSprite.scale.x = newSprite.scale.y // Maintain aspect ratio
        // Anchor at feet (0.5 = centered x, 1 = bottom y = feet on baseline).
        newSprite.anchor.set(0.5, 1)
        // Feet sit at y = 0, shared baseline with team base + shadow.
        newSprite.position.set(0, 0)
        newSprite.tint = 0xffffff // No tint — pre-colored variant.
        this.figure.addChild(newSprite)
      }
    } else {
      // VECTOR RENDERING PATH: team-tinted shapes (pyrpol-6 fallback; R11).
      this.body.visible = true
      this.head.visible = true

      // Ensure no sprite is in the container.
      const existingSprite = this.figure.children.find(
        (c) => c instanceof Sprite,
      )
      if (existingSprite) {
        this.figure.removeChild(existingSprite)
        existingSprite.destroy()
      }

      // Re-draw vector shapes (original pyrpol-6 code).
      this.body.roundRect(
        -TORSO_WIDTH / 2,
        TORSO_TOP_Y,
        TORSO_WIDTH,
        TORSO_HEIGHT,
        TORSO_RADIUS,
      )
      this.body.fill({ color: this.teamTint })
      this.body.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })

      this.body.roundRect(
        -(LEG_GAP / 2 + LEG_WIDTH),
        LEG_TOP_Y,
        LEG_WIDTH,
        LEG_HEIGHT,
        LEG_RADIUS,
      )
      this.body.fill({ color: this.teamTint })
      this.body.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })
      this.body.roundRect(
        LEG_GAP / 2,
        LEG_TOP_Y,
        LEG_WIDTH,
        LEG_HEIGHT,
        LEG_RADIUS,
      )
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
      this.body.roundRect(
        TORSO_WIDTH / 2,
        ARM_TOP_Y,
        ARM_WIDTH,
        ARM_HEIGHT,
        ARM_RADIUS,
      )
      this.body.fill({ color: this.teamTint })
      this.body.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })

      this.head.circle(0, HEAD_CENTER_Y, HEAD_R)
      this.head.fill({ color: this.teamTint })
      this.head.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })
    }

    this.redrawMayaOrnaments()

    this.marker.clear()
    this.marker.circle(0, MARKER_OFFSET_Y, MARKER_R)
    this.marker.fill({ color: this.ink, alpha: 0.2 })
    const markerColor = this.palette?.gold ?? this.ink
    this.marker.stroke({ color: markerColor, width: 2.5 })
  }

  /**
   * Maya ornaments: feathered headdress (3 filled ellipses fanning above head),
   * gold necklace (band between head and torso), and loincloth (earth-tone
   * trapezoid below torso). Uses palette channels (jade, torch, gold, stoneDeep);
   * falls back to ink if palette not provided.
   */
  private redrawMayaOrnaments(): void {
    const featherColor1 = this.palette?.jade ?? this.ink
    const featherColor2 = this.palette?.torch ?? this.ink
    const necklaceColor = this.palette?.gold ?? this.ink
    const skirtColor = this.palette?.stoneDeep ?? this.ink

    this.feathers.clear()
    this.necklace.clear()
    this.skirt.clear()

    // Draw feathers: 3 filled ellipses fanning above head (alternating colors)
    const featherSpacing = FEATHER_SPREAD / (FEATHER_COUNT - 1)
    for (let i = 0; i < FEATHER_COUNT; i++) {
      const xOffset = (i - (FEATHER_COUNT - 1) / 2) * featherSpacing
      const featherColor = i % 2 === 0 ? featherColor1 : featherColor2
      this.feathers.ellipse(xOffset, FEATHER_TOP_Y, FEATHER_RX, FEATHER_RY)
      this.feathers.fill({ color: featherColor })
      this.feathers.stroke({ color: this.ink, width: 1 })
    }

    // Draw necklace: horizontal band between head and torso (full torso width)
    this.necklace.rect(
      -NECKLACE_WIDTH / 2,
      NECKLACE_Y,
      NECKLACE_WIDTH,
      NECKLACE_HEIGHT,
    )
    this.necklace.fill({ color: necklaceColor })
    this.necklace.stroke({ color: this.ink, width: 1 })

    // Draw loincloth: trapezoid below torso (earth-tone, not team-tinted)
    const skirtLeftX = -SKIRT_WIDTH / 2
    const skirtRightX = SKIRT_WIDTH / 2
    const skirtBottomX = SKIRT_WIDTH / 3
    this.skirt.poly([
      skirtLeftX,
      SKIRT_TOP_Y,
      skirtRightX,
      SKIRT_TOP_Y,
      skirtBottomX / 2,
      SKIRT_TOP_Y + SKIRT_HEIGHT,
      -skirtBottomX / 2,
      SKIRT_TOP_Y + SKIRT_HEIGHT,
    ])
    this.skirt.fill({ color: skirtColor })
    this.skirt.stroke({ color: this.ink, width: 1 })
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

  private redrawPlate(): void {
    this.label.style.fill = this.teamContrast
    const width = textWidth(this.label) + 2 * PLATE_PAD_X
    const height = 1.2 * this.label.style.fontSize + 2 * PLATE_PAD_Y
    this.plate.clear()
    this.plate.roundRect(-width / 2, LABEL_Y + PLATE_PAD_Y - height, width, height, PLATE_RADIUS)
    this.plate.fill({ color: this.teamTint })
    this.plate.stroke({ color: this.ink, width: FIGURE_STROKE_WIDTH })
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
    // Update sprite/vector rendering when pose changes
    this.redrawFigure()

    const cfg = POSE_CONFIG[this.pose]
    this.figure.rotation = cfg.rotation
    this.figure.scale.set(cfg.scaleX, cfg.scaleY)
    this.figure.position.set(0, cfg.offsetY)
  }

  private bindReducedMotionPreference(): boolean {
    this.motionQuery = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")
    this.motionChangeListener = (): void => this.setReducedMotion(isMotionReduced())
    this.motionQuery?.addEventListener("change", this.motionChangeListener)
    return isMotionReduced()
  }

  private setReducedMotion(reduced: boolean): void {
    if (this.reducedMotion === reduced) return
    this.reducedMotion = reduced
    if (!reduced) return
    this.tweenController.destroy()
    this.climb = undefined
    this.cheerStartMs = undefined
    this.resetTransientFx()
    this.syncPoseVisual()
  }

  private resetTransientFx(): void {
    this.cheerMode = false
    this.shadow.alpha = 1
    this.aura.alpha = 1
    this.aura.rotation = 0
    this.aura.scale.set(1, 1)
    this.redrawAura()
  }

  private updateClimb(nowMs: number): void {
    if (!this.climb) return
    const elapsed = nowMs - this.climb.startMs
    if (elapsed >= CLIMB_ANIMATION_DURATION_MS) {
      this.climb = undefined
      this.syncPoseVisual()
      return
    }

    const t = elapsed / CLIMB_ANIMATION_DURATION_MS
    const fromCfg = this.climb.from
    const toCfg = POSE_CONFIG.climb
    const easedT = EASING.pose(t)

    // Rotation follows the pose tween from the previous pose into climb.
    this.figure.rotation =
      fromCfg.rotation + (toCfg.rotation - fromCfg.rotation) * easedT

    // Squash & stretch scale phases (foot-anchored). reducedMotion never
    // enters climb (setPose snaps via syncPoseVisual).
    // Timeline over CLIMB_ANIMATION_DURATION_MS (400ms):
    //   0–60ms   stretch takeoff
    //   60–180ms settle to neutral mid-air
    //   180–280ms squash on landing (until return window)
    //   280–400ms elastic return with Y overshoot
    let scaleX = 1
    let scaleY = 1
    const returnStartMs =
      CLIMB_ANIMATION_DURATION_MS - SQUASH_RETURN_DURATION_MS

    if (elapsed < JUMP_STRETCH_DURATION_MS) {
      // Phase 1: stretch up / squeeze horizontal, ease-out.
      const p = EASING.easeOutQuad(elapsed / JUMP_STRETCH_DURATION_MS)
      scaleX = fromCfg.scaleX + (JUMP_STRETCH_SCALE_X - fromCfg.scaleX) * p
      scaleY = fromCfg.scaleY + (JUMP_STRETCH_SCALE_Y - fromCfg.scaleY) * p
    } else if (elapsed < JUMP_SQUASH_START_MS) {
      // Phase 2: ease back to neutral before landing.
      const settleMs = JUMP_SQUASH_START_MS - JUMP_STRETCH_DURATION_MS
      const p = EASING.easeInOutQuad(
        (elapsed - JUMP_STRETCH_DURATION_MS) / settleMs,
      )
      scaleX = JUMP_STRETCH_SCALE_X + (1 - JUMP_STRETCH_SCALE_X) * p
      scaleY = JUMP_STRETCH_SCALE_Y + (1 - JUMP_STRETCH_SCALE_Y) * p
    } else if (elapsed < returnStartMs) {
      // Phase 3: squash landing (bulge X, compress Y), ease-out.
      const squashMs = returnStartMs - JUMP_SQUASH_START_MS
      const p = EASING.easeOutQuad(
        (elapsed - JUMP_SQUASH_START_MS) / squashMs,
      )
      scaleX = 1 + (JUMP_SQUASH_SCALE_X - 1) * p
      scaleY = 1 + (JUMP_SQUASH_SCALE_Y - 1) * p
    } else {
      // Phase 4: elastic return to 1.0; Y overshoots ~110% then settles.
      const p = (elapsed - returnStartMs) / SQUASH_RETURN_DURATION_MS
      const easeP = EASING.easeOutQuad(p)
      scaleX = JUMP_SQUASH_SCALE_X + (1 - JUMP_SQUASH_SCALE_X) * easeP
      // Base lerp 0.9→1.0 plus sine lobe; amp chosen so mid-phase ≈ 1.10.
      const midBase =
        JUMP_SQUASH_SCALE_Y + (1 - JUMP_SQUASH_SCALE_Y) * 0.5
      const overshootAmp = JUMP_RETURN_OVERSHOOT_Y - midBase
      scaleY =
        JUMP_SQUASH_SCALE_Y +
        (1 - JUMP_SQUASH_SCALE_Y) * p +
        overshootAmp * Math.sin(Math.PI * p)
    }
    this.figure.scale.set(scaleX, scaleY)

    // Translate/bounce: jump up with a landing wobble over 400ms.
    const jumpY =
      -14 * Math.sin(Math.PI * t) + 4 * Math.sin(2 * Math.PI * t) * (1 - t)
    const baseOffsetY =
      fromCfg.offsetY + (toCfg.offsetY - fromCfg.offsetY) * easedT
    this.figure.position.set(0, baseOffsetY + jumpY)
  }

  private updateCheer(nowMs: number): void {
    if (this.pose !== "cheer" || this.reducedMotion) {
      if (this.shadow.alpha !== 1) this.shadow.alpha = 1
      if (this.aura.alpha !== 1) this.aura.alpha = 1
      return
    }

    if (this.cheerStartMs === undefined) this.cheerStartMs = nowMs
    const elapsed = nowMs - this.cheerStartMs

    // Pulsating shadow.
    const pulse = Math.sin(Math.PI * Math.min(1, elapsed / CHEER_TWEEN_DURATION_MS)) ** 2
    this.shadow.alpha = 1 - 0.4 * pulse
    this.aura.alpha = 1 - (1 - AURA_PULSE_MIN) * pulse
    this.aura.visible = true
    this.aura.rotation = 2 * Math.PI * Math.min(1, elapsed / CHEER_TWEEN_DURATION_MS)
    const haloScale = 1 + 0.08 * pulse
    this.aura.scale.set(haloScale, haloScale)
  }



  /**
   * Aura ring — three concentric strokes with gold idiom (torch → gold → sun),
   * no team tint. Visible when lastRatio is defined or cheerMode is active.
   * Intensity modulated by lastRatio (0 = 0.45 factor, 1 = 1.0 factor) or
   * cheerMode (= 1.0 factor). Glint disc at current rotation angle.
   */
  private redrawAura(): void {
    this.aura.clear()
    this.aura.alpha = 1
    this.aura.rotation = 0
    this.aura.scale.set(1, 1)
    if (this.lastRatio === undefined && !this.cheerMode) {
      this.aura.visible = false
      return
    }
    this.aura.visible = true

    // Intensity factor: clamp lastRatio to [0, 1], compute f = 0.45 + 0.55 * ratio.
    // cheerMode forces f = 1.
    const clampedRatio = Math.max(0, Math.min(1, this.lastRatio ?? 0))
    const intensityFactor = this.cheerMode ? 1 : 0.45 + 0.55 * clampedRatio

    // Three concentric strokes at the same radius (AURA_RADIUS).
    const y = -FIGURE_DISPLAY_HEIGHT / 2
    this.aura.pivot.y = y
    this.aura.y = y
    const torchColor = this.palette?.torch ?? this.ink
    const goldColor = this.palette?.gold ?? this.ink
    const sunColor = this.palette?.sun ?? this.ink

    // Outer halo (torch, widest).
    this.aura.circle(0, y, AURA_RADIUS)
    this.aura.stroke({
      color: torchColor,
      width: AURA_OUTER_HALO_WIDTH,
      alpha: AURA_OUTER_HALO_ALPHA * intensityFactor,
    })

    // Middle ring (gold).
    this.aura.circle(0, y, AURA_RADIUS)
    this.aura.stroke({
      color: goldColor,
      width: AURA_MIDDLE_WIDTH,
      alpha: AURA_MIDDLE_ALPHA * intensityFactor,
    })

    // Core (sun, crispest).
    this.aura.circle(0, y, AURA_RADIUS)
    this.aura.stroke({
      color: sunColor,
      width: AURA_CORE_WIDTH,
      alpha: AURA_CORE_ALPHA * intensityFactor,
    })

    // Glint disc: a small filled circle at angle 0 (top) when reducedMotion,
    // or at the rotation angle during animation (determined by updateCheer).
    const glintAngle = this.aura.rotation ?? 0
    const glintX = Math.sin(glintAngle) * AURA_RADIUS
    const glintY = y - Math.cos(glintAngle) * AURA_RADIUS
    this.aura.circle(glintX, glintY, AURA_GLINT_RADIUS)
    this.aura.fill({
      color: sunColor,
      alpha: 0.85 * intensityFactor,
    })
  }
}
