/**
 * Kelp controller for deep-sea atmosphere (WP dsatm-1).
 *
 * Tall kelp plants swaying with gentle animation. Procedural lines drawn
 * as Graphics segments. Fixed pool, seeded positions, deterministic sway.
 * Planted at the sea floor and sway back and forth.
 */

import { Graphics } from "pixi.js"
import type { Container } from "pixi.js"

import { createSeededRandom, type SeededRandom } from "../../../_core/random"
import type { DeepSeaPalette } from "../deepSeaPalette"
import type { TrenchRenderQuality } from "./trench-atmosphere.constants"
import {
  DELTA_CLAMP_MS,
  KELP_ALPHA,
  KELP_COUNTS,
  KELP_SEED,
  KELP_SEGMENT_COUNT,
  KELP_SEGMENT_LENGTH,
  KELP_SWAY_AMP,
  KELP_SWAY_HZ,
  TRENCH_LOGICAL_HEIGHT,
  TRENCH_LOGICAL_WIDTH,
} from "./trench-atmosphere.constants"

interface KelpPlant {
  gfx: Graphics
  baseX: number
  y: number
  phase: number
  thickness: number
}

export interface KelpControllerOptions {
  container: Container
  palette: DeepSeaPalette
  quality: TrenchRenderQuality
  reducedMotion: boolean
  seed: number
}

function drawKelpPlant(
  gfx: Graphics,
  palette: DeepSeaPalette,
  baseX: number,
  baseY: number,
  sway: number,
  thickness: number,
): void {
  gfx.clear()

  // Draw vertical kelp strand with sway offset
  let currentX = baseX + sway
  let currentY = baseY

  for (let i = 0; i < KELP_SEGMENT_COUNT; i += 1) {
    const nextX = currentX + Math.sin(sway * 0.5 + i * 0.3) * 2
    const nextY = currentY + KELP_SEGMENT_LENGTH

    gfx.moveTo(currentX, currentY)
    gfx.lineTo(nextX, nextY)
    gfx.stroke({ color: palette.bioGlow, width: thickness, alignment: 0.5 })

    currentX = nextX
    currentY = nextY
  }
}

function createKelpPlants(
  container: Container,
  palette: DeepSeaPalette,
  quality: TrenchRenderQuality,
  seed: number,
): KelpPlant[] {
  if (quality === "static") return []

  const rng = createSeededRandom(seed + KELP_SEED)
  const plants: KelpPlant[] = []
  const count = KELP_COUNTS[quality]
  const baseY = TRENCH_LOGICAL_HEIGHT * 0.7

  for (let i = 0; i < count; i += 1) {
    const gfx = new Graphics()
    gfx.label = `kelp-${i}`
    gfx.alpha = KELP_ALPHA
    container.addChild(gfx)

    plants.push({
      gfx,
      baseX: rng.range(50, TRENCH_LOGICAL_WIDTH - 50),
      y: baseY,
      phase: rng.range(0, Math.PI * 2),
      thickness: rng.range(1.5, 2.5),
    })
  }

  return plants
}

export function createKelpController(
  options: KelpControllerOptions,
): { update: (deltaMs: number) => void; destroy: () => void; getCount: () => number } {
  const plants = createKelpPlants(
    options.container,
    options.palette,
    options.quality,
    options.seed,
  )

  let elapsedMs = 0
  let destroyed = false

  return {
    update(deltaMs: number) {
      if (destroyed) return
      const dt = Math.min(DELTA_CLAMP_MS, Math.max(0, deltaMs)) / 1000
      elapsedMs += dt

      for (const plant of plants) {
        let sway = 0

        // Calculate sway (deterministic, seeded)
        if (!options.reducedMotion) {
          sway = Math.sin(elapsedMs * KELP_SWAY_HZ * Math.PI * 2 + plant.phase) * KELP_SWAY_AMP
        }

        // Redraw with current sway
        drawKelpPlant(
          plant.gfx,
          options.palette,
          plant.baseX,
          plant.y,
          sway,
          plant.thickness,
        )
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      for (const plant of plants) {
        if (plant.gfx.parent) {
          plant.gfx.parent.removeChild(plant.gfx)
        }
        plant.gfx.destroy()
      }
      plants.length = 0
    },

    getCount() {
      return plants.length
    },
  }
}
