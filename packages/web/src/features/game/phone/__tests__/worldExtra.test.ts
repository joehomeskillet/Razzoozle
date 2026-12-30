import type {
  DeepSeaPlayerStatus,
  FlowerBattlePlayerStatus,
  PyramidPlayerStatus,
} from "@razzoozle/common/types/game/socket"
import { describe, expect, it } from "vitest"

import { worldExtra } from "../worldExtra"

const flower = (
  growthStage: number,
  maxGrowthStage: number,
): FlowerBattlePlayerStatus => ({
  gameId: "g",
  revision: "1",
  questionIndex: 3,
  teamId: "yellow",
  growthStage,
  maxGrowthStage,
  sunPoints: 1,
  activeEffects: [],
  victoryResolved: false,
  winnerTeamIds: [],
  isWinner: false,
})

const pyramid = (step: number, stepCount: number): PyramidPlayerStatus => ({
  gameId: "g",
  teamId: "yellow",
  stepCount,
  rank: 2,
  score: 100,
  step,
  delta: 1,
  answeredCount: 1,
  memberCount: 2,
  itemCounts: { skip: 0, pushDown: 0 },
  targetTeamIds: [],
})

const sea = (rank: number): DeepSeaPlayerStatus => ({
  gameId: "g",
  playerId: "p",
  rank,
  score: 10,
  streak: 0,
  progress: 0.4,
})

const quiet = {
  flower: null,
  pyramid: null,
  pyramidStepCount: null,
  deepSea: null,
  aheadOfMe: null,
}

describe("worldExtra", () => {
  it("world_extra", () => {
    expect(worldExtra({ ...quiet, flower: flower(8, 10) })).toEqual({
      kind: "flower",
      step: 8,
      max: 10,
    })
    expect(worldExtra({ ...quiet, flower: flower(8, 12) })).toEqual({
      kind: "flower",
      step: 8,
      max: 12,
    })
    expect(
      worldExtra({
        ...quiet,
        flower: flower(8, 10),
        pyramid: pyramid(4, 10),
        pyramidStepCount: 9,
        deepSea: sea(2),
        aheadOfMe: "Elif",
      }),
    ).toEqual({ kind: "flower", step: 8, max: 10 })
    expect(
      worldExtra({
        ...quiet,
        pyramid: pyramid(4, 10),
        pyramidStepCount: 9,
      }),
    ).toEqual({ kind: "pyramid", step: 4, max: 9 })
    expect(
      worldExtra({
        ...quiet,
        pyramid: pyramid(4, 7),
      }),
    ).toEqual({ kind: "pyramid", step: 4, max: 7 })
    expect(
      worldExtra({
        ...quiet,
        deepSea: sea(2),
        aheadOfMe: "Elif",
      }),
    ).toEqual({ kind: "swimAhead", name: "Elif" })
    expect(
      worldExtra({
        ...quiet,
        deepSea: sea(1),
        aheadOfMe: "Elif",
      }),
    ).toEqual({ kind: "swimAhead", name: null })
    expect(worldExtra({ ...quiet, deepSea: sea(3) })).toBeUndefined()
    expect(
      worldExtra({ ...quiet, deepSea: sea(0), aheadOfMe: "Elif" }),
    ).toBeUndefined()
    expect(worldExtra({ ...quiet, aheadOfMe: "Elif" })).toBeUndefined()
  })
})
