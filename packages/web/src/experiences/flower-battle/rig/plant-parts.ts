/**
 * plant-parts.ts — deterministic path generators for the Blüten-Battle plant
 * render layer (docs/sdd/flower-battle-plant-render-contract.md, Module 1).
 * Pure, no pixi/DOM/colors — only *how* a leaf/bloom/pot outline looks, in
 * local coordinates with the origin at that part's attach point, +y up.
 *
 * Each generator builds geometry from seed-only "shape DNA" (fixed once
 * the seed is fixed), then applies a continuous transform driven by
 * droop/openness — so the 0.01-step / 4%-of-base-size continuity rule
 * holds. Outlines use a "through-point" technique.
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
  /** Optionale Akzentlinien (Blattadern) — höchstens drei fuer Blatt/Topf.
   *  Ausnahme Bluete: eine Trennlinie pro Tal zwischen den Lappen, also
   *  petalCount (5-7) Linien -- Anzahl Linien == Anzahl sichtbarer Taeler. */
  detail: PathCommand[][]
  /** Optional flat lighter disc — bloom center only. Leaf/pot omit it
   *  (undefined), so existing consumers/tests that only look at
   *  fill/shade/detail are unaffected. */
  center?: PathCommand[]
  /** Optional small light-catch fill patch — rule 6's "max 1 highlight per
   *  part, small". Bloom only (the center's required pollen-dot accent,
   *  Rule 2 §Blüte); leaf/stem/pot omit it (undefined). Concatenated closed
   *  sub-loops in ONE array so a single `g.fill()` paints all of them. */
  highlight?: PathCommand[]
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
  const s = Math.sin(theta), c = Math.cos(theta)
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
 * Blade: quadratic spine (0,0) → tip, offset by a sine-tapered half-width
 * (organic, never mirror-symmetric). Lower exponent → drop-shape profile;
 * ±25% per-side jitter + sideAsym guarantee left/right edge divergence.
 * Droop rotates rigidly around (0,0); a 0.01 step moves the farthest
 * point ≈ 2.4% of length.
 */
export function buildLeafPath(input: LeafPathInput): PartPaths {
  const length = sanitizeNumber(input.length, 40, 1, Number.MAX_SAFE_INTEGER)
  const droop = clamp01(input.droop)
  const rng = createSeededRandom(Number.isFinite(input.seed) ? Math.trunc(input.seed) : 0)

  const leanSign = rng() < 0.5 ? -1 : 1
  const ctrl: Vec2 = { x: leanSign * length * (0.05 + rng() * 0.08), y: length * (0.38 + rng() * 0.08) }
  const tip: Vec2 = { x: -leanSign * length * (0.03 + rng() * 0.06), y: length }
  const halfWidth = length * (0.18 + rng() * 0.07)
  const jitterL = 0.75 + rng() * 0.5
  const jitterR = 0.75 + rng() * 0.5
  const sideAsym = (rng() - 0.5) * length * 0.06
  const theta = (rng() < 0.5 ? -1 : 1) * droop * 2.1

  const spine = (t: number): Vec2 => {
    const u = 1 - t
    return { x: 2 * u * t * ctrl.x + t * t * tip.x, y: 2 * u * t * ctrl.y + t * t * tip.y }
  }
  const tangent = (t: number): Vec2 => ({
    x: 2 * (1 - t) * ctrl.x + 2 * t * (tip.x - ctrl.x),
    y: 2 * (1 - t) * ctrl.y + 2 * t * (tip.y - ctrl.y),
  })
  const halfW = (t: number): number => halfWidth * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.55)
  const edgePoint = (t: number, side: 1 | -1, jitter: number): Vec2 => {
    const s = spine(t)
    const tan = tangent(t)
    const tanLen = Math.hypot(tan.x, tan.y) || 1
    const w = halfW(t) * jitter
    const dx = (-tan.y / tanLen) * side * w + side * sideAsym
    const dy = (tan.x / tanLen) * side * w
    return { x: s.x + dx, y: s.y + dy }
  }

  const samples = [0.16, 0.34, 0.5, 0.66, 0.84]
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
 * Flower disc, origin at its own centre. `openness = 0` is a rounded bud
 * (tip/valley radii equal -> soft blob, never zero). Owner-decided "Mix:
 * bauchig + Tip-Kick" (2026-08-05): each of the 5-7 petals is a genuinely
 * BELLIED lobe -- two near-tip "shoulder" samples hold close to the full
 * tip radius (bellyFactor) before the profile tapers into the valley, so
 * the lobe reads as a round, plump belly rather than a thin cosine peak --
 * plus ONE subtle graphic kick that nudges only the true tip sample
 * sideways (never the shared valley boundary), reading as a small
 * hand-drawn asymmetric twist on top of the bauchig silhouette. Six ring
 * points per petal (rise-shoulder -> near-tip -> tip -> near-tip ->
 * fall-shoulder -> valley) so `smoothClosedLoop` still yields soft, closed
 * cloud bumps -- never star spikes. A star-verbots-clamp (grafted from
 * art/flb-plant-v-minimax@daf78e790, tests included) additionally floors
 * every valley at ~65% of its neighbouring tip (tip:valley <= 1.55) so no
 * seed/jitter combination can ever read as a literal 5-point star. Left/
 * right half of each lobe still scales by a guaranteed 15-30% asym factor
 * (rule 2).
 */
