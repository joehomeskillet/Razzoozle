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
 * Mechanics visibility (WP pyrmech-1, scene-quality-direction.md §7.1):
 * two server-computed values reached no display before this change —
 * `PyramidTeamState.lastRatio` (last round's correct-member ratio, only
 * ever shown in the dev harness) and the streak scoring multiplier
 * (`scoring.rs` STREAK_STEP/STREAK_CAP, cap 5 → ×1.5), which the wire
 * protocol never surfaces per-team at all — it lives on the generic
 * per-player `Player.streak`, already folded into `score` before
 * Pyramid ever aggregates it (see `deriveHotStreakTeamIds` below for the
 * client-side proxy this HUD uses instead). Both land here, in the
 * rank-row pill, rather than on the climbers (`rendering/climberSlots.ts`):
 * the climber slot manager is a pure factory driven exclusively by
 * `PyramidScene.ts`'s `updateSnapshot` loop (parallel WP `pyrfix-1`, out
 * of bounds for this package), so a new per-team visual there would have
 * no caller and never actually render — dead capability, not a shipped
 * feature.
 *
 * Content-guard (shared/hud contract, WP-KIT-05): the prop interface
 * inherits from `ExperienceHudProps` with the forbidden question /
 * answer / player keys removed via `Omit`, so TypeScript rejects them
 * at compile time. The companion content-guard test asserts the
 * negative case at runtime too (with sentinel strings per forbidden
 * prop; pyr-p6-a fix-runde-1).
 */
import { useRef } from "react"
import { useReducedMotion } from "motion/react"
import { useTranslation } from "react-i18next"

import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"
import { teamDot } from "@razzoozle/web/features/game/utils/teams"

import {
  ExperienceHud,
  type ExperienceHudProps,
} from "../shared/hud/ExperienceHud"
import { AnswerCounter } from "../shared/hud/AnswerCounter"
import { CountdownDisplay } from "../shared/hud/CountdownDisplay"
import { PhaseIndicator } from "../shared/hud/PhaseIndicator"
import { StatusBanner } from "../shared/hud/StatusBanner"
import { Sparkles } from "lucide-react"

const safeInt = (value: number, fallback = 0): number => {
  if (!Number.isFinite(value)) return fallback
  return Math.max(0, Math.floor(value))
}

/** `lastRatio` clamped + rendered as a whole percent (0-100). */
const safeRatioPercent = (ratio: number): number => {
  if (!Number.isFinite(ratio)) return 0
  return Math.round(Math.min(1, Math.max(0, ratio)) * 100)
}

/**
 * Consecutive fully-correct post-reveal rounds before a team's "hot
 * streak" badge lights up. Mirrors DeepSea's `player.streak >= 3` aura
 * threshold (`TrenchScene.ts:275-278`) — same visual-language cue across
 * experiences, even though the underlying signal differs (see module doc).
 */
const TEAM_STREAK_ROUND_THRESHOLD = 3
/** `lastRatio` value for a fully-correct round (every eligible member right). */
const PERFECT_ROUND_RATIO = 1

interface TeamRoundStreakEntry {
  /** Consecutive fully-correct post-reveal rounds seen so far. */
  count: number
  // Whether `lastRatio` was defined (post-reveal) on the previous call —
  // detects the undefined -> defined flank so a round is only ever
  // counted once, no matter how many re-renders land during the same
  // post-reveal window (countdown ticks, other prop churn). 
  hadRatioLastCall: boolean
}

/**
 * Pure, edge-triggered "team is on a streak" derivation (Design
 * Principle 2 — flanks against the last snapshot, never per-frame).
 *
 * There is no per-team streak counter on the wire (`Player.streak` is
 * per-player and already folded into `score` before Pyramid aggregates
 * it — scoring.rs). `lastRatio === 1` for several rounds running is the
 * closest real, already-transmitted signal that a team's members are
 * mid-streak (each of them individually needs a run of correct answers
 * to hold a perfect team ratio), so this counts consecutive perfect
 * rounds rather than inventing a number that would never match the
 * backend's own counter.
 *
 * `history` is mutated in place — the caller owns its lifetime (a ref in
 * the component, a plain Map in tests).
 */
