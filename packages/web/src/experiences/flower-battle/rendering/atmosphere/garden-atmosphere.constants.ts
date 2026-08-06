/**
 * Garden atmosphere constants (Task 2 — wind, birds, motes, gust leaves).
 *
 * Exposed as named arrays so tests can introspect the contract (quality
 * tiers, spawn bands, gust envelope ranges) without scraping magic numbers
 * out of controller bodies. Every range is half-open `[min, max)`.
 */

import { GARDEN_LOGICAL_HEIGHT, GARDEN_LOGICAL_WIDTH } from "../gardenViewport"
import type { GardenRenderQuality } from "../../garden-pixi.types"
import type { GardenPalette } from "../gardenPalette"

/**
 * Quality-tier pool counts. Static is defensive — the host should
 *  never bind an atmosphere for static quality. (FU-J: high=5, medium=4,
 *  low=2 — pool must be large enough to host 2-3-bird flocks; low still
 *  gets a small flock so the garden has visible sky-life even on
 *  constrained devices.)
 */
export const BIRD_COUNTS: Record<GardenRenderQuality, number> = {
  high: 5,
  medium: 4,
  low: 2,
  static: 0,
}

export const MOTE_COUNTS: Record<GardenRenderQuality, [number, number]> = {
  high: [10, 12],
  medium: [6, 8],
  low: [3, 4],
  static: [0, 0],
}

/** Motes selected from this range per quality band; mid count is the
 *  canonical pick the controllers read at construction. */
export const GRASS_TUFT_COUNTS: Record<GardenRenderQuality, [number, number]> = {
  high: [12, 18],
  medium: [8, 10],
  low: [4, 6],
  static: [0, 0],
}

/** Gust-leaf pool size per quality. Static/low never spawn leaves. */
export const GUST_LEAF_COUNTS: Record<GardenRenderQuality, [number, number]> = {
  high: [1, 3],
  medium: [1, 2],
  low: [0, 0],
  static: [0, 0],
}

/** Mid counts derived for tests + non-randomised lookups. (FU-J.) */
export const BIRD_MID_COUNT: Record<GardenRenderQuality, number> = {
  high: 5,
  medium: 4,
  low: 2,
  static: 0,
}

export const MOTE_MID_COUNT: Record<GardenRenderQuality, number> = {
  high: 11,
  medium: 7,
  low: 4,
  static: 0,
}

/**
 * Gust-leaf pool size per quality tier (FU-P). Doubled vs. FU-J so
 * the gust reads as a multi-leaf burst rather than a single drifting
 * silhouette. `static` and `low` keep a small pool so even constrained
 * devices show *some* leaf life during a wind event.
 */
export const GUST_LEAF_MID_COUNT: Record<GardenRenderQuality, number> = {
  high: 6,
  medium: 4,
  low: 2,
  static: 0,
}

/**
 * FU-Q: butterfly pool size. Was 1 (Plan §7.2 "maximal einer"); bumped
 * to 6 so the garden shows sustained butterfly life instead of a single
 * ambient silhouette.
 */
export const BUTTERFLY_POOL_SIZE = 6

/**
 * FU-Q: number of butterfly *types* available to the pool. Each slot
 * draws its typeId from a Fisher-Yates-shuffled deck of all 8 types
 * (Tagfalter, Schwalbenschwanz, Monarchfalter, Tagpfauenauge, Bläuling,
 * Zitronenfalter, Hochzeit-Mantel, Glasflügler).
 */
export const BUTTERFLY_TYPE_POOL = 8

/**
 * FU-Q: wing-flap frequency range in Hz per type. Each type's flap
 * frequency is sampled from this band at bake time, driving the
 * texture-swap cadence on a per-slot basis.
 */
export const BUTTERFLY_FLAP_FREQ_RANGE: readonly [number, number] = [
  4.0, 11.0,
] as const

/**
 * FU-Q: shared wind field contract — single source of truth for the
 * speed-line corridor midline Y. Both `GardenWindLineController` (which
 * stacks the 6 lines around this Y) and `GardenParticleController`
 * (which spawns leaves within ±GUST_LEAF_SPAWN_CORRIDOR_MARGIN of this
 * Y) read it. The `direction` (1 = LTR, -1 = RTL) flips every 30–60 s
 * so gust leaves and speed-lines stay coherent across both controllers.
 */
export interface WindFieldState {
  readonly direction: 1 | -1
  readonly midlineY: number
}

/**
 * FU-Q: vertical corridor (logical px) in which the wind-line stack is
 * centred around `WindField.midlineY`. The 6 lines stack within
 * `±WIND_LINE_CORRIDOR_HEIGHT / 2` of the midline so they read as a
 * single visible stream rather than 4 spread-out hair-lines.
 */