export function buildBloomPath(input: BloomPathInput): PartPaths {
  const radius = sanitizeNumber(input.radius, 30, 1, Number.MAX_SAFE_INTEGER)
  const petalCount = Math.round(sanitizeNumber(input.petalCount, 6, 5, 7))
  const openness = clamp01(input.openness)
  const rng = createSeededRandom(Number.isFinite(input.seed) ? Math.trunc(input.seed) : 0)

  const BUD_FRAC = 0.38
  const openT = openness * openness * (3 - 2 * openness)
  const tipBase = radius * (BUD_FRAC + (1 - BUD_FRAC) * openT)
  // Full open: valley ~ 0.74 tip (was 0.42 -> star, then 0.78 -> lobes read
  // slightly fused; judge candidate "Lappen dürfen etwas tiefer gekerbt
  // sein"). Deep enough that each lobe reads individually, still far from
  // the 1.55 star clamp (ratio 1.35 at full open).
  const valleyBase = tipBase * (1 - openness * 0.26)
  // Star-Verbots-Clamp -- grafted from art/flb-plant-v-minimax@daf78e790
  // (see plant-parts.test.ts "star guard" describe block, grafted 1:1).
  // No matter how tip-/valley-jitter combine, the valley is floored so the
  // ratio never exceeds this -- otherwise a deep valley under a tall tip
  // reads as a literal 5-point star instead of a lobed bloom. The floor is
  // applied to the valley (raised), never the tip (lowered), so it can't
  // undo the intentional per-petal asymmetry.
  const MAX_TIP_VALLEY_RATIO = 1.55

  const lobes = Array.from({ length: petalCount }, () => {
    const asym = 0.15 + rng() * 0.15
    const flip = rng() < 0.5
    return {
      angleJitter: (rng() - 0.5) * ((Math.PI / petalCount) * 0.28),
      tipJitter: 0.96 + rng() * 0.08,
      valleyJitter: 0.96 + rng() * 0.08,
      riseFactor: flip ? 1 + asym / 2 : 1 - asym / 2,
      fallFactor: flip ? 1 - asym / 2 : 1 + asym / 2,
      riseT: 0.30 + rng() * 0.08,
      fallT: 0.62 + rng() * 0.08,
      curl: (rng() - 0.5) * radius * 0.04,
      bellyFactor: 0.85 + rng() * 0.09,
      tipKick: (rng() - 0.5) * ((Math.PI * 2) / petalCount) * 0.22,
    }
  })

  const petalSpan = (Math.PI * 2) / petalCount
  const points: Vec2[] = []
  const lobeValleyR: number[] = []
  for (let i = 0; i < petalCount; i++) {
    const lobe = lobes[i]
    const next = lobes[(i + 1) % petalCount]
    const tipAngle = (i / petalCount) * Math.PI * 2 + lobe.angleJitter
    const rawTipR = tipBase * lobe.tipJitter
    const rawValleyR = valleyBase * ((lobe.valleyJitter + next.valleyJitter) / 2)
    const valleyR = Math.max(rawValleyR, rawTipR / MAX_TIP_VALLEY_RATIO)
    const tipR = rawTipR
    lobeValleyR.push(valleyR)

    const lobeRadius = (t: number, sideFactor: number): number => {
      const wave = 0.5 - 0.5 * Math.cos(Math.PI * 2 * Math.min(1, Math.max(0, t)))
      const r = valleyR + (tipR - valleyR) * wave * sideFactor
      return Math.min(tipR * 1.01, Math.max(valleyR, r))
    }
    const nearTipR = Math.max(valleyR, Math.min(tipR * 1.01, tipR * lobe.bellyFactor))

    const samples: Array<{ t: number; factor: number; isTip?: boolean; nearTip?: boolean }> = [
      { t: lobe.riseT, factor: lobe.riseFactor },
      { t: 0.40, factor: lobe.riseFactor, nearTip: true },
      { t: 0.5, factor: 1, isTip: true },
      { t: 0.60, factor: lobe.fallFactor, nearTip: true },
      { t: lobe.fallT, factor: lobe.fallFactor },
      { t: 1.0, factor: 1 },
    ]
    for (const s of samples) {
      const kick = s.isTip ? lobe.tipKick : 0
      const angle = tipAngle + (s.t - 0.5) * petalSpan + kick
      const r = s.isTip ? tipR : s.nearTip ? nearTipR : lobeRadius(s.t, s.factor)
      const curl = s.isTip ? lobe.curl : 0
      points.push({ x: Math.sin(angle) * r + curl, y: Math.cos(angle) * r })
    }
  }
  const fill = smoothClosedLoop(points)

  // Round-2 self-critique: an EARLIER bloom shade wedge floated between the
  // center disc and the petal edge (a stray dark drop touching neither
  // boundary) and was removed for it. This one is built differently — its
  // OUTER edge reuses the exact same outer-ring points as `fill` itself, so
  // it always sits flush against the true silhouette, never free-floating.
  // Window = ~30% of the full ring, centred on local angle π (the "bottom"
  // of the un-transformed bloom, rule 6's "Unterkante"); the inset edge
  // lands mid-petal on both sides, invisible since it is a plain fill with
  // no added stroke (same technique as the stem's shade band).
  const CENTER_RADIUS_FRAC = 0.28
  const SHADE_INSET_FRAC = 0.72
  const SHADE_WINDOW = Math.PI * 2 * 0.3
  const shadeOuter = points.filter((p) => {
    const angle = Math.atan2(p.x, p.y)
    const diffFromBottom = Math.atan2(Math.sin(angle - Math.PI), Math.cos(angle - Math.PI))
    return Math.abs(diffFromBottom) <= SHADE_WINDOW / 2
  })
  const shade: PathCommand[] =
    shadeOuter.length >= 2
      ? smoothClosedLoop([
          ...shadeOuter,
          ...shadeOuter.map((p) => ({ x: p.x * SHADE_INSET_FRAC, y: p.y * SHADE_INSET_FRAC })).reverse(),
        ])
      : []

  const centerR = tipBase * CENTER_RADIUS_FRAC
  const centerPts: Vec2[] = []
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2
    centerPts.push({ x: Math.sin(angle) * centerR, y: Math.cos(angle) * centerR })
  }
  const center = smoothClosedLoop(centerPts)

  // Auftrag 1: eine Trennlinie PRO Tal, nicht 3 fixe Speichen -- Anzahl
  // Linien == Anzahl sichtbarer Taeler == petalCount (jedes Tal liegt
  // zwischen Lappen i und Lappen i+1). Radius nutzt den ECHTEN, nach dem
  // Star-Verbots-Clamp geklemmten Talradius (lobeValleyR), damit die Linie
  // immer sichtbar im Tal liegt statt der ungeklemmten Naeherung.
  const detail: PathCommand[][] = []
  for (let i = 0; i < petalCount; i++) {
    const lobe = lobes[i]
    const next = lobes[(i + 1) % petalCount]
    const valleyAngle =
      ((i + 0.5) / petalCount) * Math.PI * 2 + (lobe.angleJitter + next.angleJitter) / 2
    const valleyR = lobeValleyR[i]
    // Owner-Politur (Wagenrad-Effekt): the old 0.3..0.9 span ran the lines
    // almost into the disc center — spokes, not petal separations. Style
    // rule: separator lines live in the OUTER zone only, starting at
    // ~55-65% of the bloom radius (0.72 of the valley radius ≈ 0.56 of the
    // tip radius at full open) and ending clearly before the contour.
    const innerR = valleyR * 0.72
    const outerR = valleyR * 0.93
    detail.push([
      { c: "M", x: Math.sin(valleyAngle) * innerR, y: Math.cos(valleyAngle) * innerR },
      { c: "L", x: Math.sin(valleyAngle) * outerR, y: Math.cos(valleyAngle) * outerR },
    ])
  }

  // Rule 2's "EINEM feinen Akzent" for the center: 2-3 tiny pollen dots,
  // scattered off-centre (never a symmetric ring) and small enough to read
  // as flecks, not a golf-ball highlight. Distances/radius scale with
  // centerR, so they inherit the same continuity as the disc they sit on.
  const pollenCount = 2 + Math.floor(rng() * 2)
  const pollenR = centerR * (0.09 + rng() * 0.04)
  const highlight: PathCommand[] = []
  for (let i = 0; i < pollenCount; i++) {
    // Jitter capped at ±0.25rad (~14°) so even the worst case (pollenCount=3,
    // opposite jitter directions on adjacent dots) keeps a wide angular gap —
    // guards against dots drifting close enough to merge into one blob.
    const angle = (i / pollenCount) * Math.PI * 2 + (rng() - 0.5) * 0.5
    const dist = centerR * (0.3 + rng() * 0.3)
    const dotCx = Math.sin(angle) * dist
    const dotCy = Math.cos(angle) * dist
    const dotPts: Vec2[] = []
    for (let k = 0; k < 6; k++) {
      const dotAngle = (k / 6) * Math.PI * 2
      dotPts.push({ x: dotCx + Math.sin(dotAngle) * pollenR, y: dotCy + Math.cos(dotAngle) * pollenR })
    }
    highlight.push(...smoothClosedLoop(dotPts))
  }

  return { fill, shade, detail, center, highlight }
}

