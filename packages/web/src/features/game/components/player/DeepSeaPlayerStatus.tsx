import { Gauge, Star, Zap } from "lucide-react"
import { useTranslation } from "react-i18next"

import type { DeepSeaPlayerState } from "@razzoozle/common/types/game/experience"
import type { DeepSeaPlayerStatus as DeepSeaPlayerStatusData } from "@razzoozle/common/types/game/socket"
import { rankKeyFor } from "@razzoozle/web/features/game/utils/rank"

export interface DeepSeaPlayerStatusProps {
  /**
   * Broadcast player state to display (standings row).
   * If not provided, component renders null.
   * NOTE: Wire does not identify which player is the current player —
   * caller must handle player identification (similar issue for Deep Sea).
   */
  playerState?: DeepSeaPlayerState
  /**
   * Personalized player status (WP-1307/dsws-1).
   * Preferred over playerState when available (reconnect hydration).
   */
  playerStatus?: DeepSeaPlayerStatusData
  /** Own name for the spoken summary, playerStatus does not carry it. */
  playerName?: string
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

const resolveView = (playerState: DeepSeaPlayerState | undefined, playerStatus: DeepSeaPlayerStatusData | undefined): ResolvedView | null => {
  // Prefer personalized playerStatus from reconnect over broadcast playerState
  if (playerStatus) {
    return {
      name: null, // playerStatus has no name field; caller context provides identity
      rank: clampRank(playerStatus.rank),
      progress: clampProgress(playerStatus.progress),
      score: clampScore(playerStatus.score),
      streak: clampStreak(playerStatus.streak),
    }
  }

  if (playerState) {
    return {
      name: playerState.name || null,
      rank: clampRank(playerState.rank),
      progress: clampProgress(playerState.progress),
      score: clampScore(playerState.score),
      streak: clampStreak(playerState.streak),
    }
  }

  return null
}

/**
 * Shared non-interactive pill chip — icon + short text.
 * Tabular numerals so rank/score counts don't shift width digit-to-digit (design-excellence Typography).
 */
const CHIP_BASE =
  "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold [font-variant-numeric:tabular-nums_slashed-zero]"
const CHIP_CLASS = `${CHIP_BASE} border border-hairline bg-surface text-game-fg`

/**
 * DeepSeaPlayerStatus — compact mobile player HUD for the Deep Sea race.
 * Displays player name (when available), progress bar, rank, score, and streak.
 *
 * Supports both broadcast standings (playerState) and personalized reconnect (playerStatus).
 * Prefers playerStatus when available (WP-1307/dsws-1).
 *
 * role="status" + aria-live="polite" for accessible live updates.
 * A single sr-only sentence carries the full accessible summary.
 */
export function DeepSeaPlayerStatus({ playerState, playerStatus, playerName }: DeepSeaPlayerStatusProps) {
  const { t } = useTranslation("game", { useSuspense: false })

  const view = resolveView(playerState, playerStatus)
  if (!view) {
    return null
  }

  const displayName = view.name || playerName || t("deepsea.playerStatus.unknownPlayer", {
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

  const rankLabel = t(rankKeyFor(view.rank), {
    defaultValue: "{{rank}}. Platz",
    rank: view.rank,
  })

  return (
    <div
      data-testid="deep-sea-player-status"
      className="mb-2 w-full space-y-2"
    >
      <span className="sr-only" role="status" aria-live="polite">
        {srSummary}
        {view.streak > 0 ? ` ${t("streak.streakTitle")}: ${view.streak}.` : ""}
      </span>

      {/* Player name header (broadcast only) */}
      {view.name && (
        <div className="flex items-center justify-between">
          <span
            className="min-w-0 max-w-[12rem] truncate text-sm font-semibold text-game-fg"
            title={displayName}
            data-testid="deep-sea-player-status-name"
          >
            {displayName}
          </span>
        </div>
      )}

      {/* Progress bar — ink on surface, because a themed accent can match the track.
          The ink border keeps the empty track visible on the cream field. */}
      <div
        data-testid="deep-sea-player-status-progress-bar"
        className="h-2 w-full overflow-hidden rounded-full border border-game-fg bg-surface"
        role="progressbar"
        aria-valuenow={Math.round(view.progress * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full bg-game-fg transition-all duration-300 ease-out"
          style={{ width: `${view.progress * 100}%` }}
          aria-hidden="true"
        />
      </div>

      {/* Stats pills row */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Rank Pill */}
        <span data-testid="deep-sea-player-status-rank-pill" className={CHIP_CLASS}>
          <Gauge aria-hidden="true" className="size-3.5 opacity-70" />
          {rankLabel}
        </span>

        {/* Score Pill — Star icon matches PyramidPlayerStatus's score pill (never an emoji glyph). */}
        <span data-testid="deep-sea-player-status-score-pill" className={CHIP_CLASS}>
          <Star aria-hidden="true" className="size-3.5 opacity-70" />
          {view.score}
        </span>

        {/* Streak Pill (only show if > 0) */}
        {view.streak > 0 && (
          <span
            data-testid="deep-sea-player-status-streak-pill"
            className={`${CHIP_BASE} bg-status-online-bg text-status-online-text`}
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
