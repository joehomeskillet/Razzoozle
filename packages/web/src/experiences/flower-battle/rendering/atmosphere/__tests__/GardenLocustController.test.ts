/**
 * Garden locust-swarm controller tests (debuff visual).
 *
 * Written contract-first against
 * docs/sdd/flower-battle-locust-swarm-contract.md (Teil B) while
 * GardenLocustController.ts is implemented in parallel by another worker.
 * Until that module lands, this file is expected to fail to compile/run —
 * that is reported, not treated as a bug in the tests.
 *
 * Verifies:
 *   - attack() spawns visible locusts over the target bed.
 *   - intensity scales how many locusts appear.
 *   - release() dissolves the swarm back to nothing.
 *   - locusts fly desynchronized (position and phase diverge across ticks).
 *   - repeated attack() calls never grow the pool (fixed-size recycling).
 *   - reducedMotion keeps the swarm visible but frozen in place.
 *   - a given seed reproduces the same flight; a different seed diverges.
 *   - destroy() empties the pool and frees baked textures.
 */

import { Container, Sprite, Texture } from "pixi.js"
import { describe, expect, it } from "vitest"

import { GardenLocustController } from "../GardenLocustController"

function activeLocusts(container: Container): Sprite[] {
  return (container.children as Sprite[]).filter(
    (s) => s.visible && (s.label?.startsWith("locust-body-") ?? false),
  )
}

function makeController(
  overrides: Partial<{
    bodyTint: number
    wingTint: number
    reducedMotion: boolean
    seed: number
  }> = {},
) {
  const container = new Container()
  const c = new GardenLocustController({
    container,
    bodyTint: 0x5a6b3c,
    wingTint: 0xcfd9b0,
    ...overrides,
  })
  return { c, container }
}

/** Runs `count` update ticks of `dtMs` each — never a real timer. */
function tick(c: { update(dtMs: number): void }, count: number, dtMs: number): void {
  for (let i = 0; i < count; i += 1) c.update(dtMs)
}

function closeEnough(a: number, b: number, epsilon = 1e-6): boolean {
  return Math.abs(a - b) < epsilon
}

