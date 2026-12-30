import { MapPin, Star, Trophy, Users } from "lucide-react"
import { useTranslation } from "react-i18next"

import { TEAMS } from "@razzoozle/common/constants"
import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"
import type { PyramidPlayerStatus as PyramidPlayerStatusData } from "@razzoozle/common/types/game/socket"
import { rankKeyFor } from "@razzoozle/web/features/game/utils/rank"
import { teamColor, teamDot } from "@razzoozle/web/features/game/utils/teams"

// WP-pyr-p6-b1 — compact accessible mobile Pyramid player status.
// Displays per-team: dot + name, step progress, rank, and optional score delta.
// Preferred prop: wire `teamState` from PyramidTeamState OR `playerStatus` from PyramidPlayerStatus (WP-1306/pyws-1).

/**
 * Props for displaying a single Pyramid team's status on the mobile player.
 */
export interface PyramidPlayerStatusProps {
  /**
   * Single team state to display (WP-pyr-p6-b1).
   * If not provided, component renders null (e.g., when tournament mode is not active).
   */
  teamState?: PyramidTeamState
  /**
   * Personalized player status (WP-1306/pyws-1).
   * Preferred over teamState when available (reconnect hydration).
   */
  playerStatus?: PyramidPlayerStatusData
  /**
   * Maximum step count (stage cap). Defaults to 10 for Pyramid classic.
   * Used to clamp display and compute progress. Ignored if playerStatus provided.
   */
  maxStep?: number
}

