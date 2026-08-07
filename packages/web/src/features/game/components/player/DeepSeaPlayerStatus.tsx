import { Gauge, Zap } from "lucide-react"
import { useTranslation } from "react-i18next"

import type { DeepSeaPlayerState } from "@razzoozle/common/types/game/experience"

export interface DeepSeaPlayerStatusProps {
  /**
   * Player state to display. If not provided, component renders null.
   * NOTE: Wire does not identify which player is the current player —
   * caller must handle player identification (Issue #1277 equivalent for Deep Sea).
   */
  playerState?: DeepSeaPlayerState
}

/** Clamp rank into [1, ∞). */
const clampRank = (rank: number): number => {
  if (!Number.isFinite(rank)) return 1
  return Math.max(1, Math.floor(rank))
}

/** Clamp progress into [0, 1]. */
const clampProgress = (progress: number): number => {
  if (!Number.isFinite(progress)) return 0
  return Math.min(1, Math.max(0, progress))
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

type ResolvedView = {
  name: string | null
  rank: number
  progress: number
  score: number
  streak: number
}

const resolveView = (playerState: DeepSeaPlayerState | undefined): ResolvedView | null => {
  if (!playerState) return null

  return {
    name: playerState.name || null,
    rank: clampRank(playerState.rank),
    progress: clampProgress(playerState.progress),
    score: clampScore(playerState.score),
    streak: clampStreak(playerState.streak),
  }
}

/** Shared non-interactive pill chip — icon + short text. */
const CHIP_CLASS =
  "inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink"

/**
 * DeepSeaPlayerStatus — compact mobile player HUD for the Deep Sea race.
 * Displays player name, progress bar, rank, score, and streak.
 *
 * role="status" + aria-live="polite" for accessible live updates.
 * A single sr-only sentence carries the full accessible summary.
 *
 * NOTE: The wire payload does not explicitly identify which player is the
 * current player. Caller must handle player identification (or use this for
 * broadcasting all players' status).
 */
export function DeepSeaPlayerStatus({ playerState }: DeepSeaPlayerStatusProps) {
  const { t } = useTranslation("game")

  const view = resolveView(playerState)
  if (!view) {
    return null
  }

  // Display player name; never empty (fallback to "unknown").
  const displayName = view.name || t("deepsea.playerStatus.unknownPlayer", {
    defaultValue: "Unbekannter Fisch",
  })

  // Single clean sentence for aria-live announcement.
  const srSummary = t("deepsea.playerStatus.srSummary", {
    defaultValue: "{{name}}: {{progressPercent}}% Fortschritt, Rang {{rank}}, {{score}} Punkte.",
    name: displayName,
    progressPercent: Math.round(view.progress * 100),
    rank: view.rank,
    score: view.score,
  })

  const rankLabel = t("rank.{{rank}}", {
    defaultValue: "{{rank}}. Platz",
    rank: view.rank,
  })

  return (
    <div
      data-testid="deep-sea-player-status"
      role="status"
      aria-live="polite"
      className="mb-2 w-full space-y-2"
    >
      <span className="sr-only">{srSummary}</span>

      {/* Player name header */}
      <div className="flex items-center justify-between">
        <span
          className="min-w-0 max-w-[12rem] truncate text-sm font-semibold text-ink"
          title={displayName}
          data-testid="deep-sea-player-status-name"
        >
          {displayName}
        </span>
      </div>

      {/* Progress bar */}
      <div
        data-testid="deep-sea-player-status-progress-bar"
        className="h-2 w-full overflow-hidden rounded-full bg-surface"
        role="progressbar"
        aria-valuenow={Math.round(view.progress * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full bg-accent transition-all duration-300 ease-out"
          style={{ width: `${view.progress * 100}%` }}
          aria-hidden="true"
        />
      </div>

      {/* Stats pills row */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Rank Pill */}
        <span data-testid="deep-sea-player-status-rank-pill" className={CHIP_CLASS}>
          <Gauge aria-hidden="true" className="size-3.5 text-ink-subtle" />
          {rankLabel}
        </span>

        {/* Score Pill */}
        <span data-testid="deep-sea-player-status-score-pill" className={CHIP_CLASS}>
          <span className="text-xs font-semibold text-ink-subtle" aria-hidden="true">
            ⭐
          </span>
          {view.score}
        </span>

        {/* Streak Pill (only show if > 0) */}
        {view.streak > 0 && (
          <span
            data-testid="deep-sea-player-status-streak-pill"
            className={`${CHIP_CLASS} bg-status-online-bg text-status-online`}
          >
            <Zap aria-hidden="true" className="size-3.5" />
            {view.streak}
          </span>
        )}
      </div>
    </div>
  )
}

export default DeepSeaPlayerStatus
