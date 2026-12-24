import { EVENTS } from "@razzoozle/common/constants"
import type { ServerToClientEvents } from "@razzoozle/common/types/game/socket"
import {
  type SocketContextValue,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import type { TFunction } from "i18next"
import { useEffect, useState } from "react"

const ACK_TIMEOUT_MS = 8000

type ServerEvent = keyof ServerToClientEvents

/** The events that carry a refusal. None of them names the refused request. */
type ErrorEvent =
  | typeof EVENTS.MANAGER.ERROR_MESSAGE
  | typeof EVENTS.MANAGER.SUBMISSION_ERROR
  | typeof EVENTS.MANAGER.THEME_ERROR
  | typeof EVENTS.MEDIA.ERROR
  | typeof EVENTS.QUIZZ.ERROR
  | typeof EVENTS.THEME_TEMPLATE.ERROR

/** True confirms the request, a string fails it with that i18n key. */
type Verdict = boolean | string

export interface AckRequest {
  send: () => void
  /**
   * Judges the server events that may answer this request. The error event
   * fails it unless it is listed here.
   */
  replies: {
    [E in ServerEvent]?: (data: Parameters<ServerToClientEvents[E]>[0]) => Verdict
  }
  /**
   * The reply does not tell this request from another one of its kind. A reply
   * that an earlier, timed-out request still waits for then confirms nothing.
   */
  anonymous?: boolean
  timeoutMs?: number
}

export interface AckSummary {
  ok: number
  failed: number
  /** First error of the batch, as an i18n key. */
  error: string | null
}

interface EnqueueOptions {
  /** Runs right after the current request instead of at the end. */
  next?: boolean
}

interface Job extends AckRequest {
  settle: (error: string | null) => void
}

const judge = (job: Job | undefined, event: ServerEvent, data: unknown) =>
  (job?.replies[event] as ((data: unknown) => Verdict) | undefined)?.(data) ??
  false

/**
 * Sends one request at a time and waits for its reply. The server's error
 * events name no request, so only the running request can be the failed one.
 */
const createAckQueue = (errorEvent: ErrorEvent) => {
  let socket: SocketContextValue["socket"] | undefined
  let jobs: Job[] = []
  // Timed out on this connection. Their replies may still arrive.
  let overdue: Job[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let errorClaimed = false
  const listening = new Set<ServerEvent>()

  const listen = (event: ServerEvent, listener: (data: unknown) => void) => {
    if (listening.has(event)) return
    listening.add(event)
    const on = socket?.on.bind(socket) as
      | ((event: ServerEvent, listener: (data: unknown) => void) => void)
      | undefined
    on?.(event, listener)
  }

  const startNext = () => {
    clearTimeout(timer)
    const job = jobs[0]
    if (!job) return
    for (const event of Object.keys(job.replies) as ServerEvent[]) {
      listen(event, (data) => handleReply(event, data))
    }
    timer = setTimeout(() => {
      overdue.push(job)
      failAll("errors:connection.timeout")
    }, job.timeoutMs ?? ACK_TIMEOUT_MS)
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

  const handleReply = (event: ServerEvent, data: unknown) => {
    const running = jobs[0]
    const late = overdue.find((job) => judge(job, event, data) !== false)
    if (late) {
      overdue = overdue.filter((job) => job !== late)
      if (running?.anonymous) return
    }
    const verdict = judge(running, event, data)
    if (verdict) finish(verdict === true ? null : verdict)
  }

  const handleError = (error: unknown) => {
    const running = jobs[0]
    errorClaimed = running !== undefined
    if (!running) return
    const verdict = running.replies[errorEvent]
      ? judge(running, errorEvent, error)
      : (error as string)
    if (!verdict) return
    // It may be the late refusal of a timed-out request. Then the running one
    // is still to be answered.
    if (running.anonymous && overdue.length > 0) overdue.push(running)
    finish(verdict === true ? null : verdict)
  }

  return {
    /** Listens for as long as the page lives, so a tab change loses no reply. */
    attach: (connection: SocketContextValue["socket"]) => {
      if (socket) return
      socket = connection
      listen(errorEvent, handleError)
      listen(EVENTS.MANAGER.UNAUTHORIZED, () =>
        failAll("errors:class.unauthorized"),
      )
      connection.on("disconnect", () => {
        overdue = []
        failAll("errors:connection.interrupted")
      })
    },
    enqueue: (
      requests: AckRequest[],
      onSettled: (summary: AckSummary) => void,
      { next = false }: EnqueueOptions = {},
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
      const added = requests.map((request) => ({ ...request, settle }))
      const idle = jobs.length === 0
      jobs.splice(next ? 1 : jobs.length, 0, ...added)
      if (idle) startNext()
    },
    /** Fails the running request. */
    reject: (error: string) => {
      if (jobs.length > 0) finish(error)
    },
    /** Whether the latest error event failed a request of this queue. */
    claimedError: () => errorClaimed,
  }
}

const queues = new Map<ErrorEvent, ReturnType<typeof createAckQueue>>()

const queueFor = (errorEvent: ErrorEvent) => {
  const queue = queues.get(errorEvent) ?? createAckQueue(errorEvent)
  queues.set(errorEvent, queue)
  return queue
}

/**
 * All callers with the same error event share one queue. It outlives the
 * component: requests go on after a tab change and still report their result.
 */
export const useAckQueue = (
  errorEvent: ErrorEvent,
  onOtherError?: (message: string) => void,
) => {
  const { socket } = useSocket()
  const queue = queueFor(errorEvent)
  // Unsettled batches of this component.
  const [pending, setPending] = useState(0)

  useEffect(() => queue.attach(socket), [queue, socket])

  // Bound after the queue's own listener, which has decided by then.
  useEvent(errorEvent, (message) => {
    if (!queue.claimedError()) onOtherError?.(message)
  })

  const enqueue: typeof queue.enqueue = (requests, onSettled, options) => {
    if (requests.length === 0) return
    if (!socket.connected) {
      onSettled({
        ok: 0,
        failed: requests.length,
        error: "errors:connection.offline",
      })
      return
    }
    setPending((count) => count + 1)
    queue.enqueue(
      requests,
      (summary) => {
        setPending((count) => count - 1)
        onSettled(summary)
      },
      options,
    )
  }

  return { busy: pending > 0, enqueue, reject: queue.reject }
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
