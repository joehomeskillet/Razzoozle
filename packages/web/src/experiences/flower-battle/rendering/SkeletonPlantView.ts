/**
 * SkeletonPlantView.ts — Pixi view for the deterministic skeleton-rig team
 * plant (docs/sdd/flower-battle-plant-render-contract.md, Module 2). Reads
 * `buildPlantSkeleton` (…plant-skeleton-contract.md) for *where* parts sit
 * and the `plant-parts` path generators for *how* they look, then draws
 * both with plain Pixi `Graphics`.
 *
 * Public API mirrors `AssetPlantView` on purpose (small GardenScene swap).
 * Motion mechanics — the ~520ms overshoot-ease stage transition, the idle
 * sway via `computeFlowerRigIdleSway`, and `reducedMotion` — are ported from
 * `AssetPlantView`, not reinvented; only the drawing path differs.
 *
 * Coordinates: both contracts use +y-UP local/skeleton space, origin at the
 * plant base. Pixi is +y-DOWN. Every point reaching a `Graphics` call here
 * has already gone through that one flip (see `transformPoint`/`fillPolygon`).
 *
 * Exactly one `Graphics` per part group (never one per leaf); redrawn only
 * when geometry actually changes (construction, or mid stage-transition).
 * Idle sway is a per-frame `rotation` on already-drawn Graphics — a
 * transform, never a redraw.
 */

import { Container, Graphics } from "pixi.js"

import { computeFlowerRigIdleSway, FLOWER_RIG_IDLE_SWAY } from "../rig/flower-rig-math"
import {
  buildBloomPath, buildLeafPath, buildPotPath, type PartPaths, type PathCommand,
} from "../rig/plant-parts"
import { buildPlantSkeleton, type PlantBranch, type PlantSkeleton } from "../rig/plant-skeleton"
import { createSeededRandom } from "../../shared/random/createSeededRandom"

const MAX_GROWTH = 10
const DEFAULT_MAX_HEIGHT = 480

// Natural (scale = 1) part sizes, derived from maxHeight so a bigger plant
// scales its pot/leaves/bloom without a second magic number to track.
const POT_WIDTH_RATIO = 0.33
const POT_HEIGHT_RATIO = 0.78
const POT_INSERTION_PX = 6 // stem sinks slightly into the pot rim
const LEAF_LENGTH_RATIO = 0.18
const BLOOM_RADIUS_RATIO = 0.14
const STEM_MIN_WIDTH_PX = 1
const SHADE_ALPHA = 0.22
const DETAIL_ALPHA = 0.55

/**
 * Pixi-y offset of the pot foot relative to the shared plant/plot anchor.
 * The procedural pot hangs DOWN from the anchor (rim at `POT_INSERTION_PX`,
 * foot further down by pot height). Soil contact shadows and similar ground
 * cues must use this offset — not the raw anchor y — so they sit under the
 * pot base rather than cutting across the pot body at rim height.
 */
export function potFootOffset(maxHeight: number = DEFAULT_MAX_HEIGHT): number {
  return POT_INSERTION_PX + maxHeight * POT_WIDTH_RATIO * POT_HEIGHT_RATIO
}

// --- Motion tuning, ported from AssetPlantView (frozen contract) ---------
const TICKER_BASELINE_FPS = 60
const TRANSITION_DURATION_MS = 520
const TRANSITION_RATE_PER_TICK = 1 / (TRANSITION_DURATION_MS * (TICKER_BASELINE_FPS / 1000))
const TRANSITION_BACK_C1 = 1.70158
const TRANSITION_OVERSHOOT_MAX = 1.06

/** Overshoot-ease with a hard cap — the "spring" stage-change curve. */
function easeOutBackClamped(t: number): number {
  const u = Math.min(1, Math.max(0, t))
  const c3 = TRANSITION_BACK_C1 + 1
  const x = u - 1
  const eased = 1 + c3 * x * x * x + TRANSITION_BACK_C1 * x * x
  return Math.min(TRANSITION_OVERSHOOT_MAX, eased)
}

const IDLE_SWAY_TARGET_PERIOD_SECONDS = 3.5
const IDLE_SWAY_TIME_SCALE =
  1 / (FLOWER_RIG_IDLE_SWAY.components[0].frequencyHz * IDLE_SWAY_TARGET_PERIOD_SECONDS)
const ROTATION_SWAY_MAX_RAD = 0.045
const BLOOM_SWAY_LAG_SECONDS = 0.15 // bloom samples the signal slightly in the past

export interface SkeletonPlantViewOptions {
  seed: number
  bloomTint: number
  palette: { stem: number; leaf: number; pot: number; ink: number }
  maxHeight?: number
  maxWidth?: number
  reducedMotion?: boolean
  swayPhase?: number
  label?: string
}

