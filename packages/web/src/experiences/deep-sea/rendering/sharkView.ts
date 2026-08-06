/**
 * Shark view — predator sprite renderer with patrol + dash behaviors.
 * (Deep-Sea scene wave 3, Task 5 — dssprite-1 WP.)
 *
 * Renders a shark sprite from vendor textures (shark-pose-01..08, shark-variant-01..04)
 * with a procedural fallback silhouette (torpedo body, dorsal fin, tail) when textures
 * are unavailable. Supports two behaviors:
 *   - `patrol`: slow, quiet lateral traverse with gentle vertical sway + direction flip at bounds
 *   - `dash(targetY)`: accelerated horizontal pass at target height, returns to patrol
 *
 * Determinism via seeded RNG (never `Math.random`); reducedMotion disables animation
 * (static silhouette at edge, no movement). No Pixi filters, no hardcoded hex colors
 * (palette tokens only).
 *
 * Pattern source: fishSlot.ts (edge-triggered state machine, update/destroy lifecycle,
 * reducedMotion snap-to-target), trenchLayers.ts (seeded RNG, palette-only colors).
 */

import { Container, Graphics, Sprite } from "pixi.js"

import { createSeededRandom } from "../../shared/random/createSeededRandom"

/* ─────────────────────────────────────────────────────────────────────────
 * Timing constants — deterministic across renders.
 * ────────────────────────────────────────────────────────────────────── */
const PATROL_SPEED_PX_PER_MS = 0.015 // slow, background patrol
const DASH_SPEED_PX_PER_MS = 0.18 // 12× faster for reaction
const PATROL_SWAY_AMP = 4 // subtle vertical wiggle
const PATROL_SWAY_FREQ = 0.001 // slow oscillation
const DASH_DURATION_MS = 800
const DASH_RETURN_TO_PATROL_MS = 400 // glide back to patrol altitude after dash

/* ─────────────────────────────────────────────────────────────────────────
 * Procedural silhouette dimensions (scaled to fit container bounds).
 * ────────────────────────────────────────────────────────────────────── */
const FALLBACK_BODY_LENGTH = 60
const FALLBACK_BODY_HEIGHT = 16
const FALLBACK_DORSAL_HEIGHT = 12

export interface CreateSharkViewOptions {
  container: Container
  paletteColor: number // predator tone from DeepSeaPalette (fallback fill)
  seed: number | string // for seeded determinism (patrol direction, sway offset)
  textures?: Array<Sprite> // injected shark sprite variants (12 total)
  reducedMotion?: boolean
  bounds?: { left: number; right: number; top: number; bottom: number }
}

export interface SharkView {
  root: Container
  update(deltaMs: number): void
  patrol(): void
  dash(targetY: number): void
  destroy(): void
}

