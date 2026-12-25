/**
 * Foot-landing dust puff — mounted into the pyramid's `layer-particles`
 * container (Design finding #4: the layer was defined at
 * `pyramidLayers.ts:275-279` with the comment "PyramidScene mounts effects
 * here" and never received a single child).
 *
 * The shared preset catalog (`experiences/shared/effects/presets.ts`)
 * already defines a `dustBurst` recipe, but that engine renders to a DOM
 * `<canvas>` 2D context (`ParticleEmission.render(particle, ctx:
 * CanvasRenderingContext2D)`) and cannot become a child of a Pixi
 * `Container` — mounting a `<canvas>` inside the Pixi scene graph isn't
 * possible. Per Design §1 ("erst anschliessen, dann bauen") this ports
 * `dustBurst`'s own numbers (spread/lifetime/alpha/size falloff, its
 * restrained "subtle" tier) onto Pixi primitives instead of inventing a
 * new effect recipe or bridging two renderer runtimes for one small puff.
 *
 * Fixed pool, no per-frame allocation, quality-scaled via the same
 * `QualityCounts` table Pyramid's own atmosphere controllers already use
 * (`pyramid-atmosphere.constants.ts`) — same idiom as deep-sea's ambient
 * bubble pool (`trenchBubbles.ts`).
 */

import { Container, Graphics } from "pixi.js"

import type { QualityCounts, AtmosphereQuality } from "../../_core/atmosphere"
import { createSeededRandom, type SeededRandom } from "../../_core/random"
import type { PyramidPalette } from "./pyramidPalette"

/** Pool size per quality tier — same scale as TORCH_GLOW_COUNTS (a small accent pool), "static" mounts none. */
export const DUST_MOTE_COUNTS: QualityCounts = { high: 8, low: 4, static: 0 }

/** Ported from `dustBurst`'s own `initBurstParticle` call (spread=150) and its "subtle" lifetime tier. */
const DUST_BURST_BASE_SPEED = 100
const DUST_BURST_SPREAD = 150
const DUST_LIFETIME_MS = 400
/** Ported from `dustBurst`'s render: `alpha = (1 - progress) * 0.7`, `size = max(0.5, 1.5 * (1 - progress))`. */
const DUST_MAX_ALPHA = 0.7
const DUST_MAX_RADIUS = 1.5
const DUST_MIN_RADIUS = 0.5
const DUST_BURST_SEED = 731731

/** Lighten a Pixi 0xRRGGBB color toward white — local copy, same idiom as pyramidLayers.ts/fishSlot.ts's own `lightenColor` (no shared cross-file export exists). */
function lightenColor(color: number, factor: number): number {
  const red = Math.round(((color >> 16) & 0xff) + (255 - ((color >> 16) & 0xff)) * factor)
  const green = Math.round(((color >> 8) & 0xff) + (255 - ((color >> 8) & 0xff)) * factor)
  const blue = Math.round((color & 0xff) + (255 - (color & 0xff)) * factor)
  return (red << 16) | (green << 8) | blue
}

interface DustMote {
  gfx: Graphics
  vx: number
  vy: number
  ageMs: number
  active: boolean
}

export interface DustPool {
  readonly motes: readonly DustMote[]
  burst(x: number, y: number, index?: number, total?: number): void
  update(deltaMs: number): void
  destroy(): void
}

/**
 * Builds the fixed dust-mote pool and mounts it into `parent` (the pyramid's
 * `layer-particles` container). Color is `palette.stone` lightened — never a
 * hardcoded hex (Design Prinzip 10).
 */
export function createClimbDustPool(
  parent: Container,
  palette: PyramidPalette,
  quality: AtmosphereQuality,
): DustPool {
  const dustColor = lightenColor(palette.stone, 0.35)
  const count = DUST_MOTE_COUNTS[quality]
  const random: SeededRandom = createSeededRandom(DUST_BURST_SEED)

  const motes: DustMote[] = []
  for (let i = 0; i < count; i += 1) {
    const gfx = new Graphics()
    gfx.label = `pyramid-dust-${i}`
    gfx.circle(0, 0, 1)
    gfx.fill({ color: dustColor })
    gfx.visible = false
    parent.addChild(gfx)
    motes.push({ gfx, vx: 0, vy: 0, ageMs: 0, active: false })
  }

  return {
    motes,

    /** Relaunches every mote in the pool from (x, y) — restrained by design, a puff not a firework; concurrent bursts share the pool (rare, acceptable for an ambient accent). */
    burst(x: number, y: number, index = 0, total = 1): void {
      for (let i = index; i < motes.length; i += total) {
        const mote = motes[i]!
        const angle = random.range(0, Math.PI * 2)
        const speed = DUST_BURST_BASE_SPEED + random.range(0, DUST_BURST_SPREAD)
        mote.vx = Math.cos(angle) * speed
        mote.vy = Math.sin(angle) * speed
        mote.ageMs = 0
        mote.active = true
        mote.gfx.visible = true
        mote.gfx.alpha = DUST_MAX_ALPHA
        mote.gfx.scale.set(DUST_MAX_RADIUS)
        mote.gfx.position.set(x, y)
      }
    },

    update(deltaMs: number): void {
      const dt = deltaMs / 1000
      for (const mote of motes) {
        if (!mote.active) continue
        mote.ageMs += deltaMs
        if (mote.ageMs >= DUST_LIFETIME_MS) {
          mote.active = false
          mote.gfx.visible = false
          continue
        }
        const progress = mote.ageMs / DUST_LIFETIME_MS
        mote.gfx.x += mote.vx * dt
        mote.gfx.y += mote.vy * dt
        mote.gfx.alpha = (1 - progress) * DUST_MAX_ALPHA
        mote.gfx.scale.set(Math.max(DUST_MIN_RADIUS, DUST_MAX_RADIUS * (1 - progress)))
      }
    },

    destroy(): void {
      for (const mote of motes) {
        mote.gfx.destroy()
      }
    },
  }
}