interface Vec2 { x: number; y: number }
/** Attach-point + orientation for placing a `plant-parts` shape in world space. */
interface PartTransform { attachX: number; attachY: number; angle: number; scale: number }

/**
 * Local `plant-parts` point (+y-up) → final Pixi (+y-down) point: scale,
 * rotate (Pixi rotation is clockwise-positive on screen — exactly what the
 * skeleton contract's `angle` means), then translate by the flipped attach
 * point.
 */
function transformPoint(x: number, y: number, t: PartTransform): Vec2 {
  const cos = Math.cos(t.angle)
  const sin = Math.sin(t.angle)
  return {
    x: t.attachX + t.scale * (x * cos + y * sin),
    y: -t.attachY + t.scale * (x * sin - y * cos),
  }
}

function transformPath(cmds: readonly PathCommand[], t: PartTransform): PathCommand[] {
  return cmds.map((cmd) => {
    if (cmd.c === "Z") return cmd
    if (cmd.c === "Q") {
      const c1 = transformPoint(cmd.cx, cmd.cy, t)
      const p = transformPoint(cmd.x, cmd.y, t)
      return { c: "Q", cx: c1.x, cy: c1.y, x: p.x, y: p.y }
    }
    const p = transformPoint(cmd.x, cmd.y, t)
    return { c: cmd.c, x: p.x, y: p.y }
  })
}

function tracePath(g: Graphics, cmds: readonly PathCommand[]): void {
  for (const cmd of cmds) {
    if (cmd.c === "M") g.moveTo(cmd.x, cmd.y)
    else if (cmd.c === "L") g.lineTo(cmd.x, cmd.y)
    else if (cmd.c === "Q") g.quadraticCurveTo(cmd.cx, cmd.cy, cmd.x, cmd.y)
    else g.closePath()
  }
}

/** Draws one `plant-parts` shape: fill, optional shade, optional detail lines. */
function drawPart(
  g: Graphics, paths: PartPaths, t: PartTransform, fillColor: number, inkColor: number,
): void {
  const fill = transformPath(paths.fill, t)
  if (fill.length > 0) {
    tracePath(g, fill)
    g.fill({ color: fillColor })
  }
  const shade = transformPath(paths.shade, t)
  if (shade.length > 0) {
    tracePath(g, shade)
    g.fill({ color: inkColor, alpha: SHADE_ALPHA })
  }
  const strokeWidth = Math.max(1, 1.5 * t.scale)
  for (const detail of paths.detail) {
    const line = transformPath(detail, t)
    if (line.length === 0) continue
    tracePath(g, line)
    g.stroke({ color: inkColor, width: strokeWidth, alpha: DETAIL_ALPHA })
  }
}

/** Deterministic per-part seed, derived from the view's seed + a stable id. */
function derivePartSeed(baseSeed: number, id: string): number {
  return Math.floor(createSeededRandom(`${baseSeed}:${id}`)() * 0x7fffffff)
}

/**
 * One tapered ribbon polygon (absolute skeleton-space, +y up) for a whole
 * branch. Segment widths only give the width at each segment's UPPER end, so
 * the branch's lowest vertex reuses its first segment's width — adjacent
 * segments are short enough that this reads as a smooth taper, not a step.
 */
function buildStemRibbon(branch: PlantBranch): Vec2[] | null {
  const segments = branch.segments
  if (segments.length === 0) return null
  const verts: Vec2[] = [{ x: segments[0].x0, y: segments[0].y0 }]
  const widths: number[] = [segments[0].width]
  for (const segment of segments) {
    verts.push({ x: segment.x1, y: segment.y1 })
    widths.push(segment.width)
  }
  const left: Vec2[] = []
  const right: Vec2[] = []
  for (let i = 0; i < verts.length; i++) {
    const prev = verts[Math.max(0, i - 1)]
    const next = verts[Math.min(verts.length - 1, i + 1)]
    const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1
    const nx = -(next.y - prev.y) / len
    const ny = (next.x - prev.x) / len
    const halfWidth = Math.max(STEM_MIN_WIDTH_PX, widths[i]) / 2
    const v = verts[i]
    left.push({ x: v.x + nx * halfWidth, y: v.y + ny * halfWidth })
    right.push({ x: v.x - nx * halfWidth, y: v.y - ny * halfWidth })
  }
  return [...left, ...right.reverse()]
}

/** Fills one absolute-space (+y-up) polygon after flipping it into Pixi space. */
function fillPolygon(g: Graphics, points: readonly Vec2[], color: number): void {
  if (points.length < 3) return
  g.moveTo(points[0].x, -points[0].y)
  for (let i = 1; i < points.length; i++) g.lineTo(points[i].x, -points[i].y)
  g.closePath()
  g.fill({ color })
}

