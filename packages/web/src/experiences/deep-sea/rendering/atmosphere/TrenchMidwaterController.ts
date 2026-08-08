import { Graphics, type Container } from "pixi.js"

import { createSeededRandom } from "../../../_core/random"
import type { DeepSeaPalette } from "../deepSeaPalette"
import type { TrenchRenderQuality } from "./trench-atmosphere.constants"
import {
  DELTA_CLAMP_MS,
  MIDWATER_ALPHA,
  MIDWATER_ALPHA_CEILING,
  MIDWATER_COUNTS,
  MIDWATER_DRIFT_MAX,
  MIDWATER_DRIFT_MIN,
  MIDWATER_SEED,
  MIDWATER_SIZE_MAX,
  MIDWATER_SIZE_MIN,
  MIDWATER_Y_MAX,
  MIDWATER_Y_MIN,
  TRENCH_LOGICAL_WIDTH,
} from "./trench-atmosphere.constants"

export interface TrenchMidwaterControllerOptions {
  container: Container
  palette: DeepSeaPalette
  quality: TrenchRenderQuality
  reducedMotion: boolean
  seed: number
}

export interface TrenchMidwaterController {
  update(deltaMs: number): void
  destroy(): void
  getCount(): number
  getMidwaterCount(): number
}

type MidwaterNode = {
  graphic: Graphics
  x: number
  y: number
  speed: number
  phase: number
}

function drawSilhouette(graphic: Graphics, size: number, color: number): void {
  graphic.moveTo(-size, 0)
  graphic.quadraticCurveTo(-size * 0.35, -size * 0.8, 0, -size * 0.2)
  graphic.quadraticCurveTo(size * 0.45, -size * 0.85, size, 0)
  graphic.quadraticCurveTo(size * 0.45, size * 0.85, 0, size * 0.2)
  graphic.quadraticCurveTo(-size * 0.35, size * 0.8, -size, 0)
  graphic.fill({ color, alpha: MIDWATER_ALPHA })
}

export function createTrenchMidwaterController(
  options: TrenchMidwaterControllerOptions,
): TrenchMidwaterController {
  if (options.quality === "static") {
    return {
      update(): void {},
      destroy(): void {},
      getCount(): number {
        return 0
      },
      getMidwaterCount(): number {
        return 0
      },
    }
  }

  const count = MIDWATER_COUNTS[options.quality]
  const nodes: MidwaterNode[] = []
  const rng = createSeededRandom(options.seed + MIDWATER_SEED)
  let destroyed = false
  let elapsedMs = 0
  const host = options.container

  for (let index = 0; index < count; index += 1) {
    const size = rng.range(MIDWATER_SIZE_MIN, MIDWATER_SIZE_MAX)
    const graphic = new Graphics()
    graphic.label = `trench-midwater-${index}`
    drawSilhouette(graphic, size, options.palette.bioGlow)
    const node: MidwaterNode = {
      graphic,
      x: rng.range(TRENCH_LOGICAL_WIDTH * 0.25, TRENCH_LOGICAL_WIDTH),
      y: rng.range(MIDWATER_Y_MIN, MIDWATER_Y_MAX),
      speed: rng.range(MIDWATER_DRIFT_MIN, MIDWATER_DRIFT_MAX),
      phase: rng.range(0, Math.PI * 2),
    }
    graphic.position.set(node.x, node.y)
    graphic.alpha = MIDWATER_ALPHA
    host.addChild(graphic)
    nodes.push(node)
  }

  return {
    update(deltaMs: number): void {
      if (destroyed || options.reducedMotion) return
      const dt = Math.min(DELTA_CLAMP_MS, Math.max(0, deltaMs))
      elapsedMs += dt
      const seconds = elapsedMs / 1000
      for (const node of nodes) {
        node.x += (node.speed * dt) / 1000
        if (node.x > TRENCH_LOGICAL_WIDTH + MIDWATER_SIZE_MAX) {
          node.x = -MIDWATER_SIZE_MAX
        }
        node.graphic.position.x = node.x
        node.graphic.alpha = Math.min(
          MIDWATER_ALPHA_CEILING,
          MIDWATER_ALPHA + Math.sin(seconds * 0.8 + node.phase) * 0.08,
        )
      }
    },
    destroy(): void {
      if (destroyed) return
      destroyed = true
      for (const node of nodes) {
        if (node.graphic.parent) {
          node.graphic.parent.removeChild(node.graphic)
        }
        node.graphic.destroy()
      }
      nodes.length = 0
    },
    getCount(): number {
      return nodes.length
    },
    getMidwaterCount(): number {
      return nodes.length
    },
  }
}
