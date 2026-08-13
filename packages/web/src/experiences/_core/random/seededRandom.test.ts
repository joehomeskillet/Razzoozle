import { describe, expect, it } from "vitest"
import { createSeededRandom } from "./seededRandom"

describe("createSeededRandom (CORE-2: Deterministic Mulberry32 PRNG)", () => {
  it("produces deterministic identical sequences for the same seed", () => {
    const rng1 = createSeededRandom(12345)
    const rng2 = createSeededRandom(12345)

    const sequence1 = Array.from({ length: 50 }, () => rng1.next())
    const sequence2 = Array.from({ length: 50 }, () => rng2.next())

    expect(sequence1).toEqual(sequence2)
  })

  it("produces different sequences for different seeds", () => {
    const rng1 = createSeededRandom(111)
    const rng2 = createSeededRandom(222)

    const sequence1 = Array.from({ length: 50 }, () => rng1.next())
    const sequence2 = Array.from({ length: 50 }, () => rng2.next())

    expect(sequence1).not.toEqual(sequence2)
  })

  it("next() returns values in [0, 1)", () => {
    const rng = createSeededRandom(42)

    for (let i = 0; i < 1000; i++) {
      const val = rng.next()
      expect(val).toBeGreaterThanOrEqual(0)
      expect(val).toBeLessThan(1)
    }
  })

  it("handles seed 0 by using default seed (0xc0ffee)", () => {
    const rng0 = createSeededRandom(0)
    const sequence0 = Array.from({ length: 20 }, () => rng0.next())

    // Should produce non-trivial sequence (not all zeros or NaN)
    expect(sequence0.some((v) => v > 0)).toBe(true)
    expect(sequence0.every((v) => !isNaN(v))).toBe(true)
  })

  it("range(min, max) returns values in [min, max)", () => {
    const rng = createSeededRandom(999)
    const min = 10
    const max = 20

    for (let i = 0; i < 100; i++) {
      const val = rng.range(min, max)
      expect(val).toBeGreaterThanOrEqual(min)
      expect(val).toBeLessThan(max)
    }
  })

  it("range() handles max <= min by returning min", () => {
    const rng = createSeededRandom(111)

    expect(rng.range(10, 10)).toBe(10)
    expect(rng.range(20, 10)).toBe(20)
    expect(rng.range(5.5, 5.5)).toBe(5.5)
  })

  it("rangeInt(min, max) returns integers in [min, max] (inclusive both ends)", () => {
    const rng = createSeededRandom(2024)
    const min = 1
    const max = 6

    const results = new Set<number>()
    for (let i = 0; i < 100; i++) {
      const val = rng.rangeInt(min, max)
      expect(Number.isInteger(val)).toBe(true)
      expect(val).toBeGreaterThanOrEqual(min)
      expect(val).toBeLessThanOrEqual(max)
      results.add(val)
    }

    // Should produce values across the range (for 1-6 die roll, likely all)
    expect(results.size).toBeGreaterThan(1)
  })

  it("rangeInt() handles max <= min by returning floor(min)", () => {
    const rng = createSeededRandom(333)

    expect(rng.rangeInt(10, 10)).toBe(10)
    expect(rng.rangeInt(20, 10)).toBe(20)
    expect(rng.rangeInt(5.7, 5.2)).toBe(5)
  })

  it("signed() returns values in [-1, 1]", () => {
    const rng = createSeededRandom(555)

    for (let i = 0; i < 100; i++) {
      const val = rng.signed()
      expect(val).toBeGreaterThanOrEqual(-1)
      expect(val).toBeLessThanOrEqual(1)
    }
  })

  it("signed(0) produces unbiased distribution around [-1, 1]", () => {
    const rng = createSeededRandom(666)
    const values = Array.from({ length: 500 }, () => rng.signed(0))

    const mean = values.reduce((a, b) => a + b, 0) / values.length
    // Mean should be close to 0 (unbiased)
    expect(Math.abs(mean)).toBeLessThan(0.2)
  })

  it("signed(bias=1) skews result toward +1", () => {
    const rng = createSeededRandom(777)
    const values = Array.from({ length: 100 }, () => rng.signed(1))

    const mean = values.reduce((a, b) => a + b, 0) / values.length
    // With positive bias, mean should be positive
    expect(mean).toBeGreaterThan(0)
  })

  it("signed(bias=-1) skews result toward -1", () => {
    const rng = createSeededRandom(888)
    const values = Array.from({ length: 100 }, () => rng.signed(-1))

    const mean = values.reduce((a, b) => a + b, 0) / values.length
    // With negative bias, mean should be negative
    expect(mean).toBeLessThan(0)
  })

  it("signed() clamps bias to [-1, 1]", () => {
    const rng1 = createSeededRandom(999)
    const rng2 = createSeededRandom(999)

    // bias=2 should clamp to 1
    const val1 = rng1.signed(2)
    // bias=1 should stay 1
    const val2 = rng2.signed(1)
    expect(val1).toBe(val2)

    const rng3 = createSeededRandom(1000)
    const rng4 = createSeededRandom(1000)

    // bias=-2 should clamp to -1
    const val3 = rng3.signed(-2)
    // bias=-1 should stay -1
    const val4 = rng4.signed(-1)
    expect(val3).toBe(val4)
  })

  it("state property reflects current internal state", () => {
    const rng = createSeededRandom(2023)
    const state1 = rng.state

    rng.next()
    const state2 = rng.state

    // After calling next(), state should change
    expect(state2).not.toBe(state1)
    expect(typeof state2).toBe("number")
  })

  it("state is read-only (throws TypeError in strict mode)", () => {
    const rng = createSeededRandom(2023)
    const originalState = rng.state

    // In strict mode (ES modules), attempting to set a read-only property throws TypeError
    expect(() => {
      // @ts-expect-error - Testing that state is read-only
      rng.state = 9999
    }).toThrow(TypeError)

    // Verify state was not changed
    expect(rng.state).toBe(originalState)
  })

  it("long sequences remain deterministic for same seed", () => {
    const rng1 = createSeededRandom(777123)
    const rng2 = createSeededRandom(777123)

    const len = 5000
    for (let i = 0; i < len; i++) {
      const v1 = rng1.next()
      const v2 = rng2.next()
      expect(v1).toBe(v2)
    }
  })

  it("produces no NaN or Infinity values", () => {
    const rng = createSeededRandom(123456)

    for (let i = 0; i < 1000; i++) {
      expect(isFinite(rng.next())).toBe(true)
      expect(isFinite(rng.range(-100, 100))).toBe(true)
      expect(isFinite(rng.rangeInt(-100, 100))).toBe(true)
      expect(isFinite(rng.signed())).toBe(true)
    }
  })

  it("edge case: rangeInt with fractional inputs rounds correctly", () => {
    const rng = createSeededRandom(500)

    // rangeInt(2.7, 5.3) should treat as rangeInt(2.7, 5.3)
    // and return int in correct range
    const val1 = rng.rangeInt(2.7, 5.3)
    expect(Number.isInteger(val1)).toBe(true)
    expect(val1).toBeGreaterThanOrEqual(2)
    expect(val1).toBeLessThanOrEqual(5)

    const val2 = rng.rangeInt(-0.5, 0.5)
    expect(Number.isInteger(val2)).toBe(true)
  })

  it("multiple instances with same seed maintain independence after first call", () => {
    const rng1 = createSeededRandom(312)
    const rng2 = createSeededRandom(312)

    // Both start identically
    expect(rng1.next()).toBe(rng2.next())

    // After one advances, they diverge
    rng1.next()
    const next1 = rng1.next()
    const next2 = rng2.next()

    expect(next1).not.toBe(next2)
  })

  it("default seed (0xc0ffee) produces valid sequence", () => {
    const rng = createSeededRandom(0)
    const sequence = Array.from({ length: 100 }, () => rng.next())

    expect(sequence.length).toBe(100)
    expect(sequence.every((v) => v >= 0 && v < 1)).toBe(true)
    expect(sequence.some((v) => v > 0)).toBe(true)
  })
})
