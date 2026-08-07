/**
 * ClimberView — climber figure ensemble with team marker (pyr-p5-d / Contract
 * §7, revised pyrpol-2 / `docs/design/pyramid-polish-spec.md` §5).
 *
 * Vendor sheet frames are opaque white-background line art, not white-alpha
 * masks — `sprite.tint` on the full frame used to multiply the team color
 * onto that opaque white field, producing a filled color block instead of a
 * figure. The sheet's white background is keyed to transparent on load
 * (`buildWhiteKeyedFrameTexture`) so the near-black silhouette shows through
 * on its own; team affiliation is carried by a separate colored base ellipse
 * beside/under the figure (never a caller-resolved `--team-*` color, but
 * never the palette fill channels either — Grün-Token-Falle) plus a ground
 * shadow so the figure reads as standing on the step.
 *
 * Pose switches are caller-driven (P3-C edge triggers); this view has no
 * state machine.
 *
 * Sprite-with-fallback: without loaded sheet textures the Graphics
 * placeholder (ellipse body+head) stays visible — tests green without assets.
 * Pattern: DummyPlantView / GardenLocustController tint idiom.
 */

import { Container, Graphics, Sprite, Text, Texture, TextureSource } from "pixi.js"
import type { TextStyleOptions } from "pixi.js"

import {
  CLIMBER_POSE_FRAME_MAP,
  createClimberPoseTexture,
  type FrameRect,
  type PyramidFigureAssetAlias,
} from "../assets/climber-figure-aliases"
import type { ClimberPose } from "./climberSlots"

const BODY_RX = 11
const BODY_RY = 17
const HEAD_RX = 9
const HEAD_RY = 10
const LABEL_Y = -(BODY_RY + HEAD_RY + 12)
const SYMBOL_Y = LABEL_Y - 18
const MARKER_OFFSET_Y = -(BODY_RY + HEAD_RY + 22)
const MARKER_R = 11
/** On-screen figure height (Design §5 — sheet frames are 768px tall natively). */
const FIGURE_DISPLAY_HEIGHT = 44

/** Ground shadow ellipse — anchors the figure to the step instead of floating. */
const SHADOW_RX = 16
const SHADOW_RY = 4
const SHADOW_OFFSET_Y = 3

/**
 * Team-color base ellipse (Design §5 — team is a marker beside the figure,
 * never a full-figure tint).
 */
const TEAM_BASE_RX = 11
const TEAM_BASE_RY = 3.5
const TEAM_BASE_OFFSET_Y = 1

/**
 * Team symbol drawn as a vector shape (triangle/diamond/circle/square),
 * same idiom as `AnswerButton`'s `ShapeIcon` — avoids Canvas Tofu-Kästchen
 * risk from `▲ ◆ ● ■` glyphs in an unloaded font (Design §5).
 */
const SYMBOL_SIZE = 16
const SYMBOL_GLYPH_SHAPE: Record<string, number> = {
  "▲": 0,
  "◆": 1,
  "●": 2,
  "■": 3,
}

/**
 * Luminance band for keying the vendor sheets' white background to alpha 0
 * (measured: opaque white bg + near-black (35,31,32) silhouette, no other
 * hues — see WP pyrpol-2). Pixels at/above TRANSPARENT_MIN vanish; pixels
 * at/below OPAQUE_MAX are untouched; the band between fades linearly so
 * anti-aliased edges don't get a hard cutout.
 */
const WHITE_KEY_OPAQUE_MAX = 210
const WHITE_KEY_TRANSPARENT_MIN = 245

/**
 * Cache of white-keyed pose-frame textures so the per-pixel scan runs once
 * per (sheet, frame) pair, not per pose switch or per climber instance — all
 * climbers share the same three vendor sheets.
 */
const transparentFrameCache = new WeakMap<Texture, Map<string, Texture>>()

function frameCacheKey(frame: FrameRect): string {
  return `${frame.x},${frame.y},${frame.w},${frame.h}`
}

function isRasterImageResource(resource: unknown): resource is CanvasImageSource {
  return (
    resource instanceof HTMLCanvasElement ||
    resource instanceof HTMLImageElement ||
    (typeof ImageBitmap !== "undefined" && resource instanceof ImageBitmap)
  )
}

