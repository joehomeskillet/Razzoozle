/**
 * PyramidAtmosphereController — Maya-pyramid atmosphere aggregator (pyr-p4-d).
 * Six sub-controllers share a seeded RNG + wind sampler, mount into Pixi
 * layers passed by the scene, and are driven by the SCENE's ticker via
 * `atmosphere.update(deltaMs)`. The controller never owns a ticker.
 *
 * Static quality ⇒ strict no-op facade. reducedMotion ⇒ pools mount + render
 * but `update()` is a no-op (nothing hidden — contract §4 Schlusszeile).
 * Colors come exclusively from `PyramidPalette`; contour work always routes
 * through `palette.ink` (Grün-Token-Falle, gardenPalette.ts:77-87).
 * Contract: docs/design/pyramid-wps/contracts/core7-atmosphere-contract.md §4.
 *
 * WP-5 fixes (Gitea #1385):
 * - Removed pyr-fg-v2 foreground controller (experimental, never merge-ready)
 * - Disabled ground grass tufts (green decorative elements causing visual noise)
 * - Removed insects swarm and ground dust (jumping/colored dots in preview)
 * - Kept remaining layers: leaves, torch, clouds, glyphs, birds, shadows
 *
 * WP-11 fixes (Razzoozle W11):
 * - Restricted falling leaf spawn from entire stage to jungle edge zones only
 *   (left: [0, 250], right: [1670, 1920]) so leaves appear to fall from margins
 */

import { Container, Graphics } from "pixi.js"

import {
  createNoopAtmosphere,
  createParticlePool,
  createWindSampler,
  type AtmosphereController,
  type AtmosphereQuality,
  type ExperienceAtmosphere,
} from "../../../_core/atmosphere"
import { type SeededRandom, createSeededRandom } from "../../../_core/random"
import { backdropLaneXForStep, backdropTerraceYForStep } from "../stepMath"
import type { PyramidPalette } from "../pyramidPalette"
import {
  CLOUD_COUNTS,
  FALLING_LEAF_COUNTS,
  GLYPH_PULSE_COUNTS,
  TORCH_GLOW_COUNTS,
  GROUND_DUST_COUNTS,
  GROUND_SHADOW_COUNTS,
} from "./pyramid-atmosphere.constants"
import { createBirdsController } from "./pyramid-birds.controller"
import { createGroundController } from "./pyramid-ground.controller"