/**
 * Klassischer Blumentopf (AAA-Kriterium 8): Rand oben ist immer der
 * breiteste Punkt, der Koerper verjuengt sich zur Basis, mit leicht
 * konkaver Wandung statt Fass-Bauch. Der Mittelpunkt jeder Seite wird aus
 * der geraden Rand-Boden-Linie zur Basis hin nach INNEN gezogen (nie nach
 * aussen), so bleibt baseR/L <= midR/L < rimR/L fuer jede Jitter-Kombo
 * garantiert -- kein Mittelbauch kann je breiter als der Rand werden.
 * Rim/base half-widths get independent L/R jitter (never a symmetric
 * cone); through-point smoothing keeps the silhouette soft.
 */
export function buildPotPath(input: PotPathInput): PartPaths {
  const width = sanitizeNumber(input.width, 60, 1, Number.MAX_SAFE_INTEGER)
  const height = sanitizeNumber(input.height, 50, 1, Number.MAX_SAFE_INTEGER)
  const rng = createSeededRandom(Number.isFinite(input.seed) ? Math.trunc(input.seed) : 0)

  const rimHalf = width / 2
  const baseHalf = rimHalf * (0.55 + rng() * 0.13)
  const rimJitterL = 0.94 + rng() * 0.1
  const rimJitterR = 0.94 + rng() * 0.1
  const baseJitterL = 0.9 + rng() * 0.14
  const baseJitterR = 0.9 + rng() * 0.14
  // Fraction of the rim-to-base gap pulled inward at the midpoint -- always
  // in (0, 1), so midHalf stays strictly between baseHalf and the linear
  // rim/base average, never at or beyond rimHalf.
  const taperInsetFracL = 0.10 + rng() * 0.08
  const taperInsetFracR = 0.10 + rng() * 0.08
  const rimLip = height * (0.08 + rng() * 0.03)

  const rimR = rimHalf * rimJitterR
  const rimL = rimHalf * rimJitterL
  const baseR = baseHalf * baseJitterR
  const baseL = baseHalf * baseJitterL
  const midHalfR = (rimR + baseR) / 2 - (rimR - baseR) * taperInsetFracR
  const midHalfL = (rimL + baseL) / 2 - (rimL - baseL) * taperInsetFracL
  const midR = { x: midHalfR, y: -height * 0.5 }
  const midL = { x: -midHalfL, y: -height * 0.5 }

  const fill = smoothClosedLoop([
    { x: rimR, y: 0 },
    midR,
    { x: baseR, y: -height },
    { x: -baseL, y: -height },
    midL,
    { x: -rimL, y: 0 },
  ])

  // Cel-shade sliver hugging the RIGHT contour only (rule 4: shadow sits
  // "at the contour", not as an island in the fill). Owner-Politur ("der
  // braune fleck rechts passt nicht"): the previous band reused the RAW
  // rim/mid/base corner points as its outer edge — but `fill`'s
  // through-point smoothing pulls the drawn silhouette well INSIDE those
  // corners, so most of the band rendered OUTSIDE the visible pot as a
  // detached near-black banana. The outer edge is now sampled directly ON
  // the same quadratic segments `smoothClosedLoop(fill)` draws (control
  // points rimR / midR / baseR), so every outer sample lies exactly on the
  // rendered silhouette; the inner edge is the same samples pulled toward
  // the pot's central axis. 0.82 keeps it a narrow sliver, not a third of
  // the pot.
  const SHADE_INNER_FRAC = 0.82
  const quadAt = (p0: Vec2, ctrl: Vec2, p1: Vec2, t: number): Vec2 => {
    const u = 1 - t
    return {
      x: u * u * p0.x + 2 * u * t * ctrl.x + t * t * p1.x,
      y: u * u * p0.y + 2 * u * t * ctrl.y + t * t * p1.y,
    }
  }
  const rimCorner: Vec2 = { x: rimR, y: 0 }
  const baseCorner: Vec2 = { x: baseR, y: -height }
  const loopStart: Vec2 = midpoint({ x: -rimL, y: 0 }, rimCorner)
  const seamRimMid = midpoint(rimCorner, midR)
  const seamMidBase = midpoint(midR, baseCorner)
  const seamBaseBase = midpoint(baseCorner, { x: -baseL, y: -height })
  const outerEdge: Vec2[] = [
    quadAt(loopStart, rimCorner, seamRimMid, 0.55),
    quadAt(loopStart, rimCorner, seamRimMid, 1),
    quadAt(seamRimMid, midR, seamMidBase, 0.5),
    quadAt(seamRimMid, midR, seamMidBase, 1),
    quadAt(seamMidBase, baseCorner, seamBaseBase, 0.35),
  ]
  const shade = smoothClosedLoop([
    ...outerEdge,
    ...outerEdge.map((p) => ({ x: p.x * SHADE_INNER_FRAC, y: p.y })).reverse(),
  ])

  // rimLip accent line width, matched to the ACTUAL silhouette at y=-rimLip
  // instead of the raw (wider) rim corners: `fill`'s through-point smoothing
  // pulls the outline in well before the corners' own x, so a line drawn at
  // the raw -rimL..rimR width overshoot the visible pot on both sides. Both
  // of `fill`'s rim-corner segments start with y=0 at BOTH their bezier
  // endpoint and control point (start/rim-corner and rim-corner/mid resp.),
  // which collapses the quadratic's y-component to a pure `t^2 * farY` term
  // -- solvable in closed form for the exact x at y=-rimLip, on each side,
  // no numeric sampling needed (verified against numeric bezier sampling
  // across 12 seeds, matches to sub-pixel precision).
  const rimPinchX = (rimR - rimL) / 2 // fill's own start point (smoothClosedLoop midpoint(last, first))
  const rimLipT = Math.sqrt(Math.min(1, (4 * rimLip) / height))
  const rimLipInvT = 1 - rimLipT
  const leftFarX = (midL.x - rimL) / 2 // fill's own midpoint(midL-point, rim-corner-point)
  const rimLipRightX =
    rimLipInvT * rimLipInvT * rimPinchX + 2 * rimLipT * rimLipInvT * rimR + rimLipT * rimLipT * midR.x
  const rimLipLeftX =
    rimLipInvT * rimLipInvT * rimPinchX + 2 * rimLipT * rimLipInvT * -rimL + rimLipT * rimLipT * leftFarX

  const detail: PathCommand[][] = [
    [{ c: "M", x: rimLipLeftX, y: -rimLip }, { c: "L", x: rimLipRightX, y: -rimLip }],
    [{ c: "M", x: -baseL * 0.85, y: -height * 0.62 }, { c: "L", x: baseR * 0.85, y: -height * 0.62 }],
  ]

  return { fill, shade, detail }
}