describe("GardenLocustController", () => {
  it("constructor pre-populates the pool onto the given container, all inactive", () => {
    const { container } = makeController()
    expect(container.children.length).toBeGreaterThan(0)
    expect(activeLocusts(container).length).toBe(0)
  })

  it("attack() makes locusts visible over the target bed", () => {
    const { c, container } = makeController()
    expect(activeLocusts(container).length).toBe(0)
    c.attack(200, 150, 1)
    tick(c, 5, 50) // small warm-up in case entry is animated in, not instant
    expect(activeLocusts(container).length).toBeGreaterThan(0)
    c.destroy()
  })

  it("intensity scales the number of locusts (lower intensity → fewer animals)", () => {
    const { c: full, container: fullContainer } = makeController({
      seed: 0x10c057,
    })
    full.attack(0, 0, 1)
    tick(full, 5, 50)
    const fullCount = activeLocusts(fullContainer).length
    full.destroy()

    const { c: small, container: smallContainer } = makeController({
      seed: 0x10c057,
    })
    small.attack(0, 0, 0.25)
    tick(small, 5, 50)
    const smallCount = activeLocusts(smallContainer).length
    small.destroy()

    expect(fullCount).toBeGreaterThan(0)
    expect(smallCount).toBeGreaterThan(0)
    expect(smallCount).toBeLessThan(fullCount)
  })

  it("releases the same attack after layout changes without clearing a later swarm", () => {
    const { c, container } = makeController()
    const first = c.attack(230, 100)
    c.moveAnchor(413, 100)
    c.release(first)
    tick(c, 10, 50)
    expect(activeLocusts(container)).toHaveLength(0)
    c.attack(413, 100)
    c.release(first)
    tick(c, 11, 50)
    expect(activeLocusts(container).length).toBeGreaterThan(0)
    c.destroy()
  })

  it("release() dissolves the swarm back to nothing", () => {
    const { c, container } = makeController()
    const attack = c.attack(150, 100, 1)
    tick(c, 5, 50)
    expect(activeLocusts(container).length).toBeGreaterThan(0)

    c.release(attack)
    // 15 s budget — generous headroom for any dissolve/fly-off duration.
    tick(c, 300, 50)
    expect(activeLocusts(container).length).toBe(0)
    c.destroy()
  })

  it("locusts do not fly in lockstep — position and phase diverge across ticks", () => {
    const { c, container } = makeController({
      seed: 0x1eaf,
      bodyTint: 0x445522,
      wingTint: 0xaabbcc,
    })
    c.attack(300, 200, 1)
    tick(c, 5, 50)
    const active = activeLocusts(container)
    expect(active.length).toBeGreaterThanOrEqual(2)
    const a = active[0]!
    const b = active[1]!

    tick(c, 20, 50) // 1 s of flight
    const posA2 = { x: a.x, y: a.y }
    const posB2 = { x: b.x, y: b.y }

    tick(c, 20, 50) // another 1 s
    const posA3 = { x: a.x, y: a.y }
    const posB3 = { x: b.x, y: b.y }

    // Position: the two animals are not glued to the same spot.
    const samePosition =
      closeEnough(posA2.x, posB2.x) && closeEnough(posA2.y, posB2.y)
    expect(samePosition).toBe(false)

    // Phase: if they moved in lockstep, their per-tick displacement
    // vectors over the same simulated window would be identical.
    // Unsynced circling gives each animal a different velocity vector
    // at the same simulated moment.
    const deltaA = { x: posA3.x - posA2.x, y: posA3.y - posA2.y }
    const deltaB = { x: posB3.x - posB2.x, y: posB3.y - posB2.y }
    const sameDelta = closeEnough(deltaA.x, deltaB.x) && closeEnough(deltaA.y, deltaB.y)
    expect(sameDelta).toBe(false)

    c.destroy()
  })

  it("repeated attack() calls never grow the pool (fixed-size recycling)", () => {
    const { c, container } = makeController()
    c.attack(10, 10, 1)
    const poolSize = container.children.length
    expect(poolSize).toBeGreaterThan(0)
    for (let i = 0; i < 8; i += 1) {
      c.attack(i * 20, i * 15, 1)
      tick(c, 5, 50)
      expect(container.children.length).toBe(poolSize)
    }
    c.destroy()
  })

  it("reducedMotion: swarm is visible immediately but does not move over time", () => {
    const { c, container } = makeController({ reducedMotion: true })
    c.attack(120, 80, 1)
    const active = activeLocusts(container)
    expect(active.length).toBeGreaterThan(0)

    const before = active.map((s) => ({ x: s.x, y: s.y }))
    tick(c, 50, 100) // 5 s — plenty of time for circling to show up if not gated
    const after = activeLocusts(container).map((s) => ({ x: s.x, y: s.y }))

    expect(after.length).toBe(before.length)
    for (let i = 0; i < before.length; i += 1) {
      expect(after[i]!.x).toBeCloseTo(before[i]!.x, 9)
      expect(after[i]!.y).toBeCloseTo(before[i]!.y, 9)
    }
    c.destroy()
  })

  it("seeded determinism: same seed reproduces the same flight, different seed diverges", () => {
    function sample(seed: number): Array<{ x: number; y: number }> {
      const { c, container } = makeController({ seed })
      c.attack(250, 180, 1)
      tick(c, 15, 50)
      const positions = activeLocusts(container).map((s) => ({ x: s.x, y: s.y }))
      c.destroy()
      return positions
    }

    const runA1 = sample(0x51ee0)
    const runA2 = sample(0x51ee0)
    expect(runA1.length).toBeGreaterThan(0)
    expect(runA1.length).toBe(runA2.length)
    for (let i = 0; i < runA1.length; i += 1) {
      expect(runA1[i]!.x).toBeCloseTo(runA2[i]!.x, 5)
      expect(runA1[i]!.y).toBeCloseTo(runA2[i]!.y, 5)
    }

    const runB = sample(0x99999)
    const diverges = runB.some(
      (p, i) => !closeEnough(p.x, runA1[i]!.x) || !closeEnough(p.y, runA1[i]!.y),
    )
    expect(diverges).toBe(true)
  })

  it("destroy() empties the pool, detaches sprites, and frees baked textures", () => {
    const { c, container } = makeController()
    c.attack(50, 50, 1)
    tick(c, 5, 50)

    const textures = new Set(
      (container.children as Sprite[])
        .map((s) => s.texture)
        .filter((t) => t !== Texture.WHITE),
    )
    expect(textures.size).toBeGreaterThan(0)
    for (const t of textures) expect(t.destroyed).toBe(false)

    c.destroy()
    expect(container.children.length).toBe(0)
    for (const t of textures) expect(t.destroyed).toBe(true)

    // destroy() is idempotent
    expect(() => c.destroy()).not.toThrow()
  })
})
