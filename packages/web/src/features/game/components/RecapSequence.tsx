/**
 * RecapSequence — manager big-screen card-by-card reveal. Used in TWO places
 * with the SAME machinery (one component, two data sources):
 *   1. End-of-game: the awarded `superlatives`, played BEFORE the podium.
 *   2. Per-round: the round's `roundAwards` (fastest finger, streak, …) on their
 *      OWN full-screen page between the answer reveal and the leaderboard.
 * Walks the cards one at a time (click to advance + an auto-advance timer), each
 * card showing a playful German label + emoji for the key, the winner name, and
 * the formatted value. Ends on a "Podium" cue and calls `onComplete` so the
 * parent can flip to the next screen.
 *
 * A11y: the card content lives in a non-interactive `role="region"`
 * (aria-live="polite") so screen readers announce the award label, winner, and
 * value. Advancing is driven by a real, focusable "Weiter" button; the
 * click-anywhere layer is a non-essential, aria-hidden enhancement on top. The
 * auto-advance timer can be paused/resumed via the explicit Pause button (WCAG 2.2.2).
 *
 * Reduced-motion safe via `useReveal` (opacity-only fallback, no fabricated
 * motion). Pure presentation: no socket / store writes — labels come from i18n
 * (`game:recap.superlative.<key>` / `game:roundRecap.<key>`) with the emoji
 * mapped locally. Sound/haptic cues via Experience-Kit `fireFeedback`.
 */

import type {
  RoundRecapAward,
  Superlative,
  SuperlativeKey,
} from "@razzoozle/common/types/game"
import type { RecapProgress } from "@razzoozle/common/types/game/socket"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import { AutoModeContext } from "@razzoozle/web/features/game/audience"
import {
  DURATION,
  EASE,
  useReveal,
} from "@razzoozle/web/features/game/animation/presets"
import {
  ROUND_RECAP_EMOJI,
  formatRoundRecapValue,
  roundRecapLabelKey,
} from "@razzoozle/web/features/game/recap/formatRoundRecap"
import {
  ICON_PATHS,
  ICON_VIEWBOX,
  type IconName,
} from "@razzoozle/web/features/game/achievements/iconRegistry"
import {
  ROUND_RECAP_GLYPH,
  SUPERLATIVE_GLYPH,
  RECAP_FINAL_GLYPH,
} from "@razzoozle/web/features/game/recap/recapVisuals"
import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import { AnimatePresence, motion } from "motion/react"
import type { Transition } from "motion/react"
import clsx from "clsx"
import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  /** End-of-game superlatives. Provide this OR `roundAwards`. */
  superlatives?: Superlative[]
  /** Per-round recap awards — same cards, sourced from the per-round contract. */
  roundAwards?: RoundRecapAward[]
  /** Fired once the final "Podium" cue has been shown (or the sequence skipped). */
  onComplete?: () => void
  /** ms each card stays before auto-advancing. */
  autoAdvanceMs?: number
  /** Opt OUT of auto-advance (defaults to true → cards advance on their own). */
  autoMode?: boolean
  controls?: boolean
  /** The host's card. Starting point, and followed unless `onProgress` is set. */
  progress?: RecapProgress | null
  /** Host only: reports every change of card or pause, and the end. */
  onProgress?: (_progress: RecapProgress) => void
}

// Playful emoji per superlative key — labels themselves live in i18n (du-form).
const SUPERLATIVE_EMOJI: Record<SuperlativeKey, string> = {
  fastest_finger: "⚡",
  most_correct: "🎯",
  most_wrong: "🙈",
  longest_streak: "🔥",
  biggest_climber: "🧗",
  lucky_guesser: "🍀",
  comeback_kid: "🚀",
  most_achievements: "🏅",
  hardest_question: "🧠",
}

// Sensible per-card hold; cards auto-advance by default at this cadence.
const DEFAULT_AUTO_MS = 4000
// Flip out and in takes 0.5 s of this, which leaves 1.5 s to read the final cue.
const FINAL_CUE_MS = 2000
// A display that follows the host waits this much longer before it goes on by
// itself, in case the host's device has dropped out.
const FOLLOW_GRACE_MS = 3000

