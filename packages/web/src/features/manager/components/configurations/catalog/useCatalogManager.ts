import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { resetTriggerFromClick } from "@razzoozle/web/features/manager/components/configurations/ConfigSkeleton"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import { wordMatcher } from "@razzoozle/web/utils/searchWords"
import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { useLabelLock } from "../labels/useLabelLock"
import { ACK_TIMEOUT_MS, describeBatch } from "../useAckQueue"

import type {
  CatalogEntry,
  CatalogModalMode,
  CatalogSaveRequest,
  ClickEvent,
} from "./types"
import {
  CATALOG_LOAD_FAILED,
  type SentCatalogSave,
  useCatalogAdd,
} from "./useCatalogSave"

export type CatalogScope = "own" | "global" | "all"

type DeleteBatch = {
  pending: string[]
  ok: number
  failed: number
  error: string | null
  okIds: string[]
  bulk: boolean
}

type PendingSave = CatalogSaveRequest & {
  sent?: SentCatalogSave
  /** Set once the entry is stored and the label replace is still in flight. */
  awaitingLabelId?: string
}

const sameLabelIds = (left: number[], right: number[]) =>
  left.length === right.length &&
  left.every((id, index) => id === right[index])

// State + socket wiring for the catalog list (search/scope/label-filter,
// single + bulk delete, inline label assign). Extracted from ConfigCatalog so
// the render tree stays under the monolith-guard budget — mirrors
// useQuizzManager's split between state (hook) and JSX (component).
export const useCatalogManager = () => {
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const klassenEnabled = useManagerStore(
    (s) => s.config?.klassenEnabled ?? false,
  )

  const [entries, setEntries] = useState<CatalogEntry[]>([])
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading")
  const listTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [search, setSearch] = useState("")
  const [scope, changeScope] = useState<CatalogScope>("all")
  const [selectedLabelId, setSelectedLabelId] = useState<number | null>(null)
  const [modalMode, setModalMode] = useState<CatalogModalMode>("add")
  const [editingEntry, setEditingEntry] = useState<CatalogEntry | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  // The clicked control: Safari does not focus a button on click.
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  // The ref locks a second click synchronously, the state disables the dialog.
  const pendingSaveRef = useRef<PendingSave | null>(null)
  const retryAddRef = useRef<SentCatalogSave | undefined>(undefined)
  // The entry exists, but the next save must replace its unconfirmed labels.
  const unconfirmedLabelEntryIdRef = useRef<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const deleteBatchRef = useRef<DeleteBatch | null>(null)
  const selectionRef = useRef<{
    deselect: (ids: readonly string[]) => void
  }>({
    deselect: () => {},
  })
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    question: string
  } | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const existingEntryIds = useMemo(
    () => entries.filter((entry) => entry.canEdit !== false).map((entry) => entry.id),
    [entries],
  )

  useEffect(() => {
    if (pendingDelete && !existingEntryIds.includes(pendingDelete.id)) setPendingDelete(null)
  }, [existingEntryIds, pendingDelete])

  const startSave = (request: CatalogSaveRequest) => {
    if (pendingSaveRef.current || deleteBatchRef.current) {
      return
    }

    if (request.entryId !== undefined) {
      const entry = entries.find(({ id }) => id === request.entryId)
      if (!entry || entry.canEdit === false) {
        toast.error(t(entry ? "manager:catalog.locked" : "errors:catalog.notFound"))
        return
      }
    }

    // Offline, the socket would hold the request back and send it later.
    if (!isConnected) {
      toast.error(t("errors:catalog.saveFailed"))

      return
    }

    const { question, tags } = request
    // The form still says "add" after the entry exists and its labels were refused.
    const entryId = request.entryId ?? unconfirmedLabelEntryIdRef.current
    setSaving(true)

    if (entryId === undefined) {
      pendingSaveRef.current = {
        ...request,
        sent: add({ question, tags, source: "manual" }, retryAddRef.current),
      }
      retryAddRef.current = undefined
    } else {
      pendingSaveRef.current = { ...request, entryId }
      socket.emit(EVENTS.CATALOG.UPDATE, { id: entryId, question, tags })
    }
  }

  const settleSave = useCallback(() => {
    pendingSaveRef.current = null
    setSaving(false)
  }, [])

  const requestCatalog = useCallback(() => {
    if (!isConnected) return
    setLoadState(current => current === "error" ? "loading" : current)
    clearTimeout(listTimer.current)
    listTimer.current = setTimeout(() => setLoadState("error"), ACK_TIMEOUT_MS)
    socket.emit(EVENTS.CATALOG.LIST, { scope })
  }, [isConnected, socket, scope])
  useEffect(() => {
    requestCatalog()
    return () => clearTimeout(listTimer.current)
  }, [requestCatalog])

  const advanceDeletes = useCallback(
    (batch: DeleteBatch) => {
      // Older servers refuse without an id. Keep only one deletion in flight.
      if (batch.pending.length > 0) {
        socket.emit(EVENTS.CATALOG.DELETE, { id: batch.pending[0] })
        return
      }

      deleteBatchRef.current = null
      setDeleting(false)
      if (batch.bulk) selectionRef.current.deselect(batch.okIds)

      if (batch.failed > 0) {
        toast.error(describeBatch(t, batch))
      } else {
        toast.success(
          batch.ok === 1 ? t("manager:catalog.deleted") : describeBatch(t, batch),
        )
        if (batch.bulk) setBulkDeleteOpen(false)
      }

      if (batch.ok > 0 && isConnected) {
        requestCatalog()
      }
    },
    [isConnected, requestCatalog, socket, t],
  )

  // No reply follows a lost connection: release the locks and say so. An update
  // or deletion can be repeated safely; useCatalogAdd repeats a new entry that
  // is not stored yet. Once the entry exists, the next save updates that id.
  useEffect(() => {
    if (isConnected) return

    const request = pendingSaveRef.current

    if (request?.awaitingLabelId) {
      unconfirmedLabelEntryIdRef.current = request.awaitingLabelId
      retryAddRef.current = undefined
    }

    if (request?.awaitingLabelId || request?.entryId !== undefined) {
      settleSave()
      toast.error(t("errors:catalog.saveFailed"))
    }

    const batch = deleteBatchRef.current
    if (batch) {
      batch.failed += batch.pending.length
      batch.error ??= "errors:catalog.deleteFailed"
      batch.pending.length = 0
      advanceDeletes(batch)
    }
  }, [advanceDeletes, isConnected, settleSave, t])

  const finishSave = useCallback(
    (isAdd: boolean) => {
      setModalOpen(false)
      setEditingEntry(null)
      unconfirmedLabelEntryIdRef.current = undefined
      toast.success(
        t(isAdd ? "manager:catalog.saved" : "manager:catalog.updated"),
      )
      settleSave()
      requestCatalog()
    },
    [requestCatalog, settleSave, t],
  )

  const confirmSave = useCallback(
    (id: string | undefined) => {
      const request = pendingSaveRef.current
      const isAdd = request?.entryId === undefined

      if (!request || isAdd !== (id !== undefined)) {
        return
      }

      // A second confirmation must not assign the labels again.
      if (request.awaitingLabelId) {
        return
      }

      // Only ADD answers with an id; UPDATE confirms the entry being edited.
      // The dialog stays open until label:assigned. A refusal can still be corrected.
      const entityId = request.entryId ?? id

      if (
        entityId &&
        (request.labelsChanged || unconfirmedLabelEntryIdRef.current === entityId)
      ) {
        pendingSaveRef.current = { ...request, awaitingLabelId: entityId }
        socket.emit(EVENTS.LABEL.ASSIGN, {
          entityType: "catalog",
          entityId,
          labelIds: request.labelIds,
        })

        return
      }

      finishSave(isAdd)
    },
    [finishSave, socket],
  )

  /** Ends the running deletion if the reply is for it, and says whether it was. */
  const settleDelete = useCallback(
    (id: string | undefined, error?: string) => {
      const batch = deleteBatchRef.current

      // Older servers refuse without an id. Only one deletion is in flight.
      if (!batch || (id !== undefined && id !== batch.pending[0])) {
        return false
      }

      const finished = batch.pending.shift()
      if (error === undefined) {
        batch.ok += 1
        if (finished !== undefined) batch.okIds.push(finished)
      } else {
        batch.failed += 1
        batch.error ??= error
      }
      advanceDeletes(batch)

      return true
    },
    [advanceDeletes],
  )

  useEvent(EVENTS.CATALOG.ERROR, (message, deleteId) => {
    if (message !== CATALOG_LOAD_FAILED) {
      if (deleteId !== undefined && !settleDelete(deleteId, message)) {
        toast.error(t(message))
      }
    } else if (deleteId === undefined) {
      clearTimeout(listTimer.current)
      setLoadState("error")
      toast.error(t(message))
    } else {
      // Deleted, only the new list is missing. advanceDeletes asks for it again.
      setEntries((current) => current.filter(({ id }) => id !== deleteId))
      settleDelete(deleteId)
    }
  })

  const add = useCatalogAdd(
    () => pendingSaveRef.current?.sent,
    confirmSave,
    (message, retry) => {
      if (settleDelete(undefined, message)) {
        return
      }

      retryAddRef.current = retry
      settleSave()
      toast.error(t(message))
    },
  )

  useEvent(
    EVENTS.CATALOG.DATA,
    useCallback(
      (nextEntries: CatalogEntry[], deletedId?: string | null, listed: CatalogScope = scope) => {
        if (listed === scope) {
          clearTimeout(listTimer.current)
          setEntries(nextEntries)
          setLoadState("ready")
        } else if (deletedId) {
          setEntries(current => current.filter(({ id }) => id !== deletedId))
        }

        // Only the id confirms a deletion: another filter hides entries as well.
        if (deletedId) {
          settleDelete(deletedId)
        }
      },
      [scope, settleDelete],
    ),
  )

  useEvent(
    EVENTS.LABEL.ASSIGNED,
    useCallback(
      (payload) => {
        const request = pendingSaveRef.current

        if (
          request?.awaitingLabelId &&
          payload.entityType === "catalog" &&
          payload.entityId === request.awaitingLabelId &&
          sameLabelIds(request.labelIds, payload.labelIds)
        ) {
          finishSave(request.entryId === undefined)

          return
        }

        if (payload.entityType === "catalog") {
          requestCatalog()
        }
      },
      [finishSave, requestCatalog],
    ),
  )

  useEvent(
    EVENTS.LABEL.ERROR,
    useCallback(() => {
      const request = pendingSaveRef.current

      if (!request?.awaitingLabelId) {
        return
      }

      unconfirmedLabelEntryIdRef.current = request.awaitingLabelId
      retryAddRef.current = undefined

      settleSave()
      // Recover the saved entry even if the server's list read failed.
      requestCatalog()
    }, [requestCatalog, settleSave]),
  )

  const filteredEntries = useMemo(() => {
    const matches = wordMatcher(search)
    let results = entries

    if (matches) {
      results = results.filter((entry) =>
        matches(entry.question.question, ...(entry.tags ?? [])),
      )
    }

    if (selectedLabelId !== null && klassenEnabled) {
      results = results.filter((entry) => {
        const entryLabelIds = entry.labelIds ?? []
        return entryLabelIds.includes(selectedLabelId)
      })
    }

    return results
  }, [entries, search, selectedLabelId, klassenEnabled])

  const selectableEntryIds = useMemo(
    () =>
      filteredEntries
        .filter((entry) => entry.canEdit !== false)
        .map((entry) => entry.id),
    [filteredEntries],
  )
  const selection = useEntitySelection(selectableEntryIds, existingEntryIds)
  selectionRef.current = selection

  useEffect(() => {
    if (!selection.selectionActive && !deleting) setBulkDeleteOpen(false)
  }, [selection.selectionActive, deleting])

  const setScope = (next: CatalogScope) => {
    if (scope === next) return
    selection.clear()
    setBulkDeleteOpen(false)
    setEntries([])
    setLoadState("loading")
    changeScope(next)
  }

  const openAddModal = (event?: ClickEvent) => {
    setOpener(resetTriggerFromClick(event))
    setModalMode("add")
    setEditingEntry(null)
    setModalOpen(true)
  }

  const openEditModal = (entry: CatalogEntry, event?: ClickEvent) => {
    setOpener(resetTriggerFromClick(event))
    setModalMode(
      entry.canEdit === false || deleteBatchRef.current ? "view" : "edit",
    )
    setEditingEntry(entry)
    setModalOpen(true)
  }

  const closeModal = useCallback(() => {
    setModalOpen(false)
    setEditingEntry(null)
    retryAddRef.current = undefined
    unconfirmedLabelEntryIdRef.current = undefined
    settleSave()
  }, [settleSave])

  const deleteEntries = (ids: string[], bulk = false) => {
    if (deleteBatchRef.current || pendingSaveRef.current) return

    const allowed = ids.filter(id => existingEntryIds.includes(id))

    if (allowed.length === 0) {
      return
    }

    if (!isConnected) {
      toast.error(t("errors:catalog.deleteFailed"))
      return
    }

    const batch: DeleteBatch = {
      pending: allowed,
      ok: 0,
      failed: 0,
      error: null,
      okIds: [],
      bulk,
    }
    deleteBatchRef.current = batch
    setDeleting(true)
    advanceDeletes(batch)
  }

  const handleDelete = () => {
    if (!pendingDelete) {
      return
    }

    deleteEntries([pendingDelete.id])
    setPendingDelete(null)
  }

  const handleBulkDelete = (event?: MouseEvent) => {
    event?.preventDefault()
    deleteEntries([...selection.selected], true)
  }

  const labelLock = useLabelLock("catalog", entries)
  const handleLabelAssign = (entryId: string, labelIds: number[]) => {
    if (!klassenEnabled || !existingEntryIds.includes(entryId)) {
      return
    }
    if (!isConnected) {
      toast.error(t("errors:catalog.saveFailed"))
      return
    }
    if (!labelLock.start(entryId)) return

    socket.emit(EVENTS.LABEL.ASSIGN, {
      entityType: "catalog",
      entityId: entryId,
      labelIds,
    })
  }

  const selectionCount = selection.selected.size
  const selectionActive = selection.selectionActive

  return {
    entries,
    loadState,
    requestCatalog,
    selectableCount: selectableEntryIds.length,
    filteredEntries,
    search,
    setSearch,
    scope,
    setScope,
    selectedLabelId,
    setSelectedLabelId,
    klassenEnabled,
    modalMode,
    editingEntry,
    modalOpen,
    opener,
    saving,
    deleting,
    startSave,
    pendingDelete,
    setPendingDelete,
    selected: selection.selected,
    bulkDeleteOpen,
    setBulkDeleteOpen,
    selectionCount,
    selectionActive,
    openAddModal,
    openEditModal,
    closeModal,
    handleDelete,
    selection,
    handleBulkDelete,
    handleLabelAssign,
    labelsBusy: labelLock.busy,
  }
}
