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

import type {
  CatalogEntry,
  CatalogModalMode,
  CatalogSaveRequest,
  ClickEvent,
} from "./types"
import { type SentCatalogSave, useCatalogAdd } from "./useCatalogSave"

export type CatalogScope = "own" | "global" | "all"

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
  const pendingSaveRef = useRef<
    (CatalogSaveRequest & { sent?: SentCatalogSave }) | null
  >(null)
  const retryAddRef = useRef<SentCatalogSave | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  // Deletions the server has not confirmed yet.
  const deletingRef = useRef<Set<string>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    question: string
  } | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)

  const startSave = (request: CatalogSaveRequest) => {
    if (pendingSaveRef.current) {
      return
    }

    // Offline, the socket would hold the request back and send it later.
    if (!isConnected) {
      toast.error(t("errors:catalog.saveFailed"))

      return
    }

    const { entryId, question, tags } = request
    setSaving(true)

    if (entryId === undefined) {
      pendingSaveRef.current = {
        ...request,
        sent: add({ question, tags, source: "manual" }, retryAddRef.current),
      }
      retryAddRef.current = undefined
    } else {
      pendingSaveRef.current = request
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
    requestCatalog()
  }, [requestCatalog])

  // No reply follows a lost connection: release the locks and say so. An update
  // or deletion can be repeated safely; useCatalogAdd repeats a new entry.
  useEffect(() => {
    if (isConnected) {
      return
    }

    if (pendingSaveRef.current?.entryId !== undefined) {
      settleSave()
      toast.error(t("errors:catalog.saveFailed"))
    }

    if (deletingRef.current.size > 0) {
      deletingRef.current = new Set()
      toast.error(t("errors:catalog.deleteFailed"))
    }
  }, [isConnected, settleSave, t])

  const confirmSave = useCallback(
    (id: string | undefined) => {
      const request = pendingSaveRef.current
      const isAdd = request?.entryId === undefined

      if (!request || isAdd !== (id !== undefined)) {
        return
      }

      // Only ADD answers with an id; UPDATE confirms the entry being edited.
      const entityId = request.entryId ?? id

      if (request.labelIds && entityId) {
        socket.emit(EVENTS.LABEL.ASSIGN, {
          entityType: "catalog",
          entityId,
          labelIds: request.labelIds,
        })
      }

      setModalOpen(false)
      setEditingEntry(null)
      toast.success(
        t(isAdd ? "manager:catalog.saved" : "manager:catalog.updated"),
      )
      settleSave()
      requestCatalog()
    },
    [requestCatalog, settleSave, socket, t],
  )

  const add = useCatalogAdd(
    () => pendingSaveRef.current?.sent,
    confirmSave,
    (message, retry) => {
      retryAddRef.current = retry
      settleSave()
      deletingRef.current = new Set()
      toast.error(t(message))
    },
  )

  useEvent(
    EVENTS.CATALOG.DATA,
    useCallback(
      (nextEntries: CatalogEntry[], deletedId?: string) => {
        setEntries(nextEntries)

        // Only the id confirms a deletion: another filter hides entries as well.
        const deleting = deletingRef.current

        if (
          deletedId !== undefined &&
          deleting.delete(deletedId) &&
          deleting.size === 0
        ) {
          toast.success(t("manager:catalog.deleted"))
          requestCatalog()
        }
      },
      [requestCatalog, t],
    ),
  )

  useEvent(
    EVENTS.LABEL.ASSIGNED,
    useCallback(
      (payload) => {
        if (payload.entityType === "catalog") {
          requestCatalog()
        }
      },
      [requestCatalog],
    ),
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

  const visibleEntryIds = useMemo(() => filteredEntries.map((e) => e.id), [filteredEntries])
  const selection = useEntitySelection(visibleEntryIds)

  const openAddModal = (event?: ClickEvent) => {
    setOpener(resetTriggerFromClick(event))
    setModalMode("add")
    setEditingEntry(null)
    setModalOpen(true)
  }

  const openEditModal = (entry: CatalogEntry, event?: ClickEvent) => {
    setOpener(resetTriggerFromClick(event))
    setModalMode("edit")
    setEditingEntry(entry)
    setModalOpen(true)
  }

  const closeModal = useCallback(() => {
    setModalOpen(false)
    setEditingEntry(null)
    retryAddRef.current = undefined
    settleSave()
  }, [settleSave])

  const deleteEntries = (ids: string[]) => {
    ids.forEach((id) => {
      deletingRef.current.add(id)
      socket.emit(EVENTS.CATALOG.DELETE, { id })
    })
  }

  const handleDelete = () => {
    if (!pendingDelete) {
      return
    }

    deleteEntries([pendingDelete.id])
    setPendingDelete(null)
  }

  // Client-side loop over CATALOG.DELETE — no bulk server event, mirrors
  // useQuizzManager.handleBulkDelete (:137-145).
  const handleBulkDelete = () => {
    deleteEntries([...selection.selected])
    selection.clear()
    setBulkDeleteOpen(false)
  }

  const handleLabelAssign = (entryId: string, labelIds: number[]) => {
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
