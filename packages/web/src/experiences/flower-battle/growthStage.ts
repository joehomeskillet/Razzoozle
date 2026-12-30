export const GROWTH_STAGE_MIN = 0
export const GROWTH_STAGE_MAX = 10

export const clampGrowthStage = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return GROWTH_STAGE_MIN
  }
  return Math.min(GROWTH_STAGE_MAX, Math.max(GROWTH_STAGE_MIN, Math.round(value)))
}
