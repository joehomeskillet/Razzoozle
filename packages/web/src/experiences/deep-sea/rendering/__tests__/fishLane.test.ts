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