const DELTA_CLAMP = 50
const STAGE = { width: 1920, height: 1080 } as const
// Jungle edge zones: leaves spawn near left and right margins only
const LEAF_EDGE_LEFT_MIN = 0
const LEAF_EDGE_LEFT_MAX = 250
const LEAF_EDGE_RIGHT_MIN = 1670
const LEAF_EDGE_RIGHT_MAX = 1920
const LEAF_SPEED = 55
const LEAF_VBOB_AMP = 35
const LEAF_VBOB_HZ = 0.7
const TORCH_PULSE_HZ = 0.5
const TORCH_PULSE_MIN = 0.55
const TORCH_PULSE_MAX = 1.0
const TORCH_SPARK_RISE = 45
const TORCH_SPARK_LIFE = 1.6
const TORCH_SPARK_PEAK = 0.85
// Torch glow falloff (R9: one constant-alpha disc with a contour ring is a
// sticker, not a glow). Three stages run wide-and-cool to small-and-hot so the
// edge dissolves; the centre lands on the summed intensity, not on 1.0.
const TORCH_GLOW_HALO_R = 9.5
const TORCH_GLOW_HALO_ALPHA = 0.16
const TORCH_GLOW_MID_R = 5.5
const TORCH_GLOW_MID_ALPHA = 0.3
const TORCH_GLOW_CORE_R = 2.6
const TORCH_GLOW_CORE_ALPHA = 0.85
// pyr-3 — embers read as short rising sparks, not flat dots. The streak is
// drawn once at 1:1 (tall ellipse: soft tail, warm body, hot core) and shaped
// per-frame by `scale`: stretched while young and fast, shrunk while cooling.
const TORCH_SPARK_RX = 1.2 // half-width of the ember body
const TORCH_SPARK_RY = 3 // half-height — a 2.5:1 body is a streak, not a dot
const TORCH_SPARK_TAIL_SCALE = 1.5 // soft outer tail drawn around the body
const TORCH_SPARK_TAIL_ALPHA = 0.3
const TORCH_SPARK_BODY_ALPHA = 0.65
const TORCH_SPARK_CORE_SCALE = 0.5 // hot core inside the body
const TORCH_SPARK_CORE_ALPHA = 0.95
const TORCH_SPARK_STRETCH = 1.7 // extra vertical stretch at birth
const TORCH_SPARK_SHRINK = 0.4 // scale at burnout — embers cool and shrink
const TORCH_SPARK_FLARE_T = 0.18 // fraction of life spent flaring in
const TORCH_SPARK_FADE_POW = 1.6 // >1 = ease-out cooling, not a linear cut
const TORCH_SPARK_SWAY = 5 // px of lateral drift, so the rise is not a rail
// p1-fix-ember — per-slot variation. Eight embers drawn with identical geometry
// and speed read as eight mechanical copies, not as fire. Real sparks have
// spread: bigger/longer-lived ones carry more heat, smaller ones whip up and
// burn out faster. The spread is narrow (still a single torch, not a fountain)
// so the silhouettes stay coherent at the small render scale.
const TORCH_SPARK_SIZE_MIN = 0.75
const TORCH_SPARK_SIZE_MAX = 1.25
const TORCH_SPARK_SPEED_MIN = 0.85
const TORCH_SPARK_SPEED_MAX = 1.15
const CLOUD_DRIFT = 14
const CLOUD_ALPHA = 0.6
const CLOUD_BOB_HZ = 0.08
const GLYPH_PULSE_HZ = 0.4
const GLYPH_PULSE_MIN = 0.55
const GLYPH_PULSE_MAX = 1.0
const DEFAULT_SEED = 0x7a5d3c

const clampDelta = (ms: number): number =>
  Math.min(DELTA_CLAMP, Math.max(0, ms))
const destroyGraphics = (nodes: ReadonlyArray<Graphics>): void => {
  for (const n of nodes) {
    if (n.parent) n.parent.removeChild(n)
    n.destroy()
  }
}

/**
 * Spawn X position in jungle edge zones (left or right margin).
 * Randomly selects either left edge [0, 250] or right edge [1670, 1920].
 */
function spawnLeafEdgeX(random: SeededRandom): number {
  const isLeft = random.next() < 0.5
  return isLeft
    ? random.range(LEAF_EDGE_LEFT_MIN, LEAF_EDGE_LEFT_MAX)
    : random.range(LEAF_EDGE_RIGHT_MIN, LEAF_EDGE_RIGHT_MAX)
}

export interface PyramidAtmosphereOptions {
  sky: Container
  pyramid: Container
  glyphDecor: Container
  jungleForeground: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  seed?: number
  stepCount?: number // pyramid step count — anchors torches to terrace levels
  // pyrpol-3 — baked scene backdrop active: suppress procedural leaves/clouds
  // (they would double the baked art) and anchor torches on the backdrop's
  // painted stair treads instead of the procedural terrace anchors.
  useBackdropStepMath?: boolean
}