/** Clamp step into [0, maxStep]. */
const clampStep = (step: number, maxStep: number): number => {
  if (!Number.isFinite(step)) return 0
  return Math.min(maxStep, Math.max(0, Math.floor(step)))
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

/** Clamp delta (negative when the team lost steps). */
const clampDelta = (delta: number): number => {
  if (!Number.isFinite(delta)) return 0
  return Math.floor(delta)
}

type ResolvedView = {
  teamId: string | null
  teamName: string | null
  step: number
  maxStep: number
  rank: number
  score: number
  delta: number
  answeredCount: number
  memberCount: number
}

const resolveView = (
  team: { teamId?: string | null; name?: string | null; step: number; rank: number; score: number; delta: number; answeredCount: number; memberCount: number } | undefined,
  maxStep: number,
): ResolvedView | null => {
  if (!team) return null

  return {
    teamId: team.teamId || null,
    teamName: team.name || null,
    step: clampStep(team.step, maxStep),
    maxStep,
    rank: clampRank(team.rank),
    score: clampScore(team.score),
    delta: clampDelta(team.delta),
    answeredCount: clampScore(team.answeredCount),
    memberCount: clampScore(team.memberCount),
  }
}

const isTeamColorKey = (
  value: string | null | undefined,
): value is typeof TEAMS[number] =>
  typeof value === "string" && (TEAMS as readonly string[]).includes(value)

/**
 * Shared non-interactive pill chip — icon + short text.
 * tabular-nums so step/rank/score counts don't shift width digit-to-digit (design-excellence Typography).
 */
const CHIP_CLASS =
  "inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink tabular-nums"

/**
 * PyramidPlayerStatus — compact in-client HUD strip for the mobile player
 * during Pyramid tournament. Displays team dot + name, step progress (Stufe),
 * rank, score and the steps won or lost.
 *
 * role="status" + aria-live="polite" for accessible live updates.
 * A single sr-only sentence carries the full accessible summary.
 *
 * Follows FlowerBattlePlayerStatus a11y/i18n patterns (WP-pyr-p6-b1, WP-1306/pyws-1).
 */
export function PyramidPlayerStatus({
  teamState,
  playerStatus,
  maxStep = 10,
}: PyramidPlayerStatusProps) {
  const { t } = useTranslation("game", { useSuspense: false })

  // Prefer personalized playerStatus over broadcast teamState (WP-1306/pyws-1).
  const team = playerStatus
    ? {
        teamId: playerStatus.teamId,
        name: undefined, // PyramidPlayerStatus has no separate name field
        step: playerStatus.step,
        rank: playerStatus.rank,
        score: playerStatus.score,
        delta: playerStatus.delta,
        answeredCount: playerStatus.answeredCount,
        memberCount: playerStatus.memberCount,
      }
    : teamState

  const maxStepValue = playerStatus?.stepCount ?? maxStep

  const view = resolveView(team, maxStepValue)
  if (!view) {
    return null
  }

  // Only show dot + color for known team colour keys.
  // Unknown team id stays semantically neutral (ink text, no dot).
  const teamKey = isTeamColorKey(view.teamId) ? view.teamId : null
  const dotClass = teamKey ? teamDot(teamKey) : undefined
  const colors = teamKey ? teamColor(teamKey) : { text: "text-ink" }

  // Human team label: never surface raw wire teamId.
  const displayTeamName = (() => {
    if (view.teamName) return view.teamName
    if (!teamKey) return null
    return t(`teams.${teamKey}`, { defaultValue: teamKey })
  })()

  // Single clean sentence for aria-live announcement.
  const srSummary = displayTeamName
    ? t("pyramidPlayerStatus.srSummary", {
        defaultValue: "Team {{teamName}}. Stufe {{step}} von {{maxStep}}, Rang {{rank}}.",
        teamName: displayTeamName,
        step: view.step,
        maxStep: view.maxStep,
        rank: view.rank,
      })
    : t("pyramidPlayerStatus.srSummaryNeutral", {
        defaultValue: "Stufe {{step}} von {{maxStep}}, Rang {{rank}}.",
        step: view.step,
        maxStep: view.maxStep,
        rank: view.rank,
      })

  const stufenLabel = t("pyramidPlayerStatus.stufenLabel", {
    defaultValue: "Stufe",
  })

  // Rank label format: "1. Platz", "2. Platz", etc.
  const rankLabel = t(rankKeyFor(view.rank), {
    defaultValue: "{{rank}}. Platz",
    rank: view.rank,
  })

  const scoreLabel = t("pyramidPlayerStatus.scoreLabel", {
    defaultValue: "{{score}} Punkte",
    score: view.score,
  })
  const signedDelta = view.delta > 0 ? `+${view.delta}` : String(view.delta)
  // The delta counts steps, not points.
  const deltaLabel = view.delta !== 0
    ? t("pyramidPlayerStatus.stepDelta", {
        defaultValue: "{{delta}} Stufen",
        count: Math.abs(view.delta),
        delta: signedDelta,
      })
    : null

  const answeredLabel = t("pyramidPlayerStatus.answeredLabel", {
    defaultValue: "{{answered}}/{{member}} geantwortet",
    answered: view.answeredCount,
    member: view.memberCount,
  })

  const answeredAria = t("pyramidPlayerStatus.answeredAria", {
    defaultValue: "{{answered}} von {{member}} im Team haben geantwortet",
    answered: view.answeredCount,
    member: view.memberCount,
  })

  return (
    <div
      data-testid="pyramid-player-status"
      className="mb-2 flex flex-wrap items-center gap-x-1 gap-y-1 sm:gap-x-2.5"
    >
      <span className="sr-only" role="status" aria-live="polite">
        {/* Without the answer counter: it changes with every answer of the team. */}
        {srSummary}{deltaLabel && ` ${deltaLabel}.`} {scoreLabel}.
      </span>

      {displayTeamName && (
        <span className="flex min-w-0 shrink items-center gap-1.5">
          {dotClass && (
            <span
              aria-hidden="true"
              data-testid="pyramid-player-status-dot"
              className={`size-2.5 shrink-0 rounded-full ${dotClass}`}
            />
          )}
          <span
            className={`min-w-0 max-w-[8rem] truncate text-sm font-semibold ${colors.text}`}
            title={displayTeamName}
          >
            {displayTeamName}
          </span>
        </span>
      )}

      {/* Step/Stufe Progress Pill */}
      <span
        data-testid="pyramid-player-status-step-pill"
        className={CHIP_CLASS}
      >
        <MapPin aria-hidden="true" className="size-3.5 text-ink-subtle" />
        {stufenLabel} {view.step}/{view.maxStep}
      </span>

      {/* Steps won or lost in this round (only show if non-zero) */}
      {deltaLabel && (
        <span
          data-testid="pyramid-player-status-delta-pill"
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
            view.delta > 0
              ? "bg-status-online-bg text-status-online-text"
              : "bg-status-offline-bg text-status-offline-text"
          }`}
        >
          {deltaLabel}
        </span>
      )}

      {/* Rank Pill */}
      <span
        data-testid="pyramid-player-status-rank-pill"
        className={CHIP_CLASS}
      >
        <Trophy aria-hidden="true" className="size-3.5 text-accent" />
        {rankLabel}
      </span>

      {/* Points and answer count wrap together. */}
      <span className="inline-flex items-center gap-1">
        {/* Score Pill (always show, even if 0) */}
        <span
          data-testid="pyramid-player-status-score-pill"
          className={CHIP_CLASS}
        >
          <Star aria-hidden="true" className="size-3.5 text-ink-subtle" />
          {scoreLabel}
        </span>

        {/* Answered count ratio (for accessibility context) */}
        <span
          data-testid="pyramid-player-status-answered-count"
          role="img"
          className="inline-flex items-center gap-1 text-xs text-ink-subtle tabular-nums"
          aria-label={answeredAria}
        >
          <Users aria-hidden="true" className="size-3.5" />
          {answeredLabel}
        </span>
      </span>
    </div>
  )
}

export default PyramidPlayerStatus
