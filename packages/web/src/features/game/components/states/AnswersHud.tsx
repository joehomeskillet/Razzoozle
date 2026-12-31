import { EVENTS } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { TimeBar, useTimeBarClock } from "../display/TimeBar"
import { GameHud } from "@razzoozle/web/features/game/components/stage/GameHud"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: CommonStatusDataMap["SELECT_ANSWER"]
  inHeader?: boolean
}

function initialCooldown(time: number, serverNowMs?: number, deadline?: number) {
  if (typeof serverNowMs === "number" && typeof deadline === "number") {
    return Math.max(0, Math.ceil((deadline - serverNowMs) / 1000))
  }

  return time > 100000
    ? Math.max(0, Math.ceil((time * 1000 - Date.now()) / 1000))
    : time
}

/** Exact end of the countdown on this device's clock, as of now. */
function deadlineHere(serverNowMs?: number, deadline?: number) {
  return typeof serverNowMs === "number" && typeof deadline === "number"
    ? Date.now() + deadline - serverNowMs
    : undefined
}

/**
 * Timer of the answer screen. Ticks update the bar independently of the tiles.
 */
export const AnswersTimeBar = ({ data, inHeader }: Props) => {
  const {
    time,
    timeLimit,
    serverSeq,
    serverNowMs,
    questionStartAtServerMs,
    answerDeadlineAtServerMs,
  } = data
  const { t } = useTranslation()
  const question = useQuestionStore((s) => s.questionStates)
  const { isConnected } = useSocket()
  const clockOffsetMs = useLowLatencyStore((s) => s.offsetMs)
  const clockSynced = useLowLatencyStore((s) => s.synced)
  // Without a synced clock the deadline cannot be compared with this device.
  const serverCountdown =
    typeof serverSeq === "number" &&
    typeof answerDeadlineAtServerMs === "number" &&
    clockSynced
  // The host can extend a running question, so the full bar follows
  // the current deadline and not the configured time.
  const totalTime = useMemo(() =>
    typeof answerDeadlineAtServerMs === "number" &&
    typeof questionStartAtServerMs === "number"
      ? Math.max(0, (answerDeadlineAtServerMs - questionStartAtServerMs) / 1000)
      : initialCooldown(time), [answerDeadlineAtServerMs, questionStartAtServerMs, time])
  const [cooldown, setCooldown] = useState(() =>
    initialCooldown(time, serverNowMs, answerDeadlineAtServerMs),
  )
  // End of the countdown until the clock is synced. Only the number is rounded:
  // the bar runs on this, so it does not jump on the tick after joining late.
  const [localEnd, setLocalEnd] = useState(() =>
    deadlineHere(serverNowMs, answerDeadlineAtServerMs) ?? (time > 100000 ? time * 1000 : undefined),
  )
  const endsAt =
    serverCountdown && typeof answerDeadlineAtServerMs === "number"
      ? deadlineHere(monoNow() + clockOffsetMs, answerDeadlineAtServerMs)
      : localEnd

  // Server-authoritative countdown (low-latency mode only). We derive "now" on
  // the server clock from performance.now() + the synced offset, then tick down
  // to the server deadline. This keeps every client's visible timer in sync with
  // the server even on laggy links — and is UI-only; scoring is unaffected.
  useEffect(() => {
    if (!serverCountdown || typeof answerDeadlineAtServerMs !== "number") {
      return
    }

    const maxSeconds = Number.isFinite(totalTime) ? Math.ceil(totalTime) : Infinity
    const tick = () => {
      const serverNowEstimate = monoNow() + (clockOffsetMs || 0)
      const remainingMs = answerDeadlineAtServerMs - serverNowEstimate
      // The clock can lag after standby. Keep the number within the question time.
      const remainingSec = Number.isFinite(remainingMs)
        ? Math.max(0, Math.min(maxSeconds, Math.ceil(remainingMs / 1000)))
        : cooldown
      setCooldown(remainingSec)
    }

    tick()
    const id = setInterval(tick, 250)

    return () => clearInterval(id)
    // serverNowMs restarts the timer on a re-anchored question.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [serverCountdown, answerDeadlineAtServerMs, serverNowMs, clockOffsetMs, totalTime])

  // A replay can update the remaining time while the question stays mounted.
  useEffect(() => {
    if (!serverCountdown) {
      setCooldown(initialCooldown(time, serverNowMs, answerDeadlineAtServerMs))
      setLocalEnd(deadlineHere(serverNowMs, answerDeadlineAtServerMs) ?? (time > 100000 ? time * 1000 : undefined))
    }
  }, [serverCountdown, time, serverNowMs, answerDeadlineAtServerMs])

  // The answer screen unmounts when the host pauses the question.
  useEffect(() => {
    if (isConnected || serverCountdown || localEnd === undefined) return

    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const remaining = localEnd - Date.now()
      setCooldown(Math.max(0, Math.ceil(remaining / 1000)))
      if (remaining > 0) timer = setTimeout(tick, remaining % 1000 || 1000)
    }
    tick()
    return () => clearTimeout(timer)
  }, [isConnected, serverCountdown, localEnd])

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

    const left =
      sec > 100000
        ? Math.max(0, Math.ceil((sec * 1000 - Date.now()) / 1000))
        : sec
    setCooldown(left)
    // The server rounds up, so `left` is at most a second above the true time.
    // Anything further off means the time changed: follow the server.
    setLocalEnd((end) =>
      end !== undefined &&
      Math.abs((end - Date.now()) / 1000 - (left - 0.5)) > 1
        ? Date.now() + left * 1000
        : end,
    )
  })

  const label = question && <span>{t("game:hud.questionOf", { current: question.current, total: question.total })}</span>
  return (
    <TimeBar
      seconds={cooldown}
      total={timeLimit === false ? 0 : Math.max(totalTime, cooldown)}
      endsAt={endsAt}
      placement={inHeader ? "stage-header" : "stage"}
      label={label}
      status={inHeader && <AnswersHud data={data} inHeader />}
    />
  )
}

export function PreviewTimeBar({ data, progress, inHeader }: Props & { progress: { current: number; total: number } }) {
  const { t } = useTranslation()
  const clock = useTimeBarClock(data.timeLimit === false || data.type === "micro-lesson" ? 0 : data.time)
  return <TimeBar {...clock} placement={inHeader ? "stage-header" : "stage"}
    label={<span>{t("game:hud.questionOf", progress)}</span>}
    status={inHeader && <AnswersHud data={data} inHeader />} />
}

const AnswersHud = ({ data: { totalPlayer, answeredCount }, inHeader }: Props) => {
  const [totalAnswer, setTotalAnswer] = useState(answeredCount ?? 0)
  // A join can arrive before this counter mounts; the page already stored that broadcast.
  const roster = useManagerStore((state) => state.totalPlayers) ?? totalPlayer
  const sfxPop = useSfx(useSoundUrl("answersSound"), 0.1)

  // After a reconnect the question stays mounted and brings the current count.
  useEffect(() => {
    if (answeredCount !== undefined) setTotalAnswer(answeredCount)
  }, [answeredCount])

  useEvent(EVENTS.GAME.PLAYER_ANSWER, (count) => {
    setTotalAnswer(count)
    sfxPop()
  })

  return <GameHud answered={totalAnswer} total={roster} inHeader={inHeader} />
}

export default AnswersHud