function makeGraphics(label: string): Graphics {
  const g = new Graphics()
  g.label = label
  return g
}

export class SkeletonPlantView {
  readonly root = new Container()
  // Contract z-order, back to front: pot shadow, soil contact, back leaves,
  // stem, pot, front leaves, blooms.
  private readonly potShadowGfx = makeGraphics("plant-pot-shadow")
  private readonly soilContactGfx = makeGraphics("plant-soil-contact")
  private readonly backLeavesGfx = makeGraphics("plant-leaves-back")
  private readonly stemGfx = makeGraphics("plant-stem")
  private readonly potGfx = makeGraphics("plant-pot")
  private readonly frontLeavesGfx = makeGraphics("plant-leaves-front")
  private readonly bloomsGfx = makeGraphics("plant-blooms")

  private readonly seed: number
  private readonly bloomTint: number
  private readonly palette: SkeletonPlantViewOptions["palette"]
  private readonly maxHeight: number
  private readonly maxWidth: number | undefined
  private readonly reducedMotion: boolean
  private readonly swayPhase: number

  private growthStage = 0
  private fromGrowth = 0 // growth fraction the current transition started from
  private toGrowth = 0 // growth fraction the current transition is headed to
  private currentGrowth = 0 // growth fraction actually rendered right now
  private transitionT = 1 // 0..1, 1 = settled
  private elapsed = 0 // idle-sway clock, seconds; keeps advancing while invisible

  constructor(options: SkeletonPlantViewOptions) {
    this.seed = Number.isFinite(options.seed) ? Math.trunc(options.seed) : 0
    this.bloomTint = options.bloomTint
    this.palette = options.palette
    this.maxHeight = options.maxHeight ?? DEFAULT_MAX_HEIGHT
    this.maxWidth = options.maxWidth
    this.reducedMotion = options.reducedMotion ?? false
    this.swayPhase = options.swayPhase ?? 0

    this.root.label = options.label ?? "skeleton-plant"
    this.root.addChild(
      this.potShadowGfx, this.soilContactGfx, this.backLeavesGfx, this.stemGfx,
      this.potGfx, this.frontLeavesGfx, this.bloomsGfx,
    )

    this.drawPot()
    this.rebuildFoliage()
  }

  getGrowthStage(): number {
    return this.growthStage
  }

  /**
   * True once the current stage's overshoot-ease transition has fully
   * settled. Used by `GardenScene.arePlantTransitionsSettled()` (screenshot
   * gates, dev preview) — the geometric analogue of AssetPlantView's
   * sprite-alpha crossfade check, since this view never fades a Sprite.
   */
  isTransitionSettled(): boolean {
    return this.transitionT >= 1
  }

  setGrowthStage(stage: number): void {
    const next = Math.min(MAX_GROWTH, Math.max(0, Math.floor(stage)))
    if (next === this.growthStage) return
    this.growthStage = next
    this.fromGrowth = this.currentGrowth
    this.toGrowth = next / MAX_GROWTH
    this.transitionT = this.reducedMotion ? 1 : 0
    this.rebuildFoliage()
    this.updatePotVisibility()
  }

  /** Per-frame: geometry rebuild only mid-transition, sway always. */
  update(deltaTime: number): void {
    this.elapsed += deltaTime / TICKER_BASELINE_FPS
    if (this.transitionT < 1) {
      this.transitionT = this.reducedMotion
        ? 1
        : Math.min(1, this.transitionT + deltaTime * TRANSITION_RATE_PER_TICK)
      this.rebuildFoliage()
    }
    this.applySway()
  }

  destroy(): void {
    this.root.destroy({ children: true })
  }

  private updatePotVisibility(): void {
    const visible = this.growthStage > 0
    this.potGfx.visible = visible
    this.potShadowGfx.visible = visible
    this.soilContactGfx.visible = visible
  }

  /** Drawn once at construction — the pot never scales with growth. */
  private drawPot(): void {
    const width = this.maxHeight * POT_WIDTH_RATIO
    const height = width * POT_HEIGHT_RATIO
    const paths = buildPotPath({ width, height, seed: derivePartSeed(this.seed, "pot") })
    const transform: PartTransform = { attachX: 0, attachY: -POT_INSERTION_PX, angle: 0, scale: 1 }
    drawPart(this.potGfx, paths, transform, this.palette.pot, this.palette.ink)

    this.potShadowGfx.clear()
    const shadowWidth = width * 0.92
    this.potShadowGfx.ellipse(0, POT_INSERTION_PX + height * 0.94, shadowWidth, shadowWidth * 0.22)
    this.potShadowGfx.fill({ color: this.palette.ink, alpha: 0.16 })

    this.soilContactGfx.clear()
    const contactWidth = width * 0.3
    this.soilContactGfx.ellipse(0, POT_INSERTION_PX * 0.4, contactWidth, contactWidth * 0.35)
    this.soilContactGfx.fill({ color: this.palette.ink, alpha: 0.12 })

    this.updatePotVisibility()
  }

