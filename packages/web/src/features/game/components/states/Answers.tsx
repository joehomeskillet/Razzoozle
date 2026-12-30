import { EVENTS, isUnscoredQuestionType, MEDIA_TYPES } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { QuestionStage } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import { buildWortartenAnswer } from "@razzoozle/web/features/game/components/answers/buildWortartenAnswer"
import ChoiceGrid from "@razzoozle/web/features/game/components/answers/ChoiceGrid"
import MathematikInput from "@razzoozle/web/features/game/components/answers/MathematikInput"
import MultiSelectGrid from "@razzoozle/web/features/game/components/answers/MultiSelectGrid"
import { SequencingBoard, type SequencingBoardValue } from "@razzoozle/web/features/game/components/answers/SequencingBoard"
import SentenceBuilderBoard from "@razzoozle/web/features/game/components/answers/SentenceBuilderBoard"
import SliderInput from "@razzoozle/web/features/game/components/answers/SliderInput"
import { sliderMidpoint } from "@razzoozle/web/features/game/utils/slider"
import TypeAnswerInput, { type TextAnswerFieldProps } from "@razzoozle/web/features/game/components/answers/TypeAnswerInput"
import WortartenPicker from "@razzoozle/web/features/game/components/answers/WortartenPicker"
import { SlotDropdownBoard, type SlotSelections } from "@razzoozle/web/features/game/components/answers/SlotDropdownBoard"
import { HotspotImage, type PinPoint } from "@razzoozle/web/features/game/components/answers/HotspotImage"
import { WordCloudDisplay } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
import { BrainstormBoard } from "@razzoozle/web/features/game/components/answers/BrainstormBoard"
import { ConfidenceSelector, type ConfidenceLevel } from "@razzoozle/web/features/game/components/answers/ConfidenceSelector"
import { MicroLessonViewer } from "@razzoozle/web/features/game/components/answers/MicroLessonViewer"

import AnswersHud from "@razzoozle/web/features/game/components/states/AnswersHud"
import {
  type SocketContextValue,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useAnswersMusic } from "@razzoozle/web/features/game/hooks/useAnswersMusic"
import {
  type PendingAnswer,
  useAnswerStore,
} from "@razzoozle/web/features/game/stores/answer"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { FIELD_ERROR, stageTextLines, stageWordsFit } from "@razzoozle/web/features/game/utils/answers"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { hapticTap } from "@razzoozle/web/features/game/utils/haptics"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { AlertTriangle } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"

interface Props {
  data: CommonStatusDataMap["SELECT_ANSWER"]
}

// Matches the UTF-8 byte limit in rust/server/src/socket/player/answer.rs.
const MAX_ANSWER_TEXT_BYTES = 400

// The page retries after SUCCESS_RECONNECT. Socket.IO would flush a buffered
// answer before that, even before the server has restored this player's socket.
export function sendPendingAnswer(socket: SocketContextValue["socket"], { message, sentAt }: PendingAnswer) {
  useAnswerStore.getState().setPendingAnswer({ message, socketId: socket.id, sentAt })
  if (!socket.connected) return
  socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, message)
  // A ping timeout can be detected inside emit, before "disconnect".
  if (socket.sendBuffer?.at(-1)?.data[1] === message) socket.sendBuffer.pop()
}

const Answers = ({ data }: Props) => {
  const username = usePlayerStore((state) => state.player?.username)
  const gameId = usePlayerStore((state) => state.gameId)
  const questionNumber = useQuestionStore((state) => state.questionStates?.current)
  // Replays refresh timing and arrays while keeping this question's inputs mounted.
  const questionKey = JSON.stringify([
    gameId, username, questionNumber, data.questionStartAtServerMs,
  ])
  return <AnswerQuestion key={questionKey} data={data} questionNumber={questionNumber} />
}

