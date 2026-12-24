import { EVENTS } from "@razzoozle/common/constants"
import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import type { Question } from "@razzoozle/common/types/game"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

export interface CatalogSaveItem {
  /** Editor id of the source question. */
  id: string
  /** Names the question in error messages, e.g. "Folie 3". */
  label: string
  question: Question
}

/** Compares by content: the database returns object keys in its own order. */
const canonical = (value: unknown) =>
  JSON.stringify(value, (_key, part) =>
    part && typeof part === "object" && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part,
  )

export interface SentCatalogSave {
  question: Question
  /** Date.now() when the ADD was sent. */
  sentAt: number
}

/**
 * The server answers on the connection that asked, so the reply to an ADD is
 * lost with it although the entry may exist. After reconnecting, look the sent
 * question up in the catalog and report the entry, or undefined if it is
 * missing. Until then the save stays unconfirmed: repeating it could create a
 * duplicate.
 *
 * The catalog may hold the same question several times, so equal content alone
 * proves nothing: the entry must also be new since the request was sent.
 */
export const useCatalogRecheck = (
  getSent: () => SentCatalogSave | undefined,
  onResult: (_entry: CatalogEntry | undefined) => void,
) => {
  const { socket, isConnected } = useSocket()
  const replyLostRef = useRef(false)
  // Entries seen before the request. They rule out an older copy even if this
  // device's clock is behind the server, which stamps addedAt.
  const knownIdsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!isConnected) {
      replyLostRef.current = getSent() !== undefined
    } else if (replyLostRef.current) {
      socket.emit(EVENTS.CATALOG.LIST, { scope: "own" })
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected])

  useEvent(EVENTS.CATALOG.ADD_SUCCESS, ({ id }) => {
    knownIdsRef.current.add(id)
  })

  useEvent(EVENTS.CATALOG.DATA, (entries) => {
    const sent = getSent()

    if (!sent) {
      knownIdsRef.current = new Set(entries.map((entry) => entry.id))

      return
    }

    if (!replyLostRef.current) {
      return
    }

    replyLostRef.current = false
    const key = canonical(sent.question)
    const saved = entries.find(
      (entry) =>
        Date.parse(entry.addedAt) >= sent.sentAt &&
        !knownIdsRef.current.has(entry.id) &&
        canonical(entry.question) === key,
    )

    if (saved) {
      knownIdsRef.current.add(saved.id)
    }

    onResult(saved)
  })
}

/**
 * Saves editor questions to the catalog one after the other. Replies carry no
 * request id, so the next question is only sent once the previous one is
 * answered. Success is reported for confirmed entries only.
 */
export const useCatalogSave = (onSaved: (_id: string) => void) => {
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const queueRef = useRef<CatalogSaveItem[]>([])
  const sentAtRef = useRef(0)
  const savedCountRef = useRef(0)

  const send = () => {
    sentAtRef.current = Date.now()
    socket.emit(EVENTS.CATALOG.ADD, {
      question: queueRef.current[0].question,
      source: "editor",
    })
  }

  const finish = () => {
    const count = savedCountRef.current

    queueRef.current = []
    savedCountRef.current = 0
    setSaving(false)

    if (count > 0) {
      toast.success(
        count === 1
          ? t("manager:catalog.saved")
          : t("manager:catalog.savedCount", { count }),
      )
    }
  }

  const next = () => {
    if (queueRef.current.length > 0) {
      send()
    } else {
      finish()
    }
  }

  const confirm = () => {
    const item = queueRef.current.shift()

    if (!item) {
      return
    }

    savedCountRef.current += 1
    onSaved(item.id)
    next()
  }

  const reject = (message: string) => {
    const item = queueRef.current.shift()

    if (!item) {
      return
    }

    toast.error(`${item.label}: ${t(message)}`)
    next()
  }

  useEvent(EVENTS.CATALOG.ADD_SUCCESS, confirm)
  useEvent(EVENTS.CATALOG.ERROR, reject)

  // The session is gone, so nothing in the queue will be saved.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    if (queueRef.current.length > 0) {
      finish()
      toast.error(t("errors:catalog.saveFailed"))
    }
  })

  useCatalogRecheck(
    () =>
      queueRef.current[0] && {
        question: queueRef.current[0].question,
        sentAt: sentAtRef.current,
      },
    (entry) => (entry ? confirm() : reject("errors:catalog.saveFailed")),
  )

  const save = (items: CatalogSaveItem[]) => {
    if (queueRef.current.length > 0 || items.length === 0) {
      return
    }

    // Offline, the socket would hold the request back and send it later.
    if (!isConnected) {
      toast.error(t("errors:catalog.saveFailed"))

      return
    }

    queueRef.current = [...items]
    setSaving(true)
    send()
  }

  return { save, saving }
}
