/**
 * DeepSeaPresenterHud — Deep-Sea Fischrennen presenter HUD overlay.
 *
 * DOM overlay above the Pixi canvas showing race standings, timer, and
 * status updates. Pattern mirrors PyramidPresenterHud (overlay/flow
 * variants, safe-zone pinning, content-free race projections).
 *
 * Design contract: docs/design/tiefsee-fischrennen-design.md §3 (HUD).
 * - Safe-Zones: fish-rank row + status banner + bottom HUD pinned to
 *   `--experience-safe-*` via inline `style={{}}`.
 * - a11y: the rank list is an `aria-live="polite"` region so screen
 *   readers announce rank changes. Each fish card carries the full
 *   `ariaLabel` for self-contained announcements.
 * - Content-guard: the prop interface inherits from `ExperienceHudProps`
 *   with forbidden question/answer/player keys removed via `Omit`.
 */
import { useTranslation } from "react-i18next"

import type { DeepSeaPlayerState } from "@razzoozle/common/types/game/experience"

import {
  ExperienceHud,
  type ExperienceHudProps,
} from "../shared/hud/ExperienceHud"
import { AnswerCounter } from "../shared/hud/AnswerCounter"
import {
  CountdownDisplay,
  type CountdownDisplayProps,
} from "../shared/hud/CountdownDisplay"
import { StatusBanner } from "../shared/hud/StatusBanner"

const safeInt = (value: number, fallback = 0): number => {
  if (!Number.isFinite(value)) return fallback
  return Math.max(0, Math.floor(value))
}

interface TrenchSeaFishRankRowProps {
  players: ReadonlyArray<DeepSeaPlayerState>
  testId?: string
}

/**
 * TrenchSeaFishRankRow — compact fish-rank pill list (Name, Rank, Score, Progress).
 * Mirrors PyramidTeamRankRow: aria-live region, decorative bits `aria-hidden`,
 * accessible text duplicated via `sr-only` so the live announcement is
 * self-contained.
 */
