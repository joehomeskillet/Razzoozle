/**
 * DeepSeaPresenterHud — Deep-Sea Fischrennen presenter HUD overlay.
 *
 * DOM overlay above the Pixi canvas showing race standings, timer, and
 * status updates. Pattern mirrors PyramidPresenterHud (overlay/flow
 * variants, safe-zone pinning, content-free race projections).
 *
 * Design contract: docs/design/tiefsee-fischrennen-design.md §3 (HUD).
 * - Safe-Zones: fish-rank row + status banner + bottom HUD pinned to
 *   `--experience-safe-*` via inline `style={{}}`. The rank row is width-
 *   capped so the canvas stays dominant at high player counts.
 * - Density: the rank row staffelt (detailed / compact / collapsed) instead
 *   of drawing one pill per player — see DETAILED_RANK_COUNT.
 * - a11y: the rank list is an `aria-live="polite"` region so screen
 *   readers announce rank changes. Each fish card carries the full
 *   `ariaLabel` for self-contained announcements.
 * - Content-guard: the prop interface inherits from `ExperienceHudProps`
 *   with forbidden question/answer/player keys removed via `Omit`.
 */
import { useTranslation } from "react-i18next"
import { Sparkles } from "lucide-react"

import type { DeepSeaPlayerState } from "@razzoozle/common/types/game/experience"

import {
  ExperienceHud,
  type ExperienceHudProps,
} from "../shared/hud/ExperienceHud"
import { AnswerCounter } from "../shared/hud/AnswerCounter"
import { CountdownDisplay } from "../shared/hud/CountdownDisplay"
import { PhaseIndicator } from "../shared/hud/PhaseIndicator"
import { StatusBanner } from "../shared/hud/StatusBanner"

const safeInt = (value: number, fallback = 0): number => {
  if (!Number.isFinite(value)) return fallback
  return Math.max(0, Math.floor(value))
}

/**
 * Density staffelung for the rank row (WP p1-ds-1).
 *
 * At 30 players the flat pill list rendered 30 detailed pills that wrapped
 * into a full-width three-row text band across the top of the canvas
 * (measured in the preview: slot 1576x72 px on a 1600x900 viewport) — the
 * scene vanished behind label fog. The design contract already prescribes
 * the remedy for the canvas side (§3: "Ab ~12 Fischen Staffelung — Führende
 * detailliert, Rest vereinfacht/gruppiert"); the HUD now mirrors that rule:
 *   - ranks 1..DETAILED_RANK_COUNT      -> full pill (rank, score, name, %)
 *   - the next COMPACT_RANK_COUNT ranks -> compact chip (rank + name)
 *   - everything beyond                 -> a single collapsed "…+N" chip
 *
 * a11y is deliberately NOT reduced: the collapsed players stay inside the
 * same `aria-live` list as `sr-only` items carrying their full label, so the
 * announcement keeps the complete roster while the visual band stays short.
 */
const DETAILED_RANK_COUNT = 5
const COMPACT_RANK_COUNT = 7
const MAX_VISIBLE_CARDS = DETAILED_RANK_COUNT + COMPACT_RANK_COUNT

/**
 * Chip skins. `bg-secondary`/`text-text` are registered theme colors
 * (`--color-secondary`, `--color-text` in index.css `@theme`) — the previous
 * `bg-surface`/`text-ink` pair generated NO css (no `--color-surface` /
 * `--color-ink` is registered), so every pill was a transparent box with
 * body-inherited near-black text sitting on near-black water. Alpha keeps the
 * reef readable through the chip so the canvas stays the dominant surface.
 */
const CHIP_BASE =
  "inline-flex shrink-0 items-center gap-1 rounded-full text-text"
const DETAILED_CHIP = `${CHIP_BASE} gap-1 bg-secondary/85 px-2 py-0.5 text-xs font-semibold`
const COMPACT_CHIP = `${CHIP_BASE} bg-secondary/70 px-1.5 py-px text-[0.6875rem] font-medium`