  private rebuildFoliage(): void {
    const ease = this.reducedMotion ? 1 : easeOutBackClamped(this.transitionT)
    const growth = this.fromGrowth + (this.toGrowth - this.fromGrowth) * ease
    this.currentGrowth = growth
    const skeleton = buildPlantSkeleton({
      seed: this.seed, growth, maxHeight: this.maxHeight, maxWidth: this.maxWidth,
    })
    this.drawStem(skeleton)
    this.drawLeaves(skeleton)
    this.drawBlooms(skeleton)
  }

  private drawStem(skeleton: PlantSkeleton): void {
    this.stemGfx.clear()
    for (const branch of skeleton.branches) {
      const ribbon = buildStemRibbon(branch)
      if (ribbon) fillPolygon(this.stemGfx, ribbon, this.palette.stem)
    }
  }

  /** Leaves split into two groups by socket `side` — the only left/right signal available. */
  private drawLeaves(skeleton: PlantSkeleton): void {
    this.backLeavesGfx.clear()
    this.frontLeavesGfx.clear()
    const length = this.maxHeight * LEAF_LENGTH_RATIO
    for (const socket of skeleton.sockets) {
      if (socket.kind !== "leaf") continue
      const target = socket.side === -1 ? this.backLeavesGfx : this.frontLeavesGfx
      const paths = buildLeafPath({ length, seed: derivePartSeed(this.seed, socket.id) })
      const transform: PartTransform = {
        attachX: socket.x, attachY: socket.y, angle: socket.angle, scale: socket.scale,
      }
      drawPart(target, paths, transform, this.palette.leaf, this.palette.ink)
    }
  }

  private drawBlooms(skeleton: PlantSkeleton): void {
    this.bloomsGfx.clear()
    const radius = this.maxHeight * BLOOM_RADIUS_RATIO
    for (const socket of skeleton.sockets) {
      if (socket.kind !== "bloom") continue
      const petalRng = createSeededRandom(derivePartSeed(this.seed, `${socket.id}:petals`))
      const petalCount = 5 + Math.floor(petalRng() * 3)
      const paths = buildBloomPath({
        radius, petalCount, openness: Math.max(0, Math.min(1, socket.scale)),
        seed: derivePartSeed(this.seed, socket.id),
      })
      const transform: PartTransform = {
        attachX: socket.x, attachY: socket.y, angle: socket.angle, scale: socket.scale,
      }
      drawPart(this.bloomsGfx, paths, transform, this.bloomTint, this.palette.ink)
    }
  }

  /**
   * Pure transform, never a redraw. Stem + leaves rotate around the plant's
   * own foot point (their geometry is baked in absolute skeleton
   * coordinates, so rotating the Graphics rotates around (0,0)) — that alone
   * gives "calm at the foot, strongest at the tip" for free, since
   * displacement from a pivot scales with distance from it. The bloom
   * samples the same signal slightly in the past for a light lag.
   */
  private applySway(): void {
    if (this.reducedMotion) return
    const amplitude = 0.4 + 0.6 * this.currentGrowth
    const bodyAngle = this.sampleSwayAngle(this.elapsed) * amplitude
    const bloomAngle = this.sampleSwayAngle(this.elapsed - BLOOM_SWAY_LAG_SECONDS) * amplitude
    this.backLeavesGfx.rotation = bodyAngle
    this.stemGfx.rotation = bodyAngle
    this.frontLeavesGfx.rotation = bodyAngle
    this.bloomsGfx.rotation = bloomAngle
  }

  private sampleSwayAngle(elapsedSeconds: number): number {
    const swayTimeMs = (elapsedSeconds + this.swayPhase) * 1000 * IDLE_SWAY_TIME_SCALE
    const sway = computeFlowerRigIdleSway(swayTimeMs)
    // Recover the shared [-1, 1] base signal from the rig's head bone (same trick as AssetPlantView).
    const headSwayMax = FLOWER_RIG_IDLE_SWAY.boneAmplitudes[3] * FLOWER_RIG_IDLE_SWAY.segmentDamping[3]
    const rawSignal = headSwayMax > 0 ? sway[3] / headSwayMax : 0
    return Math.max(-1, Math.min(1, rawSignal)) * ROTATION_SWAY_MAX_RAD
  }
}
