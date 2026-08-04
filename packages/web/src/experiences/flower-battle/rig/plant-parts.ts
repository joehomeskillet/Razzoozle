/**
 * plant-parts.ts — deterministic path generators for the Blüten-Battle plant
 * render layer (docs/sdd/flower-battle-plant-render-contract.md, Module 1).
 * Pure, no pixi/DOM/colors — only *how* a leaf/bloom/pot outline looks, in
 * local coordinates with the origin at that part's attach point, +y up.
 *
 * Shared trick: every generator first builds its geometry from seed-only
 * "shape DNA" (fixed once the seed is fixed, independent of droop/openness),
 * then applies a single continuous transform driven by droop/openness. That
 * makes the 0.01-step / 4%-of-base-size continuity rule hold structurally —
 * no branching on droop/openness ever changes point count or ordering, only
 * coordinates move, and every move is bounded by construction.
 *
 * Outlines are built with a quadratic "through-point" technique: each vertex
 * acts as a Bezier control point, curve endpoints sit at the midpoints
 * between consecutive vertices. That yields soft, organic, never-perfectly-
 * circular/axis-symmetric silhouettes without needing more path commands.
 */

import { createSeededRandom } from "../../shared/random/createSeededRandom"

export type PathCommand =
  | { c: "M"; x: number; y: number }
  | { c: "L"; x: number; y: number }
  | { c: "Q"; cx: number; cy: number; x: number; y: number }
  | { c: "Z" }

export interface LeafPathInput {
  /** Länge in logischen Pixeln. */
  length: number
  /** 0..1 — 0 straff aufrecht, 1 stark hängend (Herbst, saurer Regen). */
  droop?: number
  /** Formvariation, damit Blätter nicht spiegelgleich sind. */
  seed: number
}

export interface BloomPathInput {
  /** Aussenradius in logischen Pixeln. */
  radius: number
  /** 5..7. */
  petalCount: number
  /** 0..1 — 0 geschlossene Knospe, 1 volle Blüte. */
  openness: number
  seed: number
}

export interface PotPathInput {
  width: number
  height: number
  seed: number
}

export interface PartPaths {
  /** Hauptfläche. */
  fill: PathCommand[]
  /** Eine einzige Schattenfläche (Spec §7/§9: maximal eine). */
  shade: PathCommand[]
  /** Optionale Akzentlinien (Blattadern) — höchstens drei. */
  detail: PathCommand[][]
}

interface Vec2 {
  x: number
  y: number
}

function sanitizeNumber(v: number | undefined, fallback: number, min: number, max: number): number {
  const r = v === undefined || !Number.isFinite(v) ? fallback : v
  return Math.max(min, Math.min(max, r))
}
const clamp01 = (v: number | undefined): number => sanitizeNumber(v, 0, 0, 1)
const midpoint = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const rotate = (p: Vec2, theta: number): Vec2 => {
  const s = Math.sin(theta)
  const c = Math.cos(theta)
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }
}

/** Smooth closed silhouette through loop points — see file header. */
function smoothClosedLoop(points: Vec2[]): PathCommand[] {
  if (points.length < 3) return []
  const start = midpoint(points[points.length - 1], points[0])
  const cmds: PathCommand[] = [{ c: "M", x: start.x, y: start.y }]
  for (let i = 0; i < points.length; i++) {
    const cur = points[i]
    const next = points[(i + 1) % points.length]
    const end = midpoint(cur, next)
    cmds.push({ c: "Q", cx: cur.x, cy: cur.y, x: end.x, y: end.y })
  }
  cmds.push({ c: "Z" })
  return cmds
}

function rotateCommand(cmd: PathCommand, theta: number): PathCommand {
  if (cmd.c === "Z") return cmd
  if (cmd.c === "Q") {
    const c1 = rotate({ x: cmd.cx, y: cmd.cy }, theta)
    const p = rotate({ x: cmd.x, y: cmd.y }, theta)
    return { c: "Q", cx: c1.x, cy: c1.y, x: p.x, y: p.y }
  }
  const p = rotate({ x: cmd.x, y: cmd.y }, theta)
  return { c: cmd.c, x: p.x, y: p.y }
}
/** Rigid rotation of a whole PartPaths around the origin — used for leaf droop, which is modeled as a bend around the fixed attach point. */
function rotatePaths(paths: PartPaths, theta: number): PartPaths {
  if (theta === 0) return paths
  const rot = (cmds: PathCommand[]): PathCommand[] => cmds.map((cmd) => rotateCommand(cmd, theta))
  return { fill: rot(paths.fill), shade: rot(paths.shade), detail: paths.detail.map(rot) }
}

/**
 * Blade: a quadratic spine from the attach point (0,0) to a tip, offset by a
 * sine-tapered half-width to left/right (organic, never mirror-symmetric).
 * Droop rotates the whole blade rigidly around (0,0) — cheap, and since the
 * farthest point sits at radius ≈ length, a 0.01 droop step moves it by at
 * most ≈ length * 2.1 * 0.01 ≈ 2.1% of length, safely under the 4% budget.
 */
