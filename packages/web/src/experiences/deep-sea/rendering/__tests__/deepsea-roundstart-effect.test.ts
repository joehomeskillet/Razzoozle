/**
 * createRoundStartEffectPool — behaviour against the frozen pool interface.
 */
import { Container } from "pixi.js"
import { describe, expect, it, vi } from "vitest"

import type { DeepSeaPalette } from "../deepSeaPalette"
import { createRoundStartEffectPool } from "../deepsea-roundstart-effect"

const palette: DeepSeaPalette = {
  waterTop: 0x4a7c8c,
  waterMid: 0x2a5c7c,
  waterDeep: 0x0a3c5c,
  rock: 0x6a6a6a,
  rockFar: 0x8a8a8a,
  bioGlow: 0x00ff88,
  accentCyan: 0x00ddff,
  accentViolet: 0xcc55ff,
  fishBody: 0xff9922,
  fishBelly: 0xffcc88,
  predator: 0xff4466,
  bubble: 0xccddff,
  lightRay: 0xffffff,
  ink: 0x000000,
}

const LIFETIME_MS = 300

describe("createRoundStartEffectPool", () => {
  it("quality static mounts no motes", () => {
    const parent = new Container()
    const pool = createRoundStartEffectPool(parent, palette, "static")
    expect(pool.motes.length).toBe(0)
    expect(parent.children.length).toBe(0)
    pool.destroy()
  })

  it("burst makes at least one mote visible at (x, y)", () => {
    const parent = new Container()
    const pool = createRoundStartEffectPool(parent, palette, "low")
    pool.burst(120, 340)
    const visible = pool.motes.filter((mote) => mote.gfx.visible)
    expect(visible.length).toBeGreaterThanOrEqual(1)
    const mote = visible[0]
    expect(mote).toBeDefined()
    expect(mote!.gfx.visible).toBe(true)
    expect(mote!.gfx.position.x).toBe(120)
    expect(mote!.gfx.position.y).toBe(340)
    pool.destroy()
  })

  it("update after lifetime recycles motes to visible false", () => {
    const parent = new Container()
    const pool = createRoundStartEffectPool(parent, palette, "low")
    pool.burst(10, 20)
    expect(pool.motes.some((mote) => mote.gfx.visible)).toBe(true)
    pool.update(LIFETIME_MS)
    expect(pool.motes.every((mote) => mote.gfx.visible === false)).toBe(true)
    pool.destroy()
  })

  it("destroy calls gfx.destroy and leaves the parent empty", () => {
    const parent = new Container()
    const pool = createRoundStartEffectPool(parent, palette, "low")
    expect(parent.children.length).toBeGreaterThan(0)
    const spies = pool.motes.map((mote) => vi.spyOn(mote.gfx, "destroy"))
    pool.destroy()
    for (const spy of spies) {
      expect(spy).toHaveBeenCalled()
    }
    expect(parent.children.length).toBe(0)
  })
})
