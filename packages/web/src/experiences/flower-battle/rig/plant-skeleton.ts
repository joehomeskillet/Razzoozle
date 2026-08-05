/**
 * plant-skeleton.ts — deterministic geometry for the Blüten-Battle team
 * plant (docs/sdd/flower-battle-plant-skeleton-contract.md). Pure, no
 * pixi/DOM/colors/assets — only *where* branches, leaves, blooms sit.
 * Two-stage: a seed+branchiness "blueprint" (fixed absolute nominal size,
 * independent of growth/maxHeight/maxWidth) fixes topology once; a
 * growth-driven "reveal" unfolds it segment by segment (frozen once grown,
 * current segment interpolates 0 -> full — keeps every endpoint's move far
 * under 8px/0.01 growth). Uniformly downscaled at the end if it would
 * otherwise breach maxHeight/maxWidth. Field semantics: see the contract.
 */

import { createSeededRandom } from "../../shared/random/createSeededRandom"
export type PlantSocketKind = "leaf" | "bloom"

export interface PlantSocket {
  id: string // stable: "bloom-0", "leaf-0", "leaf-1", …
  kind: PlantSocketKind
  x: number; y: number // logical px, base (0,0), +y up
  angle: number // radians, 0 = up, positive = clockwise
  scale: number // 0..1, relative to the part's natural size
  side: -1 | 0 | 1 // side of carrying branch; always 0 for "bloom"
  branchIndex: number
}
export interface PlantBranchSegment {
  index: number // sequential per branch, 0 = lowest segment
  x0: number; y0: number; x1: number; y1: number
  width: number // stem width at this segment's upper end, logical px
}
export interface PlantBranch {
  index: number // 0 = main stem
  depth: number // 0 for main stem, 1..3 for side branches
  parentIndex: number | null
  segments: PlantBranchSegment[]
  tipX: number; tipY: number // branch tip; a bloom socket may sit here
}
export interface PlantSkeletonBounds {
  minX: number; maxX: number; minY: number; maxY: number
}
export interface PlantSkeleton {
  branches: PlantBranch[]
  sockets: PlantSocket[]
  height: number // (0,0) to the highest point, logical px
  bounds: PlantSkeletonBounds
}
export interface PlantSkeletonInput {
  seed: number // integer, derived from game id + team id
  growth: number // 0..1, continuous (server stage 0..10)
  branchiness?: number // 0..1, default 0.5
  maxHeight?: number // default 335
  maxWidth?: number // default 220
}

interface Vec2 { x: number; y: number }
interface BlueprintLeaf {
  id: string; branchIndex: number; heightFrac: number; scale: number
  angle: number; side: -1 | 1; birthGrowth: number
}
interface BlueprintBloom {
  id: string; branchIndex: number; birthGrowth: number
  scaleAtBirth: number; scaleAtFull: number
}
interface BlueprintBranch {
  index: number; depth: number; parentIndex: number | null
  vertices: Vec2[] // nominal, full-grown; segment i = vertices[i]->[i+1]
  widths: number[] // widths.length === vertices.length - 1
  birthGrowth: number
  span: number // growth-range width this branch unfolds over
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))
function sanitizeNumber(v: number | undefined, fallback: number, min?: number, max?: number): number {
  let r = v === undefined || !Number.isFinite(v) ? fallback : v
  if (min !== undefined) r = Math.max(min, r)
  if (max !== undefined) r = Math.min(max, r)
  return r
}
const sanitizeSeed = (v: number): number => (Number.isFinite(v) ? Math.trunc(v) : 0)
function pathLength(vertices: Vec2[]): number {
  let total = 0
  for (let i = 0; i < vertices.length - 1; i++) total += Math.hypot(vertices[i + 1].x - vertices[i].x, vertices[i + 1].y - vertices[i].y)
  return total
}
/** Nominal point at `frac` (0..1) along a branch's own full-grown path. */
function pointAlongPath(vertices: Vec2[], frac: number): Vec2 {
  let remaining = clamp01(frac) * pathLength(vertices)
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i]
    const b = vertices[i + 1]
    const segLen = Math.hypot(b.x - a.x, b.y - a.y)
    if (remaining <= segLen || i === vertices.length - 2) {
      const t = segLen === 0 ? 0 : remaining / segLen
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    remaining -= segLen
  }
  return vertices[vertices.length - 1]
}
/** Main stem: 20 segments, gently curved (never vertical, <18% deviation), tapering width (tip:base in [0.45, 0.7]). */
function buildMainStem(rng: () => number): { vertices: Vec2[]; widths: number[] } {
  const SEGMENTS = 20
  const segLen = (240 + rng() * 60) / SEGMENTS
  const curveMagnitude = 0.08 + rng() * 0.2
  const curveSign = rng() < 0.5 ? -1 : 1
  const baseWidth = 14 + rng() * 6
  const tipRatio = 0.45 + rng() * 0.25
  const vertices: Vec2[] = [{ x: 0, y: 0 }]
  const widths: number[] = []
  for (let i = 0; i < SEGMENTS; i++) {
    const angle = curveSign * curveMagnitude * ((i + 1) / SEGMENTS)
    const prev = vertices[i]
    vertices.push({ x: prev.x + Math.sin(angle) * segLen, y: prev.y + Math.cos(angle) * segLen })
    widths.push(baseWidth * (1 - (i / (SEGMENTS - 1)) * (1 - tipRatio)))
  }
  return { vertices, widths }
}
function decideChildCount(rng: () => number, branchiness: number, depth: number): number {
  if (depth === 1) return 1 + Math.floor(rng() * (1 + branchiness * 2))
  const probability = depth === 2 ? 0.3 + branchiness * 0.4 : 0.15 + branchiness * 0.35
  if (rng() >= probability) return 0
  return depth === 2 ? 1 + Math.floor(rng() * (1 + branchiness * 1.5)) : 1
}
/**
 * Depth 0..3 branch tree, index-stable in creation order. A child's `birthGrowth` is the growth at
 * which its attach point on the parent has already stabilized (+ buffer, so its growth window stays
 * safely inside the 8px/0.01 continuity budget); siblings get angles spaced >12 degrees apart.
 */
