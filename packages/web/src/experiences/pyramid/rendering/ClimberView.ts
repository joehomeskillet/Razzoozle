/**
 * ClimberView — climber figure ensemble with team marker (pyr-p5-d / Contract
 * §7, revised pyrpol-2 + pyrpol-2 follow-up).
 *
 * Each pose frame is either a white-silhouette-on-black **alpha mask**
 * (`ClimberPoseFrameRef.isMask`, see `climber-figure-aliases.ts`) or opaque
 * black line-art on white. Masks get their black keyed to transparent and
 * are safe to `sprite.tint` with the team color — the figure itself becomes
 * the team-color carrier. Line-art frames get their white keyed to
 * transparent instead and are never tinted (tinting near-black pixels barely
 * changes them). `buildKeyedFrameTexture` picks the direction per frame.
 *
 * Team affiliation also gets a small, deliberately understated colored base
 * ellipse at the figure's feet (never a caller-resolved `--team-*` color, but
 * never the palette fill channels either — Grün-Token-Falle) plus a ground
 * shadow so the figure reads as standing on the step — the figure itself is
 * the primary team-color signal now that masks exist; label/symbol are
 * secondary and sized/positioned to stay below it, without overlapping.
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

/** Sprite tint identity — no color multiplication (line-art frames, Design §5). */
const NO_TINT = 0xffffff

/** On-screen figure height (Design §5 — sheet frames are 768px tall natively). */
const FIGURE_DISPLAY_HEIGHT = 44

/** Placeholder body/head ellipses (Graphics fallback, no sheet loaded). */
const BODY_RX = 11
const BODY_RY = 17
const HEAD_RX = 9
const HEAD_RY = 10

/**
 * Label/symbol/marker vertical stack, anchored off the real figure height —
 * the figure is the primary element, these are secondary and must clear its
 * top without overlapping each other (pyrpol-2 follow-up: previously derived
 * from the placeholder ellipses, which floated them above a figure twice
 * their size and let symbol/label collide).
 */
const LABEL_Y = -(FIGURE_DISPLAY_HEIGHT + 6)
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
 * Team-color base ellipse (Design §5 — team marker beside the figure).
 * Deliberately understated (pyrpol-2 follow-up): mask frames now tint the
 * figure itself in team color, so the base only needs to read as a ground
 * anchor, not compete with it.
 */
const TEAM_BASE_RX = 9
const TEAM_BASE_RY = 2.5
const TEAM_BASE_OFFSET_Y = 1

/**
 * Team symbol drawn as a vector shape (triangle/diamond/circle/square),
 * same idiom as `AnswerButton`'s `ShapeIcon` — avoids Canvas Tofu-Kästchen
 * risk from `▲ ◆ ● ■` glyphs in an unloaded font (Design §5). Sized as
 * secondary decoration (pyrpol-2 follow-up), well under the figure height.
 */
const SYMBOL_SIZE = 10
const SYMBOL_GLYPH_SHAPE: Record<string, number> = {
  "▲": 0,
  "◆": 1,
  "●": 2,
  "■": 3,
}

/** Which extreme of a keyed frame's luminance range is the background. */
type KeyBackground = "white" | "black"

/**
 * Luminance bands for keying a frame's background to alpha 0 (measured:
 * opaque white bg / near-black (35,31,32) silhouette on the line-art half of
 * each sheet; opaque near-black bg / opaque white silhouette on the mask
 * half — see WP pyrpol-2 + its follow-up). Each band's *_OPAQUE bound is
 * untouched, its *_TRANSPARENT bound vanishes, and the range between fades
 * linearly so anti-aliased edges don't get a hard cutout.
 */
const WHITE_BG_OPAQUE_MAX = 210
const WHITE_BG_TRANSPARENT_MIN = 245
const BLACK_BG_TRANSPARENT_MAX = 55
const BLACK_BG_OPAQUE_MIN = 90

/**
 * Cache of keyed pose-frame textures so the per-pixel scan runs once per
 * (sheet, frame, direction) triple, not per pose switch or per climber
 * instance — all climbers share the same three vendor sheets.
 */
const keyedFrameCache = new WeakMap<Texture, Map<string, Texture>>()

