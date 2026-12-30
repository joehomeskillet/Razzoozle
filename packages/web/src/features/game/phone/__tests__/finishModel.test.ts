import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"
import { describe, expect, it } from "vitest"

import { finishKind, teamRows } from "../finishModel"

const step = (teamId: string, n: number): PyramidTeamState => ({
  teamId,
  name: teamId,
  rank: 1,
  score: n,
  step: n,
  delta: 0,
  answeredCount: 1,
  memberCount: 2,
})

describe("finishKind", () => {
  it("finish_kind_cases", () => {
    const game = {
      points: 6480,
      playerCount: 24,
      correct: 10,
      total: 12,
    }
    expect(finishKind({ ...game, rank: 1 })).toBe("podium")
    expect(finishKind({ ...game, rank: 2 })).toBe("podium")
    expect(finishKind({ ...game, rank: 3 })).toBe("podium")
    expect(finishKind({ ...game, rank: 12 })).toBe("upper")
    expect(finishKind({ ...game, rank: 13, correct: 5, points: 3120 })).toBe(
      "lower",
    )
    expect(finishKind({ ...game, rank: 23, correct: 2, points: 400 })).toBe(
      "few",
    )
    expect(finishKind({ ...game, rank: 23, correct: 3, points: 900 })).toBe(
      "lower",
    )
    expect(finishKind({ ...game, rank: 2, points: 0, correct: 8 })).toBe("few")
    for (const rank of [1, 2, 3]) {
      expect(finishKind({ ...game, rank, correct: 2, points: 9000 })).toBe("podium")
    }
    expect(
      finishKind({
        ...game,
        endScreen: "private",
        rank: 1,
        correct: 9,
        points: 9000,
      }),
    ).toBe("lower")
    expect(
      finishKind({
        ...game,
        endScreen: "private",
        rank: 1,
        correct: 2,
        points: 9000,
      }),
    ).toBe("few")
    expect(finishKind({ ...game, rank: 1, playerCount: 1 })).toBe("lower")
    expect(finishKind({ ...game, rank: 1, total: undefined })).toBe("few")
    expect(finishKind({ ...game, rank: 1, total: 0 })).toBe("few")
    expect(finishKind({ ...game, rank: 12, correct: undefined })).toBe("upper")
  })

  it("finish_without_player_count", () => {
    expect(finishKind({ rank: 9, points: 1630, correct: 6, total: 12 })).toBe(
      "lower",
    )
    expect(finishKind({ rank: 1, points: 9840, correct: 10, total: 12 })).toBe(
      "podium",
    )
  })
})

describe("teamRows", () => {
  it("team_rows", () => {
    const flower = teamRows(
      {
        displayResults: [],
        winnerTeamIds: ["yellow", "red"],
        teamStandings: [
          { teamId: "green", points: 900, playerCount: 2, growthStage: 5 },
          { teamId: "red", points: 80, playerCount: 2, growthStage: 8 },
          { teamId: "yellow", points: 70, playerCount: 2, growthStage: 8 },
          { teamId: "blue", points: 50, playerCount: 2, growthStage: 6 },
        ],
      },
      "yellow",
    )
    expect(flower.map((row) => row.team)).toEqual([
      "yellow",
      "red",
      "blue",
      "green",
    ])
    expect(flower.filter((row) => row.wins).map((row) => row.team)).toEqual([
      "yellow",
      "red",
    ])
    expect(flower[0]).toMatchObject({
      own: true,
      value: { kind: "flower", n: 8 },
    })
    expect(flower[2]).toMatchObject({ value: { kind: "flower", n: 6 } })

    const byStage = teamRows(
      {
        displayResults: [],
        teamStandings: [
          { teamId: "red", points: 50, playerCount: 2, growthStage: 8 },
          { teamId: "blue", points: 40, playerCount: 2, growthStage: 8 },
          { teamId: "green", points: 900, playerCount: 2, growthStage: 7 },
        ],
      },
      "red",
    )
    expect(byStage.map((row) => [row.team, row.wins])).toEqual([
      ["red", true],
      ["blue", false],
      ["green", false],
    ])

    const classic = teamRows(
      {
        displayResults: [],
        teamStandings: [
          { teamId: "green", points: 45980, playerCount: 3 },
          { teamId: "blue", points: 48210, playerCount: 3 },
          { teamId: "not-a-team", points: 99999, playerCount: 1 },
        ],
      },
      "blue",
    )
    expect(classic).toEqual([
      {
        team: "blue",
        own: true,
        wins: true,
        value: { kind: "points", n: 48210 },
      },
      {
        team: "green",
        own: false,
        wins: false,
        value: { kind: "points", n: 45980 },
      },
    ])

    const tied = teamRows(
      {
        displayResults: [],
        teamStandings: [
          { teamId: "red", points: 100, playerCount: 2 },
          { teamId: "blue", points: 100, playerCount: 2 },
        ],
      },
      "red",
    )
    expect(tied.map((row) => [row.team, row.wins, row.value.kind])).toEqual([
      ["blue", true, "points"],
      ["red", true, "points"],
    ])

    const quiet = teamRows(
      {
        displayResults: [],
        teamStandings: [
          { teamId: "red", points: 0, playerCount: 2 },
          { teamId: "blue", points: 0, playerCount: 2 },
        ],
      },
      "red",
    )
    expect(quiet.every((row) => !row.wins)).toBe(true)

    const pyramid = teamRows(
      {
        displayResults: [],
        teamStandings: [
          { teamId: "red", points: 10, playerCount: 2 },
          { teamId: "blue", points: 99, playerCount: 2 },
        ],
      },
      "red",
      [step("blue", 4), step("red", 7)],
    )
    expect(pyramid).toEqual([
      { team: "red", own: true, wins: true, value: { kind: "step", n: 7 } },
      { team: "blue", own: false, wins: false, value: { kind: "step", n: 4 } },
    ])

    expect(teamRows({ displayResults: [] }, "red")).toEqual([])
  })

  it("team_rows_use_only_standings", () => {
    const snapshot = { displayResults: [], winnerTeamIds: ["yellow", "red"] }
    expect.soft(teamRows(snapshot, "red")).toEqual([])
    expect(
      teamRows(
        {
          ...snapshot,
          teamStandings: [
            { teamId: "red", points: 80, playerCount: 2, growthStage: 8 },
          ],
        },
        "red",
      ),
    ).toEqual([
      { team: "red", own: true, wins: true, value: { kind: "flower", n: 8 } },
    ])
  })
})
