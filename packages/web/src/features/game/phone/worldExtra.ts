import type {
  DeepSeaPlayerStatus,
  FlowerBattlePlayerStatus,
  PyramidPlayerStatus,
} from "@razzoozle/common/types/game/socket"

import type { Extra } from "./resultModel"

export interface WorldStatus {
  flower: FlowerBattlePlayerStatus | null
  pyramid: PyramidPlayerStatus | null
  pyramidStepCount: number | null
  deepSea: DeepSeaPlayerStatus | null
  aheadOfMe: string | null
}

export function worldExtra(status: WorldStatus): Extra | undefined {
  if (status.flower) {
    return {
      kind: "flower",
      step: status.flower.growthStage,
      max: status.flower.maxGrowthStage,
    }
  }
  if (status.pyramid) {
    return {
      kind: "pyramid",
      step: status.pyramid.step,
      max: status.pyramidStepCount ?? status.pyramid.stepCount,
    }
  }
  // Rank 0 means the server has no row for this player. Do not invent a place.
  if (!status.deepSea || status.deepSea.rank < 1) return undefined
  if (status.deepSea.rank === 1) return { kind: "swimAhead", name: null }
  if (!status.aheadOfMe) return undefined
  return { kind: "swimAhead", name: status.aheadOfMe }
}