function buildBranchTree(rng: () => number, branchiness: number): BlueprintBranch[] {
  const main = buildMainStem(rng)
  const nodes: BlueprintBranch[] = [
    { index: 0, depth: 0, parentIndex: null, vertices: main.vertices, widths: main.widths, birthGrowth: 0, span: 1 },
  ]
  const depthSpan = [0, 0.3, 0.18, 0.12]
  const queue: number[] = [0]
  while (queue.length > 0) {
    const parentIndex = queue.shift()
    if (parentIndex === undefined) break
    const parent = nodes[parentIndex]
    const childDepth = parent.depth + 1
    if (childDepth > 3) continue
    const childCount = decideChildCount(rng, branchiness, childDepth)
    if (childCount === 0) continue
    const spacingStep = 0.25 + rng() * 0.25
    const baseMagnitude = 0.35 + rng() * 0.25
    const sideStart: -1 | 1 = rng() < 0.5 ? -1 : 1
    const parentLength = pathLength(parent.vertices)
    for (let s = 0; s < childCount; s++) {
      const side: -1 | 1 = s % 2 === 0 ? sideStart : ((-sideStart) as -1 | 1)
      const angle = side * (baseMagnitude + s * spacingStep)
      const attachFrac = 0.25 + rng() * 0.15
      const attachPoint = pointAlongPath(parent.vertices, attachFrac)
      const birthGrowth = Math.min(0.95, Math.max(0.35, parent.birthGrowth + attachFrac * parent.span + 0.03))
      const length = Math.max(15, parentLength * (0.35 + branchiness * 0.25) * (0.7 + rng() * 0.3))
      const tip = { x: attachPoint.x + Math.sin(angle) * length, y: attachPoint.y + Math.cos(angle) * length }
      const width = Math.max(2, parent.widths[parent.widths.length - 1] * 0.6)
      const node: BlueprintBranch = { index: nodes.length, depth: childDepth, parentIndex, vertices: [attachPoint, tip], widths: [width], birthGrowth, span: depthSpan[childDepth] }
      nodes.push(node)
      queue.push(node.index)
    }
  }
  return nodes
}
// Leaves alternate strictly left/right along the stem (no same-side clumps)
// and sit in this vertical band (fraction of the BRANCH's own full-grown
// path) so they read as a staggered rhythm instead of a bunch around the
// branch's middle.
const LEAF_RHYTHM_MIN_FRAC = 0.3
const LEAF_RHYTHM_MAX_FRAC = 0.85
/**
 * Leaves for one branch: `birthGrowth` follows the "attach point already stable" rule too, keyed to
 * each leaf's own `heightFrac`. Scale/|angle| get an index offset so no two leaves ever tie. The main
 * stem additionally gets 1-2 "sprout" leaves low on its own path, below the rhythm band — it is the
 * only branch whose birthGrowth starts at 0, so it is the only one that can carry leaves this early
 * (Wachstums-Arc: stage 2 already reads as a soft shoot with its first mini-leaves, not a bare stick).
 */
