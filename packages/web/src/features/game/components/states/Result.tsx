import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { matchingRevealChips } from "@razzoozle/web/features/game/components/displays/MatchingDisplay"
import { AnswerRevealPanel, posLabel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { dropPinAnswer, DropPinReveal } from "@razzoozle/web/features/game/components/stage/DropPinReveal"
import CricleCheck from "@razzoozle/web/features/game/components/icons/CricleCheck"
import CricleXmark from "@razzoozle/web/features/game/components/icons/CricleXmark"
import RewardStack from "@razzoozle/web/features/game/components/RewardStack"
import { WordCloudDisplay } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
import RoundRecapStrip from "@razzoozle/web/features/game/recap/RoundRecapStrip"
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import {
  hapticAchievement,
  hapticError,
  hapticSuccess,
  hapticWin,
} from "@razzoozle/web/features/game/utils/haptics"
import { rankKeyFor } from "@razzoozle/web/features/game/utils/rank"
import {
  ACHIEVEMENT_META,
  highestTier,
} from "@razzoozle/web/features/game/utils/achievements"
import { persistAchievements } from "@razzoozle/web/features/game/utils/achievementsStore"
import { fireTierConfetti } from "@razzoozle/web/features/game/utils/confetti"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { type ReactNode, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { motion } from "motion/react"
import { Check, CircleMinus, CirclePlus, X } from "lucide-react"
import clsx from "clsx"

interface Props {
  audience?: "player" | "manager"
  data: CommonStatusDataMap["SHOW_RESULT"]
  questionNumber?: number
}

// Stable empty fallback. Selecting `s.submittedChunks ?? []` INSIDE the Zustand
// selector returns a brand-new [] every call when submittedChunks is undefined
// (every non-sentence-builder question), so Zustand's referential-equality check
// always sees "changed" → re-render → re-select → infinite loop (React #185).
// Default OUTSIDE the selector against a stable reference instead.
const EMPTY_CHUNKS: string[] = []
const tierSlots = { bronze: "tierBronze", silver: "tierSilver", gold: "tierGold", diamant: "tierDiamant" } as const

// `gameId:questionNumber` of the last round with sound, haptics and confetti. A pause
// or a reconnect mounts the same result again, that must not repeat them.
let celebratedRound: string | undefined

/** One part of the player's own answer. `right` is undefined for a part nobody rates. */
const SubmittedPart = ({ right, children }: { right?: boolean; children: ReactNode }) => {
  const { t } = useTranslation()
  const Icon = right ? Check : X

  return (
    <span
      className={clsx(
        "relative inline-flex max-w-full items-center gap-1 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] px-2 py-2 font-medium",
        right === undefined
          ? "bg-surface-3 text-ink-muted"
          : right
            ? "bg-state-correct text-state-correct-text"
            : "bg-state-wrong text-state-wrong-text",
      )}
    >
      {right !== undefined && <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={3} />}
      <span className="min-w-0 wrap-anywhere">{children}</span>
      {right !== undefined && (
        <span className="sr-only">{t(right ? "game:reveal.partCorrect" : "game:reveal.partWrong")}</span>
      )}
    </span>
  )
}

const Result = ({
  audience,
  questionNumber,
  data: {
    correct,
    message,
    points,
    myPoints,
    rank,
    aheadOfMe,
    streak,
    streakBonus,
    bonus,
    practice,
    firstCorrect,
    poll,
    partial: partlyCorrect,
    achievements,
    bonusPoints,
    correctAnswer,
    correctChunks,
    correctOptions,
    correctMatches,
    correctMatchPairs,
    correctHotspotIndex,
    dropPin,
    correctOrder,
    items,
    correctTokenPos,
    playerCount,
    roundRecap,
    textResponses,
  },
}: Props) => {
  const player = usePlayerStore()
  // Confidence wager lives on Answers (SELECT_ANSWER) — WP conf-1.
  // Do not remount PyramidConfidenceSelector here (SHOW_RESULT is post-reveal).
  const submittedText = useAnswerStore((s) => s.submittedText)
  const submittedNumber = useAnswerStore((s) => s.submittedNumber)
  const submittedSlotIndices = useAnswerStore((s) => s.submittedSlotIndices)
  const submittedChunks =
    useAnswerStore((s) => s.submittedChunks) ?? EMPTY_CHUNKS
  const { t } = useTranslation()
  const rankKey = rankKeyFor(rank)
  const reveal = useReveal()
  const reduced = reveal.reduced
  const resultStored = useRef(false)
  const slotCorrectAnswers =
    correctOptions?.length === submittedChunks.length
      ? correctOptions
      : correctMatches?.length === submittedChunks.length
        ? correctMatches
        : undefined

  // Sequencing: SHOW_RESULT carries item IDs in correctOrder; submittedChunks
  // stores the player's submitted ID order (same store as sentence-builder).
  // Map IDs → labels via items for display; fall back to the raw id.
  const sequencingLabel = (id: string) =>
    items?.find((it) => it.id === id)?.label ?? id

  // The reveal shows full pairs. Slot grading still uses the target labels.
  const matchingChips = matchingRevealChips(correctAnswer, correctMatches, correctMatchPairs)

  // Servers before the flag only show it in the points.
  const partial = !poll && !correct && (partlyCorrect || points > 0)
  const missed = message === "game:reveal.noAnswer"
  const neutral = partial || missed
  // Partial credit also needs an explicit points badge on the phone.
  const showPoints = audience !== "player"
  const showSubmittedComparison = audience !== "player" || !correct
  // The server can append a unit to the numeric target.
  const [number, ...unit] = correctAnswer?.split(" ") ?? []
  const target = Number(number)
  const showNumericTarget = submittedNumber != null && Number.isFinite(target) && submittedNumber !== target
  const VerdictIcon = partial ? CirclePlus : missed ? CircleMinus : correct ? CricleCheck : CricleXmark

  // W1-D FIX 2: only show the place/rank label when the player actually scored
  // (score > 0) AND it is a real multiplayer game (more than one player).
  // Flower Battle suppresses the per-question rank for players until victory
  // resolves; classic and manager/presenter results keep the existing guard.
  const showRank =
    myPoints > 0 &&
    (playerCount ?? 1) > 1 &&
    !(
      audience === "player" &&
      player.flowerBattlePlayerStatus?.victoryResolved === false
    )

  // Hide round recap for players; only managers/presenters see the highlights
  const showRoundRecap = audience !== "player"

  const answerUrl = useSoundUrl(firstCorrect ? "podiumFirst" : correct ? "results" : "boump")
  const playAnswer = useSfx(neutral ? undefined : answerUrl, firstCorrect ? 0.6 : correct ? 0.2 : 0.3)
  const tiers = (achievements ?? [])
    .map((id) => ACHIEVEMENT_META[id]?.tier)
    .filter((t): t is NonNullable<typeof t> => t !== undefined)
  const top = highestTier(tiers)
  const tierUrl = useSoundUrl(tierSlots[top ?? "bronze"])
  const playTier = useSfx(top ? tierUrl : undefined, 0.4)

  useEffect(() => {
    if (achievements?.length && player.gameId && questionNumber && questionNumber > 0) {
      persistAchievements(achievements, `${player.gameId}:${questionNumber}`)
    }
  }, [achievements, player.gameId, questionNumber])

  useEffect(() => {
    const ids = achievements ?? []
    if (!resultStored.current) {
      resultStored.current = true
      player.updatePoints(myPoints)
    }
    if (document.hidden) return

    const controller = new AbortController()
    let stopAnswer: (() => void) | undefined
    let stopTier: (() => void) | undefined
    // StrictMode discards its first effect before this microtask runs.
    queueMicrotask(() => {
      if (controller.signal.aborted || document.hidden) return
      if (player.gameId && questionNumber) {
        const round = `${player.gameId}:${questionNumber}`
        if (round === celebratedRound) return
        celebratedRound = round
      }
      // Correct/wrong answer chime — mirrors the SoloAnswers sound pattern:
      // correct → champions sting (first) or results chime, wrong → boump.
      // useSfx is itself gated on the mute store.
      if (!neutral && (firstCorrect || correct || !poll)) {
        stopAnswer = playAnswer()
        if (firstCorrect) hapticWin()
        else if (correct) hapticSuccess()
        else hapticError()
      }
      // Play the highest tier chime once
      if (!top) return
      hapticAchievement(top)
      stopTier = playTier()
      if (correct || poll) void fireTierConfetti(ids, reduced, controller.signal)
    })
    return () => {
      controller.abort()
      stopAnswer?.()
      stopTier?.()
    }
    // oxlint-disable-next-line
  }, [])

  const unlockedIds = achievements ?? []

  return (
    <section
      data-testid="answer-result"
      className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center rounded-[var(--radius-theme)]"
    >

      {!poll && (
        // Moment of truth: the verdict icon pops in (overshoot scale) so the
        // correct/wrong reveal lands as a beat. Opacity-only when reduced.
        <motion.div
          data-testid={correct ? "correct-answer-highlight" : undefined}
          key={message}
          className="w-full text-field-ink"
          variants={reveal.pop()}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          <VerdictIcon className={clsx(
            "mx-auto aspect-square h-auto w-full",
            audience === "player" ? "max-h-16 sm:max-h-36" : dropPin && "max-h-36",
            // The drop-pin picture needs the height below 54rem.
            dropPin
              ? "[@media(height>=54rem)]:md:max-h-60"
              : audience === "player" ? "md:max-h-60" : "max-h-60",
          )} />
        </motion.div>
      )}
      <h2 className="mt-1 text-center text-4xl font-bold text-[color:var(--game-fg)] md:text-5xl lg:text-[clamp(2.5rem,6vh,6rem)]">
        {t(partial ? "game:partlyCorrect" : message)}
      </h2>
      {audience === "player" && practice && (
        <p className="mt-1 text-center text-sm font-semibold text-field-ink">
          {t("game:scoring.practice")}
        </p>
      )}

      {/* client reveal: type-answer slider mathematik fill-blank matching */}
      {(submittedNumber != null || submittedText) && (
        <div className="mx-auto mb-4 flex w-full max-w-3xl flex-col items-center justify-center gap-2 px-4 text-center">
          {submittedNumber != null && (
            <div className="text-[color:var(--game-fg)] tabular-nums">
              {t("game:reveal.yourValue", { value: [submittedNumber, ...unit].join(" ") })}
            </div>
          )}
          {submittedText && (
            <div className="max-w-full text-lg text-[color:var(--game-fg)] wrap-anywhere">
              {t("game:reveal.yourAnswer", { answer: submittedText })}
            </div>
          )}
        </div>
      )}

      {!poll && showSubmittedComparison && submittedChunks.length > 0 && slotCorrectAnswers && (
        <motion.div
          className="w-full"
          variants={reveal.pop()}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          <div className="mx-auto mb-4 flex max-w-3xl flex-wrap justify-center gap-2 px-4">
            {submittedChunks.map((chunk, idx) => {
              return (
                <SubmittedPart
                  key={`${submittedSlotIndices?.[idx] ?? chunk}-${idx}`}
                  right={chunk === slotCorrectAnswers[idx]}
                >
                  {chunk}
                </SubmittedPart>
              )
            })}
          </div>
        </motion.div>
      )}

      {/* Reveal (§14.3, unified via AnswerRevealPanel): per-position submitted-vs-
          correct feedback (sentence-builder / wortarten / sequencing) first, then
          the canonical correct-answer panel — tokenPos for wortarten (richer,
          preferred), chips for fill-blank / matching (W1a typed fields; they
          also leak into correctChunks, so they must win BEFORE the legacy
          sentence-builder branch to get their own titles) / sentence-builder /
          sequencing, a text panel for drop-pin, and text as the generic
          wrong-answer fallback (slider/mathematik/… and old servers without
          correctTokenPos). Poll never carries reveal data (`!poll` gate). */}
      {!poll &&
        showSubmittedComparison &&
        !slotCorrectAnswers &&
        correctChunks &&
        submittedChunks.length > 0 && (
          <motion.div
            className="w-full"
            variants={reveal.pop()}
            initial="hidden"
            animate="visible"
            transition={reveal.snap}
          >
            <div className="mx-auto mb-4 flex max-w-3xl flex-wrap justify-center gap-2 px-4">
              {submittedChunks.map((chunk, idx) => {
                const isDisabled = correctChunks[idx] === ""
                if (isDisabled && !chunk) return null

                return (
                  <SubmittedPart
                    key={`${chunk}-${idx}`}
                    right={isDisabled ? undefined : chunk === correctChunks[idx]}
                  >
                    {chunk && correctTokenPos ? posLabel(chunk, t) : chunk}
                  </SubmittedPart>
                )
              })}
            </div>
          </motion.div>
        )}
      {/* Sequencing: position-by-position ID compare. */}
      {!poll &&
        showSubmittedComparison &&
        correctOrder &&
        correctOrder.length > 0 &&
        submittedChunks.length > 0 && (
          <motion.div
            className="w-full"
            variants={reveal.pop()}
            initial="hidden"
            animate="visible"
            transition={reveal.snap}
            aria-label={t("game:sequencing.yourOrder")}
          >
            <div className="mx-auto mb-4 flex max-w-3xl flex-wrap justify-center gap-2 px-4">
              {submittedChunks.map((id, idx) => {
                return (
                  <SubmittedPart key={`${id}-${idx}`} right={id === correctOrder[idx]}>
                    <span className="tabular-nums">{idx + 1}.</span> {sequencingLabel(id)}
                  </SubmittedPart>
                )
              })}
            </div>
          </motion.div>
        )}
      {!poll && correctTokenPos && correctTokenPos.length > 0 ? (
        <motion.div
          className="mx-auto mt-[var(--game-space-4)] w-full max-w-3xl px-4"
          variants={reveal.pop()}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          <AnswerRevealPanel variant="tokenPos" tokenPos={correctTokenPos} />
        </motion.div>
      ) : !poll && correctOptions && correctOptions.length > 0 ? (
        // W1a fill-blank: one chip per blank slot. Preferred over the legacy
        // correctChunks leak (same labels, wrong sentence-builder title).
        <motion.div
          className="mx-auto mt-[var(--game-space-4)] w-full max-w-3xl px-4"
          variants={reveal.pop()}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          <AnswerRevealPanel
            variant="chips"
            title={t("game:fillBlank.correctAnswers")}
            chips={correctOptions}
          />
        </motion.div>
      ) : !poll && matchingChips.length > 0 ? (
        <motion.div
          className="mx-auto mt-[var(--game-space-4)] w-full max-w-3xl px-4"
          variants={reveal.pop()}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          <AnswerRevealPanel
            variant="chips"
            title={t("game:matching.correctMatches")}
            chips={matchingChips}
          />
        </motion.div>
      ) : !poll && correctChunks ? (
        <motion.div
          className="mx-auto mt-[var(--game-space-4)] w-full max-w-3xl px-4"
          variants={reveal.pop()}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          <AnswerRevealPanel
            variant="chips"
            title={t("game:sentenceBuilder.correctSentence")}
            chips={correctChunks.filter((c) => c !== "")}
          />
        </motion.div>
      ) : !poll && correctOrder && correctOrder.length > 0 ? (
        <motion.div
          className="mx-auto mt-[var(--game-space-4)] w-full max-w-3xl px-4"
          variants={reveal.pop()}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          <AnswerRevealPanel
            variant="chips"
            title={t("game:sequencing.correctOrder")}
            chips={correctOrder.map(sequencingLabel)}
          />
        </motion.div>
      ) : !poll && dropPin ? (
        <>
          <DropPinReveal {...dropPin} className="mt-4 px-4 [@media(height<54rem)]:max-w-lg" />
          {audience === "player" && (
            <p className="mt-1 text-center text-sm text-field-ink">{t("game:dropPin.markedOnScreen")}</p>
          )}
        </>
      ) : !poll && correctHotspotIndex != null ? (
        // Index-only result from an older server.
        <motion.div
          className="mx-auto mt-[var(--game-space-4)] w-full max-w-3xl px-4"
          variants={reveal.pop()}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          <AnswerRevealPanel
            variant="text"
            title={t("game:dropPin.correctLocation")}
            text={correctAnswer ? dropPinAnswer(correctAnswer, t) : `#${correctHotspotIndex + 1}`}
          />
        </motion.div>
      ) : (
        // Show the solution after a miss or when an approximate number scored.
        !poll &&
        (!correct || showNumericTarget) &&
        correctAnswer && (
          <motion.div
            className="mx-auto mt-[var(--game-space-4)] w-full max-w-3xl px-4"
            variants={reveal.pop()}
            initial="hidden"
            animate="visible"
            transition={reveal.snap}
          >
            <AnswerRevealPanel variant="text" text={correctAnswer} />
          </motion.div>
        )
      )}

      {showRank && (
        <p className={clsx(
          "mt-1 text-center font-bold text-[color:var(--game-fg)]",
          audience === "player" ? "text-lg sm:text-xl" : "text-xl",
        )}>
          {t("game:resultTop")}
          {t(rankKey, { rank })}
          {aheadOfMe ? `${t("game:resultBehind")}${aheadOfMe}` : ""}
        </p>
      )}
      {((partial && points > 0) || (showPoints && !poll && correct)) && (
        // Points payoff: emphasised pop, delayed a touch behind the verdict so
        // the score reads as the reward beat. Opacity-only when reduced.
        <motion.span
          className="text-field-ink mt-2 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-white px-4 py-2 text-2xl font-bold tabular-nums md:text-4xl lg:text-[clamp(1.75rem,4vh,3.5rem)]"
          variants={reveal.pop(0.7, 0.18)}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          +{points}
        </motion.span>
      )}

      <RewardStack
        streak={streak}
        streakBonus={streakBonus && !practice}
        bonus={bonus}
        firstCorrect={firstCorrect}
        achievementIds={unlockedIds}
        visible={true}
        bonusPoints={bonusPoints}
      />
      {textResponses && Object.keys(textResponses).length > 0 && (
        <div className="mx-auto mt-[var(--game-space-4)] w-full max-w-3xl px-4">
          <WordCloudDisplay
            words={Object.entries(textResponses).map(([text, count]) => ({
              text,
              count,
            }))}
            disabled={true}
          />
        </div>
      )}
      {showRoundRecap && <RoundRecapStrip awards={roundRecap ?? []} />}
    </section>
  )
}

export default Result