const AnswerQuestion = ({
  questionNumber,
  data,
}: Props & { questionNumber?: number }) => {
  const {
    question,
    answers,
    media,
    submittedBy,
    type,
    min,
    max,
    step,
    unit,
    shuffledChunks,
    // Sequencing questions: shuffled items (no solution info).
    shuffledItems,
    // Wortarten: the source sentence, its whitespace tokens, and the fixed
    // POS label set the player picks from (server contract — see
    // rust/protocol/src/quizz.rs + packages/common/src/types/game/status.ts).
    sentence,
    tokens,
    posSet,
    // Wortarten: indices of tokens that are disabled (not scored/clickable).
    disabledTokens,
    segments,
    slotOptions,
    matchItems,
    hotspotSpace,
    displayOrder,
    serverSeq,
    questionStartAtServerMs,
    answerDeadlineAtServerMs,
  } = data
  const { socket, isConnected } = useSocket()
  const player = usePlayerStore((s) => s.player)
  const gameId = usePlayerStore((s) => s.gameId)
  const audience = useGameAudience()
  const playerToken = localStorage.getItem(`player_token:${gameId}`) ?? undefined
  // Sent with every answer: who answers, and which question. The server drops an
  // answer to a question that is no longer open.
  const answerContext = {
    ...(playerToken ? { playerToken } : {}),
    ...(questionNumber ? { questionIndex: questionNumber - 1 } : {}),
  }
  // Resume signal: did the server tell us we already answered this question?
  const resumeAnswered = useAnswerStore(
    (s) => s.alreadyAnswered && s.gameId === gameId,
  )
  const answerSaved = useAnswerStore((s) => s.answerSaved && s.gameId === gameId)
  // The answer to this question on its way. The page (pages/party/$gameId.tsx)
  // handles the server's verdict and sends the answer again if it was lost.
  const pendingAnswer = useAnswerStore((s) =>
    s.pendingAnswers.find(
      ({ message }) =>
        message.gameId === gameId &&
        message.data.questionIndex === answerContext.questionIndex,
    ),
  )
  const takePendingAnswer = useAnswerStore((s) => s.takePendingAnswer)
  const setSubmissionScope = useAnswerStore((s) => s.setSubmissionScope)
  const setSubmittedChunks = useAnswerStore((s) => s.setSubmittedChunks)
  const setSubmittedText = useAnswerStore((s) => s.setSubmittedText)
  const setSubmittedNumber = useAnswerStore((s) => s.setSubmittedNumber)
  const setSubmittedPin = useAnswerStore((s) => s.setSubmittedPin)
  const setSubmittedSlotIndices = useAnswerStore(
    (s) => s.setSubmittedSlotIndices,
  )
  // Every question carries a server deadline; only low-latency mode adds a
  // sequence.
  const lowLatency =
    typeof serverSeq === "number" && typeof answerDeadlineAtServerMs === "number"
  // The big screen keeps the authored order it already showed with the question.
  const tileOrder = audience === "player" ? displayOrder : undefined

  const isSlider = type === "slider" && min != null && max != null
  const isMultiSelect = type === "multiple-select"
  const isTypeAnswer = type === "type-answer"
  const isSentenceBuilder = type === "sentence-builder"
  const isSequencing = type === "sequencing"
  const isMathematik = type === "mathematik"
  const isWortarten = type === "wortarten"
  const isFillBlank = type === "fill-blank" && !!slotOptions?.length
  const isMatching = type === "matching" && !!matchItems?.length
  const isDropPin = type === "drop-pin" && !!media?.url
  const interactive = audience === "player"
  const doublePoints = data.bonus && !isUnscoredQuestionType(type)
  const isWordCloud = type === "word-cloud"
  const isBrainstorm = type === "brainstorm"
  const isFreeText = isTypeAnswer || isWordCloud || isBrainstorm
  const isConfidence = type === "confidence"
  const isMicroLesson = type === "micro-lesson"
  // choice / boolean / poll share the same tile grid; poll intentionally has no
  // correct-answer reveal (server never marks a right option).
  const isChoiceLike =
    type == null || type === "choice" || type === "boolean" || type === "poll"
  const [confidenceLevel, setConfidenceLevel] = useState<ConfidenceLevel | undefined>()
  const [sliderValue, setSliderValue] = useState(
    type === "slider" && min != null && max != null
      ? sliderMidpoint(min, max, step)
      : 0,
  )
  // Locks every answer type after the first submission: the server accepts one
  // answer per question. Seeded from the resume signal so a reconnected player
  // who already answered sees the locked/answered state immediately.
  const [submitted, setSubmitted] = useState(resumeAnswered || !!pendingAnswer)
  // False from a connection loss until the server has sent the current state:
  // the host may have opened another question in the meantime.
  const [synced, setSynced] = useState(true)
  const offline = audience === "player" && (!isConnected || !synced)
  const locked = interactive && (submitted || offline)
  // Which answer key the player tapped (for instant local highlight). -1 = none.
  const [selectedKey, setSelectedKey] = useState<number | null>(null)
  // Multiple-select: the set of option keys the player has toggled on. Reset to
  // [] per question via remount (same lifecycle as `selectedKey`/`submitted`).
  const [multiSelectedKeys, setMultiSelectedKeys] = useState<number[]>([])
  // Keep the free-text draft until the question changes, including on rejection.
  const [textAnswer, setTextAnswer] = useState("")
  const [textError, setTextError] = useState<"errors:game.invalidAnswer" | "errors:game.answerTextTooLong">()
  const textInputRef = useRef<HTMLInputElement>(null)
  const textErrorId = useId()
  // Mathematik: the numeric answer the player is entering. Reset per question.
  const [mathematikAnswer, setMathematikAnswer] = useState("")
  // Wortarten: the POS label string the player picked for each token (null =
  // not yet chosen), index-aligned with `tokens`.
  const [wortartenChoices, setWortartenChoices] = useState<Array<string | null>>(
    () => Array<string | null>(isWortarten ? tokens?.length ?? 0 : 0).fill(null),
  )
  // Wortarten: which token's POS picker is currently open (one at a time).
  const [openTokenIndex, setOpenTokenIndex] = useState<number | null>(null)
  const [slotSelections, setSlotSelections] = useState<SlotSelections>(() => {
    const slotCount = isFillBlank ? slotOptions.length : isMatching ? matchItems.length : 0
    return Array<number | null>(slotCount).fill(null)
  })
  const [pinPoint, setPinPoint] = useState<PinPoint | null>(null)
  const [bankChips, setBankChips] = useState<
    Array<{ text: string; originalIndex: number; id: string }>
  >(() => {
    if (isSentenceBuilder) {
      return (shuffledChunks ?? []).map((text, idx) => ({
        text,
        originalIndex: idx,
        id: String(idx),
      }))
    }
    if (isSequencing) {
      return (shuffledItems ?? []).map((item) => ({
        text: item.label,
        originalIndex: 0,
        id: item.id,
      }))
    }
    return []
  })
  const [placedChunks, setPlacedChunks] = useState<
    Array<{ text: string; originalIndex: number; id: string }>
  >([])
  const { t } = useTranslation()

  // The id ties the server's verdict to this answer.
  const sendAnswer = ({ gameId, data }: PendingAnswer["message"]) => {
    const message = { gameId, data: { ...data, clientMessageId: uuid() } }
    sendPendingAnswer(socket, {
      message,
      sentAt: lowLatency ? monoNow() : undefined,
    })
  }

  const sfxPop = useSfx(useSoundUrl("answersSound"), 0.1)
  // The clip of the question itself plays alone.
  useAnswersMusic(media?.type !== MEDIA_TYPES.AUDIO && media?.type !== MEDIA_TYPES.VIDEO)

  // Wortarten: check if a token index is disabled.
  const isTokenDisabled = (i: number): boolean => {
    return disabledTokens?.includes(i) ?? false
  }

  const username = player?.username
  useEffect(() => {
    setSubmissionScope(
      { gameId, username, playerToken, questionNumber, questionStartAtServerMs },
      resumeAnswered,
    )
  }, [
    gameId, username, playerToken, questionNumber, questionStartAtServerMs,
    resumeAnswered, setSubmissionScope,
  ])

  // Send a multiple-choice answer: instant local feedback (highlight + sfx) and
  // a lock against further taps.
  const handleAnswer = (answerKey: number) => () => {
    if (!player || !gameId || locked) {
      return
    }

    // Instant local visual feedback — set BEFORE awaiting any network round-trip.
    setSelectedKey(answerKey)
    sfxPop()
    hapticTap()

    sendAnswer({
      gameId,
      data: {
        answerKey,
        ...answerContext,
      },
    })

    setSubmitted(true)
  }

  const submitSlider = () => {
    if (!player || !gameId || locked) {
      return
    }

    sendAnswer({
      gameId,
      data: {
        answerKey: sliderValue,
        ...answerContext,
      },
    })
    setSubmitted(true)
    sfxPop()
    hapticTap()
    setSubmittedNumber(sliderValue)
  }

  // Multiple-select: explicit submit of the toggled set. Sends the sentinel
  // answerKey: -1 plus the selected keys; the server scores the set all-or-nothing.
  const submitMultiSelect = () => {
    if (!player || !gameId || locked || multiSelectedKeys.length === 0) {
      return
    }

    setSubmitted(true)
    sfxPop()
    hapticTap()
    sendAnswer({
      gameId,
      data: {
        answerKey: -1,
        answerKeys: multiSelectedKeys,
        ...answerContext,
      },
    })
  }

  // Type-answer, brainstorm and word cloud use the same free-text wire format.
  const submitTextAnswer = () => {
    if (!player || !gameId || locked) {
      return
    }

    const trimmed = textAnswer.trim()

    if (!trimmed) {
      return
    }
    if (!isTypeAnswer && new TextEncoder().encode(trimmed).byteLength > MAX_ANSWER_TEXT_BYTES) {
      setTextError("errors:game.answerTextTooLong")
      textInputRef.current?.focus()
      return
    }

    setTextError(undefined)
    setSubmitted(true)
    sfxPop()
    hapticTap()
    sendAnswer({
      gameId,
      data: {
        answerKey: -1,
        answerText: trimmed,
        ...answerContext,
      },
    })
    setSubmittedText(trimmed)
  }


  const submitMathematikAnswer = () => {
    if (!player || !gameId || locked || !mathematikAnswer.trim()) {
      return
    }

    setSubmitted(true)
    sfxPop()
    hapticTap()
    sendAnswer({
      gameId,
      data: {
        answerKey: -1,
        answerText: mathematikAnswer.trim(),
        ...answerContext,
      },
    })

    // Persist for the client reveal; guard against non-numeric input (NaN).
    const parsedAnswer = Number(mathematikAnswer.trim())
    setSubmittedNumber(Number.isFinite(parsedAnswer) ? parsedAnswer : undefined)
  }

  // Wortarten: submit with full answer array (disabled tokens get "" placeholders).
  // Check completeness only for active (non-disabled) tokens.
  const submitWortarten = () => {
    if (
      !player ||
      !gameId ||
      locked ||
      wortartenChoices.length === 0
    ) {
      return
    }

    // Check completeness: all ACTIVE (non-disabled) tokens must have a choice.
    const hasIncompletedActiveTokens = wortartenChoices.some((choice, idx) =>
      !isTokenDisabled(idx) && choice === null
    )

    if (hasIncompletedActiveTokens) {
      return
    }

    // Build the full answer array: active tokens get their chosen label,
    // disabled tokens get "" as placeholder (W2-10 shared builder).
    const answerArray = buildWortartenAnswer(wortartenChoices, disabledTokens)

    setSubmitted(true)
    sfxPop()
    hapticTap()

    sendAnswer({
      gameId,
      data: {
        answerKey: -1,
        answerText: JSON.stringify(answerArray),
        ...answerContext,
      },
    })

    setSubmittedChunks(answerArray)
  }

  const submitSentenceBuilder = () => {
    if (!player || !gameId || locked || placedChunks.length === 0) {
      return
    }

    setSubmitted(true)
    sfxPop()
    hapticTap()
    const chunks = placedChunks.map((chunk) => chunk.text)

    sendAnswer({
      gameId,
      data: {
        answerKey: -1,
        answerText: chunks.join(" "),
        ...answerContext,
      },
    })

    setSubmittedChunks(chunks)
  }


  const submitDropPin = () => {
    if (!player || !gameId || locked || !pinPoint) return
    setSubmitted(true)
    sfxPop()
    hapticTap()
    sendAnswer({
      gameId,
      data: {
        answerKey: -1,
        answerText: JSON.stringify(pinPoint),
        ...answerContext,
      },
    })
    setSubmittedPin(pinPoint)
  }

  const submitSlotAnswer = () => {
    if (!player || !gameId || locked) {
      return
    }
    if (slotSelections.some((v) => v === null || v === undefined)) {
      return
    }
    setSubmitted(true)
    sfxPop()
    hapticTap()
    const labels = slotSelections.map((sel, i) => {
      const opts = isFillBlank
        ? (slotOptions?.[i] ?? [])
        : (matchItems?.[i]?.options ?? [])
      return sel != null ? (opts[sel] ?? String(sel)) : ""
    })
    sendAnswer({
      gameId,
      data: {
        answerKey: -1,
        answerText: JSON.stringify(slotSelections),
        ...answerContext,
      },
    })
    setSubmittedChunks(labels)
    // Guard above proves every slot is filled — persist the raw option indices
    // for the fill-blank/matching client reveal.
    setSubmittedSlotIndices(
      slotSelections.filter((sel): sel is number => sel != null),
    )
  }

  const submitSequencing = () => {
    if (!player || !gameId || locked || placedChunks.length === 0) {
      return
    }

    setSubmitted(true)
    sfxPop()
    hapticTap()
    const answerText = JSON.stringify(placedChunks.map((item) => item.id))

    sendAnswer({
      gameId,
      data: {
        answerKey: -1,
        answerText,
        ...answerContext,
      },
    })

    // SHOW_RESULT compares these with correctOrder item ids. Labels are resolved
    // later by sequencingLabel; storing the visible text makes every card wrong.
    setSubmittedChunks(placedChunks.map((item) => item.id))
  }

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => {
    if (!pendingAnswer || resumeAnswered) return
    if (message !== "errors:game.invalidAnswer") return

    takePendingAnswer(pendingAnswer.message.data.clientMessageId)
    setSubmitted(false)
    if (isFreeText) {
      setSubmittedText(undefined)
      setTextError(message)
    }
  })

  useEffect(() => {
    if (!isConnected) setSynced(false)
  }, [isConnected])

  // Without a lost connection "not answered" only means the reply is older than
  // the answer. An answer still on its way keeps the tiles locked.
  useEvent(EVENTS.PLAYER.SUCCESS_RECONNECT, (state) => {
    if (state.gameId !== gameId || (synced && !state.alreadyAnswered)) return

    setSynced(true)
    setSubmitted(!!pendingAnswer || (state.alreadyAnswered ?? false))
  })

  useEffect(() => {
    if (textError) textInputRef.current?.focus()
  }, [textError])

  // Resume: if the server reports we already answered, lock the UI immediately.
  useEffect(() => {
    if (resumeAnswered) {
      setSubmitted(true)
    }
  }, [resumeAnswered])

  const textField: TextAnswerFieldProps = {
    value: textAnswer,
    onChange: (value) => {
      setTextAnswer(value)
      setTextError(undefined)
    },
    inputProps: {
      ref: textInputRef,
      "aria-invalid": textError ? true : undefined,
      "aria-describedby": textError ? textErrorId : undefined,
    },
    error: textError && (
      <p id={textErrorId} role="alert" className={FIELD_ERROR}>
        <AlertTriangle aria-hidden className="size-4 shrink-0" />
        {t(textError, { limit: MAX_ANSWER_TEXT_BYTES })}
      </p>
    ),
  }

  const answerArea = (
    <>
      {isTypeAnswer ? (
        interactive && (
          <TypeAnswerInput {...textField} onSubmit={submitTextAnswer} disabled={submitted} submitLocked={offline} testIdPrefix="" />
        )
      ) : isMathematik ? (
        interactive && (
          <MathematikInput
            value={mathematikAnswer}
            onChange={setMathematikAnswer}
            onSubmit={submitMathematikAnswer}
            disabled={submitted}
            submitLocked={offline}
            testIdPrefix=""
          />
        )
      ) : isWortarten ? (
        <WortartenPicker
          value={{ choices: wortartenChoices, openTokenIndex }}
          onChange={(next) => {
            // The leaf passes the SAME `choices` reference back when only
            // toggling which token's picker is open, and a NEW array when a
            // POS was actually picked (see WortartenPicker's own
            // handleSelectPos vs. token-tap). That's how we tell "a pick
            // happened" apart from "just opened/closed a picker" without
            // duplicating the leaf's internal logic here.
            const picked = next.choices !== wortartenChoices
            setWortartenChoices(next.choices)
            setOpenTokenIndex(next.openTokenIndex)
            if (picked) {
              sfxPop()
              hapticTap()
            }
          }}
          onSubmit={submitWortarten}
          disabled={locked || !interactive}
          testIdPrefix=""
          sentence={sentence}
          tokens={tokens}
          posSet={posSet}
          disabledTokens={disabledTokens}
        />
      ) : isSentenceBuilder ? (
        <SentenceBuilderBoard
          value={{ bank: bankChips, placed: placedChunks }}
          onChange={(next) => {
            setBankChips(next.bank)
            setPlacedChunks(next.placed)
            sfxPop()
          }}
          onSubmit={submitSentenceBuilder}
          disabled={locked}
          testIdPrefix=""
        />
      ) : isDropPin ? (
        interactive && (
          <HotspotImage
            value={pinPoint}
            onChange={setPinPoint}
            onSubmit={submitDropPin}
            disabled={locked}
            imageUrl={media!.url}
            coordSpace={hotspotSpace === "image" ? "image" : "frame"}
          />
        )
      ) : isFillBlank || isMatching ? (
        <SlotDropdownBoard
          value={slotSelections}
          onChange={setSlotSelections}
          onSubmit={submitSlotAnswer}
          disabled={locked}
          shuffleSeed={interactive ? JSON.stringify([gameId, username, questionNumber]) : undefined}
          slotOptions={
            isFillBlank
              ? (slotOptions ?? [])
              : (matchItems ?? []).map((m) => m.options)
          }
          labels={isMatching ? (matchItems ?? []).map((m) => m.label) : undefined}
          segments={isFillBlank ? segments : undefined}
          i18nPrefix={isMatching ? "matching" : "fillBlank"}
        />
      ) : isSequencing ? (
        <SequencingBoard
          value={{
            bank: bankChips.map(chip => ({ label: chip.text, id: chip.id })),
            placed: placedChunks.map(chip => ({ label: chip.text, id: chip.id })),
          }}
          onChange={(next: SequencingBoardValue) => {
            setBankChips(next.bank.map(item => ({ text: item.label, originalIndex: 0, id: item.id })))
            setPlacedChunks(next.placed.map(item => ({ text: item.label, originalIndex: 0, id: item.id })))
            sfxPop()
          }}
          onSubmit={submitSequencing}
          disabled={locked}
          testIdPrefix=""
        />
      ) : isMultiSelect ? (
        <MultiSelectGrid
          value={multiSelectedKeys}
          onChange={(next) => {
            setMultiSelectedKeys(next)
            sfxPop()
          }}
          onSubmit={submitMultiSelect}
          disabled={locked}
          testIdPrefix=""
          answers={answers ?? []}
          displayOrder={tileOrder}
        />
      ) : isSlider ? (
        <SliderInput
          value={sliderValue}
          onChange={setSliderValue}
          onSubmit={submitSlider}
          disabled={locked}
          submitted={answerSaved}
          sending={!!pendingAnswer}
          readOnly={!interactive}
          min={min ?? 0}
          max={max ?? 100}
          step={step}
          unit={unit}
          testIdPrefix=""
        />
      ) : isWordCloud ? (
        <WordCloudDisplay
          words={answers?.map((text) => ({ text, count: 0 })) ?? []}
          examples
          onSubmitWord={interactive ? submitTextAnswer : undefined}
          textField={textField}
          disabled={interactive && submitted}
          submitLocked={offline}
        />
      ) : isBrainstorm ? (
        <BrainstormBoard
          ideas={answers?.map((text, i) => ({ id: String(i), text, upvotes: 0 })) ?? []}
          examples
          onAddIdea={interactive ? submitTextAnswer : undefined}
          textField={textField}
          disabled={interactive && submitted}
          submitLocked={offline}
        />
      ) : isConfidence ? (
        <ConfidenceSelector
          value={confidenceLevel}
          onChange={(level) => {
            setConfidenceLevel(level)
            handleAnswer(level === "high" ? 0 : level === "medium" ? 1 : 2)()
          }}
          disabled={locked}
        />
      ) : isMicroLesson ? (
        <MicroLessonViewer
          className="mb-2"
          // The stage already shows the question.
          slides={(interactive ? (answers?.length ? answers : [""]) : [answers?.join("\n") ?? ""]).map((content, index) => ({
            id: `s${index + 1}`, title: "", content, type: "text",
          }))}
          onComplete={() => {
            handleAnswer(0)()
          }}
          disabled={locked}
        />
      ) : isChoiceLike ? (
        <ChoiceGrid
          value={selectedKey}
          onChange={(key) => {
            if (key !== null) handleAnswer(key)()
          }}
          onSubmit={() => {}}
          disabled={locked}
          testIdPrefix=""
          answers={answers}
          displayOrder={tileOrder}
        />
      ) : null}
    </>
  )

  // On the stage: a scale or a few lines of text fit between the clock and the count.
  const reading = isWortarten ? sentence || tokens?.join(" ") : isMicroLesson ? answers?.join("\n") : undefined
  const short = isSlider
    ? stageWordsFit(`${min} ${max} ${unit ?? ""}`, 8)
    : reading !== undefined && stageTextLines(reading, 28) <= 6 && stageWordsFit(reading, 20)
  const isBoard = isSlider || isWortarten || isMicroLesson || isFillBlank || isMatching ||
    isSentenceBuilder || isSequencing || isConfidence || isWordCloud || isBrainstorm
  const board = !isBoard ? undefined : short ? "beside" : "below"

  // Flower Battle player HUD (FlowerBattlePlayerStatus) is mounted on
  // /party/$gameId (see isFlowerBattleGameplay gating there), not here from
  // SELECT_ANSWER payloads — so Answers stays mode-agnostic and never
  // double-renders the status.
  return (
    <QuestionStage
      question={question}
      // Players tap the drop-pin picture itself, in the answer area below.
      media={media && !(isDropPin && interactive) && <QuestionMedia media={media} alt={question} />}
      mediaType={media?.type}
      answers={answers}
      board={board}
      hud={
        <AnswersHud
          data={data}
          submitted={answerSaved}
          sending={!!pendingAnswer}
        />
      }
      wideHud
      fitContent
    >
      {interactive && (data.practice || doublePoints) && (
        <p className="text-center text-sm font-semibold text-field-ink">
          {data.practice ? t("game:scoring.practice") : t("game:scoring.doublePoints")}
        </p>
      )}
      {submittedBy && (
        <p className="text-center text-sm font-medium text-scene-fg-muted lg:text-stage-label">
          {t("game:submittedBy", { name: submittedBy })}
        </p>
      )}
      {interactive ? answerArea : (
        // Native disabled controls also work in Chrome 100, which lacks inert.
        <fieldset
          disabled
          className="contents [&_button:disabled]:cursor-default [&_select:disabled]:cursor-default [&_select:disabled]:bg-surface [&_select:disabled]:text-field-ink"
          ref={stage => {
            // Markdown links are not form controls and would still take focus.
            stage?.querySelectorAll("a[href]").forEach(link => link.removeAttribute("href"))
          }}
          onClickCapture={event => event.stopPropagation()}
          onChangeCapture={event => event.stopPropagation()}
        >
          {answerArea}
        </fieldset>
      )}
    </QuestionStage>
  )
}

export default Answers