export function deriveHotStreakTeamIds(
  teams: ReadonlyArray<Pick<PyramidTeamState, "teamId" | "lastRatio">>,
  history: Map<string, TeamRoundStreakEntry>,
): Set<string> {
  const hot = new Set<string>()
  const seen = new Set<string>()

  for (const team of teams) {
    seen.add(team.teamId)
    const entry = history.get(team.teamId) ?? {
      count: 0,
      hadRatioLastCall: false,
    }
    const ratioDefined = team.lastRatio !== undefined

    if (ratioDefined && !entry.hadRatioLastCall) {
      entry.count =
        team.lastRatio === PERFECT_ROUND_RATIO ? entry.count + 1 : 0
    }
    entry.hadRatioLastCall = ratioDefined
    history.set(team.teamId, entry)

    if (entry.count >= TEAM_STREAK_ROUND_THRESHOLD) hot.add(team.teamId)
  }

  // Roster churn: drop teams no longer present so a rejoin starts fresh.
  for (const teamId of history.keys()) {
    if (!seen.has(teamId)) history.delete(teamId)
  }

  return hot
}

/**
 * Rubik has no OpenType `zero` feature, so `slashed-zero` has no effect on it.
 * Each zero carries Rubik's fraction slash (as tall as the digits) instead.
 */
const Numerals = ({ children }: { children: string }) =>
  children.split(/(0)/).map((part, index) =>
    part === "0" ? (
      <span
        key={index}
        data-slashed-zero
        className="relative inline-block"
      >
        0
        <span aria-hidden="true" className="absolute top-0 left-1/2 -translate-x-1/2">
          ⁄
        </span>
      </span>
    ) : (
      part
    ),
  )

/** The sky on the left of the climbers, on every step. The host has less of it. */
const HINT_WIDTH = "max(24vw, 14rem)"