export function buildLeafPath(input: LeafPathInput): PartPaths {
  const length = sanitizeNumber(input.length, 40, 1, Number.MAX_SAFE_INTEGER)
  const droop = clamp01(input.droop)
  const rng = createSeededRandom(Number.isFinite(input.seed) ? Math.trunc(input.seed) : 0)

  const leanSign = rng() < 0.5 ? -1 : 1
  const ctrl: Vec2 = { x: leanSign * length * (0.05 + rng() * 0.08), y: length * (0.38 + rng() * 0.08) }
  const tip: Vec2 = { x: -leanSign * length * (0.03 + rng() * 0.06), y: length }
  const halfWidth = length * (0.16 + rng() * 0.07)
  const jitterL = 0.85 + rng() * 0.3
  const jitterR = 0.85 + rng() * 0.3
  const theta = (rng() < 0.5 ? -1 : 1) * droop * 2.1

  const spine = (t: number): Vec2 => {
    const u = 1 - t
    return { x: 2 * u * t * ctrl.x + t * t * tip.x, y: 2 * u * t * ctrl.y + t * t * tip.y }
  }
  const tangent = (t: number): Vec2 => ({
    x: 2 * (1 - t) * ctrl.x + 2 * t * (tip.x - ctrl.x),
    y: 2 * (1 - t) * ctrl.y + 2 * t * (tip.y - ctrl.y),
  })
  const halfW = (t: number): number => halfWidth * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.75)
  const edgePoint = (t: number, side: 1 | -1, jitter: number): Vec2 => {
    const s = spine(t)
    const tan = tangent(t)
    const tanLen = Math.hypot(tan.x, tan.y) || 1
    const w = halfW(t) * jitter
    return { x: s.x + (-tan.y / tanLen) * side * w, y: s.y + (tan.x / tanLen) * side * w }
  }

  const samples = [0.18, 0.4, 0.62, 0.82]
  const leftEdge = samples.map((t) => edgePoint(t, 1, jitterL))
  const rightEdge = [...samples].reverse().map((t) => edgePoint(t, -1, jitterR))
  const ring = [...leftEdge, tip, ...rightEdge]

  const fill: PathCommand[] = [{ c: "M", x: 0, y: 0 }]
  for (let i = 0; i < ring.length; i++) {
    const cur = ring[i]
    const end = i < ring.length - 1 ? midpoint(cur, ring[i + 1]) : { x: 0, y: 0 }
    fill.push({ c: "Q", cx: cur.x, cy: cur.y, x: end.x, y: end.y })
  }
  fill.push({ c: "Z" })

  const shade = smoothClosedLoop([
    edgePoint(0.18, -1, jitterR * 0.6),
    edgePoint(0.48, -1, jitterR * 0.5),
    spine(0.42),
    spine(0.16),
  ])

  const veinLeftBase = spine(0.4)
  const veinLeftTip = edgePoint(0.4, 1, jitterL * 0.7)
  const veinRightBase = spine(0.6)
  const veinRightTip = edgePoint(0.6, -1, jitterR * 0.7)
  const detail: PathCommand[][] = [
    [{ c: "M", x: 0, y: 0 }, { c: "Q", cx: ctrl.x, cy: ctrl.y, x: tip.x, y: tip.y }],
    [{ c: "M", x: veinLeftBase.x, y: veinLeftBase.y }, { c: "L", x: veinLeftTip.x, y: veinLeftTip.y }],
    [{ c: "M", x: veinRightBase.x, y: veinRightBase.y }, { c: "L", x: veinRightTip.x, y: veinRightTip.y }],
  ]

  return rotatePaths({ fill, shade, detail }, theta)
}

/**
 * Flower disc, origin at its own centre. `openness = 0` is a rounded bud —
 * tip radius and valley (between-petal) radius are equal, so the lobed
 * outline degenerates to one soft blob, not a zero-size point. As openness
 * grows, tip radius grows toward `radius` and valleys pull inward, carving
 * distinct petals. Both radii are smoothstep/linear in openness with bounded
 * slope, so a 0.01 step moves any point by well under 4% of `radius`.
 */
