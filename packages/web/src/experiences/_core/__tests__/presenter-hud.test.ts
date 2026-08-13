/**
 * Tests for HUD factory functions — createGardenHudEntries, createDeepSeaHudEntries,
 * createPyramidHudEntries with progress calculation.
 */

import { describe, expect, it } from "vitest"
import {
  createGardenHudEntries,
  createDeepSeaHudEntries,
  createPyramidHudEntries,
  type HudEntry,
} from "../presenter-hud"

describe("createGardenHudEntries", () => {
  it("maps teams to HudEntry with growth stage as value", () => {
    const teams = [
      { name: "Team A", growthStage: 3 },
      { name: "Team B", growthStage: 5 },
    ]
    const entries = createGardenHudEntries(teams)

    expect(entries).toHaveLength(2)
    // Note: sorted by growth stage descending, so Team B (5) comes first
    expect(entries[0]).toMatchObject({
      label: "Team B",
      value: 5,
      id: "Team B",
    })
    expect(entries[1]).toMatchObject({
      label: "Team A",
      value: 3,
      id: "Team A",
    })
  })

  it("sorts teams by growth stage descending", () => {
    const teams = [
      { name: "Slow", growthStage: 1 },
      { name: "Fast", growthStage: 5 },
      { name: "Medium", growthStage: 3 },
    ]
    const entries = createGardenHudEntries(teams)

    expect(entries[0]!.label).toBe("Fast")
    expect(entries[1]!.label).toBe("Medium")
    expect(entries[2]!.label).toBe("Slow")
  })
})

describe("createDeepSeaHudEntries", () => {
  it("maps players to HudEntry with rank and progress", () => {
    const players = [
      { id: "p1", name: "Alice", rank: 1, score: 100, progress: 0.5 },
      { id: "p2", name: "Bob", rank: 2, score: 80, progress: 0.3 },
    ]
    const entries = createDeepSeaHudEntries(players)

    expect(entries).toHaveLength(2)
    // Sorted by rank ascending, so rank 1 comes first
    expect(entries[0]).toMatchObject({
      label: "Alice",
      value: 1,
      score: 100,
      progress: 50,
    })
    expect(entries[1]).toMatchObject({
      label: "Bob",
      value: 2,
      score: 80,
      progress: 30,
    })
  })

  it("converts progress fraction to percent", () => {
    const players = [
      { id: "p1", name: "Player", rank: 1, progress: 0.75 },
    ]
    const entries = createDeepSeaHudEntries(players)

    expect(entries[0]!.progress).toBe(75)
  })

  it("handles missing progress gracefully", () => {
    const players = [
      { id: "p1", name: "Player", rank: 1, score: 100 },
    ]
    const entries = createDeepSeaHudEntries(players)

    expect(entries[0]!.progress).toBeUndefined()
  })

  it("sorts players by rank ascending", () => {
    const players = [
      { id: "p1", name: "Third", rank: 3 },
      { id: "p2", name: "First", rank: 1 },
      { id: "p3", name: "Second", rank: 2 },
    ]
    const entries = createDeepSeaHudEntries(players)

    expect(entries[0]!.label).toBe("First")
    expect(entries[1]!.label).toBe("Second")
    expect(entries[2]!.label).toBe("Third")
  })
})

describe("createPyramidHudEntries", () => {
  it("maps teams to HudEntry with steps climbed as value", () => {
    const teams = [
      { name: "Team A", stepsClimbed: 5 },
      { name: "Team B", stepsClimbed: 3 },
    ]
    const entries = createPyramidHudEntries(teams, 20)

    expect(entries).toHaveLength(2)
    // Sorted by steps descending, so Team A (5) comes first
    expect(entries[0]).toMatchObject({
      label: "Team A",
      value: 5,
      id: "Team A",
    })
    expect(entries[1]).toMatchObject({
      label: "Team B",
      value: 3,
      id: "Team B",
    })
  })

  it("calculates progress as percent of total steps", () => {
    const teams = [{ name: "Team A", stepsClimbed: 10 }]
    const entries = createPyramidHudEntries(teams, 20)

    expect(entries[0]!.progress).toBe(50)
  })

  it("rounds progress to nearest integer", () => {
    const teams = [{ name: "Team A", stepsClimbed: 7 }]
    const entries = createPyramidHudEntries(teams, 20)

    // 7/20 = 0.35 = 35%
    expect(entries[0]!.progress).toBe(35)
  })

  it("handles zero steps climbed", () => {
    const teams = [{ name: "Team A", stepsClimbed: 0 }]
    const entries = createPyramidHudEntries(teams, 20)

    expect(entries[0]!.progress).toBe(0)
  })

  it("handles full climb (all steps climbed)", () => {
    const teams = [{ name: "Team A", stepsClimbed: 20 }]
    const entries = createPyramidHudEntries(teams, 20)

    expect(entries[0]!.progress).toBe(100)
  })

  it("handles missing stepCount parameter", () => {
    const teams = [{ name: "Team A", stepsClimbed: 10 }]
    const entries = createPyramidHudEntries(teams)

    expect(entries[0]!.progress).toBeUndefined()
  })

  it("handles zero stepCount gracefully", () => {
    const teams = [{ name: "Team A", stepsClimbed: 10 }]
    const entries = createPyramidHudEntries(teams, 0)

    expect(entries[0]!.progress).toBeUndefined()
  })

  it("handles negative stepCount gracefully", () => {
    const teams = [{ name: "Team A", stepsClimbed: 10 }]
    const entries = createPyramidHudEntries(teams, -5)

    expect(entries[0]!.progress).toBeUndefined()
  })

  it("sorts teams by steps climbed descending", () => {
    const teams = [
      { name: "Slow", stepsClimbed: 2 },
      { name: "Fast", stepsClimbed: 15 },
      { name: "Medium", stepsClimbed: 8 },
    ]
    const entries = createPyramidHudEntries(teams, 20)

    expect(entries[0]!.label).toBe("Fast")
    expect(entries[1]!.label).toBe("Medium")
    expect(entries[2]!.label).toBe("Slow")
  })

  it("maintains team identity with id field", () => {
    const teams = [{ name: "Team A", stepsClimbed: 5 }]
    const entries = createPyramidHudEntries(teams, 20)

    expect(entries[0]!.id).toBe("Team A")
  })

  it("processes multiple teams with different progress", () => {
    const teams = [
      { name: "Team A", stepsClimbed: 5 },
      { name: "Team B", stepsClimbed: 15 },
      { name: "Team C", stepsClimbed: 10 },
    ]
    const entries = createPyramidHudEntries(teams, 20)

    const sorted = entries.map((e) => [e.label, e.progress])
    expect(sorted).toEqual([
      ["Team B", 75],
      ["Team C", 50],
      ["Team A", 25],
    ])
  })
})