/**
 * Formats a superlative's numeric `value` for display.
 *   fastest_finger  → ms → "X.X s"
 *   hardest_question is formatted separately as a share of correct answers.
 *   climbs → places gained, everything else → count.
 */
function formatSuperlativeValue(key: SuperlativeKey, value: number): string {
  if (key === "fastest_finger") {
    return `${(value / 1000).toFixed(1)}\u00a0s`
  }
  if (key === "biggest_climber" || key === "comeback_kid") {
    return `+${value}`
  }
  return `${value}×`
}

// Normalized card shape so the render path is agnostic to the data source.
interface RecapCard {
  key: string
  emoji: string
  /** Material-Symbol glyph rendered in the medal disc. */
  glyph: IconName
  /** i18n key for the label. */
  label: string
  /** Fallback shown if the i18n key is missing. */
  labelFallback: string
  winnerName: string
  winnerAvatar?: string
  /** Already-formatted value string ("" when the key carries no value). */
  value: string
}

// 4-point twinkle star used for the award sparkle effect.
const SPARKLE_PATH =
  "M12 0C12.6 7 17 11.4 24 12C17 12.6 12.6 17 12 24C11.4 17 7 12.6 0 12C7 11.4 11.4 7 12 0Z"
// Sparkle positions around the glyph disc + staggered delays so they twinkle out of sync.
const SPARKLES = [
  { top: "-10%", left: "8%", delay: 0, size: "size-3 md:size-4" },
  { top: "6%", left: "86%", delay: 0.6, size: "size-2.5 md:size-3.5" },
  { top: "82%", left: "-8%", delay: 1.0, size: "size-2.5 md:size-3.5" },
  { top: "88%", left: "82%", delay: 1.4, size: "size-3 md:size-4" },
  { top: "38%", left: "-16%", delay: 0.3, size: "size-2 md:size-3" },
  { top: "44%", left: "102%", delay: 0.9, size: "size-2 md:size-3" },
]

