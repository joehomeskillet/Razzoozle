/**
 * Pyramid presenter HUD — content-free (never question/answer/player data).
 *
 * pyr-p6-a: composition over the shared/hud kit primitives plus a
 * presenter-specific team-rank row (Name, Stufe, Rang). Follows the
 * FlowerBattlePresenterHud structural pattern (overlay / flow variants,
 * transparent root in immersive, absolute safe-zone slots) so the
 * presenter stage composition stays uniform across experiences.
 *
 * Design contract: docs/design/pyramid-maya-design.md §3 (HUD).
 * - "kein Sonder-HUD": primitives from experiences/shared/hud only;
 *   no new bespoke HUD chip module is introduced.
 * - Safe-Zones: rank row + status banner + bottom HUD pin to
 *   `--experience-safe-*` via inline `style={{}}` (Design Governance §2
 *   forbids arbitrary Tailwind `[var(--...)]` classes; the CSS variable
 *   references stay intact so climbers — centre of the canvas — never
 *   cover question/timer/controls).
 * - a11y: the rank list is an `aria-live="polite"` region so screen
 *   readers announce Rang-/Stufen-Flanken; each pill carries the full
 *   `pyramidPresenter.teamCard.ariaLabel` so the announcement is
 *   self-contained even when the live region is paused.
 * - reduced-motion: `useReducedMotion()` from motion/react is exposed
 *   via `data-reduced-motion` so behaviour / E2E can assert it without
 *   any motion happening in this surface (this HUD has no transitions
 *   of its own; the data attribute documents the intent and lets future
 *   decorative pieces branch on it).
 *
 * Content-guard (shared/hud contract, WP-KIT-05): the prop interface
 * inherits from `ExperienceHudProps` with the forbidden question /
 * answer / player keys removed via `Omit`, so TypeScript rejects them
 * at compile time. The companion content-guard test asserts the
 * negative case at runtime too (with sentinel strings per forbidden
 * prop; pyr-p6-a fix-runde-1).
 */
import { useReducedMotion } from "motion/react"
import { useTranslation } from "react-i18next"

import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"

import {
  ExperienceHud,
  type ExperienceHudProps,
} from "../shared/hud/ExperienceHud"
import { AnswerCounter } from "../shared/hud/AnswerCounter"
import { CountdownDisplay } from "../shared/hud/CountdownDisplay"
import { StatusBanner } from "../shared/hud/StatusBanner"

const safeInt = (value: number, fallback = 0): number => {
  if (!Number.isFinite(value)) return fallback
  return Math.max(0, Math.floor(value))
}

interface PyramidTeamRankRowProps {
  teams: ReadonlyArray<PyramidTeamState>
  stepCount: number
  testId?: string
}

/**
 * PyramidTeamRankRow — compact team-rank pill list (Name, Stufe, Rang).
 * Mirrors FlowerBattleSeasonRow: aria-live region, decorative bits
 * `aria-hidden`, accessible text duplicated via `sr-only` so the live
 * announcement is self-contained.
 */