export const WIND_LINE_CORRIDOR_HEIGHT = 80

/**
 * FU-Q: half-spread (logical px) for gust-leaf spawn Y. A new leaf's
 * `currentY` lands within `±GUST_LEAF_SPAWN_CORRIDOR_MARGIN` of
 * `WindField.midlineY` so it visibly rides the same wind tube as the
 * speed-lines. The vertical drop (`LEAF_FLIGHT_BASE_VY_RANGE`) keeps the
 * leaf inside the corridor for its first few seconds of flight.
 */
export const GUST_LEAF_SPAWN_CORRIDOR_MARGIN = 30

/**
 * FU-Q: wind-direction flip interval (seconds). `GardenWindField` picks
 * a fresh value from this band every time the timer expires.
 */
export const WIND_FIELD_FLIP_INTERVAL_RANGE: readonly [number, number] = [
  30.0, 60.0,
] as const

/**
 * Adventure-Time autumn leaf palette (FU-P). The first six channels
 * are sampled from the resolved GardenPalette so the leaf set stays
 * visually tied to the active palette; the last two channels
 * (`GUST_LEAF_PEACH` and `GUST_LEAF_CORAL`) are AGY's warm autumn
 * accents that the design system does not expose as a leaf token.
 *
 * Exposed as a builder rather than a flat array: the constants module
 * stays palette-free at import time, and tests can resolve the array
 * against a stub palette for deterministic assertions.
 */
export const GUST_LEAF_PEACH = 0xf4a261
export const GUST_LEAF_CORAL = 0xe76f51

export function resolveGustLeafColors(
  palette: GardenPalette,
): readonly number[] {
  return [
    palette.foreground,
    palette.midground,
    palette.plantLeaf,
    palette.grass,
    palette.bushBack,
    palette.hillMid,
    GUST_LEAF_PEACH,
    GUST_LEAF_CORAL,
  ]
}

/** Y band for birds — fraction of GARDEN_LOGICAL_HEIGHT. */
export const BIRD_Y_BAND: readonly [number, number] = [0.14, 0.32]

/** Speed in logical px/s. */
export const BIRD_SPEED_RANGE: readonly [number, number] = [35, 65]

/**
 * First-bird delay (ms) — separate from the steady-state interval so the
 * first bird appears within 2.5–6 s of bind (previously 12–25 s, which
 * made birds invisible during normal live-test observation). (FU-H.)
 */
export const BIRD_FIRST_SPAWN_RANGE_MS: readonly [number, number] = [
  2_500, 6_000,
]

/** Spawn interval between subsequent birds (ms). (FU-H.) */
export const BIRD_SPAWN_INTERVAL_RANGE_MS: readonly [number, number] = [
  6_000, 12_000,
]

/**
 * @deprecated Kept as a backward-compat alias for the renamed
 * `BIRD_SPAWN_INTERVAL_RANGE_MS`. New callers must use the `_MS` name —
 * the explicit ms suffix documents the unit, and the new value is
 * narrower (6–12 s) so it must never be confused with the legacy band.
 */
export const BIRD_SPAWN_INTERVAL_RANGE: readonly [number, number] =
  BIRD_SPAWN_INTERVAL_RANGE_MS

/**
 * Bird source-frame width (logical px, pre-scale). Named so the egg
 * proportion math below (FU-EGGPROP) and this comment share one number
 * instead of a duplicated "259" magic literal.
 */
export const BIRD_TEXTURE_SOURCE_WIDTH = 259

/**
 * Bird visual scale. Source frame is 259×146, so 0.14 → ~36 px wide,
 * 0.21 → ~54 px wide — matches Plan §5.3's "36–54 logical px"
 * window so birds read as small and far rather than dominating the
 * sky-life layer.
 */
export const BIRD_SCALE_RANGE: readonly [number, number] = [0.14, 0.21]

/** Wing swap every 180–280 ms. */
export const BIRD_WING_SWAP_RANGE: readonly [number, number] = [180, 280]

/**
 * Number of birds in a single flock spawn wave (FU-J). The leader picks
 * a safe destination; followers share direction + baseY with a small
 * vertical offset and a wingPhase offset for visual variety. When the
 * pool doesn't have enough free slots, the controller fills what is
 * available.
 */
export const BIRD_GROUP_SIZE_RANGE: readonly [number, number] = [2, 3]

/**
 * Per-follower vertical offset range (px) — controls the vertical spread
 * of the V-formation. (FU-L: widened from the pre-FU-L ±15 px band so the
 * birds read as separate silhouettes rather than a compact flock blob.
 * Sign is chosen per-follower by `(i % 2 === 0 ? 1 : -1)` to alternate
 * above/below the leader.)
 */
