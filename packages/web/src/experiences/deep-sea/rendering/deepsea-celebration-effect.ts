/**
 * Winner sparkle burst — the deep-sea's finale accent (WP dsfin-1),
 * fired once when `TrenchScene.ts` detects the `game_complete` phase flank.
 *
 * Identical pattern to pyramid's `climberCelebrationEffect.ts`: ports the
 * `sparkleBurst` preset from shared effects onto Pixi Graphics primitives
 * (no DOM canvas dependencies). Fixed pool mounted into the deep-sea's
 * `layer-particles` container — no new layer, no layer-policy change.
 *
 * Pool size is deliberately bigger than the ambient dust puffs — this is the
 * race's one showcase moment, not a recurring landing accent. "static" mounts none.
 */

import { Container, Graphics } from "pixi.js"

import type { QualityCounts, AtmosphereQuality } from "../../_core/atmosphere"
import { createSeededRandom, type SeededRandom } from "../../_core/random"
import type { DeepSeaPalette } from "./deepSeaPalette"

/**
 * Pool size per quality tier — bigger than dust puffs: one showcase moment.
 */
export const CELEBRATION_SPARKLE_COUNTS: QualityCounts = { high: 20, low: 8, static: 0 }

/** Ported from `sparkleBurst`'s own `initBurstParticle` call (spread=180, lifetime=500). */
const SPARKLE_BASE_SPEED = 45
const SPARKLE_SPREAD = 80
const SPARKLE_LIFETIME_MS = 350
/** Ported from `sparkleBurst`'s render: `alpha = (1 - progress) * 0.9`, `size = max(0.3, 0.8 * (1 - progress))`. */
const SPARKLE_MAX_ALPHA = 0.9
const SPARKLE_MAX_RADIUS = 0.4
const SPARKLE_MIN_RADIUS = 0.15
const SPARKLE_BURST_SEED = 190986

/** Lighten a Pixi 0xRRGGBB color toward white — local copy, same idiom as fishSlot.ts (no shared cross-file export exists yet). */
function lightenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor)
  const green = Math.round(((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor)
  const blue = Math.round((color & 0xff) + (255 - (color & 0xff)) * factor)
  return (red << 16) | (green << 8) | blue
}

interface SparkleMote {
  gfx: Graphics
  vx: number
  vy: number
  ageMs: number
  active: boolean
}

export interface CelebrationPool {
  readonly motes: readonly SparkleMote[]
  burst(x: number, y: number): void
  update(deltaMs: number): void
  destroy(): void
}

/**
 * Builds the fixed sparkle-mote pool and mounts it into `parent` (the
 * deep-sea's `layer-particles` container). Color is `palette.accentCyan` lightened
 * — never a hardcoded hex (Design Prinzip 10).
 */
export function createCelebrationSparklePool(
  parent: Container,
  palette: DeepSeaPalette,
  quality: AtmosphereQuality,
): CelebrationPool {
  const sparkleColor = lightenColor(palette.accentCyan, 0.3)
  const count = CELEBRATION_SPARKLE_COUNTS[quality]
  const random: SeededRandom = createSeededRandom(SPARKLE_BURST_SEED)

  const motes: SparkleMote[] = []
  for (let i = 0; i < count; i += 1) {
    const gfx = new Graphics()
    gfx.label = `deepsea-celebration-sparkle-${i}`
    gfx.circle(0, 0, 1)
    gfx.fill({ color: sparkleColor })
    gfx.visible = false
    parent.addChild(gfx)
    motes.push({ gfx, vx: 0, vy: 0, ageMs: 0, active: false })
  }

  return {
    motes,

    /**
     * Relaunches every mote in the pool from (x, y) — the winning fish's
     * position. One coronation burst, not a fireworks loop (Design §5:
     * "Zurückhaltung bleibt Pflicht: ein Gipfelmoment, kein Jahrmarkt").
     */
    burst(x: number, y: number): void {
      for (const mote of motes) {
        const angle = random.range(0, Math.PI * 2)
        const speed = SPARKLE_BASE_SPEED + random.range(0, SPARKLE_SPREAD)
        mote.vx = Math.cos(angle) * speed
        mote.vy = Math.sin(angle) * speed
        mote.ageMs = 0
        mote.active = true
        mote.gfx.visible = true
        mote.gfx.alpha = SPARKLE_MAX_ALPHA
        mote.gfx.scale.set(SPARKLE_MAX_RADIUS)
        mote.gfx.position.set(x, y)
      }
    },

    update(deltaMs: number): void {
      const dt = deltaMs / 1000
      for (const mote of motes) {
        if (!mote.active) continue
        mote.ageMs += deltaMs
        if (mote.ageMs >= SPARKLE_LIFETIME_MS) {
          mote.active = false
          mote.gfx.visible = false
          continue
        }
        const progress = mote.ageMs / SPARKLE_LIFETIME_MS
        mote.gfx.x += mote.vx * dt
        mote.gfx.y += mote.vy * dt
        mote.gfx.alpha = (1 - progress) * SPARKLE_MAX_ALPHA
        mote.gfx.scale.set(Math.max(SPARKLE_MIN_RADIUS, SPARKLE_MAX_RADIUS * (1 - progress)))
      }
    },

    destroy(): void {
      for (const mote of motes) {
        mote.gfx.destroy()
      }
    },
  }
}
