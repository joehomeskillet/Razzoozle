/**
 * Particle pool — allocation, activation, and iteration tests.
 */

import { describe, expect, it } from "vitest"
import { createSeededRandom } from "../../random"

import { createParticlePool } from "../particlePool"
import type { ParticleSlot } from "../particlePool"

describe("Particle Pool", () => {
  it("allocates fixed-size slots from quality tiers", () => {
    const rng = createSeededRandom(5)
    const pool = createParticlePool({
      counts: { static: 0, low: 8, high: 16 },
      quality: "high",
      random: rng,
      init: (slot) => {
        slot.x = 0
        slot.y = 0
      },
    })

    expect(pool.slots).toHaveLength(16)
  })

  it("starts all slots inactive", () => {
    const rng = createSeededRandom(5)
    const pool = createParticlePool({
      counts: { static: 0, low: 8, high: 16 },
      quality: "high",
      random: rng,
      init: (slot) => {
        expect(slot.active).toBe(false)
      },
    })

    for (const slot of pool.slots) {
      expect(slot.active).toBe(false)
    }
  })

  it("assigns seeded phases deterministically", () => {
    const a = createSeededRandom(77)
    const b = createSeededRandom(77)

    const poolA = createParticlePool({
      counts: { static: 0, low: 0, high: 4 },
      quality: "high",
      random: a,
      init: () => {},
    })

    const poolB = createParticlePool({
      counts: { static: 0, low: 0, high: 4 },
      quality: "high",
      random: b,
      init: () => {},
    })

    for (let i = 0; i < 4; i += 1) {
      expect(poolA.slots[i].phase).toBe(poolB.slots[i].phase)
    }
  })

  it("forEachActive iterates only active slots", () => {
    const rng = createSeededRandom(8)
    const pool = createParticlePool({
      counts: { static: 0, low: 0, high: 5 },
      quality: "high",
      random: rng,
      init: () => {},
    })

    // Activate some slots
    pool.slots[1].active = true
    pool.slots[3].active = true

    const activeIndices: number[] = []
    pool.forEachActive((slot) => {
      activeIndices.push(pool.slots.indexOf(slot))
    })

    expect(activeIndices).toEqual([1, 3])
  })

  it("allows modification of slot state during forEachActive", () => {
    const rng = createSeededRandom(12)
    const pool = createParticlePool({
      counts: { static: 0, low: 0, high: 3 },
      quality: "high",
      random: rng,
      init: () => {},
    })

    pool.slots[0].active = true
    pool.slots[1].active = true
    pool.slots[2].active = true

    let deactivateCount = 0
    pool.forEachActive((slot) => {
      slot.active = false
      deactivateCount += 1
    })

    expect(deactivateCount).toBe(3)
    for (const slot of pool.slots) {
      expect(slot.active).toBe(false)
    }
  })

  it("stores extensible data in each slot", () => {
    const rng = createSeededRandom(20)
    const pool = createParticlePool({
      counts: { static: 0, low: 0, high: 2 },
      quality: "high",
      random: rng,
      init: (slot, idx) => {
        slot.data.velocityX = idx * 10
        slot.data.velocityY = idx * 20
      },
    })

    expect(pool.slots[0].data.velocityX).toBe(0)
    expect(pool.slots[0].data.velocityY).toBe(0)

    expect(pool.slots[1].data.velocityX).toBe(10)
    expect(pool.slots[1].data.velocityY).toBe(20)
  })

  it("freezes the slots array to prevent external mutation", () => {
    const rng = createSeededRandom(30)
    const pool = createParticlePool({
      counts: { static: 0, low: 0, high: 2 },
      quality: "high",
      random: rng,
      init: () => {},
    })

    expect(() => {
      pool.slots.push({} as ParticleSlot)
    }).toThrow()
  })

  it("handles static quality tier (zero slots)", () => {
    const rng = createSeededRandom(40)
    const pool = createParticlePool({
      counts: { static: 0, low: 0, high: 0 },
      quality: "static",
      random: rng,
      init: () => {},
    })

    expect(pool.slots).toHaveLength(0)
  })

  it("destroy is idempotent", () => {
    const rng = createSeededRandom(50)
    const pool = createParticlePool({
      counts: { static: 0, low: 0, high: 2 },
      quality: "high",
      random: rng,
      init: () => {},
    })

    pool.destroy()
    pool.destroy() // Should not throw
  })
})
