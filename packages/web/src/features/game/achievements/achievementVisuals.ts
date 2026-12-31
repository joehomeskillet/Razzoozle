import { ACHIEVEMENTS_REGISTRY } from "@razzoozle/common/achievements"
import { trophyAssets } from "@razzoozle/web/features/characters/art/trophy"

export function getAchievementVisual(id: string, threshold: number | null | undefined, locked: boolean, figures: boolean) {
  const entry = ACHIEVEMENTS_REGISTRY.find((item) => item.id === id)
  if (!entry) return undefined

  const flame = "threshold" in entry && entry.threshold.key === "streak" &&
    threshold != null && threshold !== entry.threshold.default
  const key = `${id}${flame ? "-flamme" : ""}${locked ? "-locked" : ""}${figures ? "" : "-plain"}`
  return { src: trophyAssets[key], tier: entry.tier }
}
