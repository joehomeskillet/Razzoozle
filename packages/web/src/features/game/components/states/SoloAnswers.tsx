/**
 * SoloAnswers — a self-contained answer UI for the offline solo play mode.
 *
 * Mirrors the layout of Answers.tsx but uses REST instead of socket.emit:
 * - POSTs /api/quizz/:id/check-answer
 * - No low-latency / ack / socket logic
 * - Calls store.submitAnswer() on submit and store.nextQuestion() on continue
 *
 * Wires the shared answers/ leaf components (ChoiceGrid, MultiSelectGrid, ...)
 * with `testIdPrefix="solo-"`, keeping transport/timer/feedback logic here.
 */
import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { SoloQuestion } from "@razzoozle/common/types/game"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { GameHud } from "@razzoozle/web/features/game/components/stage/GameHud"
import { AnswerRevealPanel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { QuestionStage } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { buildWortartenAnswer } from "@razzoozle/web/features/game/components/answers/buildWortartenAnswer"
import ChoiceGrid from "@razzoozle/web/features/game/components/answers/ChoiceGrid"
import MathematikInput from "@razzoozle/web/features/game/components/answers/MathematikInput"
import MultiSelectGrid from "@razzoozle/web/features/game/components/answers/MultiSelectGrid"
import SentenceBuilderBoard from "@razzoozle/web/features/game/components/answers/SentenceBuilderBoard"
import { SlotDropdownBoard, type SlotSelections } from "@razzoozle/web/features/game/components/answers/SlotDropdownBoard"
import { HotspotImage, type PinPoint } from "@razzoozle/web/features/game/components/answers/HotspotImage"
import { SequencingBoard } from "@razzoozle/web/features/game/components/answers/SequencingBoard"
import type { SequencingItem } from "@razzoozle/web/features/game/components/answers/SequencingBoard"
import SliderInput from "@razzoozle/web/features/game/components/answers/SliderInput"
import { sliderMidpoint } from "@razzoozle/web/features/game/utils/slider"
import SubmitButton from "@razzoozle/web/features/game/components/answers/SubmitButton"
import TypeAnswerInput from "@razzoozle/web/features/game/components/answers/TypeAnswerInput"
import WortartenPicker from "@razzoozle/web/features/game/components/answers/WortartenPicker"
import { WordCloudDisplay } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
import { BrainstormBoard } from "@razzoozle/web/features/game/components/answers/BrainstormBoard"
import { ConfidenceSelector, type ConfidenceLevel } from "@razzoozle/web/features/game/components/answers/ConfidenceSelector"
import { MicroLessonViewer } from "@razzoozle/web/features/game/components/answers/MicroLessonViewer"
import CircularTimer from "@razzoozle/web/features/game/components/CircularTimer"
import { type SoloAnswerPayload, useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { fireCenterSalvo } from "@razzoozle/web/features/game/utils/confetti"
import {
  hapticError,
  hapticSuccess,
  hapticTap,
} from "@razzoozle/web/features/game/utils/haptics"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Chip {
  text: string
  originalIndex: number
  id: string
}

interface Props {
  quizzId: string
  question: SoloQuestion
}

function remainingSeconds(endsAt: number): number {
  const leftMs = endsAt - Date.now()
  if (!Number.isFinite(leftMs)) return 0
  return Math.max(0, Math.ceil(leftMs / 1000))
}

/**
 * Own countdown state so a tick does not redraw the question or the tiles.
 * Remaining time comes from a fixed end, not from counted interval ticks, so a
 * locked screen does not freeze the clock. Becoming visible catches up at once.
 */
function SoloQuestionClock({
  endsAt,
  totalSeconds,
  paused,
  onExpire,
}: {
  endsAt: number
  totalSeconds: number
  paused: boolean
  onExpire: () => void
}) {
  const onExpireRef = useRef(onExpire)
  onExpireRef.current = onExpire
  const expiredRef = useRef(false)
  const [seconds, setSeconds] = useState(totalSeconds)

  useEffect(() => {
    if (paused) return
    const tick = () => {
      const left = remainingSeconds(endsAt)
      setSeconds(left)
      if (left <= 0 && !expiredRef.current) {
        expiredRef.current = true
        onExpireRef.current()
      }
    }
    tick()
    const id = setInterval(tick, 1000)
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [paused, endsAt])

  return (
    <CircularTimer
      seconds={seconds}
      total={totalSeconds}
      paused={paused}
      endsAt={endsAt}
      size={72}
    />
  )
}

const SoloAnswers = ({ quizzId, question }: Props) => {
  const { submitAnswer, lastResult, phase, submissionId, currentIndex, assignmentId } = useSoloStore()
  const muted = useSoundStore((s) => s.muted)
  const { t } = useTranslation()
  const reveal = useReveal()
  const reduced = reveal.reduced

  const [selectedKey, setSelectedKey] = useState<number | null>(null)
  const [multiSelectedKeys, setMultiSelectedKeys] = useState<number[]>([])
  const [textAnswer, setTextAnswer] = useState("")
  const [mathematikAnswer, setMathematikAnswer] = useState("")
  // Wortarten: the POS label string picked for each token (null = unset),
  // index-aligned with question.tokens. Which token's picker is open (one at
  // a time).
  const [wortartenChoices, setWortartenChoices] = useState<
    Array<string | null>
  >(() =>
    question.type === "wortarten"
      ? new Array(question.tokens?.length ?? 0).fill(null)
      : [],
  )
  const [slotSelections, setSlotSelections] = useState<SlotSelections>([])
  const [pinPoint, setPinPoint] = useState<PinPoint | null>(null)
  const [openTokenIndex, setOpenTokenIndex] = useState<number | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [checkRetry, setCheckRetry] = useState(false)
  // What the last check carried. A retry sends this again.
  const [sentPayload, setSentPayload] = useState<SoloAnswerPayload | null>(null)
  const [expired, setExpired] = useState(false)
  // One deadline for the clock and for every input. The clock only looks once a
  // second, so an input can arrive after the end but before the next tick.
  const [endsAt] = useState(() => Date.now() + question.time * 1000)
  // The question this view was mounted for. It stays on screen while it
  // animates out, when the store is already at the next one.
  const [target] = useState({ submissionId, questionIndex: currentIndex })
  // Practice answers in "question"; it has no separate reveal phase.
  const sendLocked =
    submitted ||
    (phase !== "question" && phase !== "answering") ||
    submissionId !== target.submissionId ||
    currentIndex !== target.questionIndex
  // After the deadline only the frozen entry may be sent again.
  const locked = sendLocked || expired

  const popUrl = useSoundUrl("answersSound")
  const resultsUrl = useSoundUrl("results")
  const boumpUrl = useSoundUrl("boump")
  const musicUrl = useSoundUrl("answersMusic")
  const [sfxPop] = useSound(popUrl, {
    volume: 0.1,
    soundEnabled: !muted,
  })
  const [sfxCorrect] = useSound(resultsUrl, {
    volume: 0.2,
    soundEnabled: !muted,
  })
  const [sfxWrong] = useSound(boumpUrl, {
    volume: 0.3,
    soundEnabled: !muted,
  })
  const [playMusic, { stop: stopMusic }] = useSound(musicUrl, {
    volume: 0.2,
    interrupt: true,
    loop: true,
    soundEnabled: !muted,
  })

  const isSlider = question.type === "slider" && question.min != null && question.max != null
  const isMultiSelect = question.type === "multiple-select"
  const isTypeAnswer = question.type === "type-answer"
  const isSentenceBuilder = question.type === "sentence-builder" && question.shuffledChunks?.length
  const isSequencing = question.type === "sequencing" && question.shuffledItems?.length
  const isMathematik = question.type === "mathematik"
  const isWortarten = question.type === "wortarten"
  const isFillBlank = question.type === "fill-blank" && !!question.slots?.length
  const isMatching = question.type === "matching" && !!question.leftItems?.length
  const isDropPin = question.type === "drop-pin" && !!question.media?.url
  const isWordCloud = question.type === "word-cloud"
  const isBrainstorm = question.type === "brainstorm"
  const isConfidence = question.type === "confidence"
  const isMicroLesson = question.type === "micro-lesson"
  // Wertungsfreie Typen (Poll + die 4 Sammelformate) bekommen serverseitig nie
  // ein richtig/falsch-Urteil (rust/engine/src/eval.rs: correct stets false,
  // nur Poll setzt zusaetzlich `poll: true`). Gemeinsames Merkmal fuer Ton,
  // Haptik und die Feedback-Faerbung der Antwortkacheln unten.
  const isUnscored = isUnscoredQuestionType(question.type)
  const [confidenceLevel, setConfidenceLevel] = useState<ConfidenceLevel | undefined>()

  useEffect(() => {
    if (locked && openTokenIndex !== null) setOpenTokenIndex(null)
  }, [locked, openTokenIndex])

  useEffect(() => {
    if (isFillBlank && question.slots) {
      setSlotSelections(new Array(question.slots.length).fill(null))
    } else if (isMatching && question.leftItems) {
      setSlotSelections(new Array(question.leftItems.length).fill(null))
    }
  }, [isFillBlank, isMatching, question.slots, question.leftItems])

  const isTokenDisabled = (i: number): boolean => {
    const disabledTokens = question.disabledTokens ?? []
    return disabledTokens.includes(i)
  }

  const [sliderValue, setSliderValue] = useState(
    isSlider ? sliderMidpoint(question.min ?? 0, question.max ?? 100, question.step) : 0,
  )
  const [sliderTouched, setSliderTouched] = useState(false)

  // Sentence-builder: bank (shuffled chips) and placed (in tap order)
  const [bankChips, setBankChips] = useState<Chip[]>(() => {
    if (isSentenceBuilder && question.shuffledChunks) {
      return question.shuffledChunks.map((text, idx) => ({
        text,
        originalIndex: idx,
        id: `${idx}-${Math.random()}`,
      }))
    }
    return []
  })
  const [placedChips, setPlacedChips] = useState<Chip[]>([])

  // Sequencing: bank and placed items (in tap order)
  const [bankSequencingItems, setBankSequencingItems] = useState<SequencingItem[]>(() => {
    if (isSequencing && question.shuffledItems) {
      return [...question.shuffledItems]
    }
    return []
  })
  const [placedSequencingItems, setPlacedSequencingItems] = useState<SequencingItem[]>([])

  // Start background music
  useEffect(() => {
    playMusic()
    return () => {
      stopMusic()
    }
    // oxlint-disable-next-line
  }, [playMusic])

  // Stop answer music the moment the player locks in an answer.
  useEffect(() => {
    if (submitted) stopMusic()
  }, [submitted, stopMusic])

  // On the result transition: fire the chime + confetti once. Guarded by a ref
  // so a re-render (or the AnimatePresence float) cannot replay them.
  const resultFiredRef = useRef(false)
  useEffect(() => {
    if (phase !== "result" || lastResult === null || resultFiredRef.current) {
      return
    }
    resultFiredRef.current = true
    const confetti = new AbortController()

    // Ensure the answer music is silenced before the chime plays.
    stopMusic()

    if (lastResult.correct) {
      sfxCorrect()
      hapticSuccess()
      void fireCenterSalvo(reduced, undefined, confetti.signal)
    } else if (!isUnscored) {
      sfxWrong()
      hapticError()
    }

    // The burst must not fall over the next question.
    return () => confetti.abort()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, lastResult])

  const sendAnswer = (payload: SoloAnswerPayload) => {
    if (sendLocked) return
    setSubmitted(true)
    setCheckRetry(false)
    setSentPayload(payload)
    void Promise.resolve(submitAnswer(quizzId, payload, target)).then((outcome) => {
      if (outcome === "retryable") {
        setSubmitted(false)
        setCheckRetry(true)
      }
    })
  }

  const currentEntry = (): SoloAnswerPayload => {
    if (isSlider) return sliderTouched ? { answerId: sliderValue } : {}
    if (isMultiSelect) return { answerIds: multiSelectedKeys }
    if (isTypeAnswer || isWordCloud || isBrainstorm) return { answerText: textAnswer.trim() }
    if (isSentenceBuilder) return { answerText: placedChips.map(c => c.text).join(" ") }
    if (isSequencing) {
      return { answerText: JSON.stringify(placedSequencingItems.map(item => item.id)) }
    }
    if (isFillBlank || isMatching) return { answerText: JSON.stringify(slotSelections) }
    if (isDropPin) return { answerText: JSON.stringify(pinPoint) }
    if (isMathematik) return { answerText: mathematikAnswer.trim() }
    if (isWortarten) {
      return {
        answerText: JSON.stringify(buildWortartenAnswer(wortartenChoices, question.disabledTokens)),
      }
    }
    return selectedKey !== null ? { answerId: selectedKey } : {}
  }

  const handleExpire = () => {
    if (locked) return
    setExpired(true)
    // What was submitted stays the answer; a later draft does not replace it.
    // A word or idea counts only once it was submitted, so its draft never goes out.
    sendAnswer(sentPayload ?? (isWordCloud || isBrainstorm ? {} : currentEntry()))
  }

  // Every edit and submit asks this first. Past the deadline it closes the
  // question right away instead of waiting for the next clock tick.
  const entryClosed = () => {
    if (locked) return true
    if (remainingSeconds(endsAt) > 0) return false
    handleExpire()
    return true
  }

  const whileOpen =
    <Args extends unknown[]>(apply: (...args: Args) => void) =>
    (...args: Args) => {
      if (!entryClosed()) apply(...args)
    }

  // Retry sends the previously submitted payload.
  const handleRetry = () => {
    if (sentPayload) sendAnswer(sentPayload)
  }

  const handleAnswer = (key: number) => () => {
    if (entryClosed()) return
    setSelectedKey(key)
    sfxPop()
    hapticTap()
    sendAnswer({ answerId: key })
  }

  const submitSentenceBuilder = () => {
    if (entryClosed() || placedChips.length === 0) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerText: placedChips.map(c => c.text).join(" ") })
  }

  const submitDropPin = () => {
    if (entryClosed() || !pinPoint) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerText: JSON.stringify(pinPoint) })
  }

  const submitSlotAnswer = () => {
    if (entryClosed() || slotSelections.some((v) => v === null || v === undefined)) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerText: JSON.stringify(slotSelections) })
  }

  const submitSequencing = () => {
    if (entryClosed() || placedSequencingItems.length === 0) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerText: JSON.stringify(placedSequencingItems.map(item => item.id)) })
  }

  const submitMultiSelect = () => {
    if (entryClosed()) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerIds: multiSelectedKeys })
  }

  const submitTextAnswer = () => {
    if (entryClosed() || sentPayload) return
    const trimmed = textAnswer.trim()
    if (!trimmed) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerText: trimmed })
  }

  // Brainstorm: submit one free-text idea. Same REST payload shape as
  // type-answer ({ answerText }) — check-answer has no per-type text
  // requirement for "brainstorm". Locks the board after the first idea
  // (same as type-answer); multi-idea submission would need engine support.
  const submitBrainstormIdea = (text: string) => {
    if (entryClosed()) return
    const trimmed = text.trim()
    if (!trimmed) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerText: trimmed })
  }

  // Word cloud: submit one free-text word. Same REST payload shape as
  // type-answer ({ answerText }) — check-answer has no per-type text
  // requirement for "word-cloud" (unscored collection format, same as
  // "brainstorm"). Locks the cloud after the first word (same as type-answer);
  // multi-word submission would need engine support.
  const submitWordCloudWord = (text: string) => {
    if (entryClosed()) return
    const trimmed = text.trim()
    if (!trimmed) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerText: trimmed })
  }


  const submitMathematikAnswer = () => {
    if (entryClosed() || !mathematikAnswer.trim()) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerText: mathematikAnswer.trim() })
  }

  // Wortarten: submit once every active token has a chosen POS label. answerText is
  // a JSON array of POS label strings, one per token (same contract as the
  // multiplayer path — rust/engine/src/eval.rs Wortarten arm). Disabled tokens
  // submit as "" (W2-10 shared builder).
  const submitWortarten = () => {
    if (entryClosed() || wortartenChoices.length === 0) return

    const hasIncompleteActiveTokens = wortartenChoices.some(
      (choice, idx) => !isTokenDisabled(idx) && choice === null,
    )

    if (hasIncompleteActiveTokens) return

    sfxPop()
    hapticTap()

    const answerArray = buildWortartenAnswer(wortartenChoices, question.disabledTokens)

    sendAnswer({
      answerText: JSON.stringify(answerArray),
    })
  }

  const submitSlider = () => {
    if (entryClosed()) return
    sfxPop()
    hapticTap()
    sendAnswer({ answerId: sliderValue })
  }

  // Show result feedback inline when server responded (phase === "result")
  const resultReady = phase === "result" && lastResult !== null
  // Assignments are graded and can be repeated, so they keep the solution back.
  const solution = resultReady && !lastResult.correct && assignmentId === undefined
    ? lastResult.correctAnswer
    : undefined

  // Format decimals hint for mathematik input
  const decimalsHint = question.decimals
    ? t("game:mathematik.decimalHint", { count: question.decimals, defaultValue: `${question.decimals} decimal places` })
    : undefined

  return (
    <QuestionStage
      question={question.question}
      media={
        question.media && !isDropPin
          ? <QuestionMedia media={question.media} alt={question.question} />
          : undefined
      }
      hud={<GameHud timer={
        <SoloQuestionClock
          endsAt={endsAt}
          totalSeconds={question.time}
          paused={sendLocked}
          onExpire={handleExpire}
        />
      } />}
      fitContent
    >
      {/* Drop-pin shrinks its 16:9 frame first, so the frame and submit stay in view together. */}
      <div className={isDropPin
        ? `h-full [&>div]:@container [&>div]:mb-0 [&>div]:h-full [&>div]:pb-2 [&>div>*]:shrink-0
           [&_[role=application]]:min-h-[min(56.25cqw,12rem,45dvh)] [&_[role=application]]:w-auto
           [&_[role=application]]:shrink [&_[role=application]]:basis-[min(56.25cqw,45dvh)] [&_[role=application]]:self-center`
        : `[&>div>form]:sticky [&>div>form]:top-0 [&>div>form]:z-10 [&>div>form]:bg-surface-1
           ${question.media ? "lg:[&_[data-testid^=solo-choice-tile-]>button]:py-1" : ""}`}>
        {checkRetry && (
          <div role="status" className="mx-auto mb-2 flex w-full max-w-xl flex-col items-center gap-2 px-4">
            <p className="text-center text-sm text-[color:var(--game-fg)]">
              {t("errors:game.checkAnswerNetwork")}
            </p>
            <SubmitButton
              onClick={handleRetry}
              disabled={sendLocked}
              testId="solo-check-retry"
            >
              {t("errors:game.checkAnswerRetry")}
            </SubmitButton>
          </div>
        )}
        {isTypeAnswer ? (
          <TypeAnswerInput
            value={sentPayload?.answerText ?? textAnswer}
            onChange={whileOpen((value) => {
              if (!sentPayload) setTextAnswer(value)
            })}
            onSubmit={submitTextAnswer}
            disabled={locked || sentPayload !== null}
            feedback={resultReady ? { correct: lastResult.correct } : undefined}
            testIdPrefix="solo-"
          />
        ) : isMathematik ? (
          <MathematikInput
            value={mathematikAnswer}
            onChange={whileOpen(setMathematikAnswer)}
            onSubmit={submitMathematikAnswer}
            disabled={locked}
            decimalsHint={decimalsHint}
            testIdPrefix="solo-"
          />
        ) : isWortarten ? (
          <WortartenPicker
            value={{ choices: wortartenChoices, openTokenIndex }}
            onChange={(next) => {
              // Same "picked vs. just opened/closed a picker" reference-equality
              // trick as the MP wiring (see Answers.tsx) — the leaf passes the
              // SAME `choices` array back on open/close, a NEW one on a pick.
              const picked = next.choices !== wortartenChoices
              if (!picked && next.openTokenIndex === null) {
                setOpenTokenIndex(null)
                return
              }
              if (entryClosed()) return
              setOpenTokenIndex(next.openTokenIndex)
              if (picked) {
                setWortartenChoices(next.choices)
                sfxPop()
                hapticTap()
              }
            }}
            onSubmit={submitWortarten}
            disabled={locked}
            feedback={resultReady ? { correct: lastResult.correct } : undefined}
            testIdPrefix="solo-"
            sentence={question.sentence}
            tokens={question.tokens}
            posSet={question.posSet}
            disabledTokens={question.disabledTokens}
          />
        ) : isSentenceBuilder ? (
          <SentenceBuilderBoard
            value={{ bank: bankChips, placed: placedChips }}
            onChange={whileOpen((next) => {
              setBankChips(next.bank)
              setPlacedChips(next.placed)
              sfxPop()
              hapticTap()
            })}
            onSubmit={submitSentenceBuilder}
            disabled={locked}
            feedback={resultReady ? { correct: lastResult.correct } : undefined}
            testIdPrefix="solo-"
          />
        ) : isDropPin ? (
        <HotspotImage
          value={pinPoint}
          onChange={whileOpen(setPinPoint)}
          onSubmit={submitDropPin}
          disabled={locked}
          testIdPrefix="solo-"
          imageUrl={question.media!.url}
          coordSpace={question.hotspotSpace === "image" ? "image" : "frame"}
          feedback={resultReady ? { correct: lastResult.correct } : undefined}
        />
      ) : isFillBlank || isMatching ? (
        <SlotDropdownBoard
          value={slotSelections}
          onChange={whileOpen(setSlotSelections)}
          onSubmit={submitSlotAnswer}
          disabled={locked}
          testIdPrefix="solo-"
          slotOptions={
            isFillBlank
              ? (question.slots ?? []).map((s) => s.options)
              : (question.leftItems ?? []).map((m) => m.options)
          }
          labels={isMatching ? (question.leftItems ?? []).map((m) => m.label) : undefined}
          segments={isFillBlank ? question.segments : undefined}
          i18nPrefix={isMatching ? "matching" : "fillBlank"}
          feedback={resultReady ? { correct: lastResult.correct } : undefined}
        />
      ) : isSequencing ? (
          <SequencingBoard
            value={{ bank: bankSequencingItems, placed: placedSequencingItems }}
            onChange={whileOpen((next) => {
              setBankSequencingItems(next.bank)
              setPlacedSequencingItems(next.placed)
              sfxPop()
              hapticTap()
            })}
            onSubmit={submitSequencing}
            disabled={locked}
            feedback={resultReady ? { correct: lastResult.correct } : undefined}
            testIdPrefix="solo-"
          />
        ) : isMultiSelect ? (
          <MultiSelectGrid
            value={multiSelectedKeys}
            onChange={whileOpen((next) => {
              setMultiSelectedKeys(next)
              sfxPop()
              hapticTap()
            })}
            onSubmit={submitMultiSelect}
            disabled={locked}
            feedback={resultReady ? { correct: lastResult.correct } : undefined}
            testIdPrefix="solo-"
            answers={question.answers ?? []}
          />
        ) : isSlider ? (
          <SliderInput
            value={sliderValue}
            onChange={whileOpen((value) => {
              setSliderTouched(true)
              setSliderValue(value)
            })}
            onSubmit={submitSlider}
            disabled={locked}
            min={question.min ?? 0}
            max={question.max ?? 100}
            step={question.step}
            unit={question.unit}
            feedback={resultReady ? { correct: lastResult.correct } : undefined}
            testIdPrefix="solo-"
          />
        ) : isWordCloud ? (
          <WordCloudDisplay
            className="mb-2"
            words={question.answers?.map((text) => ({ text, count: 1 })) ?? []}
            onSubmitWord={submitWordCloudWord}
            textField={{ value: textAnswer, onChange: whileOpen(setTextAnswer) }}
            disabled={locked}
          />
        ) : isBrainstorm ? (
          <BrainstormBoard
            className="mb-2"
            ideas={question.answers?.map((text, i) => ({ id: String(i), text, upvotes: 1 })) ?? []}
            onAddIdea={submitBrainstormIdea}
            textField={{ value: textAnswer, onChange: whileOpen(setTextAnswer) }}
            disabled={locked}
          />
        ) : isConfidence ? (
          <ConfidenceSelector
            value={confidenceLevel}
            onChange={whileOpen((level) => {
              setConfidenceLevel(level)
              handleAnswer(level === "high" ? 0 : level === "medium" ? 1 : 2)()
            })}
            disabled={locked}
          />
        ) : isMicroLesson ? (
          <MicroLessonViewer
            className="mb-2 [&>[data-testid^=microlesson-slide-]]:min-h-0"
            slides={[
              { id: "s1", title: question.question, content: question.answers?.join("\n") ?? "", type: "text" },
            ]}
            onComplete={() => {
              handleAnswer(0)()
            }}
            disabled={locked}
          />
        ) : (
          <ChoiceGrid
            value={selectedKey}
            onChange={(key) => {
              if (key !== null) handleAnswer(key)()
            }}
            onSubmit={() => {}}
            disabled={locked}
            feedback={resultReady && !isUnscored ? { correct: lastResult.correct } : undefined}
            testIdPrefix="solo-"
            answers={question.answers}
          />
        )}
        {solution && (
          <div data-testid="solo-solution" className="mx-auto mb-2 w-full max-w-xl px-4">
            <AnswerRevealPanel variant="text" text={solution} className="text-center wrap-anywhere" />
          </div>
        )}
      </div>
    </QuestionStage>
  )
}

export default SoloAnswers
