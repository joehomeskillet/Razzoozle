import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { resetTriggerFromClick } from "@razzoozle/web/features/manager/components/configurations/ConfigSkeleton"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { describeBatch } from "../useAckQueue"

import type {
  CatalogEntry,
  CatalogModalMode,
  CatalogSaveRequest,
  ClickEvent,
} from "./types"
import { type SentCatalogSave, useCatalogAdd } from "./useCatalogSave"

export type CatalogScope = "own" | "global" | "all"

type DeleteBatch = {
  pending: string[]
  ok: number
  failed: number
  error: string | null
}

type PendingSave = CatalogSaveRequest & {
  sent?: SentCatalogSave
  /** Set once the entry is stored and the label replace is still in flight. */
  awaitingLabelId?: string
}

const sameLabelIds = (left: number[] | undefined, right: number[]) =>
  !!left &&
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
  const [search, setSearch] = useState("")
  const [scope, setScope] = useState<CatalogScope>("all")
  const [selectedLabelId, setSelectedLabelId] = useState<number | null>(null)
  const [modalMode, setModalMode] = useState<CatalogModalMode>("add")
  const [editingEntry, setEditingEntry] = useState<CatalogEntry | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  // The clicked control: Safari does not focus a button on click.
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  // The ref locks a second click synchronously, the state disables the dialog.
  const pendingSaveRef = useRef<PendingSave | null>(null)
  const retryAddRef = useRef<SentCatalogSave | undefined>(undefined)
  // An add can be stored before its labels are. The next save updates that id.
  const createdEntryIdRef = useRef<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const deleteBatchRef = useRef<DeleteBatch | null>(null)
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    question: string
  } | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)

  const startSave = (request: CatalogSaveRequest) => {
    if (pendingSaveRef.current || deleteBatchRef.current) {
      return
    }

    if (
      request.entryId !== undefined &&
      entries.find((entry) => entry.id === request.entryId)?.canEdit === false
    ) {
      return
    }

    // Offline, the socket would hold the request back and send it later.
    if (!isConnected) {
      toast.error(t("errors:catalog.saveFailed"))

      return
    }

    const { question, tags } = request
    // The form still says "add" after the entry exists and its labels were refused.
    const entryId = request.entryId ?? createdEntryIdRef.current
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
    socket.emit(EVENTS.CATALOG.LIST, { scope })
  }, [socket, scope])
  useEffect(() => {
    if (isConnected) requestCatalog()
  }, [isConnected, requestCatalog])

  const advanceDeletes = useCallback(
    (batch: DeleteBatch) => {
      // A refusal carries no id. Keep only one deletion in flight.
      if (batch.pending.length > 0) {
        socket.emit(EVENTS.CATALOG.DELETE, { id: batch.pending[0] })
        return
      }

      deleteBatchRef.current = null
      setDeleting(false)

      if (batch.failed > 0) {
        toast.error(describeBatch(t, batch))
      } else {
        toast.success(
          batch.ok === 1 ? t("manager:catalog.deleted") : describeBatch(t, batch),
        )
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
      createdEntryIdRef.current = request.awaitingLabelId
      retryAddRef.current = undefined

      settleSave()

      if (request.entryId !== undefined) {
        toast.error(t("errors:catalog.saveFailed"))
      }
    } else if (request?.entryId !== undefined) {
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
      createdEntryIdRef.current = undefined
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

      if (request.labelIds && entityId) {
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

  const add = useCatalogAdd(
    () => pendingSaveRef.current?.sent,
    confirmSave,
    (message, retry) => {
      const batch = deleteBatchRef.current

      if (batch) {
        batch.pending.shift()
        batch.failed += 1
        batch.error ??= message
        advanceDeletes(batch)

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
      (nextEntries: CatalogEntry[], deletedId?: string) => {
        setEntries(nextEntries)

        // Only the id confirms a deletion: another filter hides entries as well.
        const batch = deleteBatchRef.current

        if (!batch || deletedId === undefined || deletedId !== batch.pending[0]) {
          return
        }

        batch.pending.shift()
        batch.ok += 1
        advanceDeletes(batch)
      },
      [advanceDeletes],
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

      createdEntryIdRef.current = request.awaitingLabelId
      retryAddRef.current = undefined

      settleSave()
    }, [settleSave]),
  )

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase()
    let results = entries

    if (q) {
      results = results.filter((entry) => {
        const question = entry.question.question.toLowerCase()
        const tags = entry.tags ?? []
        return (
          question.includes(q) ||
          tags.some((tag) => tag.toLowerCase().includes(q))
        )
      })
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
  const selection = useEntitySelection(selectableEntryIds)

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
    createdEntryIdRef.current = undefined
    settleSave()
  }, [settleSave])

  const deleteEntries = (ids: string[]) => {
    if (deleteBatchRef.current || pendingSaveRef.current) return

    const allowed = ids.filter(
      (id) => entries.find((entry) => entry.id === id)?.canEdit !== false,
    )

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

  const handleBulkDelete = () => {
    deleteEntries([...selection.selected])
    selection.clear()
    setBulkDeleteOpen(false)
  }

  const handleLabelAssign = (entryId: string, labelIds: number[]) => {
    if (entries.find((entry) => entry.id === entryId)?.canEdit === false) {
      return
    }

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
  }
}