const TrenchSeaFishRankRow = ({
  players,
  testId = "deep-sea-rank-row",
}: TrenchSeaFishRankRowProps) => {
  const { t } = useTranslation("experience_hud")

  const sorted = [...players].sort((a, b) => {
    const rankDelta = a.rank - b.rank
    if (rankDelta !== 0) return rankDelta
    return a.playerId.localeCompare(b.playerId)
  })

  return (
    <ol
      data-testid={testId}
      role="list"
      aria-live="polite"
      aria-atomic="false"
      aria-relevant="additions text"
      className="flex flex-wrap items-center gap-1.5"
    >
      {sorted.map((player) => {
        const safeRank = safeInt(player.rank)
        const safeScore = safeInt(player.score)
        const safeProgress = safeInt(player.progress * 100)
        const cardAria = t("deepSeaPresenter.fishCard.ariaLabel", {
          defaultValue:
            "Fisch {{name}} — Rang {{rank}}, {{score}} Punkte, Fortschritt {{progress}}%",
          name: player.name,
          rank: safeRank,
          score: safeScore,
          progress: safeProgress,
        })
        return (
          <li
            key={player.playerId}
            data-testid={`deep-sea-fish-card-${player.playerId}`}
            data-player-id={player.playerId}
            data-rank={safeRank}
            data-score={safeScore}
            data-progress={safeProgress}
            aria-label={cardAria}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink"
          >
            <span className="sr-only">{cardAria}</span>
            <span aria-hidden="true" className="font-bold tabular-nums">
              {`#${safeRank}`}
            </span>
            <span aria-hidden="true" className="tabular-nums">
              {safeScore}
            </span>
            <span aria-hidden="true">{player.name}</span>
            <span aria-hidden="true" className="opacity-70 tabular-nums">
              {`${safeProgress}%`}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export interface DeepSeaPresenterHudProps extends Omit<
  ExperienceHudProps,
  | "question"
  | "questions"
  | "answer"
  | "answers"
  | "player"
  | "players"
  | "playerData"
> {
  players: ReadonlyArray<DeepSeaPlayerState>
  variant?: "overlay" | "flow"
  className?: string
}

/**
 * DeepSeaPresenterHud — additive presenter HUD for Deep-Sea Fischrennen.
 *
 * Variant contract (matches PyramidPresenterHud):
 * - `overlay` (default) — full-bleed transparent root, slots pinned to
 *   safe-zones. Used in the immersive `presenterLayout="experience-
 *   immersive"` parent. Never claims a background panel — the Pixi canvas
 *   shines through.
 * - `flow` — natural-height flex column, the fish rank row sits above the
 *   shared/hud `ExperienceHud` composition. Used in flow / non-immersive
 *   embeds (e.g. preview harnesses).
 *
 * The HUD owns NO progress / countdown logic — callers describe WHAT to
 * display; computation lives upstream (race projection in the game:experience
 * envelope).
 */
export const DeepSeaPresenterHud = ({
  players,
  countdown,
  answerCounter,
  statusBanner,
  variant = "overlay",
  className = "",
  ...experienceHudProps
}: DeepSeaPresenterHudProps) => {
  const { t } = useTranslation("experience_hud")
  const showBottomHud = Boolean(countdown || answerCounter)
  const showRankRow = players.length > 0
  const regionLabel = t("hud.regionLabel", {
    defaultValue: "Deep-Sea presenter HUD",
  })

  if (variant === "overlay") {
    return (
      <div
        data-testid="deep-sea-presenter-hud"
        data-hud-variant="overlay"
        role="region"
        aria-label={regionLabel}
        className={`relative h-full w-full bg-transparent ${className}`.trim()}
      >
        {showRankRow ? (
          <div
            data-testid="deep-sea-rank-row-slot"
            className="pointer-events-none absolute z-20"
            style={{
              top: "var(--experience-safe-top, 4.75rem)",
              left: "var(--experience-safe-left, 0.75rem)",
              maxWidth:
                "calc(100% - var(--experience-safe-left, 0.75rem) - var(--experience-safe-right, 0.75rem))",
            }}
          >
            <TrenchSeaFishRankRow players={players} />
          </div>
        ) : null}

        {statusBanner ? (
          <div
            data-testid="deep-sea-event-banner"
            className="pointer-events-auto absolute left-1/2 -translate-x-1/2"
            style={{
              top: "var(--experience-safe-top, 4.75rem)",
              zIndex: 25,
              width: "min(36rem, 90%)",
            }}
          >
            <StatusBanner {...statusBanner} />
          </div>
        ) : null}

        {showBottomHud ? (
          <div
            data-testid="deep-sea-bottom-hud"
            className="pointer-events-none absolute z-20 flex items-end justify-between gap-2 sm:gap-3"
            style={{
              right: "var(--experience-safe-right, 0.75rem)",
              bottom: "var(--experience-safe-bottom-pad, 0.75rem)",
              left: "var(--experience-safe-left, 0.75rem)",
            }}
          >
            <div
              data-testid="deep-sea-timer-slot"
              className="pointer-events-auto flex flex-1 items-end justify-center"
            >
              {countdown ? <CountdownDisplay {...countdown} /> : null}
            </div>
            <div
              data-testid="deep-sea-answer-counter-slot"
              className="pointer-events-auto flex items-end justify-end"
            >
              {answerCounter ? <AnswerCounter {...answerCounter} /> : null}
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div
      data-testid="deep-sea-presenter-hud"
      data-hud-variant="flow"
      role="region"
      aria-label={regionLabel}
      className={`flex w-full flex-col gap-3 bg-transparent ${className}`.trim()}
    >
      {showRankRow ? (
        <TrenchSeaFishRankRow players={players} />
      ) : null}
      <ExperienceHud
        {...experienceHudProps}
        answerCounter={answerCounter}
        countdown={countdown}
        statusBanner={statusBanner}
        className="shrink-0"
      />
    </div>
  )
}

export default DeepSeaPresenterHud