export const BIRD_GROUP_VERTICAL_OFFSET_RANGE: readonly [number, number] = [
  50, 80,
]

/**
 * Per-follower horizontal stagger range (px) — multiplied by `(i + 1)`
 * so deeper followers drift further along the travel axis, breaking the
 * pure-line look. (FU-L.)
 */
export const BIRD_GROUP_HORIZONTAL_OFFSET_RANGE: readonly [number, number] = [
  25, 45,
]

/** Off-canvas margin (px) where gust leaves enter the canvas. (FU-J.) */
export const GUST_LEAF_EDGE_INSET = 40

/**
 * Gust-leaf base horizontal speed (px/s). The leaf travels the full
 * canvas width: startX at one edge, retire at the opposite edge.
 * FU-L: lowered from the pre-FU-L 70–130 px/s band to 55–100 px/s so
 * the longer lifetime (5–9 s) reads as a deliberate crossing rather
 * than a blur.
 */
export const GUST_LEAF_SPEED_RANGE: readonly [number, number] = [55, 100]

/**
 * Gust-leaf lifetime (s). FU-M: extended from the previous 5–9 s band to
 * 25–45 s so leaves can remain visible for a full wind crossing.
 */
export const GUST_LEAF_LIFETIME_RANGE: readonly [number, number] = [25.0, 45.0]

export const GUST_LEAF_VEIN_SCALE_RATIO = 0.55
export const GUST_LEAF_VEIN_TINT_FACTOR = 0.55

/** Gust-leaf vertical drop (px/s) — small but visible. (FU-J.) */
export const GUST_LEAF_VY_RANGE: readonly [number, number] = [3, 7]

/** Gust-leaf rotation drift (rad/s). (FU-J.) */
export const GUST_LEAF_ROTATION_RANGE: readonly [number, number] = [
  -0.8, 0.8,
]

/** Vertical wave amplitude (px) for in-flight drift. */
export const BIRD_VERTICAL_WAVE_RANGE: readonly [number, number] = [4, 8]

/** Safe-zone exclusions for bird spawn destinations. */
export const SUN_SAFE_RADIUS = 130
/** Top HUD safe zone — above this Y fraction is reserved for HUD. */
export const HUD_SAFE_TOP_FRACTION = 0.12
/** Number of times to retry finding a safe spawn before falling back. */
export const BIRD_SPAWN_RETRY_LIMIT = 8

/** Mote lifetime (seconds). */
export const MOTE_LIFETIME_RANGE: readonly [number, number] = [5, 10]
/** Mote drift speed (px/s baseline before wind). */
export const MOTE_BASE_SPEED_RANGE: readonly [number, number] = [8, 14]
export const MOTE_ALPHA_RANGE: readonly [number, number] = [0.15, 0.42]

/**
 * Mote scale (sprite scale). Source PNG is 512×512, so 0.003 → ~1.5 px
 * diameter, 0.007 → ~3.6 px — matches Plan §6.1's "1.5–3.5 px pollen
 * dust" target so motes read as ambient atmosphere, not foreground
 * circles. (FU-G: was [0.6, 1.1].)
 */
export const MOTE_SCALE_RANGE: readonly [number, number] = [0.003, 0.007]

/**
 * Gust-leaf scale (sprite scale). Source frames span 22.6×128 (linden)
 * to 128×137.55 (ivy), so 0.16 → ~17.6 px wide (height ~36 px) and
 * 0.28 → ~30.8 px wide (height ~38 px) — large enough for the leaf
 * shape to be legible at runtime, small enough to avoid colliding
 * with the foreground vegetation. (FU-K: was [0.06, 0.10]; bumped so
 * the new 6-variant palette is visible as actual leaves, not green
 * dots.)
 */
export const GUST_LEAF_SCALE_RANGE: readonly [number, number] = [0.16, 0.28]

/** Gust default schedule (ms). */
export const GUST_PERIOD_RANGE: readonly [number, number] = [9_000, 18_000]
/** Ramp up — first-stage climb to peak. */
export const GUST_RAMP_RANGE: readonly [number, number] = [500, 800]
/** Peak hold. */
export const GUST_PEAK_MS = 100
/** Decay back to zero. */
export const GUST_DECAY_RANGE: readonly [number, number] = [1_200, 2_000]

/** Gust leaves ride the wind envelope only above this wind sample
 *  threshold (positive-only bursts). */
export const GUST_LEAF_ACTIVATION_THRESHOLD = 0.18

/** Mote Y band (fraction of logical height). */
export const MOTE_Y_BAND: readonly [number, number] = [0.35, 0.78]

