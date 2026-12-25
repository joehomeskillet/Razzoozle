/**
 * PowerupEffectController tests (WP-3 / #1346, WP-29 acid_rain enhancement).
 *
 * Verifies pool mount, spawn visibility, fade lifecycle, reducedMotion,
 * fixed pool size, destroy cleanup, soft glow alpha ≤ peak target, and
 * acid_rain droplet/splash pooling.
 */

import { Container, Sprite } from "pixi.js"
import { describe, expect, it } from "vitest"

import {
  ACID_RAIN_DROPLET_POOL_SIZE,
  ACID_RAIN_LIFETIME_MS,
  ACID_RAIN_SPLASH_POOL_SIZE,
  GardenPowerupEffectController,
  POWERUP_EFFECT_GLOW_PEAK_ALPHA,
  POWERUP_EFFECT_KINDS,
  POWERUP_EFFECT_LIFETIME_MS,
  POWERUP_EFFECT_POOL_SIZE,
  POWERUP_EFFECT_TEST_PALETTE,
  resolvePowerupEffectPalette,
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

  it("constructor mounts a fixed pool (icon + glow + droplets + splashes per kind)", () => {
    const { c, container } = makeController()
    // 3 kinds × (icon + glow + 5 droplets + 3 splashes) = 3 × 10 = 30
    const expectedPoolSize =
      POWERUP_EFFECT_POOL_SIZE *
      (2 + ACID_RAIN_DROPLET_POOL_SIZE + ACID_RAIN_SPLASH_POOL_SIZE)
    expect(container.children.length).toBe(expectedPoolSize)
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
      if (kind === "acid_rain") {
        // acid_rain has icon + glow + 5 active droplets = 7
        expect(visible.length).toBe(2 + ACID_RAIN_DROPLET_POOL_SIZE)
      } else {
        // sunbeam and umbrella_shield have just icon + glow = 2
        expect(visible.length).toBe(2)
      }
      const icon = visible.find((s) => String(s.label).includes("icon"))
      const glow = visible.find((s) => String(s.label).includes("glow"))
      expect(icon).toBeDefined()
      expect(glow).toBeDefined()
      expect(icon!.tint).toBe(PALETTE[kind])
      expect(glow!.tint).toBe(PALETTE[kind])
      c.destroy()
    },
  )

  it("fades a cancelled effect and stops all drops at 120 ms", () => {
    const { c, container } = makeController()
    c.spawn("acid_rain", 50, 50)
    c.update(100)
    const sprite = activeSprites(container)[0]!
    const alpha = sprite.alpha
    c.cancel("acid_rain")
    c.update(60)
    expect(sprite.alpha).toBeCloseTo(alpha / 2)
    c.update(60)
    expect(activeSprites(container)).toHaveLength(0)
    c.destroy()
  })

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
    const expectedPoolSize =
      POWERUP_EFFECT_POOL_SIZE *
      (2 + ACID_RAIN_DROPLET_POOL_SIZE + ACID_RAIN_SPLASH_POOL_SIZE)
    for (let i = 0; i < 10; i += 1) {
      c.spawn("umbrella_shield", i * 10, i * 10)
      c.update(10)
    }
    expect(container.children.length).toBe(expectedPoolSize)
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

  it("acid_rain droplets spawn as active and visible", () => {
    const { c, container } = makeController()
    c.spawn("acid_rain", 100, 100, 300)
    const droplets = (container.children as Sprite[]).filter(
      (s) => s.visible && String(s.label).includes("acid-rain-droplet"),
    )
    expect(droplets.length).toBe(ACID_RAIN_DROPLET_POOL_SIZE)
    droplets.forEach((d) => {
      expect(d.visible).toBe(true)
      expect(d.alpha).toBeGreaterThanOrEqual(0)
    })
    c.destroy()
  })

  it("acid_rain effect cleans up all droplets and splashes on lifetime end", () => {
    const { c, container } = makeController()
    c.spawn("acid_rain", 100, 100, 300)
    let elapsed = 0
    // acid_rain uses its own longer ACID_RAIN_LIFETIME_MS (not the shared
    // POWERUP_EFFECT_LIFETIME_MS) so the gravity-driven droplets have time
    // to reach floorY and splash before everything force-hides.
    while (elapsed < ACID_RAIN_LIFETIME_MS + 100) {
      c.update(50)
      elapsed += 50
    }
    const droplets = (container.children as Sprite[]).filter(
      (s) => String(s.label).includes("acid-rain-droplet"),
    )
    const splashes = (container.children as Sprite[]).filter(
      (s) => String(s.label).includes("acid-rain-splash"),
    )
    droplets.forEach((d) => expect(d.visible).toBe(false))
    splashes.forEach((s) => expect(s.visible).toBe(false))
    c.destroy()
  })

  it("acid_rain droplets fall under gravity and splash at floorY within the effect lifetime (WP-29 fix)", () => {
    const { c, container } = makeController()
    const baseY = 100
    const floorY = 300
    c.spawn("acid_rain", 100, baseY, floorY)

    let elapsed = 0
    let sawSplashNearFloor = false
    let maxDropletY = -Infinity
    while (elapsed < ACID_RAIN_LIFETIME_MS) {
      c.update(20)
      elapsed += 20
      for (const s of container.children as Sprite[]) {
        if (!s.visible) continue
        if (String(s.label).includes("acid-rain-droplet")) {
          maxDropletY = Math.max(maxDropletY, s.position.y)
        }
        if (String(s.label).includes("acid-rain-splash")) {
          // Splash spawns exactly at floorY (spawnSplash(slot, droplet.x, slot.floorY)).
          if (Math.abs(s.position.y - floorY) < 5) sawSplashNearFloor = true
        }
      }
    }

    // Before the WP-29 fix (shared 900ms lifetime) no droplet ever reached
    // floorY (~400px fall at gravity 800px/s² needs ~1.2-1.35s) so this
    // splash never rendered.
    expect(sawSplashNearFloor).toBe(true)
    expect(maxDropletY).toBeGreaterThan(baseY)
    c.destroy()
  })
})
