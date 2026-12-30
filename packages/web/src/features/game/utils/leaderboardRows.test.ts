import type { Player } from "@razzoozle/common/types/game"
import { describe, expect, it } from "vitest"
import { leaderboardRows } from "./leaderboardRows"

const players = (...points: number[]): Player[] =>
  points.map((value, i) => ({
    id: String(i), clientId: String(i), connected: true, username: `Kind ${i + 1}`, points: value, streak: 0,
  }))
const distinct = (count: number) => players(...Array.from({ length: count }, (_, i) => 5000 - i * 100))

describe("leaderboardRows", () => {
  it.each([
    ["24 different places", distinct(24), 5, 19],
    ["two on place five", players(900, 800, 700, 600, 500, 500, 400), 6, 1],
    ["four on place five, the most that fit", players(900, 800, 700, 600, 500, 500, 500, 500, 400), 8, 1],
    ["five on place five", players(900, 800, 700, 600, 500, 500, 500, 500, 500), 5, 4],
    ["24 without points", players(...Array<number>(24).fill(0)), 5, 19],
    ["three people", distinct(3), 3, 0],
    ["nobody", [], 0, 0],
  ])("best five: %s", (_, list, shown, hidden) => {
    const result = leaderboardRows(list, "top5")
    expect(result.rows).toEqual(list.slice(0, shown))
    expect(result.hidden).toBe(hidden)
  })

  // Servers before 10.0 send no view.
  it.each(["all", undefined] as const)("shows the whole class for %s", (view) => {
    const list = distinct(24)
    expect(leaderboardRows(list, view)).toEqual({ rows: list, hidden: 0 })
  })
})