/** Grass wind rotation range (radians) for animated tufts. */
export const GRASS_WIND_SWEEP_RANGE: readonly [number, number] = [
  -0.18, 0.18,
]

/** Constants for the wind signal. */
export const WIND_FREQ_PRIMARY = 0.55
export const WIND_FREQ_SECONDARY = 0.17
export const WIND_PRIMARY_AMP = 0.55
export const WIND_SECONDARY_AMP = 0.25
export const WIND_GUST_AMP = 0.75

/** Logical-viewport helpers exposed for tests that need a frame of
 *  reference independent of the host's renderer size. */
export const ATMOSPHERE_WIDTH = GARDEN_LOGICAL_WIDTH
export const ATMOSPHERE_HEIGHT = GARDEN_LOGICAL_HEIGHT

/**
 * Butterfly base Y range as a fraction of ATMOSPHERE_HEIGHT — Plan §7.2
 * "sanft geschwungene Route im Gartenmittelgrund". (FU-L.)
 */
export const BUTTERFLY_BASE_Y_RANGE: readonly [number, number] = [0.35, 0.65]

/**
 * First butterfly spawn delay (ms) — single shot after this band elapses.
 * Picked at bind from the seeded RNG so the route is deterministic per
 * seed. (FU-L.)
 */
export const BUTTERFLY_FIRST_SPAWN_RANGE_MS: readonly [number, number] = [
  8_000, 15_000,
]

/**
 * Butterfly path speed (px/s) — slower than the bird flock so the
 * silhouette reads as ambient motion rather than a passing flock.
 * (FU-L.)
 */
export const BUTTERFLY_SPEED_RANGE: readonly [number, number] = [40, 80]

/**
 * Butterfly Bezier-segment lifetime range (seconds). Each segment is a
 * single cubic Bezier through C0..C3; on `t >= 1` the controller
 * spawns the next segment (G1 continuous). FU-O physics redesign.
 */
export const BUTTERFLY_SEGMENT_DURATION_RANGE: readonly [number, number] = [
  4, 7,
]

/**
 * Wing-flap frequency multiplier on tangent speed
 * (flapFreq = clamp(speed * BUTTERFLY_FLAP_SPEED_MULT, 1.5, 5.0)).
 * The bob sinusoid rides at `flapFreq * 2/3`. FU-O physics redesign.
 */
export const BUTTERFLY_FLAP_SPEED_MULT = 2.0

/**
 * Vertical bob amplitude (px) layered on top of the Bezier position.
 * FU-O physics redesign.
 */
export const BUTTERFLY_BOB_AMP = 12.0

/**
 * FU-Q perf: max live Bezier segments retained per butterfly slot
 * (`ButterflySlot.segments`). Only the most recent segment is ever
 * read by `updateSlot()` — the history existed purely for the C1
 * continuity test seam. Uncapped, `segments` grew by one entry every
 * `BUTTERFLY_SEGMENT_DURATION_RANGE` seconds for the life of the
 * session (~O(session length) instead of O(1)). Capping to the last 2
 * keeps the C1 continuity check (which compares the segment before
 * and after a boundary crossing) working while bounding memory.
 */
export const BUTTERFLY_SEGMENT_HISTORY_DEPTH = 2

/**
 * Gust-leaf linear drag coefficient (1/s). Applied as
 * `vy = vy * exp(-LEAF_DRAG_K * dt) + LEAF_GRAVITY * liftFactor * dt`
 * for the ballistic integration. FU-O physics redesign.
 */
export const LEAF_DRAG_K = 0.8

/**
 * Gust-leaf gravity (px/s²). FU-O physics redesign.
 */
export const LEAF_GRAVITY = 9.81

/**
 * Per-rad/s-of-spin reduction in the gravity lift factor
 * (liftFactor = clamp(1 - |angVel| * LEAF_ROTATION_LIFT, 0.05, 1)).
 * Higher angular velocity → less effective gravity → leaf falls slower.
 * FU-O physics redesign.
 */
export const LEAF_ROTATION_LIFT = 0.05

/**
 * Angular drag coefficient (1/s) — `angVel *= exp(-LEAF_ROT_DRAG_K * dt)`.
 * FU-O physics redesign.
 */
export const LEAF_ROT_DRAG_K = 0.2

/**
 * Initial horizontal speed range (px/s) for a freshly spawned gust
 * leaf. The leaf crosses the canvas in `(ATMOSPHERE_WIDTH + 2 * inset)
 * / speed` seconds. FU-O physics redesign.
 */
export const LEAF_FLIGHT_BASE_V_RANGE: readonly [number, number] = [55, 100]