/* ---------- Leaves ---------- */
function createLeavesController(opts: {
  container: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
  useBackdropStepMath?: boolean
}): AtmosphereController {
  if (opts.useBackdropStepMath) return createNoopAtmosphere()
  const wind = createWindSampler({ random: opts.random })
  const pool = createParticlePool({
    counts: FALLING_LEAF_COUNTS,
    quality: opts.quality,
    random: opts.random,
    init: (slot) => {
      slot.active = true
      slot.x = spawnLeafEdgeX(opts.random)
      slot.y = opts.random.range(0, STAGE.height)
      slot.data.speedX = opts.random.next() < 0.5 ? -LEAF_SPEED : LEAF_SPEED
      slot.data.vBobAmp = LEAF_VBOB_AMP * opts.random.range(0.6, 1.2)
      slot.data.vBobPhase = opts.random.range(0, Math.PI * 2)
    },
  })
  const sprites: Graphics[] = []
  const baseYs: number[] = []
  for (let i = 0; i < pool.slots.length; i += 1) {
    const slot = pool.slots[i]!
    const sprite = new Graphics()
    sprite.label = `pyramid-leaf-${i}`
    sprite.ellipse(0, 0, 10, 4).fill({ color: opts.palette.jungleMid })
    sprite.stroke({ color: opts.palette.ink, width: 1 })
    sprite.position.set(slot.x, slot.y)
    opts.container.addChild(sprite)
    sprites.push(sprite)
    baseYs.push(slot.y)
  }
  let elapsedMs = 0
  let destroyed = false
  return {
    update(deltaMs) {
      if (destroyed || opts.reducedMotion) return
      const dt = clampDelta(deltaMs) / 1000
      elapsedMs += dt * 1000
      const sample = wind.sample(elapsedMs)
      for (let i = 0; i < pool.slots.length; i += 1) {
        const slot = pool.slots[i]!
        const sprite = sprites[i]!
        const newX =
          sprite.x + ((slot.data.speedX ?? 0) + sample.dirX * 18) * dt
        sprite.x =
          newX > STAGE.width + 20 ? -20 : newX < -20 ? STAGE.width + 20 : newX
        sprite.y =
          baseYs[i]! +
          Math.sin(
            elapsedMs * 0.001 * LEAF_VBOB_HZ * Math.PI * 2 +
              (slot.data.vBobPhase ?? 0),
          ) *
            (slot.data.vBobAmp ?? LEAF_VBOB_AMP)
      }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      destroyGraphics(sprites)
      sprites.length = 0
      baseYs.length = 0
      pool.destroy()
    },
  }
}

/* ---------- Torch (terrace pulse + sparks, WCAG 2.3.1) ---------- */

function terraceAnchors(
  stepCount: number,
  rng: SeededRandom,
): ReadonlyArray<{ x: number; y: number }> {
  const count = Math.max(1, stepCount - 1)
  const out: Array<{ x: number; y: number }> = []
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0.5 : i / (count - 1)
    out.push({
      x: 960 + (rng.next() < 0.5 ? -1 : 1) * rng.range(180, 360),
      y: 950 + (190 - 950) * (t * 0.85 + 0.05),
    })
  }
  return out
}

/**
 * pyrpol-3 — torch anchors on the PAINTED stair treads of the baked scene
 * backdrop (`backdropTerraceYForStep`/`backdropLaneXForStep`) instead of the
 * procedural terrace anchors. `count` torches are fanned across steps
 * 0..stepCount and split over 2 lanes (slot = i % 2, teamCount = 2) since no
 * real team roster is known here.
 */
function backdropTorchAnchors(
  stepCount: number,
  count: number,
): ReadonlyArray<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = []
  for (let i = 0; i < count; i += 1) {
    const step =
      count === 1
        ? Math.round(stepCount / 2)
        : Math.round((i / (count - 1)) * stepCount)
    out.push({
      x: backdropLaneXForStep(step, stepCount, i % 2, 2),
      y: backdropTerraceYForStep(step, stepCount),
    })
  }
  return out
}

