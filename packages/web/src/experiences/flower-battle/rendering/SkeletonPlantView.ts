/**
 * SkeletonPlantView.ts — Pixi view for the deterministic skeleton-rig team
 * plant (docs/sdd/flower-battle-plant-render-contract.md, Module 2). Reads
 * `buildPlantSkeleton` for *where* parts sit and the `plant-parts` path
 * generators for *how* they look, then draws both with plain Pixi Graphics.
 * Public API mirrors `AssetPlantView`. Motion ported from there.
 *
 * Coordinates: skeleton/+y-UP local, origin at plant base; Pixi is +y-DOWN.
 * One Graphics per part group; redrawn only when geometry changes. Idle
 * sway is a per-frame rotation on drawn Graphics — a transform, never a redraw.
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
const LEAF_LENGTH_RATIO = 0.22
const LEAF_ANGLE_SPLAY = 1.15 // widen leaf attach angle so bases clear the stem/bloom silhouette
// Bloom size is derived from each bloom's OWN visible stem length (pot rim
// -> attach point, i.e. the socket's y in drawBlooms), NOT the fixed
// maxHeight config — a short/young stem must not carry a maxHeight-sized
// bloom (that's how the bloom used to "eat" the plant). diameter = stemLen /
// STEM_TO_BLOOM_DIAMETER_RATIO, landing stem:bloom in the 1.2–1.8:1 target
// band, centered at 1.5:1 for a fully-grown main-stem bloom.
const STEM_TO_BLOOM_DIAMETER_RATIO = 1.5
const STEM_MIN_WIDTH_PX = 1
// Rule 3: stem must read as 1/6–1/10 of bloom diameter. Bloom diameter is
// now stem-length-relative (see STEM_TO_BLOOM_DIAMETER_RATIO above); 1.2×
// preserves the skeleton sizing with a light visual boost.
const STEM_WIDTH_MULTIPLIER = 1.2
// Rule 1: contour 5–8% of object width, constant (NOT scaled by part
// thickness) so thin stem and big bloom both read at the same px.
const CONTOUR_WIDTH_PX = 6
const DETAIL_CONTOUR_RATIO = 0.72 // 65–80% of outer contour (rule 1)
const DETAIL_ALPHA = 0.55
const SHADE_ALPHA = 1.0 // shade is its own HSL-derived color, not an alpha tint

/** Pixi-y offset of the pot foot from the shared plant/plot anchor. The
 *  procedural pot hangs DOWN (rim at POT_INSERTION_PX, foot further down by
 *  pot height) — soil-contact shadows must use this offset, not raw anchor y. */
export function potFootOffset(maxHeight: number = DEFAULT_MAX_HEIGHT): number {
  return POT_INSERTION_PX + maxHeight * POT_WIDTH_RATIO * POT_HEIGHT_RATIO
}

// Owner-calibrated: mature stem sinks moderately into the pot (~35% of pot
// height) so a visible stem segment stays above the rim. The stem's lower end
// remains hidden behind the pot (z-order contract) while the upper part reads
// as rooted IN the pot, not floating on the rim (owner report 2026-08-06).
// Young/short stems rely on the height cap below so they don't sink out of sight.
const PLANT_SINK_FRAC = 0.35
// Cap sink at this fraction of the plant's OWN current skeleton height so a
// short stage 0-2 stem keeps a visible stem segment above the pot rim. Reduced
// from 0.5 under owner report to ensure the stem always shows above the rim
// while the base remains occluded. Render-checked 0-10.
const PLANT_SINK_HEIGHT_CAP_FRAC = 0.20

/** Pixi-y offset (from the shared plant/plot anchor) the stem/leaf/bloom
 *  group's own local origin sinks to -- a conservative fraction of the pot's
 *  body height below the rim (see `PLANT_SINK_FRAC`), applied as a pure
 *  `.position.y` on those Graphics so it never touches the skeleton's own
 *  y-values (leaf/bloom sizing stays derived from the true, unshifted stem
 *  length). */
export function plantSinkOffset(maxHeight: number = DEFAULT_MAX_HEIGHT): number {
  return POT_INSERTION_PX + maxHeight * POT_WIDTH_RATIO * POT_HEIGHT_RATIO * PLANT_SINK_FRAC
}

