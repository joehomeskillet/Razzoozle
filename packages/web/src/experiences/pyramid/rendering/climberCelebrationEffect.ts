/**
 * Winner sparkle burst — the pyramid's finale accent (Design §5: "Ein
 * Schlussmoment ... Der Sieger muss gefeiert werden"), fired once when
 * `PyramidScene.ts` detects the `game_complete` phase flank.
 *
 * The shared celebration service (`experiences/shared/celebration/`) is the
 * obvious first reach for this, but its only renderer is `canvas-confetti` —
 * a DOM `<canvas>` library (`features/game/utils/confetti.ts`) with zero
 * Pixi imports, the same unusable-from-a-Pixi-scene situation the design
 * direction already called out for `experiences/shared/effects/` (Design §1,
 * corrected 2026-08-07). Per "erst anschliessen, dann bauen" this instead
 * ports one of that shared preset catalog's own recipes —
 * `sparkleBurst` (`experiences/shared/effects/presets.ts`), a warm-gold
 * glint that reads as a coronation rather than an impact — onto Pixi
 * primitives, the exact idiom `climberDustEffect.ts` already used for
 * `dustBurst`.
 *
 * Fixed pool, mounted into the pyramid's existing `layer-particles`
 * container (already home to the landing dust puffs) — no new layer, no
 * layer-policy change (Design §3: "Nicht anfassen: ... die Layer-Politik").
 */

import { Container, Graphics } from "pixi.js"

import type { QualityCounts, AtmosphereQuality } from "../../_core/atmosphere"
import { createSeededRandom, type SeededRandom } from "../../_core/random"
import type { PyramidPalette } from "./pyramidPalette"

/**
 * Pool size per quality tier — deliberately bigger than the ambient
 * `DUST_MOTE_COUNTS` (climberDustEffect.ts): this is the game's one
 * showcase moment, not a recurring landing accent. "static" mounts none.
 */
export const CELEBRATION_SPARKLE_COUNTS: QualityCounts = { high: 20, low: 8, static: 0 }

/** Ported from `sparkleBurst`'s own `initBurstParticle` call (spread=180, lifetime=500). */
const SPARKLE_BASE_SPEED = 100
const SPARKLE_SPREAD = 180
const SPARKLE_LIFETIME_MS = 500
/** Ported from `sparkleBurst`'s render: `alpha = (1 - progress) * 0.9`, `size = max(0.3, 0.8 * (1 - progress))`. */
const SPARKLE_MAX_ALPHA = 0.9
const SPARKLE_MAX_RADIUS = 0.8
const SPARKLE_MIN_RADIUS = 0.3
const SPARKLE_BURST_SEED = 190986

/** Lighten a Pixi 0xRRGGBB color toward white — local copy, same idiom as climberDustEffect.ts's own (no shared cross-file export exists yet). */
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
 * pyramid's `layer-particles` container). Color is `palette.gold` lightened
 * — never a hardcoded hex (Design Prinzip 10).
 */
export function createCelebrationSparklePool(
  parent: Container,
  palette: PyramidPalette,
  quality: AtmosphereQuality,
): CelebrationPool {
  const sparkleColor = lightenColor(palette.gold, 0.3)
  const count = CELEBRATION_SPARKLE_COUNTS[quality]
  const random: SeededRandom = createSeededRandom(SPARKLE_BURST_SEED)

  const motes: SparkleMote[] = []
  for (let i = 0; i < count; i += 1) {
    const gfx = new Graphics()
    gfx.label = `pyramid-celebration-sparkle-${i}`
    gfx.circle(0, 0, 1)
    gfx.fill({ color: sparkleColor })
    gfx.visible = false
    parent.addChild(gfx)
    motes.push({ gfx, vx: 0, vy: 0, ageMs: 0, active: false })
  }

  return {
    motes,

    /**
     * Relaunches every mote in the pool from (x, y) — the winning climber's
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
