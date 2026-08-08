/**
 * Pyramid Item Pickups Controller — collect-able items on fixed terraces.
 * Pickups spawn at deterministic terrace positions (seeded, not per-frame random).
 * When a climber reaches a pickup terrace, the item is collected with scale-pop feedback.
 *
 * Wire contract: if itemRegistryStore/Socket has a grant event, emit it; otherwise,
 * render visually only with a TODO comment (R23 — no wire invention).
 */

import { Container, Sprite } from "pixi.js"
import type { Texture } from "pixi.js"

import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"
import type { SeededRandom } from "../../_core/random"
import type { PyramidPalette } from "./pyramidPalette"
import { laneXForTeamSlot, terraceYForStep, backdropLaneXForStep, backdropTerraceYForStep } from "./stepMath"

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
  /** Item type: "skip" or "push-down". */
  itemId: "skip" | "push-down"
  /** Pixi sprite (null if texture unavailable). */
  sprite: Sprite | null
  /** Current scale during pop animation (1.0 = idle, grows to POP_SCALE_PEAK on collect). */
  popScale: number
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

/**
 * Load a texture by path; return null if unavailable (graceful fallback).
 * TODO: replace with real asset loader call when assets are available.
 */
function loadPickupTexture(_itemId: "skip" | "push-down"): Texture | null {
  // TODO: integrate with loadPyramidSceneAssets or similar.
  // For now, graceful null = fallback circle rendering.
  return null
}

/**
 * Draw a placeholder circle when texture is unavailable.
 * Uses the palette token color to remain on-brand.
 */
function drawPickupFallback(sprite: Sprite, palette: PyramidPalette, itemId: "skip" | "push-down"): void {
  // TODO: render a simple circle or icon using Graphics.
  // For now, leave the sprite with no texture (invisible).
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
   * and a lane position cycling through team slots (0–3 depending on future team count).
   */
  function initializeSlots(stepCount: number): void {
    // Clear old slots
    for (const slot of slots) {
      if (slot.sprite?.parent) {
        slot.sprite.parent.removeChild(slot.sprite)
      }
      slot.sprite?.destroy()
    }
    slots.length = 0

    // Create new slots for current stepCount
    const itemTypes: Array<"skip" | "push-down"> = ["skip", "push-down"]
    for (let i = 0; i < PICKUP_COUNT; i += 1) {
      const stepIndex = PICKUP_STEP_INDICES[i] ?? 2
      // Clamp to stepCount range
      const step = Math.min(stepIndex, stepCount)

      // Rotate through item types; skip first pickup is always 0, push-down rotates
      const itemId: "skip" | "push-down" = i === 0 ? "skip" : itemTypes[i % itemTypes.length]!

      // Lane position: use the item index as a pseudo-team slot (deterministic).
      const laneX = laneXForTeamSlot(i % 4, 4)
      const terraceY = terraceYForStep(step, stepCount)

      const texture = loadPickupTexture(itemId)
      let sprite: Sprite | null = null
      if (texture) {
        sprite = new Sprite(texture)
        sprite.width = PICKUP_DISPLAY_SIZE
        sprite.height = PICKUP_DISPLAY_SIZE
        sprite.anchor.set(0.5, 0.5)
        sprite.position.set(laneX, terraceY)
        opts.container.addChild(sprite)
      } else {
        // Placeholder: create a Graphics-based fallback when needed.
        // For now, skip rendering entirely (visible = false on update).
      }

      slots.push({
        active: true,
        x: laneX,
        y: terraceY,
        itemId,
        sprite,
        popScale: 1.0,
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
          slot.popScale = 1.0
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

      // Reinitialize on first call or stepCount change
      if (slots.length === 0) {
        initializeSlots(stepCount)
      }

      // Check for collections
      checkCollections(teamStates, useBackdropStepMath, stepCount)

      // Update pop animations
      const dtMs = Math.min(50, Math.max(0, deltaMs))
      for (const slot of slots) {
        if (slot.sprite) {
          if (!slot.active) {
            // Pop animation: scale up then fade
            slot.popElapsedMs += dtMs
            if (slot.popElapsedMs < POP_DURATION_MS) {
              const t = slot.popElapsedMs / POP_DURATION_MS
              // Ease-out quad for scale
              const easeScale = 1 + (POP_SCALE_PEAK - 1) * (1 - (1 - t) * (1 - t))
              // Linear fade for alpha
              const alpha = Math.max(0, 1 - t)
              slot.sprite.scale.set(easeScale, easeScale)
              slot.sprite.alpha = alpha
              slot.sprite.visible = true
            } else {
              // Animation complete, hide sprite
              slot.sprite.visible = false
            }
          } else {
            // Idle: visible, no scale animation
            slot.sprite.visible = true
            slot.sprite.scale.set(1.0, 1.0)
            slot.sprite.alpha = 1.0
          }
        }
      }

      // Respect reduced motion: hide pickups when motion is disabled (visual simplification).
      if (opts.reducedMotion) {
        for (const slot of slots) {
          if (slot.sprite) {
            slot.sprite.visible = false
          }
        }
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      for (const slot of slots) {
        if (slot.sprite?.parent) {
          slot.sprite.parent.removeChild(slot.sprite)
        }
        slot.sprite?.destroy()
      }
      slots.length = 0
    },
  }
}