interface TrenchSeaFishRankRowProps {
  players: ReadonlyArray<DeepSeaPlayerState>
  testId?: string
  isFinalStretch?: boolean
}

/**
 * TrenchSeaFishRankRow — density-staffelte fish-rank pill list.
 * Mirrors PyramidTeamRankRow: aria-live region, decorative bits `aria-hidden`,
 * accessible text duplicated via `sr-only` so the live announcement is
 * self-contained. See DETAILED_RANK_COUNT above for the density tiers.
 */
const TrenchSeaFishRankRow = ({
  players,
  testId = "deep-sea-rank-row",
  isFinalStretch,
}: TrenchSeaFishRankRowProps) => {
  const { t } = useTranslation("experience_hud")

  const sorted = [...players].sort((a, b) => {
    const rankDelta = a.rank - b.rank
    if (rankDelta !== 0) return rankDelta
    return a.playerId.localeCompare(b.playerId)
  })

  const cardAriaFor = (player: DeepSeaPlayerState): string =>
    t("deepSeaPresenter.fishCard.ariaLabel", {
      defaultValue:
        "Fisch {{name}} — Rang {{rank}}, {{score}} Punkte, Fortschritt {{progress}}%",
      name: player.name,
      rank: safeInt(player.rank),
      score: safeInt(player.score),
      progress: safeInt(player.progress * 100),
    })

  const detailed = sorted.slice(0, DETAILED_RANK_COUNT)
  const compact = sorted.slice(DETAILED_RANK_COUNT, MAX_VISIBLE_CARDS)
  const collapsed = sorted.slice(MAX_VISIBLE_CARDS)

  return (
    <ol
      data-testid={testId}
      role="list"
      aria-live="polite"
      aria-atomic="false"
      aria-relevant="additions text"
      className="flex flex-wrap items-center gap-1"
    >
      {detailed.map((player) => {
        const safeRank = safeInt(player.rank)
        const safeScore = safeInt(player.score)
        const safeProgress = safeInt(player.progress * 100)
        const cardAria = cardAriaFor(player)
        const finalStretchAria = isFinalStretch
          ? t("deepSeaPresenter.finalStretch.badge", {
              defaultValue: "Finale",
            })
          : null
        return (
          <li
            key={player.playerId}
            data-testid={`deep-sea-fish-card-${player.playerId}`}
            data-player-id={player.playerId}
            data-density="detailed"
            data-rank={safeRank}
            data-score={safeScore}
            data-progress={safeProgress}
            data-final-stretch={isFinalStretch ? "true" : "false"}
            aria-label={cardAria}
            className={DETAILED_CHIP}
          >
            <span className="sr-only">{cardAria}</span>
            {finalStretchAria ? (
              <span className="sr-only">{finalStretchAria}</span>
            ) : null}
            <span aria-hidden="true" className="font-bold tabular-nums">
              {`#${safeRank}`}
            </span>
            <span aria-hidden="true" className="tabular-nums">
              {safeScore}
            </span>
            <span aria-hidden="true">{player.name}</span>
            {isFinalStretch ? (
              <span
                aria-hidden="true"
                data-testid={`deep-sea-fish-final-stretch-${player.playerId}`}
              >
                <Sparkles
                  size={16}
                  className="text-surface-accent"
                  strokeWidth={2.5}
                />
              </span>
            ) : null}
            <span aria-hidden="true" className="opacity-70 tabular-nums">
              {`${safeProgress}%`}
            </span>
          </li>
        )
      })}

      {compact.map((player) => {
        const safeRank = safeInt(player.rank)
        const cardAria = cardAriaFor(player)
        return (
          <li
            key={player.playerId}
            data-testid={`deep-sea-fish-card-${player.playerId}`}
            data-player-id={player.playerId}
            data-density="compact"
            data-rank={safeRank}
            data-score={safeInt(player.score)}
            data-progress={safeInt(player.progress * 100)}
            data-final-stretch={isFinalStretch ? "true" : "false"}
            aria-label={cardAria}
            className={COMPACT_CHIP}
          >
            <span className="sr-only">{cardAria}</span>
            <span aria-hidden="true" className="font-semibold tabular-nums">
              {`#${safeRank}`}
            </span>
            <span aria-hidden="true" className="opacity-80">
              {player.name}
            </span>
          </li>
        )
      })}

      {collapsed.length > 0 ? (
        <li
          data-testid="deep-sea-rank-overflow"
          data-collapsed-count={collapsed.length}
          className={COMPACT_CHIP}
          aria-hidden="true"
        >
          <span className="tabular-nums">
            {t("deepSeaPresenter.rankOverflow.label", {
              defaultValue: "…+{{count}}",
              count: collapsed.length,
            })}
          </span>
        </li>
      ) : null}

      {collapsed.map((player) => (
        <li
          key={player.playerId}
          data-testid={`deep-sea-fish-card-${player.playerId}`}
          data-player-id={player.playerId}
          data-density="collapsed"
          data-rank={safeInt(player.rank)}
          data-score={safeInt(player.score)}
          data-progress={safeInt(player.progress * 100)}
          className="sr-only"
        >
          {cardAriaFor(player)}
        </li>
      ))}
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
  isFinalStretch?: boolean
  variant?: "overlay" | "flow"
  className?: string
  /** Hide the DOM rank pills (TrenchSeaFishRankRow). Pixi HUD chips remain visible. */
  hideRankPills?: boolean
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
  isFinalStretch,
  countdown,
  answerCounter,
  phaseIndicator,
  statusBanner,
  variant = "overlay",
  className = "",
  hideRankPills = false,
  ...experienceHudProps
}: DeepSeaPresenterHudProps) => {
  const { t } = useTranslation("experience_hud")
  const showBottomHud = Boolean(phaseIndicator || countdown || answerCounter)
  const showRankRow = !hideRankPills && players.length > 0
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
        className={`pointer-events-none relative h-full w-full bg-transparent ${className}`.trim()}
      >
        {showRankRow ? (
          <div
            data-testid="deep-sea-rank-row-slot"
            className="pointer-events-none absolute z-20"
            style={{
              top: "var(--experience-safe-top, 4.75rem)",
              left: "var(--experience-safe-left, 0.75rem)",
              // HUD safe-zone: the rank row never spans the full stage. Capped
              // at ~half the width so the trench scene stays the dominant
              // surface even at 30 players (p1-ds-1).
              maxWidth:
                "min(46rem, calc(100% - var(--experience-safe-left, 0.75rem) - var(--experience-safe-right, 0.75rem)))",
            }}
          >
            <TrenchSeaFishRankRow
              players={players}
              isFinalStretch={isFinalStretch}
            />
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
            className="pointer-events-none absolute z-20 grid grid-cols-3 items-end gap-2 sm:gap-3"
            style={{
              right: "var(--experience-safe-right, 0.75rem)",
              bottom: "var(--experience-safe-bottom-pad, 0.75rem)",
              left: "var(--experience-safe-left, 0.75rem)",
            }}
          >
            <div className="pointer-events-auto flex items-end">
              {phaseIndicator ? <PhaseIndicator {...phaseIndicator} /> : null}
            </div>
            <div
              data-testid="deep-sea-timer-slot"
              className="pointer-events-auto flex items-end justify-center"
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
        <TrenchSeaFishRankRow
          players={players}
          isFinalStretch={isFinalStretch}
        />
      ) : null}
      <ExperienceHud
        {...experienceHudProps}
        answerCounter={answerCounter}
        countdown={countdown}
        phaseIndicator={phaseIndicator}
        statusBanner={statusBanner}
        className="shrink-0"
      />
    </div>
  )
}

export default DeepSeaPresenterHud
