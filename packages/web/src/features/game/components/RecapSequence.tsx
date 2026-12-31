/**
 * RecapSequence — manager big-screen card-by-card reveal. Used in TWO places
 * with the SAME machinery (one component, two data sources):
 *   1. End-of-game: the awarded `superlatives`, played BEFORE the podium.
 *   2. Per-round: the round's `roundAwards` (fastest finger, streak, …) on their
 *      OWN full-screen page between the answer reveal and the leaderboard.
 * Walks the cards one at a time (click to advance + an auto-advance timer), each
 * card showing the symbol and name of the award, the winner and the formatted
 * value. Ends on a "Podium" cue and calls `onComplete` so the
 * parent can flip to the next screen.
 *
 * A11y: the card content lives in a non-interactive `role="region"`
 * (aria-live="polite") so screen readers announce the award label, winner, and
 * value. Advancing is driven by a real, focusable "Weiter" button; the
 * click-anywhere layer is a non-essential, aria-hidden enhancement on top. The
 * auto-advance timer can be paused/resumed via the explicit Pause button (WCAG 2.2.2).
 *
 * The cards only fade, so nothing competes with the names. Pure presentation: no
 * socket / store writes — labels come from i18n
 * (`game:recap.superlative.<key>` / `game:roundRecap.<key>`). Sound/haptic cues via Experience-Kit `fireFeedback`.
 */

import type {
  RoundRecapAward,
  RoundRecapKey,
  Superlative,
  SuperlativeKey,
} from "@razzoozle/common/types/game"
import type { RecapProgress } from "@razzoozle/common/types/game/socket"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import { gestureArt } from "@razzoozle/web/features/characters/art/gesture"
import { recapArt } from "@razzoozle/web/features/characters/art/recap"
import { storyRatio, storyVictory } from "@razzoozle/web/features/characters/art/story"
import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import { CharacterGesture } from "@razzoozle/web/features/characters/CharacterGesture"
import { useCharacters } from "@razzoozle/web/features/characters/useCharacters"
import { AutoModeContext, useGameAudience } from "@razzoozle/web/features/game/audience"
import { GameMark } from "@razzoozle/web/features/game/components/player/GameMark"
import { useMedia } from "@razzoozle/web/features/game/hooks/useMedia"
import {
  DURATION,
  useReveal,
} from "@razzoozle/web/features/game/animation/presets"
import {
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
import clsx from "clsx"
import { AnimatePresence, motion } from "motion/react"
import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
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
  hidden?: boolean
  /** The host's card. Starting point, and followed unless `onProgress` is set. */
  progress?: RecapProgress | null
  /** Host only: reports every change of card or pause, and the end. */
  onProgress?: (_progress: RecapProgress) => void
}

// Sensible per-card hold; cards auto-advance by default at this cadence.
const DEFAULT_AUTO_MS = 4000
// Fading out and in takes 0.4 s of this, which leaves 1.6 s to read the final cue.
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
  sourceStep: number
  key: RoundRecapKey | SuperlativeKey
  /** Material-Symbol glyph above the label. */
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

