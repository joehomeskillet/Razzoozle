/**
 * Pyramid foreground controller (pyr-fg-v2).
 *
 * Jungle-framing clusters at scene edges: dark vine/leaf marks anchored to
 * the left/right margins and along the bottom of the stage, swaying gently
 * in wind. The pool is fixed at construction (max 8 Graphics, allocated
 * once) and `update` only mutates `position`, `alpha`, and `visible` — the
 * cluster geometry is drawn exactly once and never redrawn.
 *
 * Climber safe rectangle (must remain disjoint from every visible sprite at
 * every frame, including width + sway):
 *   x ∈ [480, 1440], y ∈ [453.6, 1026]
 * Slot kinds are pinned by index (L R B L R B L R for high) so the pool is
 * always balanced against the safe rectangle regardless of RNG sequence.
 * Per-slot x/y are seeded within the kind's allowed band, which is derived
 * from the safe rect, the cluster half-width, and the sway amplitude — so
 * the cluster's full animated bbox can never collide with the climber zone.
 *
 * Contract: spec collides with the older binding (foreground empty in the
 * upstream pyr-fg). This branch is the explicit experiment; the controller
 * is opt-in (added to the aggregator facade) and never claims merge-ready.
 */

import { Container, Graphics } from "pixi.js"

import {
  createNoopAtmosphere,
  createParticlePool,
  type AtmosphereController,
  type AtmosphereQuality,
} from "../../../_core/atmosphere"
import { type SeededRandom } from "../../../_core/random"
import type { PyramidPalette } from "../pyramidPalette"
import {
  FOREGROUND_COUNTS,
  FOREGROUND_HEIGHT_MAX,
  FOREGROUND_HEIGHT_MIN,
  FOREGROUND_SAFE_X_MAX,
  FOREGROUND_SAFE_X_MIN,
  FOREGROUND_SAFE_Y_MAX,
  FOREGROUND_SPAWN_DELAY_MAX,
  FOREGROUND_SPAWN_DELAY_MIN,
  FOREGROUND_SWAY_AMP,
  FOREGROUND_SWAY_FREQ,
  FOREGROUND_WIDTH_MAX,
  FOREGROUND_WIDTH_MIN,
} from "./pyramid-atmosphere.constants"

const STAGE = { width: 1920, height: 1080 } as const
const DELTA_CLAMP = 50

// Anchor the full side-cluster geometry, not only its origin, below vegetation.
const SIDE_VEGETATION_Y = STAGE.height * 0.58
const SIDE_SPAWN_Y_MIN = SIDE_VEGETATION_Y + FOREGROUND_HEIGHT_MAX * 0.6
const SIDE_SPAWN_Y_MAX = SIDE_VEGETATION_Y + FOREGROUND_HEIGHT_MAX

type Kind = "left" | "right" | "bottom"

// `ParticleSlot.data` is `Record<string, number>`, so the kind is encoded as
// a small numeric constant. Encoded as `*_CODE` so the `update` path can
// branch without losing type information.
const KIND_LEFT_CODE = 0
const KIND_RIGHT_CODE = 1
const KIND_BOTTOM_CODE = 2

// Deterministic per-slot kind allocation. The slot index partitions the pool
// into thirds so the pool is always balanced against the safe rectangle:
//   high (8): L R B L R B L R → 3 left, 3 right, 2 bottom
//   low  (4): L R B L       → 2 left, 1 right, 1 bottom
const KINDS: ReadonlyArray<Kind> = [
  "left",
  "right",
  "bottom",
  "left",
  "right",
  "bottom",
  "left",
  "right",
]

const encodeKind = (kind: Kind): number => {
  if (kind === "left") return KIND_LEFT_CODE
  if (kind === "right") return KIND_RIGHT_CODE
  return KIND_BOTTOM_CODE
}

const clampDelta = (ms: number): number =>
  Math.min(DELTA_CLAMP, Math.max(0, ms))

const destroyGraphics = (nodes: ReadonlyArray<Graphics>): void => {
  for (const n of nodes) {
    if (n.parent) n.parent.removeChild(n)
    n.destroy()
  }
}

/**
 * Draw a dark jungle-foreground cluster: gestaffelte überlappende Blatt-/Ranken-Formen
 * mit dunkler Outline, gezeichnet EINMAL bei Konstruktion. `update` berührt nur
 * Position/Alpha — nie Geometrie.
 */
function drawForegroundCluster(
  g: Graphics,
  width: number,
  height: number,
  color: number,
  outlineColor: number,
): void {
  g.clear()
  
  // Gestaffelte Blatt-Ellipsen: mehrfache überlappende Formen für Tiefe
  // Linkes Blatt (oben)
  g.ellipse(-width * 0.15, -height * 0.2, width * 0.35, height * 0.4).fill({
    color,
    alpha: 0.9,
  })
  // Rechtes Blatt (oben)
  g.ellipse(width * 0.15, -height * 0.15, width * 0.38, height * 0.38).fill({
    color,
    alpha: 0.88,
  })
  // Zentrale Buckel (unten, größer)
  g.ellipse(0, height * 0.1, width * 0.5, height * 0.45).fill({
    color,
    alpha: 0.95,
  })
  // Kleine Ranken-Details an den Seiten für organische Form
  g.ellipse(-width * 0.3, 0, width * 0.25, height * 0.28).fill({
    color,
    alpha: 0.75,
  })
  g.ellipse(width * 0.28, height * 0.05, width * 0.22, height * 0.3).fill({
    color,
    alpha: 0.8,
  })
  
  // Dunkle Outline rund um die ganze Form für Sichtbarkeit
  g.ellipse(0, 0, width * 0.55, height * 0.5).stroke({
    color: outlineColor,
    width: 2,
    alpha: 0.7,
  })
}

