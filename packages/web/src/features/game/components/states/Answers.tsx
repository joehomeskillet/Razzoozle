import { EVENTS, MEDIA_TYPES } from "@razzoozle/common/constants"
import type { QuestionMediaType } from "@razzoozle/common/types/game"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { GameHud } from "@razzoozle/web/features/game/components/stage/GameHud"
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

import CircularTimer from "@razzoozle/web/features/game/components/CircularTimer"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { hapticTap } from "@razzoozle/web/features/game/utils/haptics"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"
import { v7 as uuid } from "uuid"

interface Props {
  data: CommonStatusDataMap["SELECT_ANSWER"]
}

// How long to wait for a server answer:ack before showing the "wird gesendet…"
// hint. We do NOT resend — a missing ack just means the network is slow; the
// server is idempotent and will count the first arrival.
const ACK_PENDING_HINT_MS = 800
// Matches the UTF-8 byte limit in rust/server/src/socket/player/answer.rs.
const MAX_ANSWER_TEXT_BYTES = 400

const Answers = ({
  data: {
    question,
    answers,
    media,
    submittedBy,
    time,
    totalPlayer,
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
    serverNowMs,
    answerDeadlineAtServerMs,
  },
}: Props) => {
  const { socket, isConnected } = useSocket()
  const { player, gameId } = usePlayerStore()
  const audience = useGameAudience()
  const muted = useSoundStore((s) => s.muted)
  const llActive = useLowLatencyStore((s) => s.active)
  const clockOffsetMs = useLowLatencyStore((s) => s.offsetMs)
  const clockSynced = useLowLatencyStore((s) => s.synced)
  const playerToken = localStorage.getItem(`player_token:${gameId}`) ?? undefined
  const questionNumber = useQuestionStore((s) => s.questionStates?.current)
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
  const setSubmittedChunks = useAnswerStore((s) => s.setSubmittedChunks)
  const setSubmittedText = useAnswerStore((s) => s.setSubmittedText)
  const setSubmittedNumber = useAnswerStore((s) => s.setSubmittedNumber)
  const setSubmittedPin = useAnswerStore((s) => s.setSubmittedPin)
  const setSubmittedSlotIndices = useAnswerStore(
    (s) => s.setSubmittedSlotIndices,
  )
  // Low-latency mode is active for THIS question when the master flag is on and
  // the payload actually carried a server deadline to count down from.
  const hasServerDeadline = typeof answerDeadlineAtServerMs === "number"
  const lowLatency = llActive && hasServerDeadline
  // Without a synced clock the deadline cannot be compared with this device.
  const serverCountdown = lowLatency && clockSynced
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
  const isWordCloud = type === "word-cloud"
  const isBrainstorm = type === "brainstorm"
  const isFreeText = isTypeAnswer || isWordCloud || isBrainstorm
  const isConfidence = type === "confidence"
  const isMicroLesson = type === "micro-lesson"
  // choice / boolean / poll share the same tile grid; poll intentionally has no
  // correct-answer reveal (server never marks a right option).
  const isChoiceLike =
    type === "choice" || type === "boolean" || type === "poll"
  const [cooldown, setCooldown] = useState(() => {
    // Both on the server clock: the full time for a new question, the rest of
    // it for one that is replayed after a reconnect.
    if (typeof serverNowMs === "number" && hasServerDeadline) {
      return Math.max(0, Math.ceil((answerDeadlineAtServerMs - serverNowMs) / 1000))
    }

    return time > 100000
      ? Math.max(0, Math.ceil(((time * 1000) - Date.now()) / 1000))
      : time
  })
  const [confidenceLevel, setConfidenceLevel] = useState<ConfidenceLevel | undefined>()
  const [totalAnswer, setTotalAnswer] = useState(0)
  const [sliderValue, setSliderValue] = useState(
    type === "slider" && min != null && max != null
      ? sliderMidpoint(min, max, step)
      : 0,
  )
  // Locks every answer type after the first submission: the server accepts one
  // answer per question. Seeded from the resume signal so a reconnected player
  // who already answered sees the locked/answered state immediately.
  const [submitted, setSubmitted] = useState(resumeAnswered)
  // False from a connection loss until the server has sent the current state:
  // the host may have opened another question in the meantime.
  const [synced, setSynced] = useState(true)
  const locked =
    submitted || (audience === "player" && (!isConnected || !synced))
  // Which answer key the player tapped (for instant local highlight). -1 = none.
  const [selectedKey, setSelectedKey] = useState<number | null>(null)
  // Multiple-select: the set of option keys the player has toggled on. Reset to
  // [] per question via remount (same lifecycle as `selectedKey`/`submitted`).
  const [multiSelectedKeys, setMultiSelectedKeys] = useState<number[]>([])
  // Keep the free-text draft until the question changes, including on rejection.
  const [textAnswer, setTextAnswer] = useState("")
  const [textError, setTextError] = useState<"errors:game.invalidAnswer" | "errors:game.answerTextTooLong">()
  const [textAnswerAccepted, setTextAnswerAccepted] = useState(false)
  const textInputRef = useRef<HTMLInputElement>(null)
  const textErrorId = useId()
  // Mathematik: the numeric answer the player is entering. Reset per question.
  const [mathematikAnswer, setMathematikAnswer] = useState("")
  // Wortarten: the POS label string the player picked for each token (null =
  // not yet chosen), index-aligned with `tokens`. Reset per question below.
  const [wortartenChoices, setWortartenChoices] = useState<
    Array<string | null>
  >([])
  // Wortarten: which token's POS picker is currently open (one at a time).
  const [openTokenIndex, setOpenTokenIndex] = useState<number | null>(null)
  const [slotSelections, setSlotSelections] = useState<SlotSelections>([])
  const [pinPoint, setPinPoint] = useState<PinPoint | null>(null)
  const [bankChips, setBankChips] = useState<
    Array<{ text: string; originalIndex: number; id: string }>
  >([])
  const [placedChunks, setPlacedChunks] = useState<
    Array<{ text: string; originalIndex: number; id: string }>
  >([])
  // True once we've sent an answer but not yet seen its ack (LL mode only).
  const [ackPending, setAckPending] = useState(false)
  // The clientMessageId of the in-flight answer, so we can match its ack.
  const pendingMessageIdRef = useRef<string | null>(null)
  // Monotonic send timestamp of the in-flight answer, to measure ack latency
  // (send → ack) for the host health widget. Null when no answer is pending.
  const pendingSentAtRef = useRef<number | null>(null)
  const ackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { t } = useTranslation()

  // Arm the ack-pending hint timer. Sets up refs for latency tracking and arms
  // a timeout to show "wird gesendet…" if no ack lands within the window.
  const armAckPending = (clientMessageId: string | undefined) => {
    if (!lowLatency) return

    pendingMessageIdRef.current = clientMessageId ?? null
    pendingSentAtRef.current = monoNow()
    setAckPending(false)

    if (ackTimerRef.current) {
      clearTimeout(ackTimerRef.current)
    }

    ackTimerRef.current = setTimeout(() => {
      setAckPending(true)
    }, ACK_PENDING_HINT_MS)
  }

  const clearAckPending = () => {
    if (ackTimerRef.current) {
      clearTimeout(ackTimerRef.current)
      ackTimerRef.current = null
    }
    pendingMessageIdRef.current = null
    pendingSentAtRef.current = null
    setAckPending(false)
  }

  const popUrl = useSoundUrl("answersSound")
  const musicUrl = useSoundUrl("answersMusic")
  const [sfxPop] = useSound(popUrl, {
    volume: 0.1,
    soundEnabled: !muted,
  })

  const [playMusic, { stop: stopMusic }] = useSound(musicUrl, {
    volume: 0.2,
    interrupt: true,
    loop: true,
    soundEnabled: !muted,
  })

  // Wortarten: check if a token index is disabled.
  const isTokenDisabled = (i: number): boolean => {
    return disabledTokens?.includes(i) ?? false
  }

  useEffect(() => {
    if (!isSentenceBuilder || !shuffledChunks) {
      return
    }

    const chips = shuffledChunks.map((text, idx) => ({
      text,
      originalIndex: idx,
      id: String(idx),
    }))

    setBankChips(chips)
    setPlacedChunks([])
    setSubmittedChunks(undefined)
  }, [isSentenceBuilder, shuffledChunks, setSubmittedChunks])

  useEffect(() => {
    if (!isSequencing || !shuffledItems) {
      return
    }

    const chips = shuffledItems.map((item) => ({
      text: item.label,
      originalIndex: 0,
      id: item.id,
    }))

    setBankChips(chips)
    setPlacedChunks([])
    setSubmittedChunks(undefined)
  }, [isSequencing, shuffledItems, setSubmittedChunks])

  // Wortarten: reset the per-token POS picks (and close any open picker) each
  // time a fresh Wortarten question mounts.
  useEffect(() => {
    if (!isWortarten || !tokens) {
      return
    }

    setWortartenChoices(new Array(tokens.length).fill(null))
    setOpenTokenIndex(null)
    setSubmittedChunks(undefined)
  }, [isWortarten, tokens, setSubmittedChunks])

  useEffect(() => {
    if (isFillBlank && slotOptions) {
      setSlotSelections(new Array(slotOptions.length).fill(null))
      return
    }
    if (isMatching && matchItems) {
      setSlotSelections(new Array(matchItems.length).fill(null))
    }
  }, [isFillBlank, isMatching, slotOptions, matchItems])

  // Fresh question mount (Answers remounts per SELECT_ANSWER): clear every
  // reveal field so a previous question's submission can't leak into this
  // question's SHOW_RESULT. `alreadyAnswered`/`gameId` stay untouched — they
  // carry the reconnect/resume signal, not a reveal value.
  useEffect(() => {
    setSubmittedChunks(undefined)
    setSubmittedText(undefined)
    setSubmittedNumber(undefined)
    setSubmittedPin(undefined)
    setSubmittedSlotIndices(undefined)
  }, [
    setSubmittedChunks,
    setSubmittedText,
    setSubmittedNumber,
    setSubmittedPin,
    setSubmittedSlotIndices,
  ])

  // Clear any pending ack timer on unmount so it can't fire after teardown.
  useEffect(
    () => () => {
      if (ackTimerRef.current) {
        clearTimeout(ackTimerRef.current)
      }
    },
    [],
  )

  // Send a multiple-choice answer: instant local feedback (highlight + sfx) and
  // a lock against further taps. Low-latency mode also attaches a per-tap
  // clientMessageId for server idempotency and arms the ack-pending hint.
  const handleAnswer = (answerKey: number) => () => {
    if (!player || !gameId || locked) {
      return
    }

    // Instant local visual feedback — set BEFORE awaiting any network round-trip.
    setSelectedKey(answerKey)
    sfxPop()
    hapticTap()

    const clientMessageId = lowLatency ? uuid() : undefined

    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey,
        // OPTIONAL — omitted in normal mode so the server dedups by
        // player+question only (today's behaviour).
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })

    setSubmitted(true)
    armAckPending(clientMessageId)
  }

  const submitSlider = () => {
    if (!player || !gameId || locked) {
      return
    }

    const clientMessageId = lowLatency ? uuid() : undefined

    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey: sliderValue,
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })
    setSubmitted(true)
    sfxPop()
    hapticTap()
    setSubmittedNumber(sliderValue)

    armAckPending(clientMessageId)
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
    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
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
    if (new TextEncoder().encode(trimmed).byteLength > MAX_ANSWER_TEXT_BYTES) {
      setTextError("errors:game.answerTextTooLong")
      textInputRef.current?.focus()
      return
    }

    const clientMessageId = lowLatency ? uuid() : undefined

    setTextError(undefined)
    setSubmitted(true)
    sfxPop()
    hapticTap()
    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey: -1,
        answerText: trimmed,
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })
    setSubmittedText(trimmed)

    armAckPending(clientMessageId)
  }


  const submitMathematikAnswer = () => {
    if (!player || !gameId || locked || !mathematikAnswer.trim()) {
      return
    }

    const clientMessageId = lowLatency ? uuid() : undefined

    setSubmitted(true)
    sfxPop()
    hapticTap()
    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey: -1,
        answerText: mathematikAnswer.trim(),
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })

    // Persist for the client reveal; guard against non-numeric input (NaN).
    const parsedAnswer = Number(mathematikAnswer.trim())
    setSubmittedNumber(Number.isFinite(parsedAnswer) ? parsedAnswer : undefined)

    armAckPending(clientMessageId)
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

    const clientMessageId = lowLatency ? uuid() : undefined

    // Build the full answer array: active tokens get their chosen label,
    // disabled tokens get "" as placeholder (W2-10 shared builder).
    const answerArray = buildWortartenAnswer(wortartenChoices, disabledTokens)

    setSubmitted(true)
    sfxPop()
    hapticTap()

    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey: -1,
        answerText: JSON.stringify(answerArray),
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })

    setSubmittedChunks(answerArray)

    armAckPending(clientMessageId)
  }

  const submitSentenceBuilder = () => {
    if (!player || !gameId || locked || placedChunks.length === 0) {
      return
    }

    const clientMessageId = lowLatency ? uuid() : undefined

    setSubmitted(true)
    sfxPop()
    hapticTap()
    const answerText = placedChunks.map((chunk) => chunk.text).join(" ")

    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey: -1,
        answerText,
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })

    setSubmittedChunks(answerText.split(" "))

    armAckPending(clientMessageId)
  }


  const submitDropPin = () => {
    if (!player || !gameId || locked || !pinPoint) return
    const clientMessageId = lowLatency ? uuid() : undefined
    setSubmitted(true)
    sfxPop()
    hapticTap()
    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey: -1,
        answerText: JSON.stringify(pinPoint),
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })
    setSubmittedPin(pinPoint)
    armAckPending(clientMessageId)
  }

  const submitSlotAnswer = () => {
    if (!player || !gameId || locked) {
      return
    }
    if (slotSelections.some((v) => v === null || v === undefined)) {
      return
    }
    const clientMessageId = lowLatency ? uuid() : undefined
    setSubmitted(true)
    sfxPop()
    hapticTap()
    const labels = slotSelections.map((sel, i) => {
      const opts = isFillBlank
        ? (slotOptions?.[i] ?? [])
        : (matchItems?.[i]?.options ?? [])
      return sel != null ? (opts[sel] ?? String(sel)) : ""
    })
    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey: -1,
        answerText: JSON.stringify(slotSelections),
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })
    setSubmittedChunks(labels)
    // Guard above proves every slot is filled — persist the raw option indices
    // for the fill-blank/matching client reveal.
    setSubmittedSlotIndices(
      slotSelections.filter((sel): sel is number => sel != null),
    )
    armAckPending(clientMessageId)
  }

  const submitSequencing = () => {
    if (!player || !gameId || locked || placedChunks.length === 0) {
      return
    }

    const clientMessageId = lowLatency ? uuid() : undefined

    setSubmitted(true)
    sfxPop()
    hapticTap()
    const answerText = JSON.stringify(placedChunks.map((item) => item.id))

    socket.emit(EVENTS.PLAYER.SELECTED_ANSWER, {
      gameId,
      data: {
        answerKey: -1,
        answerText,
        ...(clientMessageId ? { clientMessageId } : {}),
        ...answerContext,
      },
    })

    // SHOW_RESULT compares these with correctOrder item ids. Labels are resolved
    // later by sequencingLabel; storing the visible text makes every card wrong.
    setSubmittedChunks(placedChunks.map((item) => item.id))

    armAckPending(clientMessageId)
  }

  useEffect(() => {
    const disabledMusicMedia = [
      MEDIA_TYPES.AUDIO,
      MEDIA_TYPES.VIDEO,
    ] as QuestionMediaType[]

    if (disabledMusicMedia.includes(media?.type)) {
      return
    }

    playMusic()

    return () => {
      stopMusic()
    }
    // oxlint-disable-next-line
  }, [playMusic])

  // Server-authoritative countdown (low-latency mode only). We derive "now" on
  // the server clock from performance.now() + the synced offset, then tick down
  // to the server deadline. This keeps every client's visible timer in sync with
  // the server even on laggy links — and is UI-only; scoring is unaffected.
  useEffect(() => {
    if (!serverCountdown || typeof answerDeadlineAtServerMs !== "number") {
      return
    }

    const tick = () => {
      const serverNowEstimate = monoNow() + (clockOffsetMs || 0)
      const remainingMs = answerDeadlineAtServerMs - serverNowEstimate
      // Crash-guarded clamp: never negative, never NaN.
      const remainingSec = Number.isFinite(remainingMs)
        ? Math.max(0, Math.ceil(remainingMs / 1000))
        : cooldown
      setCooldown(remainingSec)
    }

    tick()
    const id = setInterval(tick, 250)

    return () => clearInterval(id)
    // serverNowMs restarts the timer on a re-anchored question.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [serverCountdown, answerDeadlineAtServerMs, serverNowMs, clockOffsetMs])

  // Normal-mode countdown: keep listening to the server COOLDOWN broadcast, also
  // until the first clock sync. After it, in low-latency mode, the server still
  // emits COOLDOWN, but the local server-clock timer above is the source of
  // truth, so we ignore it there to avoid jitter.
  // Defensive: if the value is suspiciously large (>100k seconds, ~27 hours),
  // it's likely an absolute deadline in seconds (Unix epoch) rather than remaining
  // seconds. Convert it back to remaining seconds.
  useEvent(EVENTS.GAME.COOLDOWN, (sec) => {
    if (serverCountdown) {
      return
    }

    if (sec > 100000) {
      const remainingMs = (sec * 1000) - Date.now()
      setCooldown(Math.max(0, Math.ceil(remainingMs / 1000)))
    } else {
      setCooldown(sec)
    }
  })

  useEvent(EVENTS.GAME.PLAYER_ANSWER, (count) => {
    setTotalAnswer(count)
    sfxPop()
  })

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => {
    if (message !== "errors:game.invalidAnswer" || !submitted || resumeAnswered || textAnswerAccepted) return

    setSubmitted(false)
    clearAckPending()
    if (isFreeText) {
      setSubmittedText(undefined)
      setTextError(message)
    }
  })

  useEffect(() => {
    if (!isConnected) setSynced(false)
  }, [isConnected])

  // After a reconnect the server knows whether the answer arrived. If it was
  // lost with the old connection, the player may send it again. Without a lost
  // connection "not answered" only means the reply is older than the answer.
  useEvent(EVENTS.PLAYER.SUCCESS_RECONNECT, (state) => {
    if (state.gameId !== gameId || (synced && !state.alreadyAnswered)) return

    setSubmitted(state.alreadyAnswered ?? false)
    setSynced(true)
    clearAckPending()
  })

  useEffect(() => {
    if (textError) textInputRef.current?.focus()
  }, [textError])

  // Low-latency answer ack. When the ack for our in-flight answer arrives we
  // clear the "wird gesendet…" hint. Crash-guard every field — a malformed ack
  // must never throw. We do not act on rejection reasons beyond clearing the
  // pending state (the server is authoritative; first valid answer is counted).
  useEvent(EVENTS.PLAYER.ANSWER_ACK, (ack) => {
    const ackId = ack?.clientMessageId

    // Match by id when present; otherwise accept any ack while one is pending.
    if (
      pendingMessageIdRef.current &&
      ackId &&
      ackId !== pendingMessageIdRef.current
    ) {
      return
    }

    if (ackTimerRef.current) {
      clearTimeout(ackTimerRef.current)
      ackTimerRef.current = null
    }

    // Observability: report send→ack latency for the host health widget. Only
    // when we actually have a pending send timestamp (guards a duplicate/late
    // ack with no in-flight answer). UI-derived metric, never a scoring input.
    const sentAt = pendingSentAtRef.current

    if (sentAt !== null) {
      if (isFreeText && ack?.accepted === true) setTextAnswerAccepted(true)
      const latency = monoNow() - sentAt

      if (Number.isFinite(latency) && latency >= 0) {
        socket.emit(EVENTS.METRICS.REPORT, {
          kind: "answerAck",
          value: latency,
        })
      }
    }

    pendingSentAtRef.current = null

    pendingMessageIdRef.current = null
    setAckPending(false)
  })

  // Resume: if the server reports we already answered, lock the UI immediately.
  useEffect(() => {
    if (resumeAnswered) {
      setSubmitted(true)
    }
  }, [resumeAnswered])

  // Free text uses the server's ack or the subsequent WAIT state as confirmation.
  const showAnswerSaved = submitted && (!isFreeText || resumeAnswered || textAnswerAccepted)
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
      <p id={textErrorId} role="alert" className="mt-2 rounded-lg bg-state-wrong-soft p-2 text-sm font-semibold text-field-ink">
        {t(textError, { limit: MAX_ANSWER_TEXT_BYTES })}
      </p>
    ),
  }

  // Flower Battle player HUD (FlowerBattlePlayerStatus) is mounted on
  // /party/$gameId (see isFlowerBattleGameplay gating there), not here from
  // SELECT_ANSWER payloads — so Answers stays mode-agnostic and never
  // double-renders the status.

  return (
    <QuestionStage
      question={question}
      media={
        media ? <QuestionMedia media={media} alt={question} /> : undefined
      }
      hud={
        <GameHud
          // Kahoot-style circular countdown. `cooldown` is the remaining
          // seconds (driven by the normal-mode broadcast OR the low-latency
          // server-clock path above); `time` is the question's total time.
          timer={<CircularTimer seconds={cooldown} total={time} size={audience === "player" ? 72 : "clamp(96px, 14vh, 180px)"} />}
          answered={totalAnswer}
          total={totalPlayer}
          submitted={showAnswerSaved}
          submittedTestId="answer-submitted"
        />
      }
    >
      {submittedBy && (
        <p className="text-sm text-[color:var(--game-fg)]/60 text-center">
          {t("game:submittedBy", { name: submittedBy })}
        </p>
      )}

      {/* Low-latency "wird gesendet…" hint — only shown while an answer ack is
          outstanding. No blind resend happens. */}
      {ackPending && (
        <div className="mx-auto mb-2 w-full max-w-7xl px-2 text-center text-sm font-semibold text-[color:var(--game-fg)]/80 lg:max-w-[85vw]">
          {t("game:sending")}
        </div>
      )}

      {isTypeAnswer ? (
        <TypeAnswerInput
          {...textField}
          onSubmit={submitTextAnswer}
          disabled={locked}
          testIdPrefix=""
        />
      ) : isMathematik ? (
        <MathematikInput
          value={mathematikAnswer}
          onChange={setMathematikAnswer}
          onSubmit={submitMathematikAnswer}
          disabled={locked}
          testIdPrefix=""
        />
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
          disabled={locked}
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
        <HotspotImage
          value={pinPoint}
          onChange={setPinPoint}
          onSubmit={submitDropPin}
          disabled={locked}
          imageUrl={media!.url}
          coordSpace={hotspotSpace === "image" ? "image" : "frame"}
        />
      ) : isFillBlank || isMatching ? (
        <SlotDropdownBoard
          value={slotSelections}
          onChange={setSlotSelections}
          onSubmit={submitSlotAnswer}
          disabled={locked}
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
          min={min ?? 0}
          max={max ?? 100}
          step={step}
          unit={unit}
          testIdPrefix=""
        />
      ) : isWordCloud ? (
        <WordCloudDisplay
          words={answers?.map((text) => ({ text, count: 1 })) ?? []}
          onSubmitWord={submitTextAnswer}
          textField={textField}
          disabled={locked}
        />
      ) : isBrainstorm ? (
        <BrainstormBoard
          ideas={answers?.map((text, i) => ({ id: String(i), text, upvotes: 1 })) ?? []}
          onAddIdea={submitTextAnswer}
          textField={textField}
          disabled={locked}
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
          slides={[
            { id: "s1", title: question, content: answers?.join("\n") ?? "", type: "text" },
          ]}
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

    </QuestionStage>
  )
}

export default Answers
