import { EVENTS } from "@razzoozle/common/constants"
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

/** The list could not be read. A save still gets a reply of its own. */
export const CATALOG_LOAD_FAILED = "errors:catalog.loadFailed"

interface NewCatalogEntry {
  question: Question
  tags?: string[]
  source: "manual" | "editor"
}

export interface SentCatalogSave {
  entry: NewCatalogEntry
  clientRef: string
  /** Set once the request went out again: after a reconnect or for an older server. */
  resent?: "repeated" | "flat"
}

/**
 * The server answers on the connection that asked, so the reply to an ADD is
 * lost with it although the entry may exist. After reconnecting, send the same
 * request again: the server recognises its clientRef and answers with the id of
 * the entry it already saved. Until then the save stays unconfirmed. An equal
 * question in the catalog proves nothing, it may come from another tab.
 *
 * Older servers save every request anew. They refuse the form with `entry`, so
 * repeating it is safe. They get the flat form instead, which is sent only once
 * and never after a repetition: the first attempt may have been saved.
 */
export const useCatalogAdd = (
  getSent: () => SentCatalogSave | undefined,
  onSuccess: (_id: string | undefined) => void,
  onError: (_message: string, _retry?: SentCatalogSave) => void,
) => {
  const { socket, isConnected } = useSocket()
  const replyLostRef = useRef(false)

  useEffect(() => {
    const sent = getSent()

    if (!isConnected) {
      replyLostRef.current = sent !== undefined
    } else if (replyLostRef.current) {
      replyLostRef.current = false

      if (sent?.resent === "flat") {
        onError("errors:catalog.saveFailed")
      } else if (sent) {
        sent.resent = "repeated"
        socket.emit(EVENTS.CATALOG.ADD, {
          entry: sent.entry,
          clientRef: sent.clientRef,
        })
      }
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected])

  useEvent(EVENTS.CATALOG.ADD_SUCCESS, ({ id, clientRef }) => {
    const sent = getSent()

    if (
      id === undefined ||
      (sent && (clientRef === undefined || clientRef === sent.clientRef))
    ) {
      onSuccess(id)
    }
  })

  useEvent(EVENTS.CATALOG.ERROR, (message, deleteId) => {
    if (message === CATALOG_LOAD_FAILED || deleteId !== undefined) {
      return
    }

    const sent = getSent()

    if (!sent || message !== "errors:catalog.invalid") {
      const retry =
        message === "errors:catalog.saveFailed" && sent?.resent !== "flat"
          ? sent
          : undefined
      onError(message, retry)
    } else if (sent.resent) {
      onError(
        sent.resent === "repeated" ? "errors:catalog.saveFailed" : message,
      )
    } else {
      sent.resent = "flat"
      socket.emit(EVENTS.CATALOG.ADD, {
        ...sent.entry,
        clientRef: sent.clientRef,
      })
    }
  })

  return (entry: NewCatalogEntry, retry?: SentCatalogSave): SentCatalogSave => {
    // A different payload needs a new request. A replay may return the old entry.
    const sent: SentCatalogSave =
      retry && JSON.stringify(retry.entry) === JSON.stringify(entry)
        ? { ...retry, resent: "repeated" }
        : { entry, clientRef: crypto.getRandomValues(new Uint32Array(4)).join("-") }
    socket.emit(EVENTS.CATALOG.ADD, { entry: sent.entry, clientRef: sent.clientRef })

    return sent
  }
}

/**
 * Saves editor questions one at a time and reports only confirmed entries.
 * Errors and replies from older servers have no client reference.
 */
export const useCatalogSave = (onSaved: (_id: string) => void) => {
  const { isConnected } = useSocket()
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const queueRef = useRef<CatalogSaveItem[]>([])
  const sentRef = useRef<SentCatalogSave | undefined>(undefined)
  const retriesRef = useRef(new Map<string, SentCatalogSave>())
  const savedCountRef = useRef(0)

  const send = () => {
    const { id, question } = queueRef.current[0]
    const retry = retriesRef.current.get(id)
    retriesRef.current.delete(id)
    sentRef.current = add({ question, source: "editor" }, retry)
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

  const reject = (message: string, retry?: SentCatalogSave) => {
    const item = queueRef.current.shift()

    if (!item) {
      return
    }

    if (retry) {
      retriesRef.current.set(item.id, retry)
    }
    toast.error(`${item.label}: ${t(message)}`)
    next()
  }

  // The session is gone, so nothing in the queue will be saved.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    if (queueRef.current.length > 0) {
      finish()
      toast.error(t("errors:catalog.saveFailed"))
    }
  })

  const add = useCatalogAdd(
    () => sentRef.current,
    (id) => {
      if (id !== undefined) {
        confirm()
      }
    },
    reject,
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
