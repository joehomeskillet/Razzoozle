import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { ACK_TIMEOUT_MS } from "../useAckQueue"

const sameLabels = (left: readonly number[], right: readonly number[]) =>
  left.length === right.length && left.every((id) => right.includes(id))

/**
 * One label change at a time, as in ConfigMedia: every request replaces all labels of an
 * entry, and an error names no entry. After the answer the lock stays until the list shows
 * the confirmed labels. A change based on the old ones would bring a removed label back.
 */
export const useLabelLock = (
  entityType: "quizz" | "class" | "catalog",
  entries: readonly { id: string | number; labelIds?: number[] }[],
) => {
  const { isConnected } = useSocket()
  const { t } = useTranslation()
  const [pending, setPending] = useState<{ id: string; confirmed?: number[] } | null>(null)
  const entry = pending && entries.find(({ id }) => String(id) === pending.id)
  const settled = pending?.confirmed && (!entry || sameLabels(entry.labelIds ?? [], pending.confirmed))
  if (settled) setPending(null)
  const busy = pending !== null && !settled

  useEvent(EVENTS.LABEL.ASSIGNED, (data) => {
    if (data.entityType !== entityType) return
    setPending((current) => current?.id === data.entityId ? { ...current, confirmed: data.labelIds } : current)
  })
  useEvent(EVENTS.LABEL.ERROR, () => setPending(null))
  useEffect(() => {
    if (!busy) return
    if (!isConnected) return setPending(null)
    const timer = setTimeout(() => {
      setPending(null)
      toast.error(t("errors:connection.timeout"))
    }, ACK_TIMEOUT_MS)
    return () => clearTimeout(timer)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one timer for each request
  }, [busy, isConnected])

  /** False means that nothing may be sent now. */
  const start = (id: string | number) => {
    if (busy) return false
    if (!isConnected) {
      toast.error(t("errors:connection.offline"))
      return false
    }
    setPending({ id: String(id) })
    return true
  }

  return { busy, start }
}
