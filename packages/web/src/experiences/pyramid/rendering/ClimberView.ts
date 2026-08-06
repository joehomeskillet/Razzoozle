/**
 * ClimberView — team-tinted climber figure ensemble (pyr-p5-d / Contract §7).
 *
 * White-alpha sheet frames + `sprite.tint` from a caller-resolved `--team-*`
 * color (never palette fill channels — Grün-Token-Falle). Pose switches are
 * caller-driven (P3-C edge triggers); this view has no state machine.
 *
 * Sprite-with-fallback: without loaded sheet textures the Graphics
 * placeholder (ellipse body+head) stays visible — tests green without assets.
 * Pattern: DummyPlantView / GardenLocustController tint idiom.
 */

import { Container, Graphics, Sprite, Text, Texture } from "pixi.js"
import type { TextStyleOptions } from "pixi.js"

import {
  CLIMBER_POSE_FRAME_MAP,
  createClimberPoseTexture,
  type PyramidFigureAssetAlias,
} from "../assets/climber-figure-aliases"
import type { ClimberPose } from "./climberSlots"

const BODY_RX = 18
const BODY_RY = 28
const HEAD_RX = 14
const HEAD_RY = 16
const LABEL_Y = -(BODY_RY + HEAD_RY + 12)
const SYMBOL_Y = LABEL_Y - 18
const MARKER_OFFSET_Y = -(BODY_RY + HEAD_RY + 22)
const MARKER_R = 11
/** On-screen figure height (sheet frames are ~768px tall). */
const FIGURE_DISPLAY_HEIGHT = 72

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

function isUsableTexture(texture: Texture | undefined): texture is Texture {
  return texture != null && texture.width > 0 && texture.height > 0
}

export interface ClimberViewOptions {
  /**
   * Pre-resolved `--team-*` tint (via `resolveThemeTokenColor`).
   * Never pass palette stone/jungle/jade channels.
   */
  teamTint: number
  teamName: string
  /** Non-color a11y marker (Design §3 — label/symbol beyond tint). */
  teamSymbol: string
  /** `--pyramid-ink` / palette.ink for strokes + label. */
  ink: number
  /**
   * Loaded sheet textures by figure alias. Omit or partial → Graphics
   * placeholder for any pose whose sheet is missing.
   */
  sheets?: Partial<Record<PyramidFigureAssetAlias, Texture>>
}

export class ClimberView {
  readonly root: Container
  private readonly figure: Container
  private readonly body: Graphics
  private readonly head: Graphics
  private readonly label: Text
  private readonly symbol: Text
  private readonly marker: Graphics
  private sprite: Sprite | null = null
  private pose: ClimberPose = "idle"
  private teamTint: number
  private readonly ink: number
  private sheets: Partial<Record<PyramidFigureAssetAlias, Texture>>

  constructor(options: ClimberViewOptions) {
    this.teamTint = options.teamTint
    this.ink = options.ink
    this.sheets = options.sheets ?? {}

    this.root = new Container()
    this.root.label = "climber-view"

    this.figure = new Container()
    this.figure.label = "climber-figure"

    this.body = new Graphics()
    this.body.label = "climber-body"
    this.head = new Graphics()
    this.head.label = "climber-head"
    this.figure.addChild(this.body, this.head)

    this.label = new Text({
      text: options.teamName,
      style: {
        fontFamily: "inherit",
        fontSize: 18,
        fontWeight: "700",
        fill: options.ink,
        stroke: { color: options.ink, width: 2.5 },
        align: "center",
      } satisfies TextStyleOptions,
    })
    this.label.label = "climber-label"
    this.label.anchor.set(0.5, 1)
    this.label.position.set(0, LABEL_Y)

    this.symbol = new Text({
      text: options.teamSymbol,
      style: {
        fontFamily: "inherit",
        fontSize: 16,
        fontWeight: "700",
        fill: options.ink,
        stroke: { color: options.ink, width: 2 },
        align: "center",
      } satisfies TextStyleOptions,
    })
    this.symbol.label = "climber-symbol"
    this.symbol.anchor.set(0.5, 1)
    this.symbol.position.set(0, SYMBOL_Y)

    this.marker = new Graphics()
    this.marker.label = "climber-marker"
    this.marker.visible = false

    this.root.addChild(this.figure, this.label, this.symbol, this.marker)
    this.redrawPlaceholder()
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
    this.redrawPlaceholder()
    if (this.sprite) this.sprite.tint = tint
  }

  setLabel(name: string): void {
    this.label.text = name
  }

  setTeamSymbol(symbol: string): void {
    this.symbol.text = symbol
  }

  setMarkerVisible(on: boolean): void {
    this.marker.visible = on
  }

  /** Hot-swap sheets after async load (keeps view identity stable). */
  setSheets(
    sheets: Partial<Record<PyramidFigureAssetAlias, Texture>>,
  ): void {
    this.sheets = sheets
    this.syncPoseVisual()
  }

  destroy(): void {
    this.disposeSprite()
    this.root.destroy({ children: true })
  }

  private redrawPlaceholder(): void {
    this.body.clear()
    this.body.ellipse(0, 0, BODY_RX, BODY_RY)
    this.body.fill({ color: this.teamTint })
    this.body.stroke({ color: this.ink, width: 2 })
    this.head.clear()
    this.head.ellipse(0, -(BODY_RY + HEAD_RY / 2), HEAD_RX, HEAD_RY)
    this.head.fill({ color: this.teamTint })
    this.head.stroke({ color: this.ink, width: 2 })
    this.marker.clear()
    this.marker.circle(0, MARKER_OFFSET_Y, MARKER_R)
    this.marker.fill({ color: this.ink, alpha: 0.2 })
    this.marker.stroke({ color: this.teamTint, width: 2.5 })
  }

  private syncPoseVisual(): void {
    const cfg = POSE_CONFIG[this.pose]
    this.figure.rotation = cfg.rotation
    this.figure.scale.set(cfg.scaleX, cfg.scaleY)
    this.figure.position.set(0, cfg.offsetY)

    const ref = CLIMBER_POSE_FRAME_MAP[this.pose]
    const sheet = this.sheets[ref.alias]
    if (!isUsableTexture(sheet)) {
      this.disposeSprite()
      this.body.visible = true
      this.head.visible = true
      return
    }

    const frameTex = createClimberPoseTexture(sheet, ref.frame)
    if (!this.sprite) {
      this.sprite = new Sprite(frameTex)
      this.sprite.label = "climber-sprite"
      this.sprite.anchor.set(0.5, 1)
      this.figure.addChild(this.sprite)
    } else {
      this.sprite.texture = frameTex
    }
    this.sprite.tint = this.teamTint
    this.sprite.height = FIGURE_DISPLAY_HEIGHT
    this.sprite.scale.x = this.sprite.scale.y
    this.sprite.visible = true
    this.body.visible = false
    this.head.visible = false
  }

  private disposeSprite(): void {
    if (!this.sprite) return
    if (this.sprite.parent) this.sprite.parent.removeChild(this.sprite)
    this.sprite.destroy()
    this.sprite = null
  }
}