function frameCacheKey(frame: FrameRect, background: KeyBackground): string {
  return `${frame.x},${frame.y},${frame.w},${frame.h},${background}`
}

function isRasterImageResource(resource: unknown): resource is CanvasImageSource {
  return (
    resource instanceof HTMLCanvasElement ||
    resource instanceof HTMLImageElement ||
    (typeof ImageBitmap !== "undefined" && resource instanceof ImageBitmap)
  )
}

/**
 * How close a pixel's luminance is to the background extreme for the given
 * key direction: 0 = fully foreground (untouched), 1 = fully background
 * (alpha 0), fractional in the fade band between (see the *_OPAQUE/
 * *_TRANSPARENT constants above).
 */
function backgroundCloseness(luminance: number, background: KeyBackground): number {
  if (background === "white") {
    if (luminance >= WHITE_BG_TRANSPARENT_MIN) return 1
    if (luminance <= WHITE_BG_OPAQUE_MAX) return 0
    return (luminance - WHITE_BG_OPAQUE_MAX) / (WHITE_BG_TRANSPARENT_MIN - WHITE_BG_OPAQUE_MAX)
  }
  if (luminance <= BLACK_BG_TRANSPARENT_MAX) return 1
  if (luminance >= BLACK_BG_OPAQUE_MIN) return 0
  return (BLACK_BG_OPAQUE_MIN - luminance) / (BLACK_BG_OPAQUE_MIN - BLACK_BG_TRANSPARENT_MAX)
}

/**
 * Crop a pose frame from the sheet and key its opaque background to
 * transparent — `"white"` for black line-art on a white ground (leaves the
 * dark silhouette), `"black"` for a white silhouette on a black ground
 * (leaves the white alpha mask, safe to `sprite.tint`). Falls back to the
 * plain (unkeyed) crop when no 2D canvas is available — SSR, unit tests
 * (`environment: "node"`, no DOM), or a source type this can't rasterize
 * (e.g. the raw-buffer `Texture.WHITE` used by tests). Correctness in the
 * browser only; the fallback exists so callers without a real vendor sheet
 * still get a usable texture.
 */
function buildKeyedFrameTexture(
  sheet: Texture,
  frame: FrameRect,
  background: KeyBackground,
): Texture {
  const plain = createClimberPoseTexture(sheet, frame)
  if (typeof document === "undefined") return plain

  const resource: unknown = sheet.source.resource
  if (!isRasterImageResource(resource)) return plain

  const cacheKey = frameCacheKey(frame, background)
  let bySheet = keyedFrameCache.get(sheet)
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
  for (let i = 0; i < data.length; i += 4) {
    const luminance = (data[i] + data[i + 1] + data[i + 2]) / 3
    const closeness = backgroundCloseness(luminance, background)
    if (closeness > 0) {
      data[i + 3] = Math.round(data[i + 3] * (1 - closeness))
    }
  }
  ctx.putImageData(image, 0, 0)

  const keyed = new Texture({ source: TextureSource.from(canvas) })
  if (!bySheet) {
    bySheet = new Map()
    keyedFrameCache.set(sheet, bySheet)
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
    // Re-applies sprite.tint when the current pose is a mask frame (Design §5
    // follow-up) — cheap, the keyed texture itself is cache-hit.
    this.syncPoseVisual()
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

    const ref = CLIMBER_POSE_FRAME_MAP[this.pose]
    const sheet = this.sheets[ref.alias]
    if (!isUsableTexture(sheet)) {
      this.disposeSprite()
      this.body.visible = true
      this.head.visible = true
      return
    }

    const frameTex = buildKeyedFrameTexture(sheet, ref.frame, ref.isMask ? "black" : "white")
    if (!this.sprite) {
      this.sprite = new Sprite(frameTex)
      this.sprite.label = "climber-sprite"
      this.sprite.anchor.set(0.5, 1)
      this.figure.addChild(this.sprite)
    } else {
      this.sprite.texture = frameTex
    }
    // Mask frames (white silhouette, black keyed out) carry the team color;
    // line-art frames (dark silhouette, white keyed out) stay untinted —
    // tinting near-black pixels barely changes them (Design §5 follow-up).
    this.sprite.tint = ref.isMask ? this.teamTint : NO_TINT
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