/**
 * Compute a safe x-range for a side cluster such that the sprite's full
 * animated bbox (half-width + sway) stays clear of the safe rect.
 */
const leftBand = (width: number): { min: number; max: number } => {
  const max = FOREGROUND_SAFE_X_MIN - width / 2 - FOREGROUND_SWAY_AMP - 1
  return { min: 0, max: Math.max(0, max) }
}

const rightBand = (width: number): { min: number; max: number } => {
  const min = FOREGROUND_SAFE_X_MAX + width / 2 + FOREGROUND_SWAY_AMP + 1
  return { min: Math.min(STAGE.width, min), max: STAGE.width }
}

const bottomBand = (height: number): { min: number; max: number } => {
  const min = FOREGROUND_SAFE_Y_MAX + height / 2 + 1
  return { min: Math.min(STAGE.height, min), max: STAGE.height }
}

export function createForegroundController(opts: {
  container: Container
  palette: PyramidPalette
  quality: AtmosphereQuality
  reducedMotion: boolean
  random: SeededRandom
}): AtmosphereController {
  if (opts.quality === "static") return createNoopAtmosphere()

  const pool = createParticlePool({
    counts: FOREGROUND_COUNTS,
    quality: opts.quality,
    random: opts.random,
    init: (slot, index) => {
      slot.active = true
      const kind = KINDS[index % KINDS.length]!
      const width = opts.random.range(FOREGROUND_WIDTH_MIN, FOREGROUND_WIDTH_MAX)
      const height = opts.random.range(
        FOREGROUND_HEIGHT_MIN,
        FOREGROUND_HEIGHT_MAX,
      )
      let x: number
      let y: number
      if (kind === "left") {
        const band = leftBand(width)
        x = opts.random.range(band.min, band.max)
        // Side clusters nur in einem schmalen Band über der Vegetation, nicht im Himmel
        y = opts.random.range(SIDE_SPAWN_Y_MIN, SIDE_SPAWN_Y_MAX)
      } else if (kind === "right") {
        const band = rightBand(width)
        x = opts.random.range(band.min, band.max)
        // Side clusters nur in einem schmalen Band über der Vegetation, nicht im Himmel
        y = opts.random.range(SIDE_SPAWN_Y_MIN, SIDE_SPAWN_Y_MAX)
      } else {
        const band = bottomBand(height)
        x = opts.random.range(0, STAGE.width)
        y = opts.random.range(band.min, band.max)
      }
      slot.x = x
      slot.y = y
      slot.data.width = width
      slot.data.height = height
      slot.data.kind = encodeKind(kind)
      slot.data.swayPhase = opts.random.range(0, Math.PI * 2)
      slot.data.spawnDelayMs = opts.random.range(
        FOREGROUND_SPAWN_DELAY_MIN,
        FOREGROUND_SPAWN_DELAY_MAX,
      )
    },
  })

  const sprites: Graphics[] = []
  const baseXs: number[] = []
  for (let i = 0; i < pool.slots.length; i += 1) {
    const slot = pool.slots[i]!
    const sprite = new Graphics()
    sprite.label = `pyramid-foreground-${i}`
    const w = slot.data.width ?? FOREGROUND_WIDTH_MIN
    const h = slot.data.height ?? FOREGROUND_HEIGHT_MIN
    drawForegroundCluster(sprite, w, h, opts.palette.jungleFar, opts.palette.ink)
    sprite.position.set(slot.x, slot.y)
    // reducedMotion: visible from frame 0 (no spawn-pop). Otherwise stay
    // hidden until the deterministic spawn delay.
    sprite.visible = opts.reducedMotion
    opts.container.addChild(sprite)
    sprites.push(sprite)
    baseXs.push(slot.x)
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
        const sprite = sprites[i]!

        const spawnDelay = slot.data.spawnDelayMs ?? 0
        if (elapsedMs < spawnDelay) {
          sprite.visible = false
          continue
        }
        sprite.visible = true

        // Only side clusters sway. Bottom clusters are anchored to the
        // ground edge and don't drift horizontally.
        const kindCode = slot.data.kind ?? KIND_LEFT_CODE
        if (kindCode === KIND_BOTTOM_CODE) continue
        const isLeft = kindCode === KIND_LEFT_CODE

        const swayPhase = slot.data.swayPhase ?? 0
        const sway =
          Math.sin(
            elapsedMs * 0.001 * FOREGROUND_SWAY_FREQ * Math.PI * 2 + swayPhase,
          ) * FOREGROUND_SWAY_AMP
        const baseX = baseXs[i] ?? slot.x
        // Refuse to push the sprite into the safe rect at the extremes of
        // sway. The band clamp already accounts for width + sway, so this is
        // belt-and-braces against floating-point drift.
        const w = slot.data.width ?? FOREGROUND_WIDTH_MIN
        const halfW = w / 2
        const minX = isLeft
          ? 0
          : FOREGROUND_SAFE_X_MAX + halfW + FOREGROUND_SWAY_AMP + 1
        const maxX = isLeft
          ? FOREGROUND_SAFE_X_MIN - halfW - FOREGROUND_SWAY_AMP - 1
          : STAGE.width
        const candidate = baseX + sway
        sprite.x = Math.min(maxX, Math.max(minX, candidate))
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      destroyGraphics(sprites)
      sprites.length = 0
      baseXs.length = 0
      pool.destroy()
    },
  }
}