/**
 * Initial vertical speed range (px/s) for a freshly spawned gust leaf.
 * Sign is +ve (downward) per FU-O. FU-O physics redesign.
 */
export const LEAF_FLIGHT_BASE_VY_RANGE: readonly [number, number] = [40, 80]

/**
 * Initial angular velocity range (rad/s). FU-O physics redesign.
 */
export const LEAF_FLIGHT_ANG_VEL_RANGE: readonly [number, number] = [
  -2.5, 2.5,
]

/**
 * Spawn Y band (fraction of `ATMOSPHERE_HEIGHT`). The leaf appears
 * somewhere inside this band and drifts down. FU-O physics redesign.
 */
export const LEAF_FLIGHT_SPAWN_BASE_Y_RANGE: readonly [number, number] = [
  0.18, 0.55,
]

/**
 * Stuck threshold (fraction of `ATMOSPHERE_HEIGHT`). Once a leaf's
 * currentY exceeds this and stays above it for the configured
 * duration, the controller retires the slot. FU-O physics redesign.
 */
export const LEAF_FLIGHT_STUCK_THRESHOLD = 0.55

/**
 * Stuck duration (seconds). A leaf whose currentY exceeds the
 * threshold for at least this long is retired. FU-O physics redesign.
 */
export const LEAF_FLIGHT_STUCK_DURATION = 2.0

/**
 * Wind-line (Adventure-Time speed-line) constants (FU-P). Four
 * horizontal Bezier curves live in the weather layer; their alpha
 * scales with `|windSample|` so a calm scene hides them and a gust
 * makes them visibly streak across the canvas.
 */

/** Number of wind-line Graphics mounted into the weather container. */
export const WIND_LINE_COUNT = 6

/**
 * Wind-line pool size per quality tier — the wind-line subsystem was
 * the only permanently-animated atmosphere layer with no quality gate
 * (birds/motes/gust-leaves all scale via `BIRD_COUNTS`-style maps).
 * `low`/`static` mirror `GUST_LEAF_COUNTS` (off) since the speed-lines
 * are a pure decorative overlay, not core garden readability.
 */
export const WIND_LINE_COUNTS: Record<GardenRenderQuality, number> = {
  high: WIND_LINE_COUNT,
  medium: 4,
  low: 0,
  static: 0,
}

/** Cream-yellow color (AGY: matches the speed-line palette). */
export const WIND_LINE_COLOR = 0xfff5d1

/** Base alpha when `windSample === 0` (lines are subtle, not invisible). */
export const WIND_LINE_BASE_ALPHA = 0.3

/** Alpha gain per `|windSample|`; total alpha clamped to 1. */
export const WIND_LINE_GUST_ALPHA_GAIN = 0.45

/** Line stroke width (logical px). */
export const WIND_LINE_HEIGHT = 36

/**
 * Sky-safe ceiling (logical px) for the wind-line corridor's lower edge.
 *
 * Owner-confirmed bug: the corridor used to be centred on the shared
 * `WindField.midlineY` (`ATMOSPHERE_HEIGHT * 0.4` ≈ 432px) with no regard
 * for the scenery below it, so lines streaked across the hills/trees in
 * the midground instead of staying in the sky.
 *
 * `ATMOSPHERE_HEIGHT` is `GARDEN_LOGICAL_HEIGHT` (defined above) — the
 * weather layer (where wind-lines mount) shares the stage's logical
 * coordinate space 1:1 with every other garden layer, no extra
 * scale/offset — so stage pixel measurements are directly comparable here.
 *
 * `gardenLayers.ts`'s `buildDistantHillsLayer` draws the (lighter, further
 * back) far ridge as two cubic-Bezier segments. Its edges start at
 * `GARDEN_LOGICAL_HEIGHT * 0.42` (≈454px), but the ridge is NOT flat: the
 * second segment's control points pull it up to a peak. Solving that
 * segment's Bezier for its Y-minimum (not just eyeballing the edges) gives
 * the ridge's true topmost pixel at ≈279px — ~175px higher up than the
 * edge value would suggest, and confirmed against the rendered capture
 * (`artifacts/flower-battle/plant-baseline/*.png`, y≈280 midframe). Any
 * wind-line at or below that Y would still visibly cross the hill
 * silhouette wherever the line's horizontal sweep passes near that peak.
 *
 * A rendered line's cubic-Bezier curve (built from `WIND_LINE_HEIGHT`
 * control points) deviates up to `6 * sqrt(3)` (~10.4px) off its anchor Y
 * — an exact property of this curve's symmetric control-point layout, not
 * an estimate — and the anchor itself gets a further ±4px per-line jitter
 * (see `buildLine`). Together with a ~34px comfort margin (so the lines
 * read as "in the sky", not hugging the hill line), the ceiling sits ~50px
 * above the ridge peak.
 */