// --- Motion tuning, ported from AssetPlantView (frozen contract) ---------
const TICKER_BASELINE_FPS = 60
const TRANSITION_DURATION_MS = 520
const TRANSITION_RATE_PER_TICK = 1 / (TRANSITION_DURATION_MS * (TICKER_BASELINE_FPS / 1000))
const TRANSITION_BACK_C1 = 1.70158
const TRANSITION_OVERSHOOT_MAX = 1.06
const IDLE_SWAY_TARGET_PERIOD_SECONDS = 3.5
const IDLE_SWAY_TIME_SCALE =
  1 / (FLOWER_RIG_IDLE_SWAY.components[0].frequencyHz * IDLE_SWAY_TARGET_PERIOD_SECONDS)
const ROTATION_SWAY_MAX_RAD = 0.045
const BLOOM_SWAY_LAG_SECONDS = 0.15 // bloom samples the signal slightly in the past

/** Overshoot-ease with a hard cap — the "spring" stage-change curve. */
function easeOutBackClamped(t: number): number {
  const u = Math.min(1, Math.max(0, t)), c3 = TRANSITION_BACK_C1 + 1, x = u - 1
  return Math.min(TRANSITION_OVERSHOOT_MAX, 1 + c3 * x * x * x + TRANSITION_BACK_C1 * x * x)
}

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

/** Local `plant-parts` point (+y-up) → Pixi (+y-down): scale, rotate (Pixi
 *  rotation is CW-positive on screen — the skeleton's `angle`), translate. */
function transformPoint(x: number, y: number, t: PartTransform): Vec2 {
  const cos = Math.cos(t.angle), sin = Math.sin(t.angle)
  return {
    x: t.attachX + t.scale * (x * cos + y * sin),
    y: -t.attachY + t.scale * (x * sin - y * cos),
  }
}

