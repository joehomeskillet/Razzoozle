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
  const savedCountRef = useRef(0)

  const send = () => {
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

  const abort = () => {
    if (queueRef.current.length === 0) {
      return
    }

    finish()
    toast.error(t("errors:catalog.saveFailed"))
  }

  useEvent(EVENTS.CATALOG.ADD_SUCCESS, () => {
    const item = queueRef.current.shift()

    if (!item) {
      return
    }

    savedCountRef.current += 1
    onSaved(item.id)
    next()
  })

  useEvent(EVENTS.CATALOG.ERROR, (message) => {
    const item = queueRef.current.shift()

    if (!item) {
      return
    }

    toast.error(`${item.label}: ${t(message)}`)
    next()
  })

  // No reply follows a lost session or connection: release the lock.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, abort)

  useEffect(() => {
    if (!isConnected) {
      abort()
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected])

  const save = (items: CatalogSaveItem[]) => {
    if (queueRef.current.length > 0 || items.length === 0) {
      return
    }

    queueRef.current = [...items]
    setSaving(true)
    send()
  }

  return { save, saving }
}
