import { EVENTS } from "@razzoozle/common/constants"
import type { ServerToClientEvents } from "@razzoozle/common/types/game/socket"
import {
  type SocketContextValue,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import type { TFunction } from "i18next"
import { useEffect, useState } from "react"

export const ACK_TIMEOUT_MS = 8000
/** Reading, sending and storing up to 8 MB outlasts a normal reply. */
export const UPLOAD_TIMEOUT_MS = 60_000

type ServerEvent = keyof ServerToClientEvents

/** The events that carry a refusal. Only quiz writes are named in theirs. */
type ErrorEvent =
  | typeof EVENTS.MANAGER.ERROR_MESSAGE
  | typeof EVENTS.MANAGER.SUBMISSION_ERROR
  | typeof EVENTS.MANAGER.THEME_ERROR
  | typeof EVENTS.MEDIA.ERROR
  | typeof EVENTS.QUIZZ.ERROR
  | typeof EVENTS.THEME_TEMPLATE.ERROR

/** True confirms, a string fails, false waits, and null leaves an error unclaimed. */
type Verdict = boolean | string | null

interface Attempt {
  /** Aborted as soon as the request is over, however it ended. */
  signal: AbortSignal
  /** Fails this request, and does nothing once it is over. */
  fail: (error: string) => void
  /** Completes this request from its Socket.IO acknowledgement. */
  complete: (error: string | null) => void
  /**
   * Lets the next request go although the reply to this one is still open or
   * overdue. Needs a requestId: the server names it in the late reply.
   */
  abandon: () => void
}

export interface AckRequest {
  send: (attempt: Attempt) => void
  /**
   * Judges the server events that may answer this request. Omit for Socket.IO
   * acknowledgements. Otherwise the error event fails it unless listed here.
   */
  replies?: {
    [E in ServerEvent]?: (data: Parameters<ServerToClientEvents[E]>[0]) => Verdict
  }
  /**
   * Sent along with a quiz write that may be repeated or abandoned. The server
   * names it in every reply and keeps the result for a repetition. A write
   * without one is answered without one. Replies that name another request are
   * ignored either way.
   */
  requestId?: string
  timeoutMs?: number
  /**
   * Hears how a timed-out request ended after all: null for a confirmation,
   * else the error. "errors:connection.interrupted" means it stays unknown.
   */
  onLate?: (error: string | null) => void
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
  /** Shared by the requests of one enqueue() call. */
  batch: AckSummary
  over: AbortController
  settle: (error: string | null) => void
}

const judge = (job: Job, event: ServerEvent, data: unknown) => {
  const reply = job.replies?.[event] as ((data: unknown) => Verdict) | undefined
  return reply ? reply(data) : null
}

const requestIdOf = (data: unknown) =>
  data && typeof data === "object" && "requestId" in data
    ? data.requestId
    : undefined

/**
 * Sends one request at a time and waits for its reply. After a timeout the
 * next request goes out on a new connection so a late event reply cannot
 * be mistaken for its answer.
 */
const createAckQueue = (errorEvent: ErrorEvent) => {
  let socket: SocketContextValue["socket"] | undefined
  let reconnect: SocketContextValue["reconnect"] | undefined
  let running: Job | undefined
  let waiting: Job[] = []
  // Timed out on this connection. Its reply may still arrive.
  let overdue: Job | undefined
  let renewing = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let errorClaimed = false
  // Sent on this connection and given up. Their replies may still arrive.
  const abandoned = new Set<unknown>()
  // Reads given up. Their replies name no request.
  const staleReads: Job[] = []
  const listening = new Set<ServerEvent>()

  type Listener = (data: unknown, requestId?: unknown) => void
  const listen = (event: ServerEvent, listener: Listener) => {
    if (listening.has(event)) return
    listening.add(event)
    const on = socket?.on.bind(socket) as
      | ((event: ServerEvent, listener: Listener) => void)
      | undefined
    on?.(event, listener)
  }

  const dropOverdue = () => {
    const job = overdue
    overdue = undefined
    job?.onLate?.("errors:connection.interrupted")
  }

  const renewConnection = () => {
    renewing = true
    timer = setTimeout(() => {
      renewing = false
      failAll("errors:connection.offline")
    }, ACK_TIMEOUT_MS)
    reconnect?.()
    dropOverdue()
  }

  const startNext = () => {
    if (running || renewing) return
    // A repeated request has the ID of the abandoned one, whose reply could
    // otherwise pass for its own.
    if (waiting.length > 0 && (overdue || abandoned.has(waiting[0].requestId))) {
      renewConnection()
      return
    }
    const job = waiting.shift()
    if (!job) return
    running = job
    for (const event of Object.keys(job.replies ?? {}) as ServerEvent[]) {
      listen(event, (data) => handleReply(event, data))
    }
    timer = setTimeout(() => {
      overdue = job
      const rest = waiting.filter(({ batch }) => batch === job.batch)
      waiting = waiting.filter(({ batch }) => batch !== job.batch)
      finish("errors:connection.timeout", rest)
    }, job.timeoutMs ?? ACK_TIMEOUT_MS)
    const complete = (error: string | null) => {
      if (running === job) finish(error)
    }
    job.send({
      signal: job.over.signal,
      fail: complete,
      complete,
      abandon: () => {
        if (running !== job && overdue !== job) return
        if (job.requestId) abandoned.add(job.requestId)
        else staleReads.push(job)
        if (running === job) finish("errors:connection.interrupted")
        else overdue = undefined
      },
    })
  }

  /** Ends the running request, and `others` that wait, with one result. */
  const finish = (error: string | null, others: Job[] = []) => {
    clearTimeout(timer)
    const ended = running ? [running, ...others] : others
    running = undefined
    for (const job of ended) {
      job.over.abort()
      job.settle(error)
    }
    startNext()
  }

  const failAll = (error: string) => {
    const others = waiting
    waiting = []
    finish(error, others)
  }

  /** Whether the reply names another request. */
  const isForeign = (job: Job, requestId: unknown) =>
    typeof requestId === "string" && requestId !== job.requestId

  /** Whether the reply is the late one to an abandoned request. */
  const answersAbandoned = (
    job: Job | undefined,
    event: ServerEvent,
    requestId: unknown,
    data?: unknown,
  ) => {
    if (abandoned.delete(requestId)) return true
    // A reply goes to a stale read before the running request. A refusal
    // names no read, so it goes to the oldest one.
    const read = requestId === undefined
      ? staleReads.findIndex((job) => event === errorEvent || judge(job, event, data) === true)
      : -1
    if (read !== -1) {
      staleReads.splice(read, 1)
      return true
    }
    // Older servers name no request and answer the abandoned one first.
    if (requestId !== undefined || !job?.requestId || abandoned.size === 0) return false
    if (event !== errorEvent && !job.replies?.[event]) return false
    const [oldest] = abandoned
    return abandoned.delete(oldest)
  }

  const handleReply = (event: ServerEvent, data: unknown) => {
    const requestId = requestIdOf(data)
    const job = running ?? overdue
    if (answersAbandoned(job, event, requestId, data)) return
    // Without onLate nobody needs the reply, and the next request reconnects.
    if (!job || (job === overdue && !job.onLate)) return
    if (isForeign(job, requestId)) return
    const verdict = judge(job, event, data)
    if (verdict) conclude(job, verdict === true ? null : verdict)
  }

  const handleError = (error: unknown, requestId?: unknown) => {
    const job = running ?? (overdue?.onLate && overdue)
    if (answersAbandoned(job || undefined, errorEvent, requestId)) {
      errorClaimed = true
      return
    }
    const verdict = !job?.replies
      ? null
      : isForeign(job, requestId)
        ? false
        : job.replies[errorEvent]
          ? judge(job, errorEvent, error)
          : (error as string)
    errorClaimed = verdict !== null
    if (job && verdict) conclude(job, verdict === true ? null : verdict)
  }

  const conclude = (job: Job, error: string | null) => {
    if (job === running) {
      finish(error)
      return
    }
    overdue = undefined
    job.onLate?.(error)
  }

  return {
    /** Listens for as long as the page lives, so a tab change loses no reply. */
    attach: (
      connection: SocketContextValue["socket"],
      renew: SocketContextValue["reconnect"],
    ) => {
      if (socket) return
      socket = connection
      reconnect = renew
      listen(errorEvent, handleError)
      listen(EVENTS.MANAGER.UNAUTHORIZED, (data) => {
        const job = running ?? overdue
        if (job && !job.replies) return
        const requestId = requestIdOf(data)
        if (typeof requestId === "string") {
          abandoned.delete(requestId)
          if (job?.requestId === requestId) conclude(job, "errors:class.unauthorized")
          return
        }
        overdue?.onLate?.("errors:class.unauthorized")
        failAll("errors:class.unauthorized")
      })
      connection.on("disconnect", () => {
        abandoned.clear()
        staleReads.length = 0
        if (renewing) return
        dropOverdue()
        failAll("errors:connection.interrupted")
      })
      connection.on("connect", () => {
        if (!renewing) return
        renewing = false
        clearTimeout(timer)
        startNext()
      })
    },
    enqueue: (
      requests: AckRequest[],
      onSettled: (summary: AckSummary) => void,
      { next = false }: EnqueueOptions = {},
    ) => {
      const batch: AckSummary = { ok: 0, failed: 0, error: null }
      const settle = (error: string | null) => {
        if (error) {
          batch.failed += 1
          batch.error ??= error
        } else {
          batch.ok += 1
        }
        if (batch.ok + batch.failed === requests.length) onSettled(batch)
      }
      const added = requests.map((request) => ({
        ...request,
        batch,
        over: new AbortController(),
        settle,
      }))
      waiting = next ? [...added, ...waiting] : [...waiting, ...added]
      startNext()
    },
    /** Whether the latest error event was the answer to a request in here. */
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
  const { socket, reconnect } = useSocket()
  const queue = queueFor(errorEvent)
  // Unsettled batches of this component.
  const [pending, setPending] = useState(0)

  useEffect(
    () => queue.attach(socket, reconnect),
    [queue, socket, reconnect],
  )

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

  return { busy: pending > 0, enqueue }
}

/**
 * A `send` that reads the file first. The reader stops with its request, so a
 * read that outlives a timeout or a disconnect neither uploads nor fails.
 */
export const sendFile =
  (
    file: File,
    readError: string,
    upload: (dataUrl: string, attempt: Attempt) => void,
  ): AckRequest["send"] =>
  (attempt) => {
    const { signal, fail } = attempt
    const reader = new FileReader()
    reader.onload = () => {
      if (!signal.aborted) upload(reader.result as string, attempt)
    }
    reader.onerror = () => fail(readError)
    signal.addEventListener("abort", () => reader.abort())
    reader.readAsDataURL(file)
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
