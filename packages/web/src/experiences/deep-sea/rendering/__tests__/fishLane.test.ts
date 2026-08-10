/**
 * fishLane.ts contract tests — pure lane math (hybrid position model).
 */
import { describe, expect, it } from "vitest"

import {
  laneSeed,
  laneYForPlayer,
  LANE_BAND_MAX,
  LANE_BAND_MIN,
  raceXForProgress,
  RACE_X_MAX,
  RACE_X_MIN,
  worldXForProgress,
  worldWidth,
  WORLD_INTRO_PAD,
  WORLD_SECTION_WIDTH,
  WORLD_FINISH_PAD,
} from "../fishLane"

describe("laneSeed", () => {
  it("is a deterministic 32-bit hash of the playerId", () => {
    expect(laneSeed("player-1")).toBe(laneSeed("player-1"))
    expect(laneSeed("player-1")).not.toBe(laneSeed("player-2"))
    expect(Number.isInteger(laneSeed("player-1"))).toBe(true)
    expect(laneSeed("player-1")).toBeGreaterThanOrEqual(0)
  })
})

describe("laneYForPlayer", () => {
  it("returns an identical Y across repeated calls for the same playerId", () => {
    const first = laneYForPlayer("alice")
    const second = laneYForPlayer("alice")
    expect(second).toBe(first)
  })

  it("is independent of join order (same id -> same lane regardless of when it's queried)", () => {
    const before = laneYForPlayer("zeta")
    laneYForPlayer("alpha")
    laneYForPlayer("beta")
    const after = laneYForPlayer("zeta")
    expect(after).toBe(before)
  })

  it("keeps every lane inside [LANE_BAND_MIN, LANE_BAND_MAX]", () => {
    const ids = ["alice", "bob", "carol", "dave", "erin", "frank", "grace", "heidi"]
    for (const id of ids) {
      const y = laneYForPlayer(id)
      expect(y).toBeGreaterThanOrEqual(LANE_BAND_MIN)
      expect(y).toBeLessThanOrEqual(LANE_BAND_MAX)
    }
  })

  it("spreads distinct playerIds across the lane band (not all collapsed to one value)", () => {
    const ids = ["alice", "bob", "carol", "dave", "erin", "frank", "grace", "heidi"]
    const values = ids.map((id) => laneYForPlayer(id))
    const unique = new Set(values.map((v) => v.toFixed(6)))
    expect(unique.size).toBeGreaterThan(1)
  })
})

describe("raceXForProgress", () => {
  it("clamps progress below 0 to RACE_X_MIN", () => {
    expect(raceXForProgress(-0.5)).toBe(RACE_X_MIN)
    expect(raceXForProgress(-100)).toBe(RACE_X_MIN)
  })

  it("clamps progress above 1 to RACE_X_MAX", () => {
    expect(raceXForProgress(1.5)).toBe(RACE_X_MAX)
    expect(raceXForProgress(100)).toBe(RACE_X_MAX)
  })

  it("hits the margins exactly at progress 0 and 1", () => {
    expect(raceXForProgress(0)).toBe(RACE_X_MIN)
    expect(raceXForProgress(1)).toBe(RACE_X_MAX)
  })

  it("is linear and monotonic between the margins", () => {
    expect(raceXForProgress(0.5)).toBeCloseTo((RACE_X_MIN + RACE_X_MAX) / 2, 6)
    expect(raceXForProgress(0.75)).toBeGreaterThan(raceXForProgress(0.25))
  })
})

describe("worldWidth", () => {
  it("calculates world width as INTRO_PAD + questionCount·SECTION_WIDTH + FINISH_PAD", () => {
    const width12 = worldWidth(12)
    const width17 = worldWidth(17)

    expect(width12).toBe(WORLD_INTRO_PAD + 12 * WORLD_SECTION_WIDTH + WORLD_FINISH_PAD)
    expect(width17).toBe(WORLD_INTRO_PAD + 17 * WORLD_SECTION_WIDTH + WORLD_FINISH_PAD)
  })

  it("returns ~18400 px for 12 questions", () => {
    expect(worldWidth(12)).toBeCloseTo(18400, 0)
  })

  it("returns ~25600 px for 17 questions", () => {
    expect(worldWidth(17)).toBeCloseTo(25600, 0)
  })

  it("increases monotonically with question count", () => {
    expect(worldWidth(10)).toBeLessThan(worldWidth(11))
    expect(worldWidth(15)).toBeLessThan(worldWidth(16))
  })

  it("grows by exactly SECTION_WIDTH per additional question", () => {
    const w10 = worldWidth(10)
    const w11 = worldWidth(11)
    expect(w11 - w10).toBe(WORLD_SECTION_WIDTH)
  })
})

describe("worldXForProgress", () => {
  it("clamps progress below 0 to WORLD_INTRO_PAD", () => {
    expect(worldXForProgress(-0.5, 12)).toBe(WORLD_INTRO_PAD)
    expect(worldXForProgress(-100, 17)).toBe(WORLD_INTRO_PAD)
  })

  it("clamps progress above 1 to (INTRO_PAD + questionCount·SECTION_WIDTH)", () => {
    const x12_high = worldXForProgress(1.5, 12)
    const x12_end = WORLD_INTRO_PAD + 12 * WORLD_SECTION_WIDTH

    expect(x12_high).toBe(x12_end)

    const x17_high = worldXForProgress(100, 17)
    const x17_end = WORLD_INTRO_PAD + 17 * WORLD_SECTION_WIDTH

    expect(x17_high).toBe(x17_end)
  })

  it("hits boundaries exactly at progress 0 and 1", () => {
    const x12_0 = worldXForProgress(0, 12)
    const x12_1 = worldXForProgress(1, 12)
    const x17_0 = worldXForProgress(0, 17)
    const x17_1 = worldXForProgress(1, 17)

    expect(x12_0).toBe(WORLD_INTRO_PAD)
    expect(x12_1).toBe(WORLD_INTRO_PAD + 12 * WORLD_SECTION_WIDTH)
    expect(x17_0).toBe(WORLD_INTRO_PAD)
    expect(x17_1).toBe(WORLD_INTRO_PAD + 17 * WORLD_SECTION_WIDTH)
  })

  it("is linear and monotonic between boundaries", () => {
    const x12_25 = worldXForProgress(0.25, 12)
    const x12_50 = worldXForProgress(0.5, 12)
    const x12_75 = worldXForProgress(0.75, 12)

    expect(x12_50).toBeCloseTo((WORLD_INTRO_PAD + (WORLD_INTRO_PAD + 12 * WORLD_SECTION_WIDTH)) / 2, 6)
    expect(x12_25).toBeLessThan(x12_50)
    expect(x12_50).toBeLessThan(x12_75)
  })

  it("produces different ranges for different question counts", () => {
    const range12 = worldXForProgress(1, 12) - worldXForProgress(0, 12)
    const range17 = worldXForProgress(1, 17) - worldXForProgress(0, 17)

    expect(range12).toBe(12 * WORLD_SECTION_WIDTH)
    expect(range17).toBe(17 * WORLD_SECTION_WIDTH)
    expect(range12).toBeLessThan(range17)
  })

  it("maintains monotonic ranking: higher progress → further right", () => {
    const p_low = 0.3
    const p_mid = 0.5
    const p_high = 0.7

    const x_low = worldXForProgress(p_low, 12)
    const x_mid = worldXForProgress(p_mid, 12)
    const x_high = worldXForProgress(p_high, 12)

    expect(x_low).toBeLessThan(x_mid)
    expect(x_mid).toBeLessThan(x_high)
  })
})
