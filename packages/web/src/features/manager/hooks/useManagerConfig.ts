import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { Submission, SubmissionMeta } from "@razzoozle/common/types/submission"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useCallback, useEffect } from "react"

const CONFIG_REQUEST_TIMEOUT_MS = 5_000
const REFRESH_ON_ENTER_TABS = new Set(["play", "quiz", "results"])

// Both lists can arrive out of order. Cached responses may omit the version.
export function mergeSubmissions<T extends Submission | SubmissionMeta>(current: T[], incoming: T[]): T[] {
  const previous = new Map(current.map((s) => [s.id, s]))
  return incoming.map((s) => {
    const old = previous.get(s.id)
    return old && (old.version ?? 0) > (s.version ?? 0) ? old : s
  })
}

export function useManagerConfig(activeTab?: string) {
  const { socket, isConnected } = useSocket()
  const config = useManagerStore((state) => state.config)
  const setConfig = useManagerStore((state) => state.setConfig)

  const receiveConfig = useCallback((next: ManagerConfig) => {
    const current = useManagerStore.getState().config?.submissions
    if (!current?.length) return setConfig(next)
    setConfig({
      ...next,
      submissions: next.submissions ? mergeSubmissions(current, next.submissions) : current,
    })
  }, [setConfig])
  useEvent(EVENTS.MANAGER.CONFIG, receiveConfig)

  // The server sends no new config for a question that arrives meanwhile. The
  // full list adds such questions to the short list in the config.
  useEvent(
    EVENTS.MANAGER.SUBMISSIONS_DATA,
    useCallback((submissions: Submission[]) => {
      const { config: current } = useManagerStore.getState()
      if (!current) return
      receiveConfig({
        ...current,
        submissions: submissions.map(({ id, submittedBy, submittedAt, status, version, question }) => ({
          id, submittedBy, submittedAt, status, version: version ?? 0, question: question.question,
        })),
      })
    }, [receiveConfig]),
  )

  useEffect(() => {
    if (!isConnected || config) return

    let active = true
    let retry: ReturnType<typeof setTimeout> | undefined
    const requestConfig = () => {
      if (!active || !socket.connected || useManagerStore.getState().config) return

      socket.timeout(CONFIG_REQUEST_TIMEOUT_MS).emit(EVENTS.MANAGER.GET_CONFIG, (error, signedIn?: boolean) => {
        if (!active || signedIn === false) return
        if (error) {
          requestConfig()
        } else {
          // The acknowledgement confirms the session before CONFIG is built.
          retry = setTimeout(requestConfig, CONFIG_REQUEST_TIMEOUT_MS)
        }
      })
    }

    requestConfig()
    return () => {
      active = false
      clearTimeout(retry)
    }
  }, [isConnected, socket, config])

  // The cold-load effect already requests config when the cache is empty.
  // Keep the current config while refreshing and do not re-run on its reply.
  useEffect(() => {
    if (
      isConnected && activeTab && REFRESH_ON_ENTER_TABS.has(activeTab) &&
      useManagerStore.getState().config
    ) {
      socket.emit(EVENTS.MANAGER.GET_CONFIG)
    }
  }, [activeTab, isConnected, socket])

  return { config, isConnected }
}