function transformPath(cmds: readonly PathCommand[], t: PartTransform): PathCommand[] {
  return cmds.map((cmd) => {
    if (cmd.c === "Z") return cmd
    const p = transformPoint(cmd.x, cmd.y, t)
    if (cmd.c !== "Q") return { c: cmd.c, x: p.x, y: p.y }
    const c1 = transformPoint(cmd.cx, cmd.cy, t)
    return { c: "Q", cx: c1.x, cy: c1.y, x: p.x, y: p.y }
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

/** Pixi 0xRRGGBB → HSL (all channels 0..1, hue as fraction of a turn). */
function rgbToHsl(color: number): { h: number; s: number; l: number } {
  const r = (color >> 16) & 0xff, g = (color >> 8) & 0xff, b = color & 0xff
  const rn = r / 255, gn = g / 255, bn = b / 255
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  let h = 0, s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0)
      : max === gn ? (bn - rn) / d + 2
      : (rn - gn) / d + 4
    h /= 6
  }
  return { h, s, l }
}

/** HSL (all channels 0..1, hue as fraction of a turn) → Pixi 0xRRGGBB. */
function hslToRgb(h: number, s: number, l: number): number {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  const hue2rgb = (hue: number): number => {
    const t = (hue + 1) % 1
    return t < 1 / 6 ? p + (q - p) * 6 * t
      : t < 1 / 2 ? q
      : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6
      : p
  }
  const nr = Math.round(hue2rgb(h + 1 / 3) * 255)
  const ng = Math.round(hue2rgb(h) * 255)
  const nb = Math.round(hue2rgb(h - 1 / 3) * 255)
  return ((nr & 0xff) << 16) | ((ng & 0xff) << 8) | (nb & 0xff)
}

/** RGB → HSL → RGB with rule-4 cel-shade (hue ±5..10°, sat +10..15%,
 *  light −15..25%). Two owner-polish decisions live here:
 *  1. Lightness drops RELATIVE (−21% of the fill's own L), not the old
 *     absolute −0.24 — that crushed dark fills (terracotta pot, deep stem)
 *     to a near-ink banana ("NICHT Ink-nah").
 *  2. Hue shift is direction-aware: warm orange→yellow fills (30–90°) shift
 *     TOWARD orange (−8°); the old blanket +9° pushed yellow toward green
 *     and its shade read olive-dirty. All other hues keep the +9° drift
 *     (red→orange-warm, green→cyan-cool, blue→violet-cool — all verified
 *     on the 4 team colors). */
function deriveShadeColor(fillColor: number): number {
  const { h, s, l } = rgbToHsl(fillColor)
  const hueDeg = h * 360
  const hueShift = hueDeg >= 30 && hueDeg < 90 ? -8 / 360 : 9 / 360
  return hslToRgb((h + hueShift + 1) % 1, Math.min(1, s + 0.14), l * 0.79)
}

/** Flat, only-slightly-lighter "pollen disc" for the bloom center — same
 *  hue AND saturation as the petal fill (not hue-shifted like the
 *  cel-shade, not desaturated either), just a touch lighter so the middle
 *  reads as a soft accent instead of a near-white golf ball. */
function deriveCenterColor(fillColor: number): number {
  const { h, s, l } = rgbToHsl(fillColor)
  return hslToRgb(h, s, Math.min(1, l + 0.12))
}

/** Sparse "highlight" tone (rule 6: max 1 per part, small) — lighter and a
 *  touch less saturated than the center accent so pollen dots read as a
 *  bright fleck of light, not a second, brighter fill color. */
function deriveHighlightColor(fillColor: number): number {
  const { h, s, l } = rgbToHsl(fillColor)
  return hslToRgb(h, Math.max(0, s - 0.1), Math.min(1, l + 0.28))
}

/** Draws one `plant-parts` shape: fill, cel-shade, contour, optional detail lines. */
function drawPart(
  g: Graphics, paths: PartPaths, t: PartTransform, fillColor: number, inkColor: number,
): void {
  const fill = transformPath(paths.fill, t)
  const contourWidth = Math.max(4, CONTOUR_WIDTH_PX * t.scale)
  if (fill.length > 0) {
    tracePath(g, fill)
    g.fill({ color: fillColor })
  }
  // Shade/center/highlight paint BETWEEN fill and contour: the ink outline
  // is stroked last so a shade band hugging the silhouette tucks cleanly
  // UNDER the contour instead of shaving it thin (owner-polish, pot sickle).
  const shade = transformPath(paths.shade, t)
  if (shade.length > 0) {
    tracePath(g, shade)
    g.fill({ color: deriveShadeColor(fillColor), alpha: SHADE_ALPHA })
  }
  const center = paths.center ? transformPath(paths.center, t) : []
  if (center.length > 0) {
    tracePath(g, center)
    g.fill({ color: deriveCenterColor(fillColor), alpha: 1 })
  }
  const highlight = paths.highlight ? transformPath(paths.highlight, t) : []
  if (highlight.length > 0) {
    tracePath(g, highlight)
    g.fill({ color: deriveHighlightColor(fillColor), alpha: 0.85 })
  }
  if (fill.length > 0) {
    // Retrace so the contour is its own active path (works across PixiJS
    // versions regardless of fill→stroke path-consumption behavior). Same
    // silhouette, stroked over everything above — rule 1.
    tracePath(g, fill)
    g.stroke({ color: inkColor, width: contourWidth, alpha: 1, cap: "round", join: "round" })
  }
  const detailWidth = Math.max(1, contourWidth * DETAIL_CONTOUR_RATIO)
  for (const detail of paths.detail) {
    const line = transformPath(detail, t)
    if (line.length === 0) continue
    tracePath(g, line)
    g.stroke({ color: inkColor, width: detailWidth, alpha: DETAIL_ALPHA })
  }
}

/** Deterministic per-part seed, derived from the view's seed + a stable id. */
function derivePartSeed(baseSeed: number, id: string): number {
  return Math.floor(createSeededRandom(`${baseSeed}:${id}`)() * 0x7fffffff)
}

/**
 * Visual S-curve on the skeleton (rule 3: 12–25° lean, never a straight column).
 * Pure y→dx offset so parent/child branches and sockets stay joined at shared y.
 * Compensates the skeleton's own base lean so foot→tip lands in the target band
 * (additive C + lean could otherwise cancel down to ~5°). Does not mutate the
 * skeleton from `buildPlantSkeleton` (contract-bound).
 */
function applyStemSCurve(skeleton: PlantSkeleton, seed: number, growth: number): PlantSkeleton {
  const H = Math.max(1, skeleton.height)
  const rng = createSeededRandom(derivePartSeed(seed, "stem-s-curve"))
  // 12–18°: lower half of rule-3 band, safer vs maxWidth after extra lean.
  const angleDeg = 12 + rng() * 6
  const leanSign = rng() < 0.5 ? -1 : 1
  const targetTipX = H * Math.tan((angleDeg * Math.PI) / 180) * leanSign
  const main0 = skeleton.branches.find((b) => b.index === 0) ?? skeleton.branches[0]
  const skTipX = main0?.tipX ?? 0
  // Final tip x ≈ skTipX + lean → targetTipX (tipY/H ≈ 1 after skeleton scale).
  const lean = targetTipX - skTipX
  const wiggleSign = rng() < 0.5 ? -1 : 1 // independent → real S inflection, not C-arc
  // Fade the wiggle in from growth 0.2 -> 0.8 (smoothstep) — a full S
  // compressed into a short young stem reads as a dog-leg; young shoots
  // stay a gentle lean, the full elegant S is only there once mature.
  const wiggleT = Math.min(1, Math.max(0, (growth - 0.2) / 0.6))
  const wiggleGrowthFactor = wiggleT * wiggleT * (3 - 2 * wiggleT)
  const wiggle = H * (0.04 + rng() * 0.025) * wiggleSign * wiggleGrowthFactor
  const offsetX = (y: number): number =>
    lean * (y / H) + wiggle * Math.sin((2 * Math.PI * y) / H)

  const branches = skeleton.branches.map((branch) => {
    const segments = branch.segments.map((seg) => ({
      ...seg,
      x0: seg.x0 + offsetX(seg.y0),
      x1: seg.x1 + offsetX(seg.y1),
    }))
    return {
      ...branch,
      segments,
      tipX: branch.tipX + offsetX(branch.tipY),
    }
  })
  const sockets = skeleton.sockets.map((socket) => ({
    ...socket,
    x: socket.x + offsetX(socket.y),
  }))

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const branch of branches) {
    for (const seg of branch.segments) {
      minX = Math.min(minX, seg.x0, seg.x1)
      maxX = Math.max(maxX, seg.x0, seg.x1)
      minY = Math.min(minY, seg.y0, seg.y1)
      maxY = Math.max(maxY, seg.y0, seg.y1)
    }
    minX = Math.min(minX, branch.tipX)
    maxX = Math.max(maxX, branch.tipX)
    minY = Math.min(minY, branch.tipY)
    maxY = Math.max(maxY, branch.tipY)
  }
  for (const socket of sockets) {
    minX = Math.min(minX, socket.x)
    maxX = Math.max(maxX, socket.x)
    minY = Math.min(minY, socket.y)
    maxY = Math.max(maxY, socket.y)
  }

  return {
    branches,
    sockets,
    height: skeleton.height,
    bounds: {
      minX: Number.isFinite(minX) ? minX : skeleton.bounds.minX,
      maxX: Number.isFinite(maxX) ? maxX : skeleton.bounds.maxX,
      minY: Number.isFinite(minY) ? minY : skeleton.bounds.minY,
      maxY: Number.isFinite(maxY) ? maxY : skeleton.bounds.maxY,
    },
  }
}

