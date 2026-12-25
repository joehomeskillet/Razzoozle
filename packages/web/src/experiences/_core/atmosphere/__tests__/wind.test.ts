/**
 * Wind sampler + envelope + sample determinism tests.
 * Byte-identical sequences with identical seeds (CORE-7 contract, pyr-p4-e).
 */

import { describe, expect, it } from "vitest"
import { createSeededRandom } from "../../random"

import {
  computeGustEnvelope,
  computeWindSample,
  createWindSampler,
} from "../wind"

describe("computeGustEnvelope", () => {
  it("returns 0 before the gust starts", () => {
    expect(computeGustEnvelope(-5, 600, 100, 1600)).toBe(0)
  })

  it("ramps from 0 → 1 across the configured ramp duration", () => {
    expect(computeGustEnvelope(0, 600, 100, 1600)).toBe(0)
    expect(computeGustEnvelope(300, 600, 100, 1600)).toBeCloseTo(0.5, 5)
    expect(computeGustEnvelope(600, 600, 100, 1600)).toBeCloseTo(1, 5)
  })

  it("holds the peak for exactly the peak window", () => {
    expect(computeGustEnvelope(650, 600, 100, 1600)).toBeCloseTo(1, 5)
    expect(computeGustEnvelope(699, 600, 100, 1600)).toBeCloseTo(1, 5)
    expect(computeGustEnvelope(700, 600, 100, 1600)).toBeCloseTo(1, 5)
  })

  it("decays linearly from 1 → 0 across the decay window", () => {
    expect(computeGustEnvelope(700, 600, 100, 1600)).toBeCloseTo(1, 5)
    expect(computeGustEnvelope(1500, 600, 100, 1600)).toBeCloseTo(0.5, 5)
    expect(computeGustEnvelope(2300, 600, 100, 1600)).toBeCloseTo(0, 5)
  })

  it("returns 0 after the gust finishes", () => {
    expect(computeGustEnvelope(5000, 600, 100, 1600)).toBe(0)
  })
})

describe("computeWindSample", () => {
  it("returns a value in [-1, 1] for arbitrary inputs", () => {
    for (let i = 0; i < 200; i += 1) {
      const v = computeWindSample(i * 0.1, 1.3, 0.7, 0.5)
      expect(v).toBeGreaterThanOrEqual(-1)
      expect(v).toBeLessThanOrEqual(1)
    }
  })

  it("clamps the gust contribution so the result never exceeds 1", () => {
    const v = computeWindSample(Math.PI / 2 / 0.55, 0, 0, 1)
    expect(v).toBeCloseTo(1, 5)
  })

  it("clamps to -1 for fully negative inputs", () => {
    const v = computeWindSample(-Math.PI / 2 / 0.55, 0, 0, -1)
    expect(v).toBeCloseTo(-1, 5)
  })

  it("is deterministic for identical inputs", () => {
    for (let i = 0; i < 32; i += 1) {
      const a = computeWindSample(i * 0.25, 1.1, 0.4, 0.3)
      const b = computeWindSample(i * 0.25, 1.1, 0.4, 0.3)
      expect(a).toBe(b)
    }
  })
})

describe("Wind Sampler", () => {
  it("produces wind samples in [-1, 1] range", () => {
    const rng = createSeededRandom(42)
    const sampler = createWindSampler({ random: rng })

    for (let tMs = 0; tMs < 5000; tMs += 100) {
      const sample = sampler.sample(tMs)
      expect(sample.dirX).toBeGreaterThanOrEqual(-1)
      expect(sample.dirX).toBeLessThanOrEqual(1)
      expect(sample.strength).toBeGreaterThanOrEqual(0)
      expect(sample.strength).toBeLessThanOrEqual(1)
    }
  })

  it("is deterministic for identical seeds", () => {
    const a = createWindSampler({ random: createSeededRandom(99) })
    const b = createWindSampler({ random: createSeededRandom(99) })

    for (let tMs = 0; tMs < 10000; tMs += 100) {
      const aS = a.sample(tMs)
      const bS = b.sample(tMs)
      expect(aS.dirX).toBe(bS.dirX)
      expect(aS.strength).toBe(bS.strength)
    }
  })

  it("scheduleGust forces the next gust to fire", () => {
    const rng = createSeededRandom(17)
    const sampler = createWindSampler({
      random: rng,
      phase1: 0,
      phase2: 0,
    })

    // Sample for 1 second (calm period)
    for (let tMs = 0; tMs < 1000; tMs += 100) {
      sampler.sample(tMs)
    }

    // Force a gust at tMs=1500
    sampler.scheduleGust(500)
    const beforeGust = sampler.sample(1400)

    // Sample during and after gust
    sampler.sample(1500) // Should trigger gust start
    expect(sampler.sample(1700).dirX).not.toBe(computeWindSample(1.7, 0, 0, 0)) // In the gust
    const afterGust = sampler.sample(4000) // Gust should be over

    // All samples should be in valid range
    expect(beforeGust.strength).toBeGreaterThanOrEqual(0)
    expect(afterGust.strength).toBeGreaterThanOrEqual(0)
  })
})