export function createSharkView(options: CreateSharkViewOptions): SharkView {
  const {
    container,
    paletteColor,
    seed,
    textures,
    reducedMotion = false,
    bounds = { left: 0, right: 1920, top: 200, bottom: 900 },
  } = options

  const rng = createSeededRandom(seed)

  // State
  let state: "patrol" | "dash" | "dash-return" = "patrol"
  let patrolDirection = rng() > 0.5 ? 1 : -1 // left or right
  let x = bounds.left + (bounds.right - bounds.left) / 2
  let y = bounds.top + (bounds.bottom - bounds.top) / 2
  let patrolT = 0
  let dashT = 0
  let dashTargetY = y
  let dashFromY = y
  let dashReturnT = 0

  // Rendering
  const root = new Container()
  container.addChild(root)

  let spriteView: Sprite | null = null
  let fallbackSilhouette: Graphics | null = null

  // Init sprite or fallback
  if (textures && textures.length > 0 && !reducedMotion) {
    const sprite = textures[Math.floor(rng() * textures.length)]
    spriteView = new Sprite(sprite.texture)
    spriteView.anchor.set(0.5, 0.5)
    spriteView.scale.set(0.6)
    root.addChild(spriteView)
  } else {
    // Procedural fallback: torpedo silhouette
    fallbackSilhouette = new Graphics()
    paintSharkSilhouette(fallbackSilhouette, paletteColor)
    root.addChild(fallbackSilhouette)
  }

  root.position.set(x, y)
  if (patrolDirection < 0) {
    root.scale.x = -1
  }

  return {
    root,

    patrol(): void {
      if (reducedMotion) return
      state = "patrol"
      patrolT = 0
      dashReturnT = 0
    },

    dash(targetY: number): void {
      if (reducedMotion) return
      state = "dash"
      dashT = 0
      dashTargetY = Math.max(bounds.top, Math.min(bounds.bottom, targetY))
      dashFromY = y
    },

    update(deltaMs: number): void {
      if (reducedMotion) {
        // Static at edge, no motion
        root.position.set(bounds.left + 20, bounds.top + (bounds.bottom - bounds.top) / 2)
        return
      }

      switch (state) {
        case "patrol": {
          // Lateral drift + gentle vertical sway
          patrolT += deltaMs
          x += patrolDirection * PATROL_SPEED_PX_PER_MS * deltaMs

          // Bound check + direction flip
          if (x < bounds.left && patrolDirection < 0) {
            patrolDirection = 1
            root.scale.x = 1
          } else if (x > bounds.right && patrolDirection > 0) {
            patrolDirection = -1
            root.scale.x = -1
          }

          // Constrain x within bounds
          x = Math.max(bounds.left, Math.min(bounds.right, x))

          // Vertical sway (sine wave)
          const swayPhase = patrolT * PATROL_SWAY_FREQ
          const swayOffset = Math.sin(swayPhase) * PATROL_SWAY_AMP
          const patrolCenterY = bounds.top + (bounds.bottom - bounds.top) / 2
          y = Math.max(bounds.top, Math.min(bounds.bottom, patrolCenterY + swayOffset))

          root.position.set(x, y)
          break
        }

        case "dash": {
          // Accelerated horizontal pass at target height
          dashT += deltaMs

          if (dashT >= DASH_DURATION_MS) {
            // Dash complete, transition to return phase
            state = "dash-return"
            dashReturnT = 0
            dashFromY = y
          } else {
            // Dash phase: horizontal travel + linear Y approach
            const dashProgress = dashT / DASH_DURATION_MS
            x += patrolDirection * DASH_SPEED_PX_PER_MS * deltaMs
            y = dashFromY + (dashTargetY - dashFromY) * dashProgress

            // Constrain
            x = Math.max(bounds.left, Math.min(bounds.right, x))
            y = Math.max(bounds.top, Math.min(bounds.bottom, y))

            root.position.set(x, y)
          }
          break
        }

        case "dash-return": {
          // Return to patrol altitude
          dashReturnT += deltaMs

          if (dashReturnT >= DASH_RETURN_TO_PATROL_MS) {
            state = "patrol"
            patrolT = 0
          } else {
            // Glide back to center Y
            const returnProgress = dashReturnT / DASH_RETURN_TO_PATROL_MS
            const patrolCenterY = bounds.top + (bounds.bottom - bounds.top) / 2
            y = y + (patrolCenterY - y) * (returnProgress * 0.5) // ease-out (slower at start)

            root.position.y = y
          }
          break
        }
      }
    },

    destroy(): void {
      if (spriteView) {
        spriteView.destroy()
        spriteView = null
      }
      if (fallbackSilhouette) {
        fallbackSilhouette.destroy()
        fallbackSilhouette = null
      }
      root.destroy({ children: true })
    },
  }
}

/**
 * Paint a procedural shark silhouette: torpedo body, dorsal fin, tail.
 * No filter FX; flat fill only. Filled with palette color (predator tone).
 */
function paintSharkSilhouette(g: Graphics, color: number): void {
  g.moveTo(0, 0) // origin at center

  // Body: teardrop (left point to right rounded)
  // Left point (snout)
  g.lineTo(-FALLBACK_BODY_LENGTH / 2, 0)
  // Bottom curve to tail
  g.quadraticCurveTo(
    FALLBACK_BODY_LENGTH / 4,
    FALLBACK_BODY_HEIGHT / 2,
    FALLBACK_BODY_LENGTH / 2,
    0,
  )
  // Top curve back to snout
  g.quadraticCurveTo(
    FALLBACK_BODY_LENGTH / 4,
    -FALLBACK_BODY_HEIGHT / 2,
    -FALLBACK_BODY_LENGTH / 2,
    0,
  )
  g.fill({ color, alpha: 0.85 })

  // Dorsal fin: small triangle at 1/3 back from snout
  const dorsalX = -FALLBACK_BODY_LENGTH / 6
  g.moveTo(dorsalX - 3, 0)
  g.lineTo(dorsalX + 3, 0)
  g.lineTo(dorsalX, -FALLBACK_DORSAL_HEIGHT)
  g.fill({ color, alpha: 0.9 })

  // Eye: tiny circle
  const eyeX = -FALLBACK_BODY_LENGTH / 3
  g.circle(eyeX, -FALLBACK_BODY_HEIGHT / 3, 1.5)
  g.fill({ color, alpha: 1 })
}