const PyramidTeamRankRow = ({
  teams,
  stepCount,
  testId = "pyramid-rank-row",
}: PyramidTeamRankRowProps) => {
  const { t } = useTranslation("experience_hud")
  const reducedMotion = useReducedMotion() ?? false
  const safeStepCount = safeInt(stepCount)
  const sorted = [...teams].sort((a, b) => {
    const rankDelta = a.rank - b.rank
    if (rankDelta !== 0) return rankDelta
    return a.teamId.localeCompare(b.teamId)
  })
  return (
    <ol
      data-testid={testId}
      data-reduced-motion={reducedMotion ? "true" : "false"}
      role="list"
      aria-live="polite"
      aria-atomic="false"
      aria-relevant="additions text"
      className="flex flex-wrap items-center gap-1.5"
    >
      {sorted.map((team) => {
        const safeStep = safeInt(team.step)
        const cardAria = t("pyramidPresenter.teamCard.ariaLabel", {
          defaultValue:
            "Team {{name}} — Stufe {{step}} von {{maxStep}}, Rang {{rank}}",
          name: team.name,
          step: safeStep,
          maxStep: safeStepCount,
          rank: team.rank,
        })
        const progressAria = t("pyramidPresenter.teamCard.progressAria", {
          defaultValue: "Kletter-Fortschritt {{step}} von {{maxStep}}",
          step: safeStep,
          maxStep: safeStepCount,
        })
        return (
          <li
            key={team.teamId}
            data-testid={`pyramid-team-card-${team.teamId}`}
            data-team-id={team.teamId}
            data-rank={team.rank}
            data-step={safeStep}
            data-step-count={safeStepCount}
            aria-label={cardAria}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink"
          >
            <span className="sr-only">{progressAria}</span>
            <span aria-hidden="true" className="font-bold tabular-nums">
              {`#${team.rank}`}
            </span>
            <span aria-hidden="true">{team.name}</span>
            <span aria-hidden="true" className="opacity-70 tabular-nums">
              {`${safeStep}/${safeStepCount}`}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export interface PyramidPresenterHudProps extends Omit<
  ExperienceHudProps,
  | "question"
  | "questions"
  | "answer"
  | "answers"
  | "player"
  | "players"
  | "playerData"
> {
  teams: ReadonlyArray<PyramidTeamState>
  stepCount: number
  variant?: "overlay" | "flow"
  className?: string
}

/**
 * PyramidPresenterHud — additive presenter HUD for Pyramid (pyr-p6-a).
 *
 * Variant contract (matches FlowerBattlePresenterHud):
 * - `overlay` (default) — full-bleed transparent root, slots pinned to
 *   safe-zones. Used in the immersive `presenterLayout="experience-
 *   immersive"` parent (GameWrapper / PyramidDisplay). Never claims a
 *   background panel — the Pixi canvas shines through.
 * - `flow` — natural-height flex column, the rank row sits above the
 *   shared/hud `ExperienceHud` composition. Used in flow / non-immersive
 *   embeds (e.g. preview harnesses).
 *
 * The HUD owns NO progress / countdown / rank logic — callers describe
 * WHAT to display; computation lives upstream (climb projection in the
 * Rust engine + game:experience envelope).
 */
export const PyramidPresenterHud = ({
  teams,
  stepCount,
  countdown,
  answerCounter,
  statusBanner,
  variant = "overlay",
  className = "",
  ...experienceHudProps
}: PyramidPresenterHudProps) => {
  const { t } = useTranslation("experience_hud")
  const showBottomHud = Boolean(countdown || answerCounter)
  const showRankRow = teams.length > 0
  const regionLabel = t("hud.regionLabel", {
    defaultValue: "Pyramid presenter HUD",
  })

  if (variant === "overlay") {
    return (
      <div
        data-testid="pyramid-presenter-hud"
        data-hud-variant="overlay"
        role="region"
        aria-label={regionLabel}
        className={`relative h-full w-full bg-transparent ${className}`.trim()}
      >
        {showRankRow ? (
          <div
            data-testid="pyramid-rank-row-slot"
            className="pointer-events-none absolute z-20"
            style={{
              top: "var(--experience-safe-top, 4.75rem)",
              left: "var(--experience-safe-left, 0.75rem)",
              maxWidth:
                "calc(100% - var(--experience-safe-left, 0.75rem) - var(--experience-safe-right, 0.75rem))",
            }}
          >
            <PyramidTeamRankRow teams={teams} stepCount={stepCount} />
          </div>
        ) : null}

        {statusBanner ? (
          <div
            data-testid="pyramid-event-banner"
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
            data-testid="pyramid-bottom-hud"
            className="pointer-events-none absolute z-20 flex items-end justify-between gap-2 sm:gap-3"
            style={{
              right: "var(--experience-safe-right, 0.75rem)",
              bottom: "var(--experience-safe-bottom-pad, 0.75rem)",
              left: "var(--experience-safe-left, 0.75rem)",
            }}
          >
            <div
              data-testid="pyramid-timer-slot"
              className="pointer-events-auto flex flex-1 items-end justify-center"
            >
              {countdown ? <CountdownDisplay {...countdown} /> : null}
            </div>
            <div
              data-testid="pyramid-answer-counter-slot"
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
      data-testid="pyramid-presenter-hud"
      data-hud-variant="flow"
      role="region"
      aria-label={regionLabel}
      className={`flex w-full flex-col gap-3 bg-transparent ${className}`.trim()}
    >
      {showRankRow ? (
        <PyramidTeamRankRow teams={teams} stepCount={stepCount} />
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

export default PyramidPresenterHud