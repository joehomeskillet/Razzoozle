import { useCallback, useEffect, useState } from "react"
import { EVENTS } from "@razzoozle/common/constants"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import { computeClockOffset } from "@razzoozle/common/utils/clock-sync"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import type { CountdownDisplayProps } from "../shared/hud/CountdownDisplay"

/** Quiz progress and the number of players who answered are separate counters. */
export function usePresenterProgress(
  data: ExperienceTransition,
  totalPlayers: number,
  answeredPlayers: number,
) {
  const syncedClockOffset = useLowLatencyStore((state) =>
    state.synced ? state.offsetMs : null,
  )
  const [healthClockOffset, setHealthClockOffset] = useState<number | null>(null)
  const clockOffsetMs = syncedClockOffset ?? healthClockOffset
  const [tickingCountdown, setTickingCountdown] =
    useState<CountdownDisplayProps>()

  const { phaseDurationMs, phaseStartedAtServerMs } = data
  useEffect(() => {
    if (
      clockOffsetMs !== null ||
      phaseStartedAtServerMs == null ||
      !Number.isFinite(phaseStartedAtServerMs) ||
      phaseDurationMs == null ||
      !Number.isFinite(phaseDurationMs) ||
      phaseDurationMs <= 0
    ) {
      return
    }

    // Paired displays cannot use player/manager clock pings. Rust health returns
    // a server timestamp without authentication or a database query.
    const controller = new AbortController()
    const clientSendMonoMs = monoNow()
    const timeoutMs = 2000
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    void fetch("/api/v1/health", {
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
    })
      .then(async (response) => {
        const clientRecvMonoMs = monoNow()
        if (!response.ok || clientRecvMonoMs - clientSendMonoMs > timeoutMs) return
        const { ts }: { ts?: unknown } = await response.json()
        if (controller.signal.aborted || typeof ts !== "string") return

        const sample = computeClockOffset([
          { clientSendMonoMs, clientRecvMonoMs, serverNowMs: Date.parse(ts) },
        ])
        if (sample) setHealthClockOffset(sample.offsetMs)
      })
      .catch(() => {
        // Local timing stays available if the health route cannot be reached.
      })
      .finally(() => clearTimeout(timeout))

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [clockOffsetMs, phaseDurationMs, phaseStartedAtServerMs])

  useEffect(() => {
    // Only tick if we have a valid duration and phase start time
    if (
      phaseDurationMs == null ||
      !Number.isFinite(phaseDurationMs) ||
      phaseDurationMs <= 0 ||
      phaseStartedAtServerMs == null ||
      !Number.isFinite(phaseStartedAtServerMs)
    ) {
      setTickingCountdown(undefined)
      return
    }

    let timer: ReturnType<typeof setTimeout>
    const updateCountdown = () => {
      clearTimeout(timer)
      const now = clockOffsetMs === null ? Date.now() : monoNow() + clockOffsetMs
      const endTime = phaseStartedAtServerMs + phaseDurationMs
      const remainingMs = Math.min(phaseDurationMs, Math.max(0, endTime - now))
      const seconds = Math.ceil(remainingMs / 1000)
      const endsAt = Date.now() + endTime - now
      setTickingCountdown((previous) =>
        previous?.seconds === seconds && previous.total === phaseDurationMs / 1000 &&
          previous.endsAt !== undefined && Math.abs(previous.endsAt - endsAt) < 32
          ? previous
          : { seconds, total: phaseDurationMs / 1000, endsAt },
      )
      if (remainingMs > 0 && !document.hidden) {
        timer = setTimeout(updateCountdown, Math.max(1, Math.ceil(endTime - now - (seconds - 1) * 1000)))
      }
    }
    updateCountdown()
    document.addEventListener("visibilitychange", updateCountdown)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", updateCountdown)
    }
  }, [
    phaseDurationMs,
    phaseStartedAtServerMs,
    clockOffsetMs,
  ])

  const countdown =
    tickingCountdown ??
    (phaseDurationMs != null && Number.isFinite(phaseDurationMs) && phaseDurationMs > 0
      ? { seconds: Math.ceil(phaseDurationMs / 1000), total: phaseDurationMs / 1000 }
      : undefined)

  const isQuestion = data.phase === "question"
  const isBeforeReveal = isQuestion || data.phase === "intro"
  const phaseIndicator =
    data.answered != null &&
    data.total != null &&
    Number.isFinite(data.answered) &&
    Number.isFinite(data.total) &&
    data.total > 0
      ? {
          current: Math.min(
            data.total,
            Math.max(1, data.answered + (isBeforeReveal ? 1 : 0)),
          ),
          total: data.total,
        }
      : undefined

  // The snapshot seeds joins/reconnects. Answer events update the active question.
  const [liveAnswers, setLiveAnswers] = useState<{
    startedAt?: number
    question?: number
    count: number
  }>()
  const question = phaseIndicator?.current
  const onPlayerAnswer = useCallback(
    (count: number) => {
      if (isQuestion && Number.isFinite(count)) {
        setLiveAnswers({ startedAt: phaseStartedAtServerMs, question, count })
      }
    },
    [isQuestion, phaseStartedAtServerMs, question],
  )
  useEvent(EVENTS.GAME.PLAYER_ANSWER, onPlayerAnswer)

  const liveCount =
    liveAnswers &&
    liveAnswers.startedAt === phaseStartedAtServerMs &&
    liveAnswers.question === question
      ? liveAnswers.count
      : undefined
  const answerCounter =
    isQuestion && totalPlayers > 0
      ? {
          // Answers only add up, so after a reconnect the higher count is the newer one.
          answered: Math.min(totalPlayers, Math.max(liveCount ?? 0, answeredPlayers)),
          total: totalPlayers,
        }
      : undefined

  return { countdown, answerCounter, phaseIndicator }
}