export const WIND_LINE_SKY_MAX_Y = 230

/** Per-line horizontal speed band (px/s, leftward). */
export const WIND_LINE_SPEED_RANGE: readonly [number, number] = [80, 140]

/** FU-R: bird egg drop constants. */

/**
 * FLB-EIER: egg-spawning master switch (owner decision 2026-08).
 * Set to `true` to enable bird egg drops, or `false` to disable completely.
 * When false, birds still fly but do NOT drop eggs — the entire egg subsystem
 * remains intact and functional, just gated at spawn(). To re-enable eggs,
 * flip this back to `true` and restart the application.
 */
export const EGGS_ENABLED = false
export const EGG_GRAVITY = 0.38
export const EGG_TERMINAL_VEL = 10.0
export const PIECE_GRAVITY = 0.40
export const EGG_FALL_SPAWN_INTERVAL_RANGE_MS: readonly [number, number] = [
  3_000, 6_000,
]
export const EGG_IMPACT_Y_FRACTION = 0.78
export const EGG_SHATTER_PIECE_COUNT_RANGE: readonly [number, number] = [3, 5]
export const EGG_YOLK_FADE_DURATION_SEC = 1.5
export const EGG_YOLK_FADE_DURATION_RANGE: readonly [number, number] = [
  1.0, 2.5,
]
/**
 * FU-T: shell pieces fade ~4× longer than yolks so the broken shell is
 * visibly readable on the ground for several seconds. Old default was
 * the same `EGG_YOLK_FADE_DURATION_RANGE = [1.0, 2.5]`; the new band
 * keeps the yolk short (yolk still uses the yolk range below) and
 * gives shells their own `[4.0, 10.0]` persistence window.
 */
export const EGG_SHELL_FADE_DURATION_RANGE: readonly [number, number] = [
  4.0, 10.0,
] as const
export const EGG_POOL_SIZE = 6
export const EGG_SHATTER_POOL_SIZE = 32
export const EGG_YOLK_POOL_SIZE = 12

/**
 * FU-EGGPROP: egg size is coupled to the bird that drops it instead of a
 * fixed constant (owner report: eggs read as 50-75 % of a bird's width —
 * far too big — because they used to be a flat 27px regardless of which
 * bird spawned them, while a bird's own width already varies 36-54px via
 * `BIRD_SCALE_RANGE`). `GardenBirdController` passes the dropping bird's
 * actual rendered width to `GardenEggController.spawn`; the controller
 * multiplies it by this fraction to get the egg's logical width. Brief:
 * 30-35 % of bird width — 0.32 lands mid-band.
 */
export const EGG_TO_BIRD_WIDTH_FRACTION = 0.32

/**
 * Fallback bird width (logical px) for `spawn()` callers that don't pass
 * one (tests, defensive default) — midpoint of the 36-54px window
 * documented on `BIRD_SCALE_RANGE` above.
 */
export const EGG_FALLBACK_BIRD_WIDTH_PX =
  BIRD_TEXTURE_SOURCE_WIDTH * ((BIRD_SCALE_RANGE[0] + BIRD_SCALE_RANGE[1]) / 2)

/**
 * Legacy reference egg width (logical px) — what the shell-shard bake
 * sizes and the yolk bake dimensions/scale ranges below were originally
 * tuned against, back when every egg was a fixed 27px square regardless
 * of the dropping bird. Shards and yolk scale their final per-spawn size
 * by `eggWidth / this` so a smaller (bird-coupled) egg produces
 * proportionally smaller debris instead of oversized shards on a tiny egg.
 */
export const EGG_LEGACY_REFERENCE_WIDTH_PX = 27

/**
 * FLB-EIER: egg-spawning master switch (owner decision 2026-08).
 * Set to `true` to enable bird egg drops, or `false` to disable completely.
 * When false, birds still fly but do NOT drop eggs — the entire egg subsystem
 * remains intact and functional, just gated at spawn(). To re-enable eggs,
 * flip this back to `true` and restart the application.
 */
export const EGGS_ENABLED = false

/**
 * WP-PUFF: growth-stage "puff" — soft smoke wisps + a radial spark burst
 * fired when a team's plant jumps a growth stage. Two independent pools
 * (smoke / spark), each baked once per controller instance and reused —
 * same shape as the FU-R egg pools above. `spawn(x, y, intensity)`
 * scales count + size by `intensity` (1 = macro stage-up, smaller = an
 * intra-stage step).
 */