function buildLeaves(node: BlueprintBranch, rng: () => number, ids: { n: number }): BlueprintLeaf[] {
  const sproutCount = node.depth === 0 ? 1 + Math.floor(rng() * 2) : 0
  const rhythmCount = 2 + Math.floor(rng() * 3)
  const scaleBase = 0.4 + rng() * 0.15
  const angleBase = 0.3 + rng() * 0.3
  const spacingJitter = 0.05 + rng() * 0.06
  const angleJitter = 0.05 + rng() * 0.08
  let side: -1 | 1 = rng() < 0.5 ? -1 : 1
  const leaves: BlueprintLeaf[] = []
  const bandSpan = LEAF_RHYTHM_MAX_FRAC - LEAF_RHYTHM_MIN_FRAC
  for (let j = 0; j < sproutCount + rhythmCount; j++) {
    let heightFrac: number
    if (j < sproutCount) {
      heightFrac = clamp01(0.1 + j * 0.06 + rng() * 0.035)
    } else {
      const k = j - sproutCount
      const evenFrac = rhythmCount === 1 ? 0.5 : k / (rhythmCount - 1)
      heightFrac = clamp01(LEAF_RHYTHM_MIN_FRAC + bandSpan * evenFrac + (rng() - 0.5) * spacingJitter)
    }
    const birthGrowth = Math.min(0.97, Math.max(0.15, node.birthGrowth + heightFrac * node.span + 0.03))
    leaves.push({
      id: `leaf-${ids.n++}`, branchIndex: node.index, heightFrac,
      scale: Math.min(0.95, scaleBase + (j % 6) * 0.055),
      // 1.3 rad is a defensive ceiling, never actually reached by base+j*step+jitter — a leaf that
      // DID hit a shared cap would tie |angle| with another leaf and fail the no-tie rule below.
      angle: side * Math.min(1.3, angleBase + (j % 6) * 0.09 + rng() * angleJitter),
      side, birthGrowth,
    })
    side = (-side) as -1 | 1
  }
  return leaves
}
/** At most one bloom per branch; "bloom-0" is always the main stem's. */
function buildBloom(node: BlueprintBranch, rng: () => number, ids: { n: number }, branchiness: number): BlueprintBloom | null {
  if (node.depth === 0) return { id: `bloom-${ids.n++}`, branchIndex: node.index, birthGrowth: 0.45, scaleAtBirth: 0.35, scaleAtFull: 1.0 }
  if (rng() >= 0.35 + branchiness * 0.15) return null
  return { id: `bloom-${ids.n++}`, branchIndex: node.index, birthGrowth: 0.7, scaleAtBirth: 0.2 + rng() * 0.1, scaleAtFull: Math.min(0.55, 0.4 + rng() * 0.2) }
}

const bloomScale = (bloom: BlueprintBloom, growth: number): number => {
  const t = clamp01((growth - bloom.birthGrowth) / (1 - bloom.birthGrowth))
  return bloom.scaleAtBirth + t * (bloom.scaleAtFull - bloom.scaleAtBirth)
}
/** Frozen nominal segments before the growth front; the single current one interpolates 0 -> full. */
function revealBranch(vertices: Vec2[], widths: number[], birthGrowth: number, span: number, growth: number): { segments: PlantBranchSegment[]; tipX: number; tipY: number } | null {
  const segmentCount = widths.length
  const segmentProgress = clamp01((growth - birthGrowth) / span) * segmentCount
  const full = Math.min(segmentCount, Math.floor(segmentProgress))
  const partial = segmentProgress - full
  if (full === 0 && partial <= 0) return null
  const segments: PlantBranchSegment[] = []
  for (let i = 0; i < full; i++) segments.push({ index: i, x0: vertices[i].x, y0: vertices[i].y, x1: vertices[i + 1].x, y1: vertices[i + 1].y, width: widths[i] })
  if (full < segmentCount && partial > 0) {
    const a = vertices[full]
    const b = vertices[full + 1]
    const tipX = a.x + (b.x - a.x) * partial
    const tipY = a.y + (b.y - a.y) * partial
    segments.push({ index: full, x0: a.x, y0: a.y, x1: tipX, y1: tipY, width: widths[full] })
    return { segments, tipX, tipY }
  }
  const tip = vertices[full]
  return { segments, tipX: tip.x, tipY: tip.y }
}