export function buildBloomPath(input: BloomPathInput): PartPaths {
  const radius = sanitizeNumber(input.radius, 30, 1, Number.MAX_SAFE_INTEGER)
  const petalCount = Math.round(sanitizeNumber(input.petalCount, 6, 3, 12))
  const openness = clamp01(input.openness)
  const rng = createSeededRandom(Number.isFinite(input.seed) ? Math.trunc(input.seed) : 0)

  const BUD_FRAC = 0.38
  const openT = openness * openness * (3 - 2 * openness) // smoothstep
  const tipBase = radius * (BUD_FRAC + (1 - BUD_FRAC) * openT)
  const valleyBase = tipBase * (1 - openness * 0.58)

  const lobes = Array.from({ length: petalCount }, () => ({
    angleJitter: (rng() - 0.5) * ((Math.PI / petalCount) * 0.5),
    radiusJitter: 0.86 + rng() * 0.28,
    valleyJitter: 0.86 + rng() * 0.28,
    curl: (rng() - 0.5) * radius * 0.12,
  }))

  const points: Vec2[] = []
  for (let i = 0; i < petalCount; i++) {
    const lobe = lobes[i]
    const next = lobes[(i + 1) % petalCount]
    const tipAngle = (i / petalCount) * Math.PI * 2 + lobe.angleJitter
    const tipR = tipBase * lobe.radiusJitter
    points.push({ x: Math.sin(tipAngle) * tipR + lobe.curl, y: Math.cos(tipAngle) * tipR })
    const valleyAngle = ((i + 0.5) / petalCount) * Math.PI * 2 + (lobe.angleJitter + next.angleJitter) / 2
    const valleyR = valleyBase * ((lobe.valleyJitter + next.valleyJitter) / 2)
    points.push({ x: Math.sin(valleyAngle) * valleyR, y: Math.cos(valleyAngle) * valleyR })
  }
  const fill = smoothClosedLoop(points)

  const shadeAngle = lobes[0].angleJitter + Math.PI
  const shadeR = tipBase * 0.55
  const shade = smoothClosedLoop([
    { x: Math.sin(shadeAngle - 0.35) * shadeR * 0.3, y: Math.cos(shadeAngle - 0.35) * shadeR * 0.3 },
    { x: Math.sin(shadeAngle) * shadeR, y: Math.cos(shadeAngle) * shadeR },
    { x: Math.sin(shadeAngle + 0.35) * shadeR * 0.3, y: Math.cos(shadeAngle + 0.35) * shadeR * 0.3 },
  ])

  const detail: PathCommand[][] = []
  for (let i = 0; i < Math.min(3, petalCount); i++) {
    const lobe = lobes[i]
    const next = lobes[(i + 1) % petalCount]
    const valleyAngle = ((i + 0.5) / petalCount) * Math.PI * 2 + (lobe.angleJitter + next.angleJitter) / 2
    const innerR = valleyBase * 0.3
    const outerR = valleyBase * 0.9
    detail.push([
      { c: "M", x: Math.sin(valleyAngle) * innerR, y: Math.cos(valleyAngle) * innerR },
      { c: "L", x: Math.sin(valleyAngle) * outerR, y: Math.cos(valleyAngle) * outerR },
    ])
  }

  return { fill, shade, detail }
}

/**
 * Pot, origin at the rim/soil line where the stem meets it; the body hangs
 * below (-y) down to -height. Rim and base half-widths get independent
 * left/right jitter so the taper is never a symmetric cone, and a small
 * outward belly plus the through-point smoothing keep the silhouette soft.
 */
export function buildPotPath(input: PotPathInput): PartPaths {
  const width = sanitizeNumber(input.width, 60, 1, Number.MAX_SAFE_INTEGER)
  const height = sanitizeNumber(input.height, 50, 1, Number.MAX_SAFE_INTEGER)
  const rng = createSeededRandom(Number.isFinite(input.seed) ? Math.trunc(input.seed) : 0)

  const rimHalf = width / 2
  const baseHalf = rimHalf * (0.62 + rng() * 0.1)
  const rimJitterL = 0.94 + rng() * 0.1
  const rimJitterR = 0.94 + rng() * 0.1
  const baseJitterL = 0.9 + rng() * 0.14
  const baseJitterR = 0.9 + rng() * 0.14
  const bulge = width * (0.02 + rng() * 0.03)
  const rimLip = height * (0.08 + rng() * 0.03)

  const rimR = rimHalf * rimJitterR
  const rimL = rimHalf * rimJitterL
  const baseR = baseHalf * baseJitterR
  const baseL = baseHalf * baseJitterL

  const fill = smoothClosedLoop([
    { x: rimR, y: 0 },
    { x: (rimR + baseR) / 2 + bulge, y: -height * 0.5 },
    { x: baseR, y: -height },
    { x: -baseL, y: -height },
    { x: -(rimL + baseL) / 2 - bulge, y: -height * 0.5 },
    { x: -rimL, y: 0 },
  ])

  const shade = smoothClosedLoop([
    { x: rimR * 0.55, y: -height * 0.08 },
    { x: (rimR + baseR) / 2 + bulge * 0.6, y: -height * 0.5 },
    { x: baseR * 0.55, y: -height * 0.9 },
    { x: baseR * 0.2, y: -height * 0.5 },
  ])

  const detail: PathCommand[][] = [
    [{ c: "M", x: -rimL, y: -rimLip }, { c: "L", x: rimR, y: -rimLip }],
    [{ c: "M", x: -baseL * 0.85, y: -height * 0.62 }, { c: "L", x: baseR * 0.85, y: -height * 0.62 }],
  ]

  return { fill, shade, detail }
}
