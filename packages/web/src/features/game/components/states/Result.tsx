import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { matchingRevealChips } from "@razzoozle/web/features/game/components/displays/MatchingDisplay"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { dropPinAnswer, DropPinReveal } from "@razzoozle/web/features/game/components/stage/DropPinReveal"
import CricleCheck from "@razzoozle/web/features/game/components/icons/CricleCheck"
import CricleXmark from "@razzoozle/web/features/game/components/icons/CricleXmark"
import { WordCloudDisplay } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
import RoundRecapStrip from "@razzoozle/web/features/game/recap/RoundRecapStrip"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { rankKeyFor } from "@razzoozle/web/features/game/utils/rank"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { motion } from "motion/react"
import { CircleMinus, CirclePlus } from "lucide-react"
import clsx from "clsx"
import { gameNumberFormat } from "../../utils/score"

interface Props {
  data: CommonStatusDataMap["SHOW_RESULT"]
}

/** The solution panel under the verdict. */
const REVEAL_ROW = "mx-auto mt-4 w-full max-w-3xl px-4"
const Result = ({
  data: {
    correct,
    message,
    points,
    bonusPoints,
    myPoints,
    rank,
    aheadOfMe,
    firstCorrect,
    poll,
    partial: partlyCorrect,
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
  const { t, i18n } = useTranslation()
  const format = gameNumberFormat(i18n?.language)
  const rankKey = rankKeyFor(rank)
  const reveal = useReveal()
  const sequencingLabel = (id: string) =>
    items?.find((it) => it.id === id)?.label ?? id

  // The stage reveal shows full pairs.
  const matchingChips = matchingRevealChips(correctAnswer, correctMatches, correctMatchPairs)

  // Servers before the flag only show it in the points; a trophy bonus is not part of the answer.
  const partial = !poll && !correct && (partlyCorrect || points - (bonusPoints ?? 0) > 0)
  const missed = message === "game:reveal.noAnswer"
  const neutral = partial || missed
  const VerdictIcon = partial ? CirclePlus : missed ? CircleMinus : correct ? CricleCheck : CricleXmark

  const showRank = myPoints > 0 && (playerCount ?? 1) > 1
  const answerUrl = useSoundUrl(firstCorrect ? "podiumFirst" : correct ? "results" : "boump")
  const playAnswer = useSfx(neutral ? undefined : answerUrl, firstCorrect ? 0.6 : correct ? 0.2 : 0.3)
  useEffect(() => {
    if (document.hidden || neutral || (!firstCorrect && !correct && poll)) return

    const controller = new AbortController()
    let stop: (() => void) | undefined
    // StrictMode discards its first effect before this microtask runs.
    queueMicrotask(() => {
      if (!controller.signal.aborted && !document.hidden) stop = playAnswer()
    })
    return () => {
      controller.abort()
      stop?.()
    }
    // The cue plays once per mounted result.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <section
      data-testid="answer-result"
      className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center rounded-theme"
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
            dropPin && "max-h-36",
            // The drop-pin picture needs the height below 54rem.
            dropPin
              ? "[@media(height>=54rem)]:md:max-h-60"
              : "max-h-60",
          )} />
        </motion.div>
      )}
      <h2 className="mt-1 text-center text-4xl font-bold text-balance text-game-fg md:text-5xl md:max-lg:leading-tight lg:text-stage-title">
        {t(partial ? "game:partlyCorrect" : message)}
      </h2>
      {!poll && correctTokenPos && correctTokenPos.length > 0 ? (
        <motion.div
          className={REVEAL_ROW}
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
          className={REVEAL_ROW}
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
          className={REVEAL_ROW}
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
          className={REVEAL_ROW}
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
          className={REVEAL_ROW}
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
        <DropPinReveal {...dropPin} className="mt-4 px-4 [@media(height<54rem)]:max-w-lg" />
      ) : !poll && correctHotspotIndex != null ? (
        // Index-only result from an older server.
        <motion.div
          className={REVEAL_ROW}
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
        // Show the solution after a miss.
        !poll &&
        !correct &&
        correctAnswer && (
          <motion.div
            className={REVEAL_ROW}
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
        <p className="mt-1 text-center text-xl font-bold text-game-fg">
          {t("game:resultTop")}
          {t(rankKey, { rank })}
          {aheadOfMe ? `${t("game:resultBehind")}${aheadOfMe}` : ""}
        </p>
      )}
      {((partial && points > 0) || (!poll && correct)) && (
        // Points payoff: emphasised pop, delayed a touch behind the verdict so
        // the score reads as the reward beat. Opacity-only when reduced.
        <motion.span
          className="text-field-ink mt-2 rounded-theme border-2 border-hairline bg-surface px-3.75 py-1.75 text-2xl font-bold tabular-nums md:text-4xl lg:text-[clamp(1.75rem,4vh,3.5rem)]"
          variants={reveal.pop(0.7, 0.18)}
          initial="hidden"
          animate="visible"
          transition={reveal.snap}
        >
          +{format(points)}
        </motion.span>
      )}

      {textResponses && Object.keys(textResponses).length > 0 && (
        <div className={REVEAL_ROW}>
          <WordCloudDisplay
            words={Object.entries(textResponses).map(([text, count]) => ({
              text,
              count,
            }))}
          />
        </div>
      )}
      {roundRecap && <RoundRecapStrip awards={roundRecap} />}
    </section>
  )
}

export default Result