/** Purely cosmetic taper exaggeration layered on top of the skeleton's own
 *  base→tip width falloff (rig contract, TABU file) — view-layer only, the
 *  skeleton's raw widths are untouched. `t` is 0 at a branch's own base, 1
 *  at its own tip. Makes rule 3's "Basis spürbar dicker" read more clearly
 *  without inventing new skeleton numbers. */
const STEM_TAPER_BOOST_BASE = 1.12
const STEM_TAPER_BOOST_TIP = 0.88
function stemTaperBoost(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return STEM_TAPER_BOOST_BASE + (STEM_TAPER_BOOST_TIP - STEM_TAPER_BOOST_BASE) * clamped
}

interface StemVertex { x: number; y: number; nx: number; ny: number; halfWidth: number }

/** Per-vertex center + outward normal + (taper-boosted) half-width for one
 *  branch — shared by the ribbon outline and its shade band so both stay
 *  geometrically consistent (the shade's outer edge exactly coincides with
 *  the ribbon's own left edge, never floating). */
function stemVertices(branch: PlantBranch): StemVertex[] | null {
  const segments = branch.segments
  if (segments.length === 0) return null
  const verts: Vec2[] = [{ x: segments[0].x0, y: segments[0].y0 }]
  const widths: number[] = [segments[0].width]
  for (const segment of segments) {
    verts.push({ x: segment.x1, y: segment.y1 })
    widths.push(segment.width)
  }
  const out: StemVertex[] = []
  for (let i = 0; i < verts.length; i++) {
    const prev = verts[Math.max(0, i - 1)]
    const next = verts[Math.min(verts.length - 1, i + 1)]
    const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1
    const nx = -(next.y - prev.y) / len
    const ny = (next.x - prev.x) / len
    const boost = stemTaperBoost(i / Math.max(1, verts.length - 1))
    const halfWidth = Math.max(STEM_MIN_WIDTH_PX, widths[i] * STEM_WIDTH_MULTIPLIER * boost) / 2
    out.push({ x: verts[i].x, y: verts[i].y, nx, ny, halfWidth })
  }
  return out
}

