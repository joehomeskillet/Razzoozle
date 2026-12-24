import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import type { TFunction } from "i18next"
import { useEffect, useState } from "react"

const ACK_TIMEOUT_MS = 8000

export interface AckRequest<Key> {
  /** What the server's reply is matched against. */
  key: Key
  send: () => void
  timeoutMs?: number
}

export interface AckSummary {
  ok: number
  failed: number
  /** First error of the batch, as an i18n key. */
  error: string | null
}

interface Job<Key> extends AckRequest<Key> {
  settle: (error: string | null) => void
}

/**
 * Sends one request at a time and waits for its reply. The server's error
 * events name no request, so only the running request can be the failed one.
 */
export const createAckQueue = <Key>(onBusy: (busy: boolean) => void) => {
  let jobs: Job<Key>[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  const startNext = () => {
    clearTimeout(timer)
    onBusy(jobs.length > 0)
    const job = jobs[0]
    if (!job) return
    timer = setTimeout(
      () => failAll("errors:connection.timeout"),
      job.timeoutMs ?? ACK_TIMEOUT_MS,
    )
    job.send()
  }

  const finish = (error: string | null) => {
    const job = jobs.shift()
    startNext()
    job?.settle(error)
  }

  const failAll = (error: string) => {
    const dropped = jobs
    jobs = []
    startNext()
    for (const job of dropped) job.settle(error)
  }

  return {
    enqueue: (
      requests: AckRequest<Key>[],
      onSettled: (summary: AckSummary) => void,
    ) => {
      const summary: AckSummary = { ok: 0, failed: 0, error: null }
      const settle = (error: string | null) => {
        if (error) {
          summary.failed += 1
          summary.error ??= error
        } else {
          summary.ok += 1
        }
        if (summary.ok + summary.failed === requests.length) onSettled(summary)
      }
      const idle = jobs.length === 0
      jobs.push(...requests.map((request) => ({ ...request, settle })))
      if (idle) startNext()
    },
    /** Confirms the running request if it matches. */
    resolve: (matches: (key: Key) => boolean): boolean => {
      if (!jobs[0] || !matches(jobs[0].key)) return false
      finish(null)
      return true
    },
    /** Fails the running request. False when none is running. */
    reject: (error: string): boolean => {
      if (!jobs[0]) return false
      finish(error)
      return true
    },
    failAll,
    /** Stops waiting, and optionally still sends what is queued. */
    dispose: (sendQueued: boolean) => {
      clearTimeout(timer)
      const queued = jobs.slice(1)
      jobs = []
      if (sendQueued) for (const job of queued) job.send()
    },
  }
}

export const useAckQueue = <Key>() => {
  const { socket, isConnected } = useSocket()
  const [busy, setBusy] = useState(false)
  const [queue] = useState(() => createAckQueue<Key>(setBusy))

  useEffect(() => {
    if (!isConnected) queue.failAll("errors:connection.interrupted")
  }, [isConnected, queue])

  // Leaving the tab must not cut a confirmed bulk action short. After a logout
  // the socket is closed, and a request queued now would run in the next session.
  useEffect(() => () => queue.dispose(socket.connected), [queue, socket])

  const enqueue: typeof queue.enqueue = (requests, onSettled) => {
    if (requests.length === 0) return
    if (!isConnected) {
      onSettled({
        ok: 0,
        failed: requests.length,
        error: "errors:connection.offline",
      })
      return
    }
    queue.enqueue(requests, onSettled)
  }

  return { busy, enqueue, resolve: queue.resolve, reject: queue.reject }
}

export const describeBatch = (
  t: TFunction,
  { ok, failed, error }: AckSummary,
): string => {
  if (error && ok === 0 && failed === 1) return t(error)
  return [
    ok > 0 && t("manager:bulk.resultSucceeded", { count: ok }),
    failed > 0 && t("manager:bulk.resultFailed", { count: failed }),
    error && t(error),
  ]
    .filter(Boolean)
    .join(" · ")
}
