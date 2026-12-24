import { EVENTS } from "@razzoozle/common/constants"
import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import type { Question } from "@razzoozle/common/types/game"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useCallback, useEffect, useRef, useState } from "react"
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
  clientRef: string
  knownIds: ReadonlySet<string>
}

/**
 * The server answers on the connection that asked, so the reply to an ADD is
 * lost with it although the entry may exist. After reconnecting, look the sent
 * question up in the catalog and report the entry, or undefined if it is
 * missing. Until then the save stays unconfirmed: repeating it could create a
 * duplicate.
 *
 * An equal question may already exist. Exclude entries seen before sending.
 */
export const useCatalogRecheck = (
  getSent: () => SentCatalogSave | undefined,
  onResult: (_entry: CatalogEntry | undefined) => void,
  onSuccess: (_id: string | undefined) => void,
) => {
  const { socket, isConnected } = useSocket()
  const replyLostRef = useRef(false)
  const knownIdsRef = useRef(new Set<string>())

  useEffect(() => {
    if (!isConnected) {
      replyLostRef.current = getSent() !== undefined
    } else if (replyLostRef.current) {
      socket.emit(EVENTS.CATALOG.LIST, { scope: "own" })
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected])

  useEvent(EVENTS.CATALOG.ADD_SUCCESS, ({ id, clientRef }) => {
    if (id === undefined) {
      onSuccess(undefined)

      return
    }

    knownIdsRef.current.add(id)
    const sent = getSent()

    if (sent && (clientRef === undefined || clientRef === sent.clientRef)) {
      onSuccess(id)
    }
  })

  useEvent(EVENTS.CATALOG.DATA, (entries) => {
    for (const { id } of entries) {
      knownIdsRef.current.add(id)
    }

    const sent = getSent()

    if (!sent || !replyLostRef.current || !isConnected) {
      return
    }

    replyLostRef.current = false
    const key = canonical(sent.question)
    const saved = entries.find(
      (entry) =>
        !sent.knownIds.has(entry.id) &&
        canonical(entry.question) === key,
    )

    onResult(saved)
  })

  const beginAdd = (question: Question): SentCatalogSave => {
    replyLostRef.current = false

    return {
      question,
      clientRef: crypto.getRandomValues(new Uint32Array(4)).join("-"),
      knownIds: new Set(knownIdsRef.current),
    }
  }

  const forgetId = useCallback((id: string) => {
    knownIdsRef.current.delete(id)
  }, [])

  return { beginAdd, forgetId }
}

/**
 * Saves editor questions one at a time and reports only confirmed entries.
 * Errors and replies from older servers have no client reference.
 */
export const useCatalogSave = (onSaved: (_id: string) => void) => {
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const queueRef = useRef<CatalogSaveItem[]>([])
  const sentRef = useRef<SentCatalogSave | undefined>(undefined)
  const savedCountRef = useRef(0)

  const send = () => {
    const { question } = queueRef.current[0]
    const sent = beginAdd(question)
    sentRef.current = sent
    socket.emit(EVENTS.CATALOG.ADD, {
      question,
      source: "editor",
      clientRef: sent.clientRef,
    })
  }

  const finish = () => {
    const count = savedCountRef.current

    queueRef.current = []
    sentRef.current = undefined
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

  useEvent(EVENTS.CATALOG.ERROR, reject)

  // The session is gone, so nothing in the queue will be saved.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    if (queueRef.current.length > 0) {
      finish()
      toast.error(t("errors:catalog.saveFailed"))
    }
  })

  const { beginAdd } = useCatalogRecheck(
    () => sentRef.current,
    (entry) => (entry ? confirm() : reject("errors:catalog.saveFailed")),
    (id) => {
      if (id !== undefined) {
        confirm()
      }
    },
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