/** One tapered ribbon polygon (+y up) for a whole branch. Segment widths give
 *  the width at each segment's UPPER end — the lowest vertex reuses its first
 *  segment's width; adjacent segments are short enough that this reads as a
 *  smooth taper. Multiplied by STEM_WIDTH_MULTIPLIER (rule 3). */
function buildStemRibbon(branch: PlantBranch): Vec2[] | null {
  const vs = stemVertices(branch)
  if (!vs) return null
  const left = vs.map((v) => ({ x: v.x + v.nx * v.halfWidth, y: v.y + v.ny * v.halfWidth }))
  const right = vs.map((v) => ({ x: v.x - v.nx * v.halfWidth, y: v.y - v.ny * v.halfWidth }))
  return [...left, ...right.reverse()]
}

/** Rule 6's ONE cel-shade tone for the stem — a strip hugging the LEFT
 *  contour edge (outer boundary = same points as the ribbon's own left edge,
 *  so it touches the true silhouette exactly, never a free-floating band).
 *  The stem drew with zero shading before this; it also doubles as a taper
 *  cue since the strip narrows with the ribbon itself. */
const STEM_SHADE_INNER_FRAC = 0.32
function buildStemShadeBand(branch: PlantBranch): Vec2[] | null {
  const vs = stemVertices(branch)
  if (!vs) return null
  const inner = vs.map((v) => ({
    x: v.x + v.nx * v.halfWidth * STEM_SHADE_INNER_FRAC,
    y: v.y + v.ny * v.halfWidth * STEM_SHADE_INNER_FRAC,
  }))
  const outer = vs.map((v) => ({ x: v.x + v.nx * v.halfWidth, y: v.y + v.ny * v.halfWidth }))
  return [...inner, ...outer.reverse()]
}

/** Fills one absolute-space (+y-up) polygon after flipping it into Pixi space,
 *  then strokes the same path with the shared contour (rule 1). */
function fillPolygon(
  g: Graphics, points: readonly Vec2[], color: number, inkColor: number,
): void {
  if (points.length < 3) return
  for (let pass = 0; pass < 2; pass++) {
    g.moveTo(points[0].x, -points[0].y)
    for (let i = 1; i < points.length; i++) g.lineTo(points[i].x, -points[i].y)
    g.closePath()
    if (pass === 0) g.fill({ color })
    else g.stroke({ color: inkColor, width: CONTOUR_WIDTH_PX, alpha: 1, cap: "round", join: "round" })
  }
}

/** Fills one absolute-space (+y-up) polygon, no stroke — used for the stem's
 *  cel-shade band, which sits under the ribbon's own outline (drawn first)
 *  and must not add a second, redundant contour. */
