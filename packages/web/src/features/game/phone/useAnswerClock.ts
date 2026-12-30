import { EVENTS } from "@razzoozle/common/constants"
import { STATUS, type CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { useEffect, useMemo, useState } from "react"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useLowLatencyStore } from "../stores/lowLatency"
import { useQuestionStore } from "../stores/question"
import { monoNow } from "../utils/monoNow"
import type { PhoneSelection } from "./answers/types"
import { usePhoneGame } from "./phoneGame"

function remaining(time: number, now = Date.now()) {
  // Older games can send an absolute Unix timestamp instead of seconds left.
  return Math.max(0, time > 100_000 ? Math.ceil(time - now / 1000) : time)
}

function secondsLeft(ms: number, total: number) {
  return Math.max(0, Math.min(Math.ceil(total), Math.ceil(ms / 1000)))
}

export function useAnswerClock({
  time = 0, timeLimit, serverSeq, serverNowMs,
  questionStartAtServerMs: start, answerDeadlineAtServerMs: deadline,
}: Partial<Pick<PhoneSelection, "time" | "timeLimit" | "serverSeq" | "serverNowMs" | "questionStartAtServerMs" | "answerDeadlineAtServerMs">>, receivedAt?: number, trackTimeout = true) {
  const question = useQuestionStore((s) => s.questionStates?.current)
  const offset = useLowLatencyStore((s) =>
    serverSeq !== undefined && deadline !== undefined && s.synced ? s.offsetMs : undefined)

  const anchor = useMemo(() => {
    if (timeLimit === false) return null
    const now = offset === undefined ? serverNowMs : monoNow() + offset
    const nowHere = Date.now()
    const receivedHere = offset === undefined ? receivedAt ?? nowHere : nowHere
    const configuredTotal = remaining(time, receivedHere)
    const total = deadline !== undefined && start !== undefined
      ? Math.max(0, (deadline - start) / 1000)
      : configuredTotal
    const endsAt = deadline !== undefined && now !== undefined
      ? receivedHere + deadline - now
      : time > 100_000 ? time * 1000 : receivedHere + configuredTotal * 1000
    return { question, total, endsAt, seconds: secondsLeft(endsAt - nowHere, total) }
  }, [timeLimit, time, start, deadline, serverNowMs, offset, question, receivedAt])

  // Discard ticks from an earlier question or deadline immediately on replay.
  const [tick, setTick] = useState<{ anchor: typeof anchor; endsAt: number; seconds: number; total: number }>()
  const current = tick?.anchor === anchor ? tick : anchor
  const seconds = current?.seconds
  const endsAt = current?.endsAt
  const total = current?.total

  useEvent(EVENTS.GAME.COOLDOWN, (timeLeft) => {
    if (!anchor || offset !== undefined || endsAt === undefined || total === undefined) return
    const left = remaining(timeLeft)
    const now = Date.now()
    // Keep the precise deadline through rounded broadcasts unless the host changed it.
    const changed = Math.abs((endsAt - now) / 1000 - (left - 0.5)) > 1
    const nextEnd = changed ? now + left * 1000 : endsAt
    // Older packets have no start time. Preserve the elapsed portion of an adjusted question.
    const delta = Math.round((nextEnd - endsAt) / 1000)
    const nextTotal = changed && Math.abs(delta) === 10 ? Math.max(1, left, total + delta) : Math.max(left, total)
    setTick({ anchor, seconds: left, endsAt: nextEnd, total: nextTotal })
  })

  useEvent(EVENTS.GAME.STATUS, ({ name, data }) => {
    if (!trackTimeout || name !== STATUS.SHOW_RESULT || !question || endsAt === undefined) return
    const result = data as CommonStatusDataMap["SHOW_RESULT"]
    const { own } = usePhoneGame.getState()
    // The page keeps every open question, with a value only once it was answered.
    if (result.message !== "game:reveal.noAnswer" || (own?.question === question && own.value !== null)) return

    // The server sends the result instead of a zero tick. Only the local
    // estimate needs leeway for the delay when opening the question.
    const expired = offset !== undefined && deadline !== undefined
      ? monoNow() + offset >= deadline
      : endsAt - Date.now() <= 1000
    if (expired) usePhoneGame.setState({ ranOut: question })
  })

  const running = seconds !== undefined && seconds > 0
  useEffect(() => {
    if (!anchor || endsAt === undefined || total === undefined || !running) return
    const next = () => {
      const ms = offset !== undefined && deadline !== undefined
        ? deadline - (monoNow() + offset)
        : endsAt - Date.now()
      const left = secondsLeft(ms, total)
      setTick({ anchor, seconds: left, endsAt, total })
      if (left > 0) timer = setTimeout(next, ms % 1000 || 1000)
    }
    let timer = setTimeout(next, Math.max(0, endsAt - Date.now()) % 1000 || 1000)
    return () => clearTimeout(timer)
  }, [anchor, endsAt, running, deadline, offset, total])

  useEffect(() => {
    if (!trackTimeout || !question) return
    if (seconds === 0) usePhoneGame.setState({ ranOut: question })
    else if (usePhoneGame.getState().ranOut === question) usePhoneGame.setState({ ranOut: null })
  }, [question, seconds, trackTimeout])

  if (!anchor || seconds === undefined || total === undefined) return null
  return { seconds, total, endsAt }
}
