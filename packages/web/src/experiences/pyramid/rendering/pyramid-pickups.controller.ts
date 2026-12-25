/**
 * Pyramid Item Pickups Controller — collect-able items on fixed terraces.
 * Pickups spawn at deterministic terrace positions (seeded, not per-frame random).
 * When a climber reaches a pickup terrace, the item is collected with scale-pop feedback.
 *
 * Wire contract: if itemRegistryStore/Socket has a grant event, emit it; otherwise,
 * render visually only with a TODO comment (R23 — no wire invention).
 */

import { Container, Sprite, Graphics, Texture } from "pixi.js"

import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"
import type { SeededRandom } from "../../_core/random"
import type { PyramidPalette } from "./pyramidPalette"
import { laneXForTeamSlot, terraceYForStep, backdropLaneXForStep, backdropTerraceYForStep } from "./stepMath"
import { findItemDescriptor } from "../../shared/items/itemTypes"

/** Pickup item size in logical pixels (square sprites, 64×64 source → 32px display). */
const PICKUP_DISPLAY_SIZE = 32

/** Number of fixed pickup positions across the pyramid. */
const PICKUP_COUNT = 3

/** Steps on which pickups spawn (deterministic across stepCounts). */
const PICKUP_STEP_INDICES = [2, Math.floor(5), Math.floor(8)] as const

/** Pop animation duration (ms) when collected. */
const POP_DURATION_MS = 300

/** Pop scale peak (sprite grows to this factor during collection). */
const POP_SCALE_PEAK = 1.4

/** Proximity threshold (logical px) — trigger collection when climber is within this range. */
const COLLECTION_PROXIMITY_PX = 40

interface PickupSlot {
  /** True when the pickup is visible and available. */
  active: boolean
  /** X position (logical pixels). */
  x: number
  /** Y position (logical pixels). */
  y: number
  /** Pickup view, scaled independently of the source texture during collection. */
  view: Container
  /** Elapsed time in pop animation (ms). */
  popElapsedMs: number
}

export interface PyramidPickupsController {
  /** Update positions and visibility based on game state + detect collections. */
  update(opts: {
    deltaMs: number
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
}): PyramidPickupsController {
  const slots: PickupSlot[] = []
  let destroyed = false

  /**
   * Initialize pickup slots for a given stepCount.
   * Positions are deterministic: each slot gets a terrace based on PICKUP_STEP_INDICES,
   * and a lane that cycles through the live team roster (same step-math branches as climbers).
   */
  function initializeSlots(
    stepCount: number,
    teamStates: readonly PyramidTeamState[],
    useBackdropStepMath: boolean,
  ): void {
    if (teamStates.length === 0) return

    // Clear old slots
    for (const slot of slots) {
      slot.view.destroy({ children: true })
    }
    slots.length = 0

    const teamCount = teamStates.length

    // Create new slots for current stepCount
    const itemTypes: Array<"skip" | "push-down"> = ["skip", "push-down"]
    for (let i = 0; i < PICKUP_COUNT; i += 1) {
      const stepIndex = PICKUP_STEP_INDICES[i] ?? 2
      // Clamp to stepCount range
      const step = Math.min(stepIndex, stepCount)

      // Rotate through item types; skip first pickup is always 0, push-down rotates
      const itemId: "skip" | "push-down" = i === 0 ? "skip" : itemTypes[i % itemTypes.length]!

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

      const view = new Container()
      view.label = `pickup-icon-${itemId}-${i}`
      view.position.set(laneX, terraceY)

      // Draw fallback graphics immediately
      const fallback = drawPickupFallback(opts.palette)
      view.addChild(fallback)
      opts.container.addChild(view)

      // Load texture asynchronously and update sprite when ready
      const showTexture = (texture: Texture) => {
        if (view.destroyed) return
        const sprite = new Sprite(texture)
        sprite.setSize(PICKUP_DISPLAY_SIZE, PICKUP_DISPLAY_SIZE)
        sprite.anchor.set(0.5, 0.5)
        fallback.destroy()
        view.addChild(sprite)
      }
      const cachedTexture = loadPickupTexture(itemId, showTexture)
      if (cachedTexture) showTexture(cachedTexture)

      slots.push({
        active: true,
        x: laneX,
        y: terraceY,
        view,
        popElapsedMs: 0,
      })
    }
  }

  /**
   * Detect collection: check if any climber is close enough to an active pickup.
   * Deterministic check using step + position proximity.
   */
  function checkCollections(teamStates: readonly PyramidTeamState[], useBackdropStepMath: boolean, stepCount: number): void {
    for (const slot of slots) {
      if (!slot.active) continue

      for (let tIdx = 0; tIdx < teamStates.length; tIdx += 1) {
        const team = teamStates[tIdx]!
        if (team.step < 0) continue // invalid state

        // Get the climber's current position
        let climberX: number
        let climberY: number
        if (useBackdropStepMath) {
          climberX = backdropLaneXForStep(team.step, stepCount, tIdx, teamStates.length)
          climberY = backdropTerraceYForStep(team.step, stepCount)
        } else {
          climberX = laneXForTeamSlot(tIdx, teamStates.length)
          climberY = terraceYForStep(team.step, stepCount)
        }

        // Check proximity
        const dx = climberX - slot.x
        const dy = climberY - slot.y
        const distance = Math.sqrt(dx * dx + dy * dy)

        if (distance <= COLLECTION_PROXIMITY_PX) {
          // Trigger collection: hide and animate
          slot.active = false
          slot.popElapsedMs = 0
          // TODO: emit itemRegistryStore grant event or socket message if wire exists (R23).
        }
      }
    }
  }

  return {
    update(updateOpts) {
      if (destroyed) return

      const { deltaMs, teamStates, stepCount, useBackdropStepMath } = updateOpts

      // First non-empty snapshot only — empty roster would NaN `i % teamCount`.
      if (slots.length === 0 && teamStates.length > 0) {
        initializeSlots(stepCount, teamStates, useBackdropStepMath)
      }

      // Check for collections
      checkCollections(teamStates, useBackdropStepMath, stepCount)

      // Update pop animations
      const dtMs = Math.min(50, Math.max(0, deltaMs))
      for (const slot of slots) {
        if (slot.active) {
          slot.view.visible = !opts.reducedMotion
          continue
        }

        // Pop animation: ease out the scale while fading linearly.
        slot.popElapsedMs += dtMs
        slot.view.visible = !opts.reducedMotion && slot.popElapsedMs < POP_DURATION_MS
        if (!slot.view.visible) continue
        const t = slot.popElapsedMs / POP_DURATION_MS
        slot.view.scale.set(1 + (POP_SCALE_PEAK - 1) * (1 - (1 - t) * (1 - t)))
        slot.view.alpha = 1 - t
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      for (const slot of slots) {
        slot.view.destroy({ children: true })
      }
      slots.length = 0
    },
  }
}
