import { Activity, Flame, Star, Zap } from "lucide-react"
import { useTranslation } from "react-i18next"

import type { DeepSeaPlayerStatus as DeepSeaPlayerStatusData } from "@razzoozle/common/types/game/socket"

// WP-1307/dsws-1 — compact accessible mobile DeepSea player status.
// Displays personalized player status: rank, score, streak, progress.

/**
 * Props for displaying personalized DeepSea player status on the mobile player.
 */
export interface DeepSeaPlayerStatusProps {
  /**
   * Personalized player status (WP-1307/dsws-1).
   * If not provided, component renders null.
   */
  playerStatus?: DeepSeaPlayerStatusData
}

/** Clamp rank into [1, ∞). */
const clampRank = (rank: number): number => {
  if (!Number.isFinite(rank)) return 1
  return Math.max(1, Math.floor(rank))
}

/** Clamp score into [0, ∞). */
const clampScore = (score: number): number => {
  if (!Number.isFinite(score)) return 0
  return Math.max(0, Math.floor(score))
}

/** Clamp streak into [0, ∞). */
const clampStreak = (streak: number): number => {
  if (!Number.isFinite(streak)) return 0
  return Math.max(0, Math.floor(streak))
}

/** Clamp progress into [0, 100]. */
const clampProgress = (progress: number): number => {
  if (!Number.isFinite(progress)) return 0
  return Math.max(0, Math.min(100, Math.floor(progress)))
}

type ResolvedView = {
  rank: number
  score: number
  streak: number
  progress: number
}

const resolveView = (
  playerStatus: DeepSeaPlayerStatusData | undefined,
): ResolvedView | null => {
  if (!playerStatus) return null

  return {
    rank: clampRank(playerStatus.rank),
    score: clampScore(playerStatus.score),
    streak: clampStreak(playerStatus.streak),
    progress: clampProgress(playerStatus.progress),
  }
}

/** Shared non-interactive pill chip — icon + short text. */
const CHIP_CLASS =
  "inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink"

/**
 * DeepSeaPlayerStatus — compact in-client HUD strip for the mobile player
 * during DeepSea tournament. Displays rank, score, streak, and progress.
 *
 * role="status" + aria-live="polite" for accessible live updates.
 * A single sr-only sentence carries the full accessible summary.
 *
 * Follows PyramidPlayerStatus a11y/i18n patterns (WP-1307/dsws-1).
 */
export function DeepSeaPlayerStatus({
  playerStatus,
}: DeepSeaPlayerStatusProps) {
  const { t } = useTranslation("game")

  const view = resolveView(playerStatus)
  if (!view) {
    return null
  }

  // Rank label format: "1. Platz", "2. Platz", etc.
  const rankLabel = t("rank.{{rank}}", {
    defaultValue: "{{rank}}. Platz",
    rank: view.rank,
  })

  // Single clean sentence for aria-live announcement.
  const srSummary = t("deepSeaPlayerStatus.srSummary", {
    defaultValue: "Rang {{rank}}, {{score}} Punkte, {{streak}} Gewinnsträhne, {{progress}}% Fortschritt.",
    rank: view.rank,
    score: view.score,
    streak: view.streak,
    progress: view.progress,
  })

  return (
    <div
      data-testid="deep-sea-player-status"
      role="status"
      aria-live="polite"
      className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1"
    >
      <span className="sr-only">{srSummary}</span>

      {/* Rank Pill */}
      <span
        data-testid="deep-sea-player-status-rank-pill"
        className={CHIP_CLASS}
      >
        <Zap aria-hidden="true" className="size-3.5 text-accent" />
        {rankLabel}
      </span>

      {/* Score Pill */}
      <span
        data-testid="deep-sea-player-status-score-pill"
        className={CHIP_CLASS}
      >
        <Star aria-hidden="true" className="size-3.5 text-ink-subtle" />
        {view.score}
      </span>

      {/* Streak Pill */}
      <span
        data-testid="deep-sea-player-status-streak-pill"
        className={CHIP_CLASS}
      >
        <Flame aria-hidden="true" className="size-3.5 text-status-online" />
        {view.streak}
      </span>

      {/* Progress Pill */}
      <span
        data-testid="deep-sea-player-status-progress-pill"
        className={CHIP_CLASS}
      >
        <Activity aria-hidden="true" className="size-3.5 text-ink-subtle" />
        {view.progress}%
      </span>
    </div>
  )
}

export default DeepSeaPlayerStatus