interface PyramidTeamRankRowProps {
  teams: ReadonlyArray<PyramidTeamState>
  stepCount: number
  testId?: string
  isFinalStretch?: boolean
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
  isFinalStretch,
}: PyramidTeamRankRowProps) => {
  const { t } = useTranslation("experience_hud")
  const reducedMotion = useReducedMotion() ?? false
  const safeStepCount = safeInt(stepCount)
  const sorted = [...teams].sort((a, b) => {
    const rankDelta = a.rank - b.rank
    if (rankDelta !== 0) return rankDelta
    return a.teamId.localeCompare(b.teamId)
  })

  // Cross-snapshot streak history lives in a ref (this component persists
  // across re-renders in the real app; only the identity guard below
  // prevents recomputation on incidental re-renders with the same `teams`
  // reference — a documented React pattern for memoizing derived state
  // during render, not an effect/animation system).
  const streakHistoryRef = useRef<Map<string, TeamRoundStreakEntry>>(
    new Map(),
  )
  const lastTeamsRef = useRef<ReadonlyArray<PyramidTeamState> | null>(null)
  const hotStreakTeamIdsRef = useRef<Set<string>>(new Set())
  if (lastTeamsRef.current !== teams) {
    hotStreakTeamIdsRef.current = deriveHotStreakTeamIds(
      teams,
      streakHistoryRef.current,
    )
    lastTeamsRef.current = teams
  }
  const hotStreakTeamIds = hotStreakTeamIdsRef.current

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
        const { lastRatio } = team
        const ratioPercent = lastRatio === undefined ? null : safeRatioPercent(lastRatio)
        const isHotStreak = hotStreakTeamIds.has(team.teamId)
        const dotClass = teamDot(team.teamId)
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
        const ratioAria =
          ratioPercent !== null
            ? t("pyramidPresenter.teamCard.ratioAria", {
                defaultValue: "Trefferquote letzte Runde {{ratioPercent}} Prozent",
                ratioPercent,
              })
            : null
        const streakAria = isHotStreak
          ? t("pyramidPresenter.teamCard.streakAria", {
              defaultValue: "Serie aktiv — Punktebonus auf die nächste Antwort",
            })
          : null
        const finalStretchAria = isFinalStretch
          ? t("pyramidPresenter.finalStretch.badge", {
              defaultValue: "Finale",
            })
          : null
        return (
          <li
            key={team.teamId}
            data-testid={`pyramid-team-card-${team.teamId}`}
            data-team-id={team.teamId}
            data-rank={team.rank}
            data-step={safeStep}
            data-step-count={safeStepCount}
            data-hot-streak={isHotStreak ? "true" : "false"}
            data-final-stretch={isFinalStretch ? "true" : "false"}
            aria-label={cardAria}
            className="inline-flex shrink-0 items-center gap-[0.3em] rounded-full border border-hairline bg-surface px-[0.6em] py-[0.15em] font-display text-stage-label leading-tight font-semibold text-field-ink tabular-nums"
          >
            <span className="sr-only">{progressAria}</span>
            {ratioAria ? <span className="sr-only">{ratioAria}</span> : null}
            {streakAria ? (
              <span className="sr-only">{streakAria}</span>
            ) : null}
            {finalStretchAria ? (
              <span className="sr-only">{finalStretchAria}</span>
            ) : null}
            <span aria-hidden="true" className="font-bold">
              <Numerals>{`#${team.rank}`}</Numerals>
            </span>
            {dotClass ? (
              <span
                aria-hidden="true"
                data-testid={`pyramid-team-dot-${team.teamId}`}
                className={`h-[0.6em] w-[0.6em] shrink-0 rounded-full ${dotClass}`}
              />
            ) : null}
            <span aria-hidden="true">{team.name}</span>
            {isHotStreak ? (
              <span
                aria-hidden="true"
                data-testid={`pyramid-team-streak-${team.teamId}`}
                style={{ color: "var(--streak-color)" }}
              >
                {"\u{1F525}"}
              </span>
            ) : null}
            {isFinalStretch ? (
              <span
                aria-hidden="true"
                data-testid={`pyramid-team-final-stretch-${team.teamId}`}
              >
                <Sparkles
                  className="h-[0.8em] w-[0.8em] text-field-ink"
                  strokeWidth={2.5}
                />
              </span>
            ) : null}
            <span aria-hidden="true" className="opacity-70">
              <Numerals>{`${safeStep}/${safeStepCount}`}</Numerals>
            </span>
            {ratioPercent !== null ? (
              <span
                aria-hidden="true"
                data-testid={`pyramid-team-ratio-${team.teamId}`}
                // Without it four cards take two rows on a phone instead of four.
                className="opacity-70 max-sm:hidden"
              >
                <Numerals>{`${ratioPercent}%`}</Numerals>
              </span>
            ) : null}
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
  isFinalStretch?: boolean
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
  isFinalStretch,
  countdown,
  answerCounter,
  phaseIndicator,
  statusBanner,
  variant = "overlay",
  className = "",
  ...experienceHudProps
}: PyramidPresenterHudProps) => {
  const { t } = useTranslation("experience_hud")
  const showBottomHud = Boolean(phaseIndicator || countdown || answerCounter)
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
        {showRankRow || statusBanner ? (
          <div
            data-testid="pyramid-rank-row-slot"
            className="pointer-events-none absolute z-20"
            style={{
              top: "var(--experience-safe-top, 0.75rem)",
              left: "var(--experience-safe-left, 0.75rem)",
              maxWidth:
                "calc(100% - var(--experience-safe-left, 0.75rem) - var(--experience-safe-right, 0.75rem))",
            }}
          >
            {showRankRow && (
              <PyramidTeamRankRow
                teams={teams}
                stepCount={stepCount}
                isFinalStretch={isFinalStretch}
              />
            )}
            {/* A message takes the place of the hint, the only one beside the climbers. */}
            {statusBanner ? (
              <div data-testid="pyramid-event-banner" className="pointer-events-auto mt-1" style={{ maxWidth: HINT_WIDTH }}>
                <StatusBanner {...statusBanner} />
              </div>
            ) : teams.some((team) => team.step > 0) && (
              <p
                // An upright screen has no sky beside the climbers, so there it is only read out.
                className="mt-1 w-fit rounded-theme bg-surface px-2.5 py-1 text-stage-label leading-[1.15] font-medium text-field-ink portrait:sr-only"
                style={{ maxWidth: HINT_WIDTH }}
              >
                {t("game:finalResults.pyramidRanking")}
              </p>
            )}
          </div>
        ) : null}

        {/* The standings keep the top, so nothing moves when the time comes or goes.
            Down there is only grass. */}
        {showBottomHud ? (
          <div
            data-testid="pyramid-bottom-hud"
            className="pointer-events-none absolute z-20 flex flex-col gap-2 sm:flex-row-reverse sm:items-end sm:gap-3"
            style={{
              right: "var(--experience-safe-right, 0.75rem)",
              bottom: "var(--experience-safe-bottom-pad, 0.75rem)",
              left: "var(--experience-safe-left, 0.75rem)",
            }}
          >
            <div
              data-testid="pyramid-answer-counter-slot"
              className="pointer-events-auto flex shrink-0 justify-end"
            >
              {answerCounter ? <AnswerCounter {...answerCounter} /> : null}
            </div>
            <div data-testid="pyramid-timer-slot" className="pointer-events-auto flex min-w-0 flex-1 items-end max-sm:min-h-12">
              {countdown
                ? <CountdownDisplay {...countdown} label={phaseIndicator ? <PhaseIndicator {...phaseIndicator} bare /> : countdown.label} />
                : phaseIndicator && <PhaseIndicator {...phaseIndicator} />}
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
        <PyramidTeamRankRow
          teams={teams}
          stepCount={stepCount}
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

export default PyramidPresenterHud
