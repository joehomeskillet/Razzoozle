import { describe, expect, it, vi } from "vitest"

import { detectDisappearedEffects } from "./useEffectAfterglow"
import type { FlowerBattleActiveEffect } from "./FlowerBattlePlayerStatus"

describe("detectDisappearedEffects", () => {
  it("returns empty set when no effects disappear", () => {
    const prev = ["acid_rain", "sunbeam"] as const
    const current = ["acid_rain", "sunbeam"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.size).toBe(0)
  })

  it("detects a single disappeared effect", () => {
    const prev = ["acid_rain", "sunbeam"] as const
    const current = ["sunbeam"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.has("acid_rain")).toBe(true)
    expect(result.size).toBe(1)
  })

  it("detects multiple disappeared effects", () => {
    const prev = ["acid_rain", "sunbeam", "umbrella_shield", "locust_swarm"] as const
    const current = ["umbrella_shield"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.has("acid_rain")).toBe(true)
    expect(result.has("sunbeam")).toBe(true)
    expect(result.has("locust_swarm")).toBe(true)
    expect(result.has("umbrella_shield")).toBe(false)
    expect(result.size).toBe(3)
  })

  it("handles case where all effects disappear", () => {
    const prev = ["acid_rain", "sunbeam"] as const
    const current = [] as FlowerBattleActiveEffect[]
    const result = detectDisappearedEffects(prev, current)
    expect(result.has("acid_rain")).toBe(true)
    expect(result.has("sunbeam")).toBe(true)
    expect(result.size).toBe(2)
  })

  it("handles case where previous was empty", () => {
    const prev = [] as FlowerBattleActiveEffect[]
    const current = ["acid_rain"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.size).toBe(0)
  })

  it("ignores new effects (only detects disappearances)", () => {
    const prev = ["acid_rain"] as const
    const current = ["acid_rain", "sunbeam", "locust_swarm"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.size).toBe(0)
  })

  it("handles same effects in different order", () => {
    const prev = ["locust_swarm", "acid_rain"] as const
    const current = ["acid_rain", "locust_swarm"] as const
    const result = detectDisappearedEffects(prev, current)
    expect(result.size).toBe(0)
  })
})