function createTorchController(opts: {
  container: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
  stepCount: number
  useBackdropStepMath?: boolean
}): AtmosphereController {
  const anchors = opts.useBackdropStepMath
    ? backdropTorchAnchors(opts.stepCount, TORCH_GLOW_COUNTS[opts.quality])
    : terraceAnchors(opts.stepCount, opts.random)
  const pool = createParticlePool({
    counts: TORCH_GLOW_COUNTS,
    quality: opts.quality,
    random: opts.random,
    init: (slot) => {
      slot.active = true
      slot.data.lifeT = opts.random.range(0, TORCH_SPARK_LIFE)
      slot.data.phase = opts.random.range(0, Math.PI * 2)
      slot.data.sizeMul = opts.random.range(
        TORCH_SPARK_SIZE_MIN,
        TORCH_SPARK_SIZE_MAX,
      )
      slot.data.speedMul = opts.random.range(
        TORCH_SPARK_SPEED_MIN,
        TORCH_SPARK_SPEED_MAX,
      )
    },
  })
  const glows: Graphics[] = []
  const sparks: Graphics[] = []
  for (let i = 0; i < pool.slots.length; i += 1) {
    const anchor = anchors[i % anchors.length]!
    const glow = new Graphics()
    glow.label = `pyramid-torch-glow-${i}`
    // Soft falloff, no contour ring: the hard 1.5px outline was what made the
    // torch read as a flat orange sticker (and it spent a fill token on a
    // contour, which pyramidPalette.ts:5-11 explicitly forbids).
    glow.circle(0, 0, TORCH_GLOW_HALO_R).fill({
      color: opts.palette.torch,
      alpha: TORCH_GLOW_HALO_ALPHA,
    })
    glow.circle(0, 0, TORCH_GLOW_MID_R).fill({
      color: opts.palette.gold,
      alpha: TORCH_GLOW_MID_ALPHA,
    })
    glow.circle(0, 0, TORCH_GLOW_CORE_R).fill({
      color: opts.palette.sun,
      alpha: TORCH_GLOW_CORE_ALPHA,
    })
    glow.position.set(anchor.x, anchor.y)
    opts.container.addChild(glow)
    glows.push(glow)
    const spark = new Graphics()
    spark.label = `pyramid-torch-spark-${i}`
    // A vertical streak, hottest at the centre: cooling `torch` tail, `gold`
    // body, `sun` core. `update` stretches and shrinks it over its life.
    spark
      .ellipse(
        0,
        0,
        TORCH_SPARK_RX * TORCH_SPARK_TAIL_SCALE,
        TORCH_SPARK_RY * TORCH_SPARK_TAIL_SCALE,
      )
      .fill({ color: opts.palette.torch, alpha: TORCH_SPARK_TAIL_ALPHA })
    spark
      .ellipse(0, 0, TORCH_SPARK_RX, TORCH_SPARK_RY)
      .fill({ color: opts.palette.gold, alpha: TORCH_SPARK_BODY_ALPHA })
    spark
      .ellipse(
        0,
        0,
        TORCH_SPARK_RX * TORCH_SPARK_CORE_SCALE,
        TORCH_SPARK_RY * TORCH_SPARK_CORE_SCALE,
      )
      .fill({ color: opts.palette.sun, alpha: TORCH_SPARK_CORE_ALPHA })
    spark.position.set(anchor.x, anchor.y - 8)
    spark.visible = false
    opts.container.addChild(spark)
    sparks.push(spark)
  }
  let elapsedMs = 0
  let destroyed = false
  return {
    update(deltaMs) {
      if (destroyed || opts.reducedMotion) return
      const dt = clampDelta(deltaMs) / 1000
      elapsedMs += dt * 1000
      for (let i = 0; i < pool.slots.length; i += 1) {
        const slot = pool.slots[i]!
        const glow = glows[i]!
        const spark = sparks[i]!
        const pulse =
          0.5 +
          0.5 *
            Math.sin(
              elapsedMs * 0.001 * TORCH_PULSE_HZ * Math.PI * 2 +
                (slot.data.phase ?? 0),
            )
        glow.alpha = TORCH_PULSE_MIN + (1 - TORCH_PULSE_MIN) * pulse
        const lifeT = (slot.data.lifeT ?? 0) + dt
        const reset = lifeT >= TORCH_SPARK_LIFE
        slot.data.lifeT = reset ? 0 : lifeT
        const tNorm = reset ? 0 : lifeT / TORCH_SPARK_LIFE
        const sway =
          Math.sin((slot.data.phase ?? 0) + tNorm * Math.PI * 2) *
          TORCH_SPARK_SWAY *
          tNorm
        const speedMul = slot.data.speedMul ?? 1
        spark.position.set(
          glow.position.x + sway,
          glow.position.y -
            8 -
            TORCH_SPARK_RISE * tNorm * TORCH_SPARK_LIFE * speedMul,
        )
        // Cooling: the ember shrinks, and its vertical stretch relaxes as the
        // climb slows — a young spark is a streak, a spent one is a speck.
        // `sizeMul` is the per-slot scale spread — keeps the eight embers from
        // marching in lockstep (R4: render change must be visible).
        const sizeMul = slot.data.sizeMul ?? 1
        const size = (1 - (1 - TORCH_SPARK_SHRINK) * tNorm) * sizeMul
        spark.scale.set(
          size,
          size * (1 + (TORCH_SPARK_STRETCH - 1) * (1 - tNorm)),
        )
        const envelope =
          tNorm < TORCH_SPARK_FLARE_T
            ? tNorm / TORCH_SPARK_FLARE_T
            : (1 - (tNorm - TORCH_SPARK_FLARE_T) / (1 - TORCH_SPARK_FLARE_T)) **
              TORCH_SPARK_FADE_POW
        spark.alpha = TORCH_SPARK_PEAK * envelope
        spark.visible = !reset && lifeT > 0
      }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      destroyGraphics(glows)
      destroyGraphics(sparks)
      glows.length = 0
      sparks.length = 0
      pool.destroy()
    },
  }
}

