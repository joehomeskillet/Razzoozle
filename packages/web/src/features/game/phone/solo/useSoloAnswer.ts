import type { SoloQuestion } from "@razzoozle/common/types/game"
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import type { PinPoint } from "../../components/answers/HotspotImage"
import { buildWortartenAnswer } from "../../components/answers/buildWortartenAnswer"
import { useSoloStore, type SoloAnswerPayload, type SoloQuestionResult } from "../../stores/solo"
import type { DraftValue, PhoneQuestion } from "../answers/types"
import { emptyDraft, toPayload } from "../useAnswerDraft"

export type SoloAnswerState = "open" | "sending" | "retry" | "refused" | "result"

/** A solo question in the form that the answer fields know from the live game. */
export function toPhoneQuestion({ slots, leftItems, ...question }: SoloQuestion, slotSeed?: string): PhoneQuestion {
  return {
    ...question,
    slotOptions: slots?.map(({ options }) => options),
    matchItems: leftItems?.map(({ label, options }) => ({ label, options })),
    slotSeed,
  }
}

/** The entry as the server reads it, also if it is only half done. */
function entryOf(q: PhoneQuestion, v: DraftValue): SoloAnswerPayload {
  const text = typeof v === "string" ? v.trim() : ""
  const picked = Array.isArray(v) ? v.flatMap(index => index ?? []) : []
  switch (q.type) {
    case "type-answer":
    case "word-cloud":
    case "brainstorm":
      return { answerText: text }
    case "mathematik":
      return { answerText: text.replace(",", ".") }
    case "multiple-select":
      return { answerIds: picked }
    case "sentence-builder":
      return { answerText: picked.map(index => q.shuffledChunks?.[index]).join(" ") }
    case "sequencing":
      return { answerText: JSON.stringify(picked.map(index => q.shuffledItems?.[index]?.id)) }
    case "wortarten": {
      const labels = Array.isArray(v) ? v.map(index => index === null ? null : q.posSet?.[index] ?? null) : []
      return { answerText: JSON.stringify(buildWortartenAnswer(labels, q.disabledTokens)) }
    }
    case "fill-blank":
    case "matching":
    case "drop-pin":
      return { answerText: JSON.stringify(v) }
    default:
      return typeof v === "number" ? { answerId: v } : {}
  }
}

/** What goes out when the time is up. */
function lateEntry(q: PhoneQuestion, v: DraftValue): SoloAnswerPayload {
  // A word or an idea counts only once it was handed in, so its draft never goes out.
  if (q.type === "word-cloud" || q.type === "brainstorm") return {}
  const started = typeof v === "string" ? v.trim() !== "" : Array.isArray(v) ? v.some(part => part !== null) : v !== null
  return { ...entryOf(q, v), ...(!started && { missed: true }) }
}

/** A saved sentence is one text. This finds the chunks it was built from. */
export function chunksOf(chunks: string[], rest: string, placed: number[] = []): number[] | null {
  if (!rest) return placed
  for (const [index, chunk] of chunks.entries()) {
    if (placed.includes(index) || (rest !== chunk && !rest.startsWith(`${chunk} `))) continue
    const found = chunksOf(chunks, rest.slice(chunk.length + 1), [...placed, index])
    if (found) return found
  }
  return null
}

/** The other way round: after a reload the result shows the stored answer again. */
function draftOf(q: PhoneQuestion, { answerId, answerIds, answerText }: SoloQuestionResult): DraftValue {
  if (answerId !== undefined) return answerId
  if (answerIds) return answerIds
  if (answerText === undefined) return emptyDraft(q)
  if (typeof emptyDraft(q) === "string") return answerText
  if (q.type === "sentence-builder") return chunksOf(q.shuffledChunks ?? [], answerText) ?? []
  let entry: unknown
  try {
    entry = JSON.parse(answerText)
  } catch {
    return emptyDraft(q)
  }
  if (q.type === "drop-pin") return entry as PinPoint | null
  if (!Array.isArray(entry)) return emptyDraft(q)
  const place = (index = -1) => index < 0 ? null : index
  if (q.type === "wortarten") return entry.map(label => place(q.posSet?.indexOf(label)))
  if (q.type === "sequencing") {
    return entry.map(id => place(q.shuffledItems?.findIndex(item => item.id === id))).filter(index => index !== null)
  }
  return entry as (number | null)[]
}

const secondsUntil = (endsAt: number) => {
  const left = Math.ceil((endsAt - Date.now()) / 1000)
  return Number.isFinite(left) ? Math.max(0, left) : 0
}

