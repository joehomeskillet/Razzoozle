/**
 * PowerupEffectController tests (WP-3 / #1346).
 *
 * Verifies pool mount, spawn visibility, fade lifecycle, reducedMotion,
 * fixed pool size, destroy cleanup, and soft glow alpha ≤ peak target.
 */

import { Container, Sprite } from "pixi.js"
import { describe, expect, it } from "vitest"

import {
  GardenPowerupEffectController,
  POWERUP_EFFECT_GLOW_PEAK_ALPHA,
  POWERUP_EFFECT_KINDS,
  POWERUP_EFFECT_LIFETIME_MS,
  POWERUP_EFFECT_POOL_SIZE,
  POWERUP_EFFECT_TEST_PALETTE,
  resolvePowerupEffectPalette,
  type PowerupEffectKind,
  type PowerupEffectPalette,
} from "../PowerupEffectController"

const PALETTE: PowerupEffectPalette = { ...POWERUP_EFFECT_TEST_PALETTE }

function activeSprites(container: Container): Sprite[] {
  return (container.children as Sprite[]).filter((s) => s.visible)
}

function makeController(
  overrides: Partial<{ reducedMotion: boolean }> = {},
) {
  const container = new Container()
  const c = new GardenPowerupEffectController({
    container,
    palette: PALETTE,
    ...overrides,
  })
  return { c, container }
}

describe("GardenPowerupEffectController", () => {
  it("resolvePowerupEffectPalette maps each kind via the color resolver", () => {
    const seen: string[] = []
    const palette = resolvePowerupEffectPalette((token) => {
      seen.push(token)
      return 0x111111
    })
    expect(seen).toEqual([
      "--flower-battle-ink",
      "--flower-battle-sun",
      "--flower-battle-cloud",
    ])
    expect(palette.acid_rain).toBe(0x111111)
    expect(palette.sunbeam).toBe(0x111111)
    expect(palette.umbrella_shield).toBe(0x111111)
  })

  it("POWERUP_EFFECT_TEST_PALETTE matches token roles (ink/sun/cloud hex)", () => {
    expect(POWERUP_EFFECT_TEST_PALETTE.acid_rain).toBe(0x242236)
    expect(POWERUP_EFFECT_TEST_PALETTE.sunbeam).toBe(0xffd54a)
    expect(POWERUP_EFFECT_TEST_PALETTE.umbrella_shield).toBe(0xf5f5f5)
  })

  it("constructor mounts a fixed pool (icon + glow per kind)", () => {
    const { c, container } = makeController()
    // 3 kinds × (icon + glow) = 6 children
    expect(container.children.length).toBe(POWERUP_EFFECT_POOL_SIZE * 2)
    for (const child of container.children as Sprite[]) {
      expect(child.visible).toBe(false)
    }
    c.destroy()
  })

  it.each(POWERUP_EFFECT_KINDS)(
    "spawn(%s) produces a visible icon and glow",
    (kind) => {
      const { c, container } = makeController()
      c.spawn(kind, 100, 200)
      const visible = activeSprites(container)
      expect(visible.length).toBe(2)
      const icon = visible.find((s) => String(s.label).includes("icon"))
      const glow = visible.find((s) => String(s.label).includes("glow"))
      expect(icon).toBeDefined()
      expect(glow).toBeDefined()
      expect(icon!.tint).toBe(PALETTE[kind])
      expect(glow!.tint).toBe(PALETTE[kind])
      c.destroy()
    },
  )

  it("particles fade to invisible once lifetime elapses", () => {
    const { c, container } = makeController()
    c.spawn("sunbeam", 50, 50)
    let elapsed = 0
    while (elapsed < POWERUP_EFFECT_LIFETIME_MS + 200) {
      c.update(50)
      elapsed += 50
    }
    expect(activeSprites(container).length).toBe(0)
    expect(c.isActive("sunbeam")).toBe(false)
    c.destroy()
  })

  it("glow alpha never exceeds the R9 peak target during the burst", () => {
    const { c, container } = makeController()
    c.spawn("sunbeam", 0, 0)
    let maxGlow = 0
    for (let i = 0; i < 40; i += 1) {
      c.update(25)
      const glow = (container.children as Sprite[]).find(
        (s) => s.visible && String(s.label).includes("glow"),
      )
      if (glow) maxGlow = Math.max(maxGlow, glow.alpha)
    }
    expect(maxGlow).toBeGreaterThan(0.05)
    expect(maxGlow).toBeLessThanOrEqual(POWERUP_EFFECT_GLOW_PEAK_ALPHA + 0.001)
    c.destroy()
  })

  it("reducedMotion makes spawn and update no-ops", () => {
    const { c, container } = makeController({ reducedMotion: true })
    c.spawn("acid_rain", 0, 0)
    expect(activeSprites(container).length).toBe(0)
    c.update(500)
    expect(activeSprites(container).length).toBe(0)
    c.destroy()
  })

  it("pool size never grows across repeated spawns", () => {
    const { c, container } = makeController()
    for (let i = 0; i < 10; i += 1) {
      c.spawn("umbrella_shield", i * 10, i * 10)
      c.update(10)
    }
    expect(container.children.length).toBe(POWERUP_EFFECT_POOL_SIZE * 2)
    c.destroy()
  })

  it("destroy() empties the pool and frees owned textures", () => {
    const { c, container } = makeController()
    c.spawn("acid_rain", 10, 10)
    const internals = c as unknown as {
      iconTextures: Record<string, { destroyed: boolean }>
      glowTexture: { destroyed: boolean }
    }
    expect(internals.glowTexture.destroyed).toBe(false)
    c.destroy()
    expect(container.children.length).toBe(0)
    expect(internals.glowTexture.destroyed).toBe(true)
    expect(() => c.destroy()).not.toThrow()
  })

  it("isActive tracks the live burst window", () => {
    const { c } = makeController()
    expect(c.isActive("sunbeam")).toBe(false)
    c.spawn("sunbeam", 0, 0)
    expect(c.isActive("sunbeam")).toBe(true)
    expect(c.isActive("acid_rain")).toBe(false)
    c.destroy()
  })
})