const RecapSequence = ({
  superlatives,
  roundAwards,
  onComplete,
  autoAdvanceMs = DEFAULT_AUTO_MS,
  autoMode = true,
  controls = true,
  progress = null,
  onProgress,
}: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()

  // Build the normalized card list once per render from whichever source was
  // given. roundAwards wins when present; otherwise superlatives.
  const cards: RecapCard[] =
    roundAwards !== undefined
      ? roundAwards.slice(0, 3).map((a) => ({
          key: a.key,
          emoji: ROUND_RECAP_EMOJI[a.key],
          glyph: ROUND_RECAP_GLYPH[a.key],
          label: roundRecapLabelKey(a.key),
          labelFallback: a.key.replace(/_/g, " "),
          winnerName: a.winnerName,
          winnerAvatar: a.winnerAvatar,
          value: formatRoundRecapValue(a.key, a.value),
        }))
      : (superlatives ?? []).map((s) => ({
          key: s.key,
          emoji: SUPERLATIVE_EMOJI[s.key],
          glyph: SUPERLATIVE_GLYPH[s.key],
          label: `game:recap.superlative.${s.key}`,
          labelFallback: s.key.replace(/_/g, " "),
          winnerName: s.key === "hardest_question"
            ? t("game:recap.hardestQuestionNumber", { number: s.winnerName.replace(/^#/, "") })
            : s.winnerName,
          winnerAvatar: s.winnerAvatar,
          value: s.key === "hardest_question"
            ? t("game:recap.hardestQuestionCorrect", { percent: Math.round(s.value) })
            : formatSuperlativeValue(s.key, s.value),
        }))

  // Step state machine: 0..n-1 are the cards, `n` is the final "Podium" cue.
  // Held in one index so click + timer share a single source.
  const total = cards.length
  const [step, setStep] = useState(() => Math.min(progress?.step ?? 0, total))
  // User-controlled pause via the explicit Pause button (WCAG 2.2.2).
  const [paused, setPaused] = useState(progress?.paused ?? false)

  const isFinalCue = step >= total
  const autoStopped = paused
  const serverAdvancesRound = useContext(AutoModeContext) && Boolean(roundAwards && onProgress)

  const advance = useCallback(() => {
    setStep((s) => Math.min(s + 1, total))
    fireFeedback("progress-small")
  }, [total])

  // `onComplete` can be triggered from two independent paths once the final
  // cue is reached (the auto-hold timer below, and the final-cue "Weiter"
  // button rendered further down) — guard so a click that lands right as the
  // timer fires can't hand off to the parent twice.
  const completedRef = useRef(false)
  const fireComplete = useCallback(() => {
    if (completedRef.current) return
    completedRef.current = true
    fireFeedback("phase-complete")
    onProgress?.({ step: total + 1, paused: false })
    onComplete?.()
  }, [onComplete, onProgress, total])

  useEffect(() => {
    onProgress?.({ step, paused })
  }, [onProgress, step, paused])

  const followed = onProgress ? null : progress
  useEffect(() => {
    if (!followed) return
    setPaused(followed.paused)
    if (followed.step > total) {
      fireComplete()
    } else if (followed.step !== step) {
      setStep(followed.step)
      fireFeedback("progress-small")
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a new report moves the cards, not the own timer.
  }, [followed])
  const cardMs = autoAdvanceMs + (followed ? FOLLOW_GRACE_MS : 0)

  // Auto-advance through the cards; the final cue holds briefly then completes.
  // Halted while paused; manual advance via the Weiter button / click layer always still works.
  useEffect(() => {
    if (total === 0) {
      setStep(0)
      // Fall through to the isFinalCue timer below
    }
    // The final "Podium" cue always hands off after a short hold — in manual
    // mode the user clicks through to reach it, then this brief timer fires
    // onComplete so the sequence never dead-ends. A visible "Weiter" button
    // (below) lets the host skip the hold instead of waiting it out.
    if (isFinalCue) {
      // The host can still skip, but its local cue must not beat the server countdown.
      if (serverAdvancesRound) return
      // Displays have no controls but still hand over to the podium.
      if (!controls && !(autoMode && onComplete)) return
      const done = setTimeout(fireComplete, FINAL_CUE_MS)
      return () => clearTimeout(done)
    }
    // Per-card auto-advance runs by default (autoMode defaults to true) at
    // autoAdvanceMs/card; pass autoMode={false} to drive the cards manually
    // (Weiter button / click layer) with no timer.
    if (!autoMode) return
    if (autoStopped) return
    const timer = setTimeout(advance, cardMs)
    return () => clearTimeout(timer)
  }, [
    step,
    total,
    isFinalCue,
    serverAdvancesRound,
    autoStopped,
    advance,
    autoMode,
    cardMs,
    controls,
    onComplete,
    fireComplete,
  ])


  const current = cards[step]
  const awardsTitle = roundAwards ? t("game:roundRecap.title") : t("game:recap.awardsTitle", {
    defaultValue: "Auszeichnungen",
  })

  // 3D card-flip transition between recap cards. Each step change re-keys the
  // card node, so AnimatePresence mode="wait" plays the OLD card's `exit`
  // (rotate away + fade) fully, then mounts the NEW card with `initial`→`animate`
  // (rotate in). The content therefore swaps at the midpoint of the flip while
  // the card edge is turned toward the viewer. The exit accelerates into that
  // edge and the entrance brakes out of it, so the card never stands still there. Reduced motion: no rotateY at all
  // — just an opacity crossfade (instant content swap, no fabricated spin).
  const flipTransition: Transition = reveal.reduced
    ? { duration: DURATION.instant }
    : { duration: DURATION.base, ease: EASE.out }
  const flip = reveal.reduced
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
      }
    : {
        initial: { opacity: 0, rotateY: 90 },
        animate: { opacity: 1, rotateY: 0 },
        exit: {
          opacity: 0,
          rotateY: -90,
          transition: { duration: 0.18, ease: [0.4, 0, 1, 1] as const },
        },
      }

  return (
    <section
      data-testid="recap-sequence"
      role="region"
      aria-label={awardsTitle}
      aria-live="polite"
      className="absolute inset-0 z-40 flex w-full flex-col items-center justify-start gap-2 overflow-hidden text-center [@media(height<34rem)]:overflow-y-auto md:gap-6 md:overflow-y-auto md:px-6 md:supports-[justify-content:safe_center]:justify-center-safe"
    >
      {/* Click-anywhere-to-advance — non-essential enhancement, hidden from AT
          (the Weiter button below is the accessible control). */}
      {controls && (
        <button
          type="button"
          data-testid="recap-advance"
          aria-hidden
          tabIndex={-1}
          onClick={advance}
          className="absolute inset-0 z-0 cursor-pointer focus-visible:outline-none"
        />
      )}

      {/* Title + progress */}
      <motion.h2
        className="relative z-10 mt-auto shrink-0 text-2xl font-bold text-game-fg/90 md:mt-0 md:text-3xl [@media(height>=54rem)]:lg:text-5xl"
        variants={reveal.item()}
        initial="hidden"
        animate="visible"
        transition={reveal.spring}
      >
        {awardsTitle}
      </motion.h2>

      {/* Perspective container — gives the flipping card depth so the rotateY
          reads as a real 3D turn rather than a flat squash. */}
      <div
        className="relative z-10 flex min-h-0 w-full touch-pan-y flex-col items-center overflow-y-auto px-6 py-1 last:mb-auto [@media(height<34rem)]:flex-none [@media(height<34rem)]:overflow-visible md:flex-none md:flex-row md:justify-center md:overflow-visible md:p-0 md:last:mb-0"
        style={{ perspective: 1200 }}
      >
        <AnimatePresence mode="wait">
          {!isFinalCue && current ? (
            // Medal/card surface — the award reads as a flat light award card
            // on the cream field, not bare floating text.
            <motion.div
              key={`card-${step}`}
              className="relative my-auto flex w-full max-w-4xl [@media(height>=54rem)]:lg:max-w-7xl [@media(height>=54rem)]:lg:py-14 shrink-0 flex-col items-stretch justify-between gap-2 rounded-theme border border-hairline bg-surface px-4 py-3 text-center text-balance shadow-flat md:flex-row md:gap-8 md:px-12 md:py-8"
              style={{ transformStyle: "preserve-3d", backfaceVisibility: "hidden" }}
              initial={flip.initial}
              animate={flip.animate}
              exit={flip.exit}
              transition={flipTransition}
            >
              {/* Award side — glyph pulses once, sparkles twinkle in CSS (reduced-motion safe) */}
              <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 text-center md:gap-5">
                <span
                  className="relative flex size-16 items-center justify-center rounded-full border-4 border-hairline bg-surface md:size-32 [@media(height>=54rem)]:lg:size-52"
                  aria-hidden
                >
                  {!reveal.reduced &&
                    SPARKLES.map((s, i) => (
                      <svg
                        key={i}
                        viewBox="0 0 24 24"
                        aria-hidden
                        className={clsx(
                          "absolute animate-twinkle text-accent",
                          s.size,
                        )}
                        // Negative delay: every star starts inside its loop.
                        style={{
                          top: s.top,
                          left: s.left,
                          animationDelay: `-${s.delay}s`,
                        }}
                      >
                        <path d={SPARKLE_PATH} fill="currentColor" />
                      </svg>
                    ))}
                  <motion.svg
                    viewBox={ICON_VIEWBOX}
                    className="text-primary-readable relative size-9 md:size-20 [@media(height>=54rem)]:lg:size-32"
                    aria-hidden
                    animate={reveal.reduced ? undefined : { scale: [1, 1.08, 1] }}
                    transition={{ duration: 0.6, ease: "easeInOut" }}
                  >
                    <path d={ICON_PATHS[current.glyph]} fill="currentColor" />
                  </motion.svg>
                </span>
                <p className="text-xl font-bold text-field-ink wrap-anywhere hyphens-auto md:text-3xl lg:text-4xl [@media(height>=54rem)]:lg:text-6xl">
                  {t(current.label, { defaultValue: current.labelFallback })}
                </p>
              </div>

              {/* Vertical divider — subtle separator with breathing room */}
              <div
                aria-hidden
                className="h-px w-full bg-hairline md:h-2/3 md:w-px md:shrink-0 md:self-center"
              />

              {/* Winner side — avatar + name + value, centered to mirror the award side */}
              <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 text-center md:gap-5">
                {current.key !== "hardest_question" && (
                  <Avatar
                    src={current.winnerAvatar}
                    name={current.winnerName}
                    size={64}
                    className="mx-auto md:min-h-32 md:min-w-32 md:text-5xl! [@media(height>=54rem)]:lg:min-h-52 [@media(height>=54rem)]:lg:min-w-52 [@media(height>=54rem)]:lg:text-7xl!"
                  />
                )}
                <p className="text-xl font-bold text-field-ink wrap-anywhere hyphens-auto md:text-3xl lg:text-4xl [@media(height>=54rem)]:lg:text-6xl">
                  {current.winnerName}
                </p>
                {current.value ? (
                  <p className="rounded-full border border-hairline bg-surface px-5 py-1 text-base font-bold text-field-ink tabular-nums md:py-2 md:text-xl [@media(height>=54rem)]:lg:px-8 [@media(height>=54rem)]:lg:text-4xl">
                    {current.value}
                  </p>
                ) : null}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="final-cue"
              className="relative my-auto flex shrink-0 flex-col items-center gap-3"
              style={{ transformStyle: "preserve-3d", backfaceVisibility: "hidden" }}
              initial={flip.initial}
              animate={flip.animate}
              exit={flip.exit}
              transition={flipTransition}
            >
              <svg
                viewBox={ICON_VIEWBOX}
                className="text-primary-readable size-24 md:size-28"
                aria-hidden
              >
                <path d={ICON_PATHS[RECAP_FINAL_GLYPH]} fill="currentColor" />
              </svg>
              <p className="text-3xl font-bold text-field-ink md:text-4xl">
                {roundAwards
                  ? t(total ? "game:roundRecap.complete" : "game:roundRecap.noAwards")
                  : t("game:recap.podiumCue", { defaultValue: "Und jetzt: Das Podium" })}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Controls: progress dots + buttons (per-card), or the final-cue advance */}
      {!isFinalCue ? (
        <div className="relative z-10 mx-6 mb-auto flex shrink-0 flex-col items-center gap-2 self-stretch rounded-theme bg-surface px-3 py-2 md:m-0 md:gap-5 md:self-auto md:bg-transparent md:p-0">
          {total > 1 && (
            <div className="flex items-center gap-3">
              {/* Progress dots — one per card, filling step-by-step as the index advances
                  (a dot lights only once its card has been reached). */}
              <div className="flex items-center gap-2" aria-hidden="true">
                {cards.map((c, i) => (
                  <span
                    key={`${c.key}-${i}`}
                    className={`size-3 rounded-full border-2 border-field-ink md:size-4 ${i <= step ? "bg-field-ink" : "bg-white"}`}
                  />
                ))}
              </div>
              <p className="text-lg font-bold tabular-nums text-game-fg md:text-2xl [@media(height>=54rem)]:lg:text-4xl">
                <span className="sr-only">
                  {t("game:recap.awardProgress", { current: step + 1, total })}
                </span>
                <span aria-hidden="true">{step + 1} / {total}</span>
              </p>
            </div>
          )}

          {/* Pause/Resume + Weiter buttons via shared Button component */}
          {controls && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setPaused((p) => !p)}
                aria-pressed={paused}
              >
                {paused
                  ? t("game:recap.resume")
                  : t("game:recap.pause")}
              </Button>
              {roundAwards && onComplete && (
                <Button variant="ghost" size="md" onClick={fireComplete}>
                  {t("common:skip")}
                </Button>
              )}
              <Button
                variant="primary"
                size="md"
                data-testid="recap-advance"
                onClick={advance}
              >
                {t("game:recap.advance")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        // Final-cue advance: fires the same `fireComplete` the FINAL_CUE_MS auto-hold
        // timer uses, so the host isn't stuck waiting on it — a real click can
        // hand off immediately. Guarded above, so this can't double-fire even
        // if it lands right as the timer resolves.
        controls && (
          <div className="relative z-10 mx-6 mb-auto flex shrink-0 items-center justify-center self-stretch rounded-theme bg-surface px-3 py-2 md:m-0 md:self-auto md:bg-transparent md:p-0">
            <Button
              variant="primary"
              size="md"
              data-testid="recap-final-advance"
              onClick={fireComplete}
            >
              {t("game:recap.advance")}
            </Button>
          </div>
        )
      )}
    </section>
  )
}

export default RecapSequence