/* ---------- Cloud (slow parallax) ---------- */

function createCloudController(opts: {
  container: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
  useBackdropStepMath?: boolean
}): AtmosphereController {
  if (opts.useBackdropStepMath) return createNoopAtmosphere()
  const pool = createParticlePool({
    counts: CLOUD_COUNTS,
    quality: opts.quality,
    random: opts.random,
    init: (slot) => {
      slot.active = true
      slot.x = opts.random.range(0, STAGE.width)
      slot.y = opts.random.range(STAGE.height * 0.05, STAGE.height * 0.45)
      slot.data.width = opts.random.range(180, 320)
      slot.data.height = opts.random.range(40, 70)
      slot.data.phase = opts.random.range(0, Math.PI * 2)
    },
  })
  const clouds: Graphics[] = []
  for (let i = 0; i < pool.slots.length; i += 1) {
    const slot = pool.slots[i]!
    const w = slot.data.width ?? 240
    const h = slot.data.height ?? 50
    const cloud = new Graphics()
    cloud.label = `pyramid-cloud-${i}`
    cloud
      .ellipse(0, 0, w / 2, h / 2)
      .fill({ color: opts.palette.skyHorizon, alpha: CLOUD_ALPHA })
    cloud.stroke({ color: opts.palette.ink, width: 1, alpha: 0.3 })
    cloud.position.set(slot.x, slot.y)
    opts.container.addChild(cloud)
    clouds.push(cloud)
  }
  let elapsedMs = 0
  let destroyed = false
  return {
    update(deltaMs) {
      if (destroyed || opts.reducedMotion) return
      const dt = clampDelta(deltaMs) / 1000
      elapsedMs += dt * 1000
      for (let i = 0; i < clouds.length; i += 1) {
        const slot = pool.slots[i]!
        const cloud = clouds[i]!
        const newX = cloud.x + CLOUD_DRIFT * dt
        cloud.x = newX > STAGE.width + 200 ? -200 : newX
        cloud.y =
          (slot.y ?? 0) +
          Math.sin(
            elapsedMs * 0.001 * CLOUD_BOB_HZ * Math.PI * 2 +
              (slot.data.phase ?? 0),
          ) *
            6
      }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      destroyGraphics(clouds)
      clouds.length = 0
      pool.destroy()
    },
  }
}

/* ---------- GlyphPulse (alpha on existing glyph-decor children) ---------- */