export const GROWTH_PUFF_SMOKE_POOL_SIZE = 8
export const GROWTH_PUFF_SPARK_POOL_SIZE = 16

/** Soft wisps per spawn — WP-PUFF: "4–6 weiche Wölkchen". */
export const GROWTH_PUFF_SMOKE_COUNT_RANGE: readonly [number, number] = [4, 6]
/** Four-ray sparks per spawn — WP-PUFF: "6–10 Vierstrahl-Funken". */
export const GROWTH_PUFF_SPARK_COUNT_RANGE: readonly [number, number] = [
  6, 10,
]

/** Baked cloud-blob sizes (px) — 2–3 size variants reused across the pool. */
export const GROWTH_PUFF_SMOKE_VARIANT_SIZES: readonly number[] = [14, 17, 20]
/** Wisps fade from GROWTH_PUFF_SMOKE_START_ALPHA to 0 over this span. */
export const GROWTH_PUFF_SMOKE_FADE_DURATION_MS = 600
/** Wisps grow by this factor (1.4 = +40 %) over their lifetime. */
export const GROWTH_PUFF_SMOKE_GROWTH_FACTOR = 1.4
export const GROWTH_PUFF_SMOKE_START_ALPHA = 0.6
/** Outward horizontal drift (px/s). */
export const GROWTH_PUFF_SMOKE_DRIFT_VX_RANGE: readonly [number, number] = [
  -14, 14,
]
/** Upward drift (px/s, negative = up in screen space). */
export const GROWTH_PUFF_SMOKE_DRIFT_VY_RANGE: readonly [number, number] = [
  -22, -10,
]

/**
 * Spark launch angle (degrees, screen space: -90° = straight up). Range
 * spans roughly the WP's "−140°…−40°" upward fan.
 */
export const GROWTH_PUFF_SPARK_ANGLE_RANGE_DEG: readonly [number, number] = [
  -140, -40,
]
export const GROWTH_PUFF_SPARK_SPEED_RANGE: readonly [number, number] = [
  60, 110,
]
/** Light downward pull (px/s²) applied to spark velocity each tick. */
export const GROWTH_PUFF_SPARK_GRAVITY = 90
export const GROWTH_PUFF_SPARK_LIFETIME_RANGE_MS: readonly [number, number] = [
  700, 900,
]
/** Twinkle oscillation frequency (Hz) layered on the fade-out alpha. */
export const GROWTH_PUFF_SPARK_TWINKLE_FREQ_RANGE: readonly [number, number] =
  [6, 10]
/** Baked four-ray spark texture size (px). */
export const GROWTH_PUFF_SPARK_TEXTURE_SIZE = 10
/** Default seed when the host doesn't pass one. */
export const GROWTH_PUFF_DEFAULT_SEED = 0x9057

/**
 * Flower-battle locust-swarm-contract Teil B. A swarm of body+wing
 * sprite pairs that flies in over a host bed, wheels uneasily around
 * an anchor, and lifts off on cue. Fixed pool, deterministic,
 * reduced-motion-aware. Constants are imported only by
 * `GardenLocustController` — they are not re-exported via
 * `index.ts` (same pattern as `GROWTH_PUFF_*`).
 */
export const LOCUST_POOL_SIZE = 14
export const LOCUST_ATTACK_COUNT_RANGE: readonly [number, number] = [8, 14]
export const LOCUST_ENTER_DURATION_RANGE: readonly [number, number] = [0.6, 1.1]
export const LOCUST_EXIT_DURATION_RANGE: readonly [number, number] = [0.5, 0.9]
export const LOCUST_SWARM_RADIUS_RANGE: readonly [number, number] = [28, 70]
export const LOCUST_SWARM_VERTICAL_SQUASH = 0.55
/** Magnitude in rad/s — direction (+/-) is sampled per slot in the controller. */
export const LOCUST_ANGULAR_SPEED_RANGE: readonly [number, number] = [1.2, 2.6]
export const LOCUST_BOB_AMP_RANGE: readonly [number, number] = [3, 8]
export const LOCUST_BOB_FREQ_RANGE: readonly [number, number] = [2, 5]
export const LOCUST_BODY_SIZE = 10
export const LOCUST_WING_SIZE = 8
export const LOCUST_SCALE_RANGE: readonly [number, number] = [0.85, 1.25]
export const LOCUST_ENTRY_EDGE_INSET = 60
export const LOCUST_WING_FLAP_FREQ_RANGE: readonly [number, number] = [10, 16]
export const LOCUST_RELEASE_ANCHOR_EPS = 1
export const LOCUST_DEFAULT_SEED = 0x10c057

