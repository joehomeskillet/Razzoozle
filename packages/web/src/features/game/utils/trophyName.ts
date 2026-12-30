// Kept apart from achievements.ts: that module ships with the join path.
import {
  mergeAchievementsConfig,
  type MergedAchievement,
} from "@razzoozle/common/achievements"
import type { TFunction } from "i18next"
import {
  ACHIEVEMENT_META,
  getAchievementDisplay,
  TIER_INDEX,
  type AchievementMeta,
} from "./achievements"

// Only these names carry their threshold; milliseconds are spoken as seconds.
const THRESHOLD_IN_NAME: Record<string, number> = {
  speed_demon: 1000,
  speedy_gonzales: 1000,
  streak_3: 1,
  streak_5: 1,
  streak_10: 1,
  climber: 1,
  underdog: 1,
}

/** The manager's own name, else the standard name matching the set threshold. */
export function trophyName(
  id: string,
  merged: MergedAchievement | undefined,
  t: TFunction,
  lang: string,
): string {
  const threshold = merged?.threshold
  const divisor = THRESHOLD_IN_NAME[id]
  let standard: string

  const changed =
    divisor &&
    threshold != null &&
    threshold !== mergeAchievementsConfig({}).find((a) => a.id === id)?.threshold

  if (changed) {
    const count = threshold / divisor
    // Swiss German groups with ’ but keeps the decimal comma.
    const locale = lang.startsWith("de") && Number.isInteger(count) ? "de-CH" : lang
    standard = t(`game:achievements.${id}.nameCustom`, {
      count,
      // Older ICU data groups with a straight apostrophe.
      value: new Intl.NumberFormat(locale).format(count).replace("'", "’"),
    })
  } else {
    standard = t(`game:achievements.${id}.name`, { defaultValue: id })
  }

  return getAchievementDisplay(id, merged, { name: standard, desc: "" }).name
}

/** The one trophy worth showing after a round: new, silver or better, highest tier. */
export function roundTrophy(
  ids: readonly string[],
  { questionNumber, seen }: { questionNumber: number; seen: readonly string[] },
): string | null {
  if (questionNumber <= 1) return null

  let best: AchievementMeta | undefined

  for (const id of ids) {
    const meta = ACHIEVEMENT_META[id]

    if (!meta || meta.tier === "bronze" || seen.includes(id)) continue
    if (!best || TIER_INDEX[meta.tier] > TIER_INDEX[best.tier]) best = meta
  }

  return best?.id ?? null
}