/** Draft, clock and check of one question that is played alone: solo, practice and assignment. */
export function useSoloAnswer(quizzId: string, question: SoloQuestion) {
  const { submitAnswer, lastResult, phase, submissionId, currentIndex, answers, mode, answerEndsAt } = useSoloStore()
  // The question this view was mounted for. A late reply never reaches the next one.
  const [target] = useState({ submissionId, questionIndex: currentIndex })
  const asked = useMemo(
    () => toPhoneQuestion(question, JSON.stringify([quizzId, target.submissionId, target.questionIndex])),
    [question, quizzId, target],
  )
  const entry = answers.find(({ questionIndex }) => questionIndex === target.questionIndex)
  const [value, showValue] = useState<DraftValue>(() => entry ? draftOf(asked, entry) : emptyDraft(asked))
  const draft = useRef(value)

  // One end for the clock and for every input: a tap can come between the last second and its tick.
  const [endsAt] = useState(() => answerEndsAt ?? Date.now() + question.time * 1000)
  // The display time of a text to read is for the live game. Alone, only the child says when it is done.
  const untimed = question.type === "micro-lesson"
  const timeLeft = () => untimed ? Infinity : secondsUntil(endsAt)
  const [seconds, setSeconds] = useState(timeLeft)
  const [expired, setExpired] = useState(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<{ state: "retry" | "refused"; message: string } | null>(null)
  // Set before the request goes out, so that a second tap in the same event already meets it.
  const busy = useRef(false)
  const sent = useRef<SoloAnswerPayload | null>(null)
  const refused = useRef<DraftValue | undefined>(undefined)

  const bound = submissionId === target.submissionId && currentIndex === target.questionIndex
  const asking = bound && (phase === "question" || phase === "answering")
  const result = bound && phase === "result" ? lastResult : null
  const state: SoloAnswerState = result ? "result" : sending ? "sending" : problem?.state ?? "open"
  // The server may already have the answer of an assignment, and there the first one counts.
  const locked = !asking || sending || expired || (mode === "assignment" && state === "retry")

  const send = async (payload: SoloAnswerPayload) => {
    if (busy.current || !asking) return
    busy.current = true
    sent.current = payload
    setSending(true)
    setProblem(null)
    let outcome = await submitAnswer(quizzId, payload, target)
    if (outcome === "refused" && !payload.missed && timeLeft() === 0) {
      // Nobody can correct it any more, so the question goes in without it.
      setExpired(true)
      sent.current = { missed: true }
      outcome = await submitAnswer(quizzId, sent.current, target)
    }
    if (outcome !== "retryable" && outcome !== "failed" && outcome !== "refused") return
    busy.current = false
    setSending(false)
    setProblem({
      state: outcome === "refused" ? "refused" : "retry",
      message: mode !== "assignment" ? "errors:game.checkAnswerNetwork"
        : outcome === "retryable" ? "errors:assignments.answerNotSent" : "errors:assignments.internal",
    })
    // In a text to read there is nothing to correct: the same tap goes out again.
    if (outcome === "refused" && !untimed) {
      // The server cannot read this entry. Without a correction the question goes in without it.
      refused.current = draft.current
      sent.current = timeLeft() > 0 ? null : { missed: true }
    }
  }

  const expire = () => {
    if (expired || busy.current || !asking) return
    setExpired(true)
    const unreadable = problem?.state === "refused" && draft.current === refused.current
    // What was sent stays the answer.
    void send(sent.current ?? (unreadable ? { missed: true } : lateEntry(asked, draft.current)))
  }

  const closed = () => {
    if (locked || busy.current) return true
    if (timeLeft() > 0) return false
    expire()
    return true
  }

  // The time left comes from the end and not from counted ticks: a locked phone stops them.
  const tick = useEffectEvent(() => {
    const left = timeLeft()
    setSeconds(left)
    if (left === 0) expire()
  })
  const running = asking && !sending && !expired
  useEffect(() => {
    if (!running) return
    tick()
    const id = setInterval(() => tick(), 1000)
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [running])

  return {
    question: asked,
    value,
    setValue(next: DraftValue) {
      if (closed()) return
      draft.current = next
      showValue(next)
      // Alone, the entry can still change. It then replaces the one that did not arrive.
      if (problem?.state !== "retry") return
      sent.current = null
      setProblem(null)
    },
    clock: result ? null : { seconds, total: question.time, endsAt, paused: !running },
    state,
    /** Why the answer has to be sent again. */
    message: problem?.message,
    locked,
    result,
    /** The stored answer behind the result. */
    entry: result ? entry : undefined,
    submit(next: DraftValue) {
      if (!closed() && toPayload(asked, next)) void send(entryOf(asked, next))
    },
    retry() {
      const payload = sent.current ?? (toPayload(asked, draft.current) && entryOf(asked, draft.current))
      if (payload) void send(payload)
    },
  }
}
