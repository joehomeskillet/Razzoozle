/**
 * Round-start speed-line burst — the deep-sea's "go" accent (Issue #1318),
 * fired when a new question/round starts so the trench reads as a race
 * launch, not a still aquarium.
 *
 * Identical pattern to `deepsea-celebration-effect.ts`: ports the
 * `speedLines` preset from shared effects onto Pixi Graphics primitives
 * (no DOM canvas dependencies). Fixed pool mounted into the deep-sea's
 * `layer-particles` container — no new layer, no layer-policy change.
 *
 * Pool size is smaller than the celebration showcase (high: 10, low: 4).
 * "static" mounts none.
 */

import { Container, Graphics } from "pixi.js"

import type { QualityCounts, AtmosphereQuality } from "../../_core/atmosphere"
import { createSeededRandom, type SeededRandom } from "../../_core/random"
import type { DeepSeaPalette } from "./deepSeaPalette"

/**
 * Pool size per quality tier — restrained race-launch accent, not a finale.
 */
export const ROUNDSTART_STREAK_COUNTS: QualityCounts = { high: 10, low: 4, static: 0 }

/** Ported from `speedLines` initialize: `vx = 200 + random() * 300`. */
const STREAK_VX_MIN = 200
const STREAK_VX_SPREAD = 300
/** Ported from `speedLines` initialize: `vy = (random() - 0.5) * 50`. */
const STREAK_VY_SPREAD = 50
/** Ported from `speedLines` initialize: `lifetimeMs = 300`. */
const STREAK_LIFETIME_MS = 300
/** Ported from `speedLines` render: `alpha = (1 - progress) * 0.8`. */
const STREAK_MAX_ALPHA = 0.8
/** Ported from `speedLines` render: `length = 10 + random() * 20`. */
const STREAK_MIN_LENGTH = 10
const STREAK_LENGTH_SPREAD = 20
const STREAK_BURST_SEED = 131801

interface StreakMote {
  gfx: Graphics
  vx: number
  vy: number
  ageMs: number
  active: boolean
}

export interface RoundStartEffectPool {
  readonly motes: readonly StreakMote[]
  burst(x: number, y: number, index?: number, total?: number): void
  update(deltaMs: number): void
  destroy(): void
}

/**
 * Builds the fixed speed-line pool and mounts it into `parent` (the
 * deep-sea's `layer-particles` container). Color is `palette.accentCyan`
 * — never a hardcoded hex (Design Prinzip 10).
 */
export function createRoundStartEffectPool(
  parent: Container,
  palette: DeepSeaPalette,
  quality: AtmosphereQuality,
): RoundStartEffectPool {
  const streakColor = palette.accentCyan
  const count = ROUNDSTART_STREAK_COUNTS[quality]
  const random: SeededRandom = createSeededRandom(STREAK_BURST_SEED)

  const motes: StreakMote[] = []
  for (let i = 0; i < count; i += 1) {
    const gfx = new Graphics()
    gfx.label = `deepsea-roundstart-streak-${i}`
    // Unit-length horizontal bar; burst scales X to the preset length.
    gfx.rect(-0.5, -0.5, 1, 1)
    gfx.fill({ color: streakColor })
    gfx.visible = false
    parent.addChild(gfx)
    motes.push({ gfx, vx: 0, vy: 0, ageMs: 0, active: false })
  }

  return {
    motes,

    /**
     * Relaunches every mote in the pool from (x, y) — one launch streak
     * per round start, not a looping tunnel (Design §5 restraint).
     */
    burst(x: number, y: number, index = 0, total = 1): void {
      for (let i = index; i < motes.length; i += total) {
        const mote = motes[i]!
        mote.vx = STREAK_VX_MIN + random.range(0, STREAK_VX_SPREAD)
        mote.vy = (random.next() - 0.5) * STREAK_VY_SPREAD
        mote.ageMs = 0
        mote.active = true
        mote.gfx.visible = true
        mote.gfx.alpha = STREAK_MAX_ALPHA
        const length = STREAK_MIN_LENGTH + random.range(0, STREAK_LENGTH_SPREAD)
        mote.gfx.scale.set(length, 1)
        mote.gfx.position.set(x, y)
      }
    },

    update(deltaMs: number): void {
      const dt = deltaMs / 1000
      for (const mote of motes) {
        if (!mote.active) continue
        mote.ageMs += deltaMs
        if (mote.ageMs >= STREAK_LIFETIME_MS) {
          mote.active = false
          mote.gfx.visible = false
          continue
        }
        const progress = mote.ageMs / STREAK_LIFETIME_MS
        mote.gfx.x += mote.vx * dt
        mote.gfx.y += mote.vy * dt
        mote.gfx.alpha = (1 - progress) * STREAK_MAX_ALPHA
      }
    },

    destroy(): void {
      for (const mote of motes) {
        mote.gfx.destroy()
      }
    },
  }
}