function revealAll(nodes: BlueprintBranch[], leaves: BlueprintLeaf[], blooms: BlueprintBloom[], growth: number): { branches: PlantBranch[]; sockets: PlantSocket[] } {
  const branches: PlantBranch[] = []
  for (const node of nodes) {
    const revealed = revealBranch(node.vertices, node.widths, node.birthGrowth, node.span, growth)
    if (revealed) branches.push({ index: node.index, depth: node.depth, parentIndex: node.parentIndex, segments: revealed.segments, tipX: revealed.tipX, tipY: revealed.tipY })
  }
  const byIndex = new Map(branches.map((b) => [b.index, b]))
  const sockets: PlantSocket[] = []
  for (const leaf of leaves) {
    if (growth < leaf.birthGrowth) continue
    const p = pointAlongPath(nodes[leaf.branchIndex].vertices, leaf.heightFrac)
    sockets.push({ id: leaf.id, kind: "leaf", x: p.x, y: p.y, angle: leaf.angle, scale: leaf.scale, side: leaf.side, branchIndex: leaf.branchIndex })
  }
  for (const bloom of blooms) {
    if (growth < bloom.birthGrowth) continue
    const branch = byIndex.get(bloom.branchIndex)
    if (!branch) continue
    sockets.push({ id: bloom.id, kind: "bloom", x: branch.tipX, y: branch.tipY, angle: 0, scale: bloomScale(bloom, growth), side: 0, branchIndex: bloom.branchIndex })
  }
  return { branches, sockets }
}
function computeBounds(branches: PlantBranch[], sockets: PlantSocket[]): PlantSkeletonBounds {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  const consider = (x: number, y: number): void => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  for (const b of branches) for (const s of b.segments) { consider(s.x0, s.y0); consider(s.x1, s.y1) }
  for (const s of sockets) consider(s.x, s.y)
  return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : { minX: 0, maxX: 0, minY: 0, maxY: 0 }
}
function scaleSkeleton(branches: PlantBranch[], sockets: PlantSocket[], factor: number): { branches: PlantBranch[]; sockets: PlantSocket[] } {
  const scaledBranches = branches.map((b) => ({
    ...b,
    segments: b.segments.map((s) => ({ ...s, x0: s.x0 * factor, y0: s.y0 * factor, x1: s.x1 * factor, y1: s.y1 * factor, width: s.width * factor })),
    tipX: b.tipX * factor, tipY: b.tipY * factor,
  }))
  const scaledSockets = sockets.map((s) => ({ ...s, x: s.x * factor, y: s.y * factor }))
  return { branches: scaledBranches, sockets: scaledSockets }
}

export function buildPlantSkeleton(input: PlantSkeletonInput): PlantSkeleton {
  const seed = sanitizeSeed(input.seed)
  const growth = sanitizeNumber(input.growth, 0, 0, 1)
  const branchiness = sanitizeNumber(input.branchiness, 0.5, 0, 1)
  const maxHeight = sanitizeNumber(input.maxHeight, 335, 1)
  const maxWidth = sanitizeNumber(input.maxWidth, 220, 1)
  if (growth <= 0) return { branches: [], sockets: [], height: 0, bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 } }

  const rng = createSeededRandom(seed)
  const nodes = buildBranchTree(rng, branchiness)
  const leafIds = { n: 0 }
  const leaves = nodes.flatMap((node) => buildLeaves(node, rng, leafIds))
  const bloomIds = { n: 0 }
  const blooms: BlueprintBloom[] = []
  for (const node of nodes) {
    const bloom = buildBloom(node, rng, bloomIds, branchiness)
    if (bloom) blooms.push(bloom)
  }

  const revealed = revealAll(nodes, leaves, blooms, growth)
  let bounds = computeBounds(revealed.branches, revealed.sockets)
  let branches = revealed.branches
  let sockets = revealed.sockets
  const width = bounds.maxX - bounds.minX
  if (bounds.maxY > maxHeight || width > maxWidth) {
    const factor = Math.min(maxHeight / (bounds.maxY || 1), maxWidth / (width || 1), 1)
    const scaled = scaleSkeleton(branches, sockets, factor)
    branches = scaled.branches
    sockets = scaled.sockets
    bounds = { minX: bounds.minX * factor, maxX: bounds.maxX * factor, minY: bounds.minY * factor, maxY: bounds.maxY * factor }
  }
  return { branches, sockets, height: bounds.maxY, bounds }
}