/**
 * Crop a pose frame from the sheet and key its opaque white background to
 * transparent. Falls back to the plain (unkeyed) crop when no 2D canvas is
 * available — SSR, unit tests (`environment: "node"`, no DOM), or a source
 * type this can't rasterize (e.g. the raw-buffer `Texture.WHITE` used by
 * tests). Correctness in the browser only; the fallback exists so callers
 * without a real vendor sheet still get a usable (if untinted) texture.
 */
function buildWhiteKeyedFrameTexture(sheet: Texture, frame: FrameRect): Texture {
  const plain = createClimberPoseTexture(sheet, frame)
  if (typeof document === "undefined") return plain

  const resource: unknown = sheet.source.resource
  if (!isRasterImageResource(resource)) return plain

  const cacheKey = frameCacheKey(frame)
  let bySheet = transparentFrameCache.get(sheet)
  const cached = bySheet?.get(cacheKey)
  if (cached) return cached

  const canvas = document.createElement("canvas")
  canvas.width = frame.w
  canvas.height = frame.h
  const ctx = canvas.getContext("2d")
  if (!ctx) return plain

  ctx.drawImage(resource, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h)
  const image = ctx.getImageData(0, 0, frame.w, frame.h)
  const data = image.data
  const band = WHITE_KEY_TRANSPARENT_MIN - WHITE_KEY_OPAQUE_MAX
  for (let i = 0; i < data.length; i += 4) {
    const luminance = (data[i] + data[i + 1] + data[i + 2]) / 3
    if (luminance >= WHITE_KEY_TRANSPARENT_MIN) {
      data[i + 3] = 0
    } else if (luminance > WHITE_KEY_OPAQUE_MAX) {
      const fade = (luminance - WHITE_KEY_OPAQUE_MAX) / band
      data[i + 3] = Math.round(data[i + 3] * (1 - fade))
    }
  }
  ctx.putImageData(image, 0, 0)

  const keyed = new Texture({ source: TextureSource.from(canvas) })
  if (!bySheet) {
    bySheet = new Map()
    transparentFrameCache.set(sheet, bySheet)
  }
  bySheet.set(cacheKey, keyed)
  return keyed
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

function isUsableTexture(texture: Texture | undefined): texture is Texture {
  return texture != null && texture.width > 0 && texture.height > 0
}

export interface ClimberViewOptions {
  /**
   * Pre-resolved `--team-*` tint (via `resolveThemeTokenColor`). Drawn on
   * the team base ellipse (Design §5) and the Graphics placeholder — never
   * multiplied onto the sprite frame, and never a palette fill channel.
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
  private readonly shadow: Graphics
  private readonly teamBase: Graphics
  private readonly figure: Container
  private readonly body: Graphics
  private readonly head: Graphics
  private readonly label: Text
  private readonly symbol: Graphics
  private readonly marker: Graphics
  private sprite: Sprite | null = null
  private pose: ClimberPose = "idle"
  private teamTint: number
  private readonly ink: number
  private symbolGlyph: string
  private sheets: Partial<Record<PyramidFigureAssetAlias, Texture>>

  constructor(options: ClimberViewOptions) {
    this.teamTint = options.teamTint
    this.ink = options.ink
    this.symbolGlyph = options.teamSymbol
    this.sheets = options.sheets ?? {}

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
    this.figure.addChild(this.body, this.head)

    this.label = new Text({
      text: options.teamName,
      style: {
        fontFamily: "sans-serif",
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
    this.redrawPlaceholder()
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
    this.redrawPlaceholder()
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
    this.teamBase.stroke({ color: this.ink, width: 2 })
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
    this.symbol.stroke({ color: this.ink, width: 1.5 })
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

    const frameTex = buildWhiteKeyedFrameTexture(sheet, ref.frame)
    if (!this.sprite) {
      this.sprite = new Sprite(frameTex)
      this.sprite.label = "climber-sprite"
      this.sprite.anchor.set(0.5, 1)
      this.figure.addChild(this.sprite)
    } else {
      this.sprite.texture = frameTex
    }
    // No sprite.tint here — the vendor frame is white-keyed above and the
    // near-black silhouette should render as-is; team color lives on
    // `teamBase` instead (Design §5, WP pyrpol-2).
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
