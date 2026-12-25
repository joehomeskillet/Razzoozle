/** The server grants items. Only a new generation of the same slot confirms collection. */

import { Container, Sprite, Graphics, Texture } from "pixi.js"

import type { PyramidItemSpawn, PyramidTeamState } from "@razzoozle/common/types/game/experience"
import type { SeededRandom } from "../../_core/random"
import type { PyramidPalette } from "./pyramidPalette"
import { laneXForTeamSlot, terraceYForStep, backdropLaneXForStep, backdropTerraceYForStep } from "./stepMath"
import { findItemDescriptor } from "../../shared/items/itemTypes"

/** Pickup item size in logical pixels (square sprites, 64×64 source → 32px display). */
const PICKUP_DISPLAY_SIZE = 32

const POP_DURATION_MS = 240

/** Pop scale peak (sprite grows to this factor during collection). */
const POP_SCALE_PEAK = 1.4

interface PickupSlot {
  spawnSeq: number
  /** Pickup view, scaled independently of the source texture during collection. */
  view: Container
  /** Elapsed time in pop animation (ms). */
  popElapsedMs: number
}

export interface PyramidPickupsController {
  /** Update positions and visibility based on game state + detect collections. */
  update(opts: {
    deltaMs: number
    itemSpawns?: readonly PyramidItemSpawn[]
    moving?: boolean
    teamStates: readonly PyramidTeamState[]
    stepCount: number
    useBackdropStepMath: boolean
  }): void
  /** Clean up Pixi resources. */
  destroy(): void
}

/** Global texture cache for pickup assets (loaded once, reused across instances). */
const textureCache = new Map<string, Texture | Promise<Texture | null>>()

/**
 * Load HTML image from asset URL with error handling.
 */
async function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.decoding = "async"
  img.crossOrigin = "anonymous"
  return new Promise<HTMLImageElement>((resolve, reject) => {
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`))
    img.src = src
  })
}

/**
 * Create an uncached Pixi texture from HTMLImageElement (pattern from loadPyramidSceneAssets).
 */
function createTextureFromImage(img: HTMLImageElement): Texture {
  const canvas = document.createElement("canvas")
  canvas.width = img.naturalWidth || 64
  canvas.height = img.naturalHeight || 64
  const ctx = canvas.getContext("2d")
  if (ctx) {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(img, 0, 0)
  }
  return Texture.from(canvas)
}

/**
 * Load a texture by item ID; use assetUrl from ITEM_DESCRIPTORS.
 * Returns null initially, loads async in background, and updates sprite when ready.
 */
function loadPickupTexture(
  itemId: "skip" | "push-down",
  onTextureReady?: (texture: Texture) => void,
): Texture | null {
  const descriptor = findItemDescriptor(itemId)
  if (!descriptor) return null

  const url = descriptor.assetUrl
  const cacheKey = `pickup-${itemId}`

  // Check if already cached
  const cached = textureCache.get(cacheKey)
  if (cached) {
    if (cached instanceof Texture) {
      return cached
    }
    // Promise pending — attach callback
    if (onTextureReady) {
      cached.then((texture) => {
        if (texture) onTextureReady(texture)
      }).catch(() => {
        // Silently fail — fallback will handle it
      })
    }
    return null
  }

  // Start async load
  const loadPromise = (async () => {
    try {
      const img = await loadHtmlImage(url)
      const texture = createTextureFromImage(img)
      textureCache.set(cacheKey, texture)
      return texture
    } catch {
      // Fail gracefully — fallback graphics will show instead
      return null
    }
  })()

  textureCache.set(cacheKey, loadPromise)

  // Attach callback for when load completes
  if (onTextureReady) {
    loadPromise.then((texture) => {
      if (texture) onTextureReady(texture)
    }).catch(() => {
      // Silently fail
    })
  }

  return null
}

/**
 * Draw a fallback shape when texture is unavailable.
 * Creates a simple circle in palette jade color so pickup is visible.
 */
function drawPickupFallback(palette: PyramidPalette): Graphics {
  const graphics = new Graphics()
  graphics.circle(0, 0, PICKUP_DISPLAY_SIZE / 2)
  graphics.fill({ color: palette.jade, alpha: 0.8 })
  graphics.stroke({ color: palette.ink, width: 2 })

  return graphics
}

export function createPickupsController(opts: {
  container: Container
  palette: PyramidPalette
  reducedMotion: boolean
  random: SeededRandom
  /** Renders one frame: with reduced motion no ticker shows a late texture. */
  redraw?: () => void
}): PyramidPickupsController {
  const slots = new Map<number, PickupSlot>()
  let destroyed = false

  return {
    update({ deltaMs, teamStates, itemSpawns, stepCount, useBackdropStepMath, moving }) {
      if (destroyed) return
      const teamCount = teamStates.length
      for (const [index, slot] of slots) {
        if (!teamCount || !itemSpawns?.some(s => s.slotIndex === index)) {
          slot.view.destroy({ children: true })
          slots.delete(index)
        }
      }
      if (!teamCount || !itemSpawns) return

      for (const { slotIndex: i, spawnSeq, step, itemId } of itemSpawns) {
        const old = slots.get(i)
        if (old && old.spawnSeq !== spawnSeq) {
          if (!opts.reducedMotion && spawnSeq === old.spawnSeq + 1) {
            if (!old.popElapsedMs && moving) continue
            old.popElapsedMs += deltaMs
            const t = old.popElapsedMs / POP_DURATION_MS
            if (t < 1) {
              old.view.scale.set(1 + (POP_SCALE_PEAK - 1) * (1 - (1 - t) ** 2))
              old.view.alpha = 1 - t
              continue
            }
          }
          old.view.destroy({ children: true })
        }
        const slotIndex = i % teamCount
        let laneX: number
        let terraceY: number
        if (useBackdropStepMath) {
          laneX = backdropLaneXForStep(step, stepCount, slotIndex, teamCount)
          terraceY = backdropTerraceYForStep(step, stepCount)
        } else {
          laneX = laneXForTeamSlot(slotIndex, teamCount)
          terraceY = terraceYForStep(step, stepCount)
        }

        if (old?.spawnSeq === spawnSeq) {
          old.view.position.set(laneX, terraceY)
          continue
        }
        const view = new Container()
        view.label = `pickup-icon-${itemId}-${i}`
        view.position.set(laneX, terraceY)

        // Draw fallback graphics immediately
        const fallback = drawPickupFallback(opts.palette)
        view.addChild(fallback)
        opts.container.addChild(view)

        // Load texture asynchronously and update sprite when ready
        const showTexture = (texture: Texture) => {
          const sprite = new Sprite(texture)
          sprite.setSize(PICKUP_DISPLAY_SIZE, PICKUP_DISPLAY_SIZE)
          sprite.anchor.set(0.5, 0.5)
          fallback.destroy()
          view.addChild(sprite)
        }
        const cachedTexture = loadPickupTexture(itemId, (texture) => {
          if (view.destroyed) return
          showTexture(texture)
          if (opts.reducedMotion) opts.redraw?.()
        })
        if (cachedTexture) showTexture(cachedTexture)

        slots.set(i, { spawnSeq, view, popElapsedMs: 0 })
      }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      for (const slot of slots.values()) {
        slot.view.destroy({ children: true })
      }
      slots.clear()
    },
  }
}