const RecapSequence = ({
  superlatives,
  roundAwards,
  onComplete,
  autoAdvanceMs = DEFAULT_AUTO_MS,
  autoMode = true,
  controls = true,
  hidden = false,
  progress = null,
  onProgress,
}: Props) => {
  const { t, i18n } = useTranslation()
  const reveal = useReveal()
  const showCharacters = useCharacters("moment") === "full"
  const audience = useGameAudience()
  const board = useMedia("(min-width: 768px) and (min-height: 480px)") && audience !== "player"
  // Both recap parents are positioned. The podium also clips its scrolling list.
  // Mount the board in the same stage frame as the lobby, below the toolbar.
  const [frame, setFrame] = useState<Element | null>(null)
  const locateFrame = useCallback((node: HTMLSpanElement | null) => {
    setFrame(node?.closest("[data-content-transition-key]") ?? node?.parentElement ?? null)
  }, [])
  const stageValue = (key: RoundRecapKey | SuperlativeKey, value: number | undefined) => {
    if (audience === "player" || value === undefined) return
    if (key === "fastest_finger" || key === "slowest_player") {
      return t("game:recap.myCard.seconds", {
        value: (value / 1000).toLocaleString(i18n.resolvedLanguage, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }),
      })
    }
    if (key === "rank_climber" || key === "biggest_climber") {
      return t("game:recap.places", { count: value })
    }
  }

  // Build the normalized card list once per render from whichever source was
  // given. roundAwards wins when present; otherwise superlatives.
  const cards: RecapCard[] =
    roundAwards !== undefined
      ? roundAwards.slice(0, 3).map((a, sourceStep) => ({
          sourceStep,
          key: a.key,
          glyph: ROUND_RECAP_GLYPH[a.key],
          label: roundRecapLabelKey(a.key),
          labelFallback: a.key.replace(/_/g, " "),
          winnerName: a.winnerName,
          winnerAvatar: a.winnerAvatar,
          value: stageValue(a.key, a.value) ?? formatRoundRecapValue(a.key, a.value),
        }))
      : (superlatives ?? []).map((s, sourceStep) => ({
          sourceStep,
          key: s.key,
          glyph: SUPERLATIVE_GLYPH[s.key],
          label: `game:recap.superlative.${s.key}`,
          labelFallback: s.key.replace(/_/g, " "),
          winnerName: s.key === "hardest_question"
            ? t("game:recap.hardestQuestionNumber", { number: s.winnerName.replace(/^#/, "") })
            : s.winnerName,
          winnerAvatar: s.winnerAvatar,
          value: s.key === "hardest_question"
            ? t("game:recap.hardestQuestionCorrect", { percent: Math.round(s.value) })
            : stageValue(s.key, s.value) ?? formatSuperlativeValue(s.key, s.value),
        }))

  // Step state machine: 0..n-1 are the cards, `n` is the final "Podium" cue.
  // Held in one index so click + timer share a single source.
  // Restored games may still carry these awards. Keep the original indices on
  // the wire so a restored host and paired display agree on the current card.
  const sourceTotal = cards.length
  const visibleCards = audience === "player" ? cards
    : cards.filter(({ key }) => key !== "slowest_player" && key !== "most_wrong")
  const total = visibleCards.length
  const visibleStep = (sourceStep: number) => {
    const index = visibleCards.findIndex((card) => card.sourceStep >= sourceStep)
    return index < 0 ? total : index
  }
  const [step, setStep] = useState(() => visibleStep(progress?.step ?? 0))
  const startStep = useRef(step)
  const [resumed] = useState(() => !!progress && (progress.step > 0 || progress.paused))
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
    onProgress?.({ step: sourceTotal + 1, paused: false })
    onComplete?.()
  }, [onComplete, onProgress, sourceTotal])

  const sourceStep = visibleCards[step]?.sourceStep ?? sourceTotal
  useEffect(() => {
    onProgress?.({ step: sourceStep, paused })
  }, [onProgress, sourceStep, paused])

  const followed = onProgress ? null : progress
  useEffect(() => {
    if (!followed) return
    setPaused(followed.paused)
    if (followed.step > sourceTotal) {
      fireComplete()
    } else {
      const next = visibleStep(followed.step)
      if (next !== step) {
        setStep(next)
        fireFeedback("progress-small")
      }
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


  const current = visibleCards[step]
  const label = current && t(current.label, { defaultValue: current.labelFallback })
  const motif = showCharacters && current ? recapArt[current.key] : undefined
  const mark = current?.glyph === "local_fire_department" ? "streak" : current?.glyph === "trending_up" ? "up" : null
  const awardGlyph = board && mark ? <GameMark kind={mark} className="size-full" /> : current && (
    <svg viewBox={ICON_VIEWBOX} className={board ? "size-full text-field-ink" : "size-full text-scene-fg"} aria-hidden>
      <path d={ICON_PATHS[current.glyph]} fill="currentColor" />
    </svg>
  )
  const showVictory = showCharacters && superlatives !== undefined && roundAwards === undefined && audience !== "player"
  const preloadVictory = showVictory && !resumed && !reveal.reduced && total > 0

  useEffect(() => {
    if (!showCharacters) return
    const awards = roundAwards ?? superlatives
    for (const { key } of awards?.slice(startStep.current + 1, total) ?? []) {
      const src = recapArt[key]
      if (src) document.createElement("img").src = src
    }
  }, [roundAwards, superlatives, showCharacters, total])

  useEffect(() => {
    if (preloadVictory) void gestureArt.victory.load().catch(() => undefined)
  }, [preloadVictory])

  const victorySize = board ? "h-[44vh] max-w-full object-contain *:size-full" : "h-[30vh] max-w-full object-contain *:size-full"
  const finalGlyph = (
    <svg viewBox={ICON_VIEWBOX} className={board ? "size-[30vh] text-field-ink" : "size-24 text-scene-fg md:size-28"} aria-hidden>
      <path d={ICON_PATHS[RECAP_FINAL_GLYPH]} fill="currentColor" />
    </svg>
  )
  const awardsTitle = roundAwards ? t("game:roundRecap.title") : t("game:recap.awardsTitle", {
    defaultValue: "Auszeichnungen",
  })

  // The old card is gone before the new one appears.
  const fade = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: DURATION.fast },
  }

  const sequence = (
    <section
      data-testid="recap-sequence"
      role="region"
      aria-label={awardsTitle}
      aria-live="polite"
      onClick={board && controls ? event => {
        if (event.target instanceof Element && !event.target.closest("button")) advance()
      } : undefined}
      className={board
        ? "absolute inset-0 z-1 overflow-y-auto border-t-(length:--stage-line) border-ink bg-surface text-left text-field-ink"
        : "absolute inset-0 z-40 flex w-full flex-col items-center justify-start gap-2 overflow-hidden text-center [@media(height<34rem)]:overflow-y-auto md:gap-6 md:overflow-y-auto md:px-6 md:supports-[justify-content:safe_center]:justify-center-safe"}
    >
      {/* Click-anywhere-to-advance — non-essential enhancement, hidden from AT
          (the Weiter button below is the accessible control). */}
      {controls && !board && (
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
        className={board
          ? "absolute top-[3vh] left-(--stage-pad) z-10 w-[36vw] text-stage-value leading-tight font-bold"
          : "relative z-10 mt-auto shrink-0 text-2xl font-bold text-game-fg md:mt-0 md:text-3xl lg:text-stage-title"}
        variants={reveal.item()}
        initial="hidden"
        animate="visible"
        transition={reveal.spring}
      >
        {awardsTitle}
      </motion.h2>

      <div
        className={board
          ? "relative h-full"
          : "relative z-10 flex min-h-0 w-full touch-pan-y flex-col items-center overflow-y-auto px-6 py-1 last:mb-auto [@media(height<34rem)]:flex-none [@media(height<34rem)]:overflow-visible md:flex-none md:flex-row md:justify-center md:overflow-visible md:p-0 md:last:mb-0"}
      >
        <AnimatePresence mode="wait">
          {!isFinalCue && current ? (
            <motion.div
              key={`card-${step}`}
              className={board
                ? "grid min-h-full grid-cols-[44%_1fr] wrap-anywhere"
                : "relative my-auto flex w-full max-w-4xl [@media(height>=54rem)]:lg:max-w-7xl [@media(height>=54rem)]:lg:py-14 shrink-0 flex-col items-stretch justify-between gap-2 rounded-theme border-2 border-hairline bg-surface px-3.75 py-2.75 text-center text-balance md:flex-row md:gap-8 md:px-11.75 md:py-7.75"}
              {...fade}
            >
              {/* Award side — the motif and avatar reserve the same space above their labels. */}
              <div className={board
                ? "flex min-w-0 flex-col items-start justify-end gap-[1.6vh] px-(--stage-pad) pt-[14vh] pb-[3vh]"
                : "flex min-w-0 flex-1 flex-col items-center gap-2 text-center md:gap-5"}>
                <div className={board ? "my-auto size-[min(36vh,35vw)]" : "size-16 md:size-32 lg:[@media(min-height:54rem)]:size-52"}>
                  {motif ? (
                    <CharacterArt src={motif} className="size-full object-contain" fallback={awardGlyph} />
                  ) : awardGlyph}
                </div>
                <p className={board
                  ? clsx("leading-[1.05] font-extrabold hyphens-auto", label && /\p{L}{15}/u.test(label) ? "text-stage-answer" : "text-stage-row")
                  : "text-xl font-bold text-field-ink wrap-anywhere hyphens-auto md:text-3xl lg:text-stage-answer"}>
                  {label}
                </p>
              </div>

              {/* Vertical divider — subtle separator with breathing room */}
              <div
                aria-hidden
                className={board ? "hidden" : "h-px w-full bg-hairline md:h-2/3 md:w-px md:shrink-0 md:self-center"}
              />

              {/* Winner side — avatar + name + value */}
              <div className={board
                ? "flex min-w-0 flex-col justify-center gap-[1.6vh] border-l-(length:--stage-line) border-ink bg-brand-primary px-(--stage-pad) py-[13vh] text-primary-contrast-text"
                : "flex min-w-0 flex-1 flex-col items-center gap-2 text-center md:gap-5"}>
                {current.key !== "hardest_question" && (
                  <Avatar
                    src={current.winnerAvatar}
                    name={current.winnerName}
                    size={64}
                    className={board
                      ? "size-[18vh]! text-[7vh]!"
                      : "mx-auto md:min-h-32 md:min-w-32 md:text-5xl! [@media(height>=54rem)]:lg:min-h-52 [@media(height>=54rem)]:lg:min-w-52 [@media(height>=54rem)]:lg:text-7xl!"}
                  />
                )}
                <p className={board
                  ? current.winnerName.length > 10 ? "text-[min(10vh,5vw)] leading-none font-extrabold" : "text-stage-hero leading-none font-extrabold"
                  : "text-xl font-bold text-field-ink wrap-anywhere hyphens-auto md:text-3xl lg:text-stage-answer"}>
                  {current.winnerName}
                </p>
                {current.value ? (
                  <p className={board ? "text-stage-question leading-[1.1] font-bold tabular-nums" : "text-base font-semibold text-field-ink tabular-nums md:text-xl lg:text-stage-value"}>
                    {current.value}
                  </p>
                ) : null}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="final-cue"
              className={board
                ? `grid min-h-full ${roundAwards ? "grid-cols-2" : "grid-cols-[44%_1fr]"} items-center px-(--stage-pad) py-[14vh] [&>:first-child]:order-last [&>:first-child]:justify-self-center`
                : "relative my-auto flex shrink-0 flex-col items-center gap-3"}
              {...fade}
            >
              {showVictory ? (
                <>
                  <div className={board ? "flex w-full justify-end" : "hidden w-full justify-center md:[@media(min-height:34rem)]:flex"}>
                    {resumed ? (
                      <CharacterArt src={storyVictory} ratio={storyRatio} className={victorySize} fallback={finalGlyph} />
                    ) : (
                      <CharacterGesture name="victory" eventKey="finished" className={victorySize} fallback={finalGlyph} />
                    )}
                  </div>
                  {!board && <div className="md:[@media(min-height:34rem)]:hidden">{finalGlyph}</div>}
                </>
              ) : finalGlyph}
              <p className={board
                ? roundAwards ? "self-end text-stage-question leading-none font-extrabold wrap-anywhere" : "self-end text-stage-hero leading-none font-extrabold wrap-anywhere"
                : "text-3xl font-bold text-game-fg md:text-4xl lg:text-stage-title"}>
                {roundAwards
                  ? t(total ? "game:roundRecap.complete" : "game:roundRecap.noAwards")
                  : t("game:recap.podiumCue", { defaultValue: "Und jetzt: Das Podium" })}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Controls: progress + buttons (per-card), or the final-cue advance */}
      {!isFinalCue ? (
        <div className={board ? "contents" : "relative z-10 mx-6 mb-auto flex shrink-0 flex-col items-center gap-2 self-stretch rounded-theme bg-surface px-3 py-2 md:m-0 md:gap-5 md:self-auto md:bg-transparent md:p-0"}>
          {total > 1 && (
            <p className={board ? "absolute top-[3vh] right-(--stage-pad) text-stage-value font-bold text-primary-contrast-text tabular-nums" : "text-lg font-bold tabular-nums text-game-fg md:text-2xl lg:text-stage-label"}>
              <span className="sr-only">
                {t("game:recap.awardProgress", { current: step + 1, total })}
              </span>
              <span aria-hidden="true">{step + 1} / {total}</span>
            </p>
          )}

          {/* Pause/Resume + Weiter buttons via shared Button component */}
          {controls && (
            <div className={board ? "absolute right-(--stage-pad) bottom-[3vh] flex items-center gap-2" : "flex flex-wrap items-center justify-center gap-2"}>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setPaused((p) => !p)}
                aria-pressed={paused}
                className={board ? "rounded-sm border-2 text-field-ink" : undefined}
              >
                {paused
                  ? t("game:recap.resume")
                  : t("game:recap.pause")}
              </Button>
              {roundAwards && onComplete && (
                <Button variant="ghost" size="md" onClick={fireComplete}
                  className={board ? "text-primary-contrast-text underline decoration-2 underline-offset-4 hover:bg-transparent!" : undefined}>
                  {t("common:skip")}
                </Button>
              )}
              <Button
                variant="primary"
                size="md"
                data-testid="recap-advance"
                onClick={advance}
                className={board ? "rounded-sm bg-(--sonne)! text-field-ink! active:brightness-95" : undefined}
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
          <div className={board ? "absolute right-(--stage-pad) bottom-[3vh]" : "relative z-10 mx-6 mb-auto flex shrink-0 items-center justify-center self-stretch rounded-theme bg-surface px-3 py-2 md:m-0 md:self-auto md:bg-transparent md:p-0"}>
            <Button
              variant="primary"
              size="md"
              data-testid="recap-final-advance"
              className={board ? "rounded-sm" : undefined}
              onClick={fireComplete}
            >
              {t("game:recap.advance")}
            </Button>
          </div>
        )
      )}
    </section>
  )
  // Compact cards are already inside the podium's hidden container.
  if (!board) return sequence
  // Hide the portal without resetting the card or the user's pause.
  return <><span hidden ref={locateFrame} />{!hidden && frame && createPortal(sequence, frame)}</>
}

export default RecapSequence