function createGlyphPulseController(opts: {
  container: Container
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
}): AtmosphereController {
  const baseAlphas: number[] = []
  const phases: number[] = []
  const targets = Math.min(
    opts.container.children.length,
    GLYPH_PULSE_COUNTS[opts.quality],
  )
  for (let i = 0; i < targets; i += 1) {
    baseAlphas.push(opts.container.children[i]!.alpha)
    phases.push(opts.random.range(0, Math.PI * 2))
  }
  let elapsedMs = 0
  let destroyed = false
  return {
    update(deltaMs) {
      if (destroyed || opts.reducedMotion) return
      const dt = clampDelta(deltaMs) / 1000
      elapsedMs += dt * 1000
      const children = opts.container.children
      const n = Math.min(baseAlphas.length, children.length)
      for (let i = 0; i < n; i += 1) {
        const mod =
          0.5 +
          0.5 *
            Math.sin(
              elapsedMs * 0.001 * GLYPH_PULSE_HZ * Math.PI * 2 + phases[i]!,
            )
        children[i]!.alpha =
          baseAlphas[i]! *
          (GLYPH_PULSE_MIN + (GLYPH_PULSE_MAX - GLYPH_PULSE_MIN) * mod)
      }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      const children = opts.container.children
      for (let i = 0; i < baseAlphas.length && i < children.length; i += 1) {
        children[i]!.alpha = baseAlphas[i]!
      }
      baseAlphas.length = 0
      phases.length = 0
    },
  }
}

/* ---------- Aggregator ---------- */

export interface BoundPyramidAtmosphere extends ExperienceAtmosphere {
  getLeafCount(): number
  getTorchCount(): number
  getCloudCount(): number
  getGlyphPulseCount(): number
  getGroundDustShadowCount(): number
}

function noopFacade(): BoundPyramidAtmosphere {
  const noop = createNoopAtmosphere()
  return {
    update: (deltaMs) => noop.update(deltaMs),
    destroy: () => noop.destroy(),
    getLeafCount: () => 0,
    getTorchCount: () => 0,
    getCloudCount: () => 0,
    getGlyphPulseCount: () => 0,
    getGroundDustShadowCount: () => 0,
  }
}

export function createPyramidAtmosphere(
  options: PyramidAtmosphereOptions,
): BoundPyramidAtmosphere {
  if (options.quality === "static") return noopFacade()

  const random = createSeededRandom(options.seed ?? DEFAULT_SEED)
  const shared = {
    palette: options.palette,
    quality: options.quality,
    reducedMotion: options.reducedMotion,
    random,
    useBackdropStepMath: options.useBackdropStepMath,
  }
  const stepCount = options.stepCount ?? 9

  const leaves = createLeavesController({
    ...shared,
    container: options.jungleForeground,
  })
  const torch = createTorchController({
    ...shared,
    container: options.pyramid,
    stepCount,
  })
  const clouds = createCloudController({ ...shared, container: options.sky })
  const glyphs = createGlyphPulseController({
    container: options.glyphDecor,
    quality: options.quality,
    reducedMotion: options.reducedMotion,
    random,
  })
  const birds = createBirdsController({ ...shared, container: options.sky })
  // Ground controller: shadows only (grass/dust removed — they read as jumping dots)
  const ground = createGroundController({
    ...shared,
    container: options.jungleForeground,
  })

  let destroyed = false
  function update(deltaMs: number): void {
    if (destroyed) return
    const dt = clampDelta(deltaMs)
    leaves.update(dt)
    torch.update(dt)
    clouds.update(dt)
    glyphs.update(dt)
    birds.update(dt)
    ground.update(dt)
  }
  function destroy(): void {
    if (destroyed) return
    destroyed = true
    leaves.destroy()
    torch.destroy()
    clouds.destroy()
    glyphs.destroy()
    birds.destroy()
    ground.destroy()
  }

  return {
    update,
    destroy,
    getLeafCount: () => FALLING_LEAF_COUNTS[options.quality],
    getTorchCount: () => TORCH_GLOW_COUNTS[options.quality],
    getCloudCount: () => CLOUD_COUNTS[options.quality],
    getGlyphPulseCount: () => GLYPH_PULSE_COUNTS[options.quality],
    getGroundDustShadowCount: () =>
      GROUND_DUST_COUNTS[options.quality] +
      GROUND_SHADOW_COUNTS[options.quality],
  }
}