function fillShadePolygon(g: Graphics, points: readonly Vec2[], color: number): void {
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
  // stem, front leaves, pot, blooms. Stem + BOTH leaf groups render fully
  // BEHIND the pot (owner: "stängel müsste hinter topf, komplett") -- only
  // the bloom stays in front, since it sits well above the pot and never
  // spatially overlaps it.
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
  private fromGrowth = 0 // growth fraction the transition started from
  private toGrowth = 0 // growth fraction the transition is headed to
  private currentGrowth = 0 // growth fraction actually rendered right now
  private transitionT = 1 // 0..1, 1 = settled
  private elapsed = 0 // idle-sway clock, seconds; advances while invisible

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
      this.frontLeavesGfx, this.potGfx, this.bloomsGfx,
    )
    this.drawPot()
    this.rebuildFoliage()
  }

  getGrowthStage(): number { return this.growthStage }

  /** True once the stage's overshoot-ease transition settled. Used by
   *  GardenScene.arePlantTransitionsSettled() (screenshot gates). */
  isTransitionSettled(): boolean { return this.transitionT >= 1 }

  setGrowthStage(stage: number, immediate = false): void {
    const next = Math.min(MAX_GROWTH, Math.max(0, Math.floor(stage)))
    if (next === this.growthStage) return
    this.growthStage = next
    this.fromGrowth = this.currentGrowth
    this.toGrowth = next / MAX_GROWTH
    this.transitionT = this.reducedMotion || immediate ? 1 : 0
    this.rebuildFoliage()
    this.updatePotVisibility()
  }

  /** Per-frame: geometry rebuild only mid-transition, sway always. */
  update(deltaTime: number): void {
    if (this.reducedMotion || (this.growthStage === 0 && this.isTransitionSettled())) return
    this.elapsed += deltaTime / TICKER_BASELINE_FPS
    if (this.transitionT < 1) {
      this.transitionT = this.reducedMotion
        ? 1
        : Math.min(1, this.transitionT + deltaTime * TRANSITION_RATE_PER_TICK)
      this.rebuildFoliage()
    }
    this.applySway()
  }

  destroy(): void { this.root.destroy({ children: true }) }

  private updatePotVisibility(): void {
    const visible = this.growthStage > 0
    this.potGfx.visible = visible
    this.potShadowGfx.visible = visible
    this.soilContactGfx.visible = visible
  }

  /** Drawn once at construction — the pot never scales with growth. */
  private drawPot(): void {
    const width = this.maxHeight * POT_WIDTH_RATIO, height = width * POT_HEIGHT_RATIO
    drawPart(this.potGfx, buildPotPath({ width, height, seed: derivePartSeed(this.seed, "pot") }),
      { attachX: 0, attachY: -POT_INSERTION_PX, angle: 0, scale: 1 },
      this.palette.pot, this.palette.ink)
    this.potShadowGfx.clear()
    this.potShadowGfx.ellipse(0, POT_INSERTION_PX + height * 0.94, width * 0.92, width * 0.92 * 0.22)
    this.potShadowGfx.fill({ color: this.palette.ink, alpha: 0.16 })
    const contactWidth = width * 0.3
    this.soilContactGfx.clear()
    this.soilContactGfx.ellipse(0, POT_INSERTION_PX * 0.4, contactWidth, contactWidth * 0.35)
    this.soilContactGfx.fill({ color: this.palette.ink, alpha: 0.12 })
    this.updatePotVisibility()
  }

  private rebuildFoliage(): void {
    const ease = this.reducedMotion ? 1 : easeOutBackClamped(this.transitionT)
    const growth = this.fromGrowth + (this.toGrowth - this.fromGrowth) * ease
    if (growth === this.currentGrowth) return
    this.currentGrowth = growth
    const skeleton = applyStemSCurve(
      buildPlantSkeleton({
        seed: this.seed, growth: this.currentGrowth,
        maxHeight: this.maxHeight, maxWidth: this.maxWidth,
      }),
      this.seed,
      this.currentGrowth,
    )
    // Sink the whole foliage group (stem/leaves/bloom) so its base visibly
    // disappears INTO the pot while keeping a visible stem segment above the rim.
    // This is a pure render-position shift, so it doesn't touch the skeleton's
    // own y-values (leaf heightFrac, bloom stemLength radius etc. all still
    // derive from the true, unshifted skeleton). Capped at a fraction of the
    // plant's OWN current height so young/short stems keep visible stem above
    // the rim (checked stages 0-10; blooms don't exist below stage 5, so the
    // cap matters most for stem+leaves). Invariant: stem bottom > pot rim top.
    const sinkY = Math.min(plantSinkOffset(this.maxHeight), skeleton.height * PLANT_SINK_HEIGHT_CAP_FRAC)
    this.backLeavesGfx.position.set(0, sinkY)
    this.stemGfx.position.set(0, sinkY)
    this.frontLeavesGfx.position.set(0, sinkY)
    this.bloomsGfx.position.set(0, sinkY)
    this.drawStem(skeleton); this.drawLeaves(skeleton); this.drawBlooms(skeleton)
  }

  private drawStem(skeleton: PlantSkeleton): void {
    this.stemGfx.clear()
    const stemShadeColor = deriveShadeColor(this.palette.stem)
    for (const branch of skeleton.branches) {
      const ribbon = buildStemRibbon(branch)
      if (ribbon) fillPolygon(this.stemGfx, ribbon, this.palette.stem, this.palette.ink)
      const shadeBand = buildStemShadeBand(branch)
      if (shadeBand) fillShadePolygon(this.stemGfx, shadeBand, stemShadeColor)
    }
  }

  /** Leaves split into two groups by socket `side` — the only left/right signal available. */
  private drawLeaves(skeleton: PlantSkeleton): void {
    this.backLeavesGfx.clear()
    this.frontLeavesGfx.clear()
    const baseLength = this.maxHeight * LEAF_LENGTH_RATIO
    for (const socket of skeleton.sockets) {
      if (socket.kind !== "leaf") continue
      // Bigger near the base, smaller near the tip — reads as a distributed
      // plant instead of a same-size bunch. heightFrac 0 = pot, 1 = tip.
      const heightFrac = skeleton.height > 0
        ? Math.min(1, Math.max(0, socket.y / skeleton.height))
        : 0
      // Rule-3-ish floor: a shallower falloff (0.85..1.2 vs. the old
      // 0.7..1.3) so leaves near the tip -- often the ONLY leaf visible at
      // low growth stages -- stay big enough to read as a leaf instead of
      // camouflaging into the stem/bloom silhouette.
      const sizeFactor = 1.2 - 0.35 * heightFrac
      const length = baseLength * sizeFactor
      const target = socket.side === -1 ? this.backLeavesGfx : this.frontLeavesGfx
      const paths = buildLeafPath({ length, seed: derivePartSeed(this.seed, socket.id) })
      // Splay leaves out from the stem centerline a bit more (x1.15) so
      // their base doesn't sit flush against the stem/bloom contour.
      const transform: PartTransform = {
        attachX: socket.x, attachY: socket.y,
        angle: socket.angle * LEAF_ANGLE_SPLAY, scale: socket.scale,
      }
      drawPart(target, paths, transform, this.palette.leaf, this.palette.ink)
    }
  }

  private drawBlooms(skeleton: PlantSkeleton): void {
    this.bloomsGfx.clear()
    for (const socket of skeleton.sockets) {
      if (socket.kind !== "bloom") continue
      // socket.y IS the visible stem length for this specific bloom (pot
      // rim at y=0 -> this attach point) -- a side-branch bloom's shorter
      // branch naturally yields a smaller radius here, on top of its own
      // (smaller) socket.scale below, so secondary blooms stagger down
      // without any extra bookkeeping.
      const stemLength = Math.max(1, socket.y)
      const radius = stemLength / (2 * STEM_TO_BLOOM_DIAMETER_RATIO)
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

  /** Pure transform, never a redraw. Stem + leaves rotate around (0,0),
   *  giving "calm at the foot, strongest at the tip" since displacement
   *  scales with distance from the pivot. */
  private applySway(): void {
    if (this.reducedMotion) return
    const amp = 0.4 + 0.6 * this.currentGrowth
    const body = this.sampleSwayAngle(this.elapsed) * amp
    const bloom = this.sampleSwayAngle(this.elapsed - BLOOM_SWAY_LAG_SECONDS) * amp
    this.backLeavesGfx.rotation = body
    this.stemGfx.rotation = body
    this.frontLeavesGfx.rotation = body
    this.bloomsGfx.rotation = bloom
  }

  private sampleSwayAngle(elapsedSeconds: number): number {
    const ms = (elapsedSeconds + this.swayPhase) * 1000 * IDLE_SWAY_TIME_SCALE
    const sway = computeFlowerRigIdleSway(ms)
    // Recover the [-1, 1] base signal from the rig's head bone (same as AssetPlantView).
    const headMax = FLOWER_RIG_IDLE_SWAY.boneAmplitudes[3] * FLOWER_RIG_IDLE_SWAY.segmentDamping[3]
    const raw = headMax > 0 ? sway[3] / headMax : 0
    return Math.max(-1, Math.min(1, raw)) * ROTATION_SWAY_MAX_RAD
  }
}