/**
 * WP-SEASON-1B weather layer (rain / snow / thunderstorm).
 * Quality maps follow the BIRD_COUNTS / MOTE_MID_COUNT convention:
 * decorative particle emitters drop first on low/static; the lightning
 * bolt is O(1) and may still render on every tier (see controller).
 */
export const RAIN_DROP_COUNTS: Record<GardenRenderQuality, number> = {
  high: 14,
  medium: 8,
  low: 0,
  static: 0,
}
/** Canonical mid-pool size (tests + non-randomised lookups). */
export const RAIN_POOL_SIZE = RAIN_DROP_COUNTS.high
/** Fall speed (logical px/s) — modest atmospheric dressing, not a downpour. */
export const RAIN_DROP_SPEED_RANGE: readonly [number, number] = [220, 340]
export const RAIN_DROP_ALPHA_RANGE: readonly [number, number] = [0.12, 0.28]
export const RAIN_DROP_SCALE_RANGE: readonly [number, number] = [0.7, 1.15]
/** Baked streak texture size (px, elongated ellipse). */
export const RAIN_DROP_TEXTURE_W = 4
export const RAIN_DROP_TEXTURE_H = 14

export const SNOW_FLAKE_COUNTS: Record<GardenRenderQuality, number> = {
  high: 12,
  medium: 6,
  low: 0,
  static: 0,
}
export const SNOW_POOL_SIZE = SNOW_FLAKE_COUNTS.high
/** Slow fall (logical px/s). */
export const SNOW_FLAKE_SPEED_RANGE: readonly [number, number] = [28, 55]
export const SNOW_FLAKE_ALPHA_RANGE: readonly [number, number] = [0.35, 0.7]
export const SNOW_FLAKE_SCALE_RANGE: readonly [number, number] = [0.55, 1.1]
/** Horizontal sine sway amplitude (px) while falling. */
export const SNOW_SWAY_AMP_RANGE: readonly [number, number] = [8, 22]
/** Sway frequency (Hz). */
export const SNOW_SWAY_FREQ_RANGE: readonly [number, number] = [0.35, 0.85]
/** Baked soft-dot texture size (px). */
export const SNOW_FLAKE_TEXTURE_SIZE = 8

/** Hard cap per thunderstorm activation (WCAG 2.3.1 far below 3 flashes/s). */
export const THUNDERSTORM_MAX_LIGHTNING_EVENTS = 2
/** Delay to first bolt after activation (s). */
export const THUNDERSTORM_FIRST_STRIKE_RANGE: readonly [number, number] = [
  1.2, 2.5,
]
/** Gap between bolt 1 and bolt 2 (s) — several seconds, never rapid flash. */
export const THUNDERSTORM_STRIKE_GAP_RANGE: readonly [number, number] = [
  3.5, 5.5,
]
/** How long the bolt stays visible after a strike (s). */
export const THUNDERSTORM_BOLT_VISIBLE_SEC = 0.18
/** Sky-pulse peak alpha — subtle Himmel-Puls, not a full-screen flash. */
export const THUNDERSTORM_SKY_PULSE_ALPHA_MAX = 0.22
/** Pulse fade duration after strike peak (s). */
export const THUNDERSTORM_SKY_PULSE_FADE_SEC = 0.45
/** Fraction of canvas height covered by the sky pulse (upper band only). */
export const THUNDERSTORM_SKY_PULSE_HEIGHT_FRAC = 0.42
/**
 * Bolt main-path stroke width (logical px) — SDD V1.1 AT-style redesign:
 * a thick jagged ink contour, not a thin hairline (owner report: the
 * previous 3px stroke rendered as "a thin dark squiggle", not a bolt).
 */
export const THUNDERSTORM_BOLT_STROKE_WIDTH = 12
/**
 * Number of hard zigzag joints in the bolt path (SDD: "3-4 harte Zacken").
 * Segments alternate left/right by a fixed sign so the silhouette reads as
 * a deliberate jagged zigzag, not a random-walk wobble.
 */
export const THUNDERSTORM_BOLT_SEGMENTS = 4
/** Horizontal jog magnitude per zigzag joint (logical px). */
export const THUNDERSTORM_BOLT_JOG_RANGE: readonly [number, number] = [
  55, 95,
]
/**
 * Bright warm core stroke drawn over the ink path (SDD: "optional heller
 * warmer Kern") — narrower than the main ink body so the bolt reads as a
 * hot flash inside a dark contour, not a flat single-tone silhouette.
 */
export const THUNDERSTORM_BOLT_CORE_STROKE_WIDTH = 5
export const THUNDERSTORM_BOLT_CORE_ALPHA = 0.85
export const WEATHER_DEFAULT_SEED = 0x5ea50
