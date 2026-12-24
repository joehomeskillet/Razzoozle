import { EVENTS } from "@razzoozle/common/constants"
import type { QuizzWithId } from "@razzoozle/common/types/game"
import { quizzValidator } from "@razzoozle/common/validators/quizz"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useNavigate } from "@tanstack/react-router"
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { downloadQuizzJson } from "./downloadQuizzJson"
import {
  prepareCsvImport,
  subjectFromImportFilename,
  type CsvImportPreview,
} from "./importQuizzFile"
import {
  ackDeleteError,
  ackDeleteSuccess,
  ackDeleteTimeout,
  ackDuplicate,
  beginDeletes,
  QUIZZ_ACK_TIMEOUT_MS,
  type DeleteLedger,
} from "./quizzAck"
import type { SortKey } from "./types"

export const useQuizzManager = () => {
  const { quizz } = useConfig()
  const { socket } = useSocket()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Holds the ids of quizzes awaiting a QUIZZ.DATA response for export. The
  // QUIZZ.DATA event is shared (also used by the editor), so we only act on the
  // response whose id is in this pending set. A Set (not a single ref) keeps
  // concurrent exports from overwriting each other's pending id.
  const pendingExportIds = useRef<Set<string>>(new Set())
  const { t } = useTranslation()
  const [showArchived, setShowArchived] = useState(false)
  const [search, setSearch] = useState("")
  const [sortKey, setSortKey] = useState<SortKey>("name-asc")
  // The quiz pending a delete confirmation; drives the delete AlertDialog.
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    subject: string
  } | null>(null)
  // The quiz pending a duplicate confirmation; drives the duplicate AlertDialog.
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    id: string
    subject: string
  } | null>(null)
  // Bulk delete dialog state; selection now managed by useEntitySelection in ConfigManageQuizz
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [importPreview, setImportPreview] = useState<CsvImportPreview | null>(
    null,
  )
  const deleteLedgerRef = useRef<DeleteLedger | null>(null)
  const duplicateSourceRef = useRef<string | null>(null)
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const duplicateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Live search + sort applied to both the active and archived sections.
  const { activeQuizz, archivedQuizz, hasMatches } = useMemo(() => {
    const query = search.trim().toLowerCase()

    const matchesSearch = (subject: string) =>
      query.length === 0 || subject.toLowerCase().includes(query)

    const sortFn = (
      a: { subject: string; questionCount?: number },
      b: { subject: string; questionCount?: number },
    ) => {
      if (sortKey === "name-asc") {
        return a.subject.localeCompare(b.subject)
      }

      const countA = a.questionCount ?? 0
      const countB = b.questionCount ?? 0

      return sortKey === "count-asc" ? countA - countB : countB - countA
    }

    const active = quizz
      .filter((q) => !q.archived && matchesSearch(q.subject))
      .sort(sortFn)
    const archived = quizz
      .filter((q) => q.archived && matchesSearch(q.subject))
      .sort(sortFn)

    return {
      activeQuizz: active,
      archivedQuizz: archived,
      hasMatches: active.length > 0 || archived.length > 0,
    }
  }, [quizz, search, sortKey])

  const clearTimer = (timerRef: { current: ReturnType<typeof setTimeout> | null }) => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const showDeleteSummary = (ledger: DeleteLedger) => {
    if (ledger.failed === 0) {
      toast.success(t("manager:quizz.deleted"))
      return
    }

    if (ledger.ok === 0 && ledger.failed === 1 && ledger.lastError) {
      toast.error(t(ledger.lastError))
      return
    }

    if (ledger.ok === 0) {
      toast.error(t("manager:quizz.deleteFailed"))
      return
    }

    toast.error(
      t("manager:quizz.bulkPartial", { ok: ledger.ok, failed: ledger.failed }),
    )
  }

  const armDeleteTimer = () => {
    clearTimer(deleteTimerRef)
    deleteTimerRef.current = setTimeout(() => {
      const ledger = deleteLedgerRef.current
      if (!ledger) return
      const settled = ackDeleteTimeout(ledger)
      deleteLedgerRef.current = null
      showDeleteSummary(settled)
    }, QUIZZ_ACK_TIMEOUT_MS)
  }

  const armDuplicateTimer = () => {
    clearTimer(duplicateTimerRef)
    duplicateTimerRef.current = setTimeout(() => {
      if (ackDuplicate(duplicateSourceRef.current, { type: "timeout" }) !== "fail") {
        return
      }
      duplicateSourceRef.current = null
      toast.error(t("manager:quizz.duplicateFailed"))
    }, QUIZZ_ACK_TIMEOUT_MS)
  }

  useEffect(() => {
    return () => {
      clearTimer(deleteTimerRef)
      clearTimer(duplicateTimerRef)
    }
  }, [])

  useEvent(EVENTS.QUIZZ.ERROR, (message) => {
    if (ackDuplicate(duplicateSourceRef.current, { type: "error" }) === "fail") {
      duplicateSourceRef.current = null
      clearTimer(duplicateTimerRef)
      toast.error(t(message))
      return
    }

    const ledger = deleteLedgerRef.current
    if (ledger && ledger.pending.length > 0) {
      const next = ackDeleteError(ledger, message)
      deleteLedgerRef.current = next.done ? null : next.ledger
      if (next.done) {
        clearTimer(deleteTimerRef)
        showDeleteSummary(next.ledger)
      } else {
        armDeleteTimer()
      }
      return
    }

    toast.error(t(message))
  })

  useEvent(EVENTS.QUIZZ.DELETE_SUCCESS, (data: { id: string }) => {
    const ledger = deleteLedgerRef.current
    if (!ledger) return

    const next = ackDeleteSuccess(ledger, data.id)
    deleteLedgerRef.current = next.done ? null : next.ledger
    if (!next.done) {
      armDeleteTimer()
      return
    }

    clearTimer(deleteTimerRef)
    showDeleteSummary(next.ledger)
  })

  useEvent(EVENTS.QUIZZ.DUPLICATE_SUCCESS, (data: { id: string; sourceId: string }) => {
    if (
      ackDuplicate(duplicateSourceRef.current, {
        type: "success",
        sourceId: data.sourceId,
      }) !== "ok"
    ) {
      return
    }

    duplicateSourceRef.current = null
    clearTimer(duplicateTimerRef)
    toast.success(t("manager:quizz.duplicated"))
  })

  // Export: when the QUIZZ.DATA response for the quiz we requested arrives,
  // serialize it to JSON and download. Reuses the EXISTING auth-gated QUIZZ.GET
  // event (no new socket event).
  useEvent(EVENTS.QUIZZ.DATA, (data: QuizzWithId) => {
    if (!pendingExportIds.current.has(data.id)) {
      return
    }

    pendingExportIds.current.delete(data.id)
    downloadQuizzJson(data)
    toast.success(t("manager:quizz.exported"))
  })

  const handleExport = (id: string) => {
    pendingExportIds.current.add(id)
    socket.emit(EVENTS.QUIZZ.GET, id)
  }

  const handleBulkDelete = (ids: string[]) => {
    if (ids.length === 0) return

    deleteLedgerRef.current = beginDeletes(ids)
    ids.forEach((id) => {
      socket.emit(EVENTS.QUIZZ.DELETE, id)
    })
    armDeleteTimer()
    setBulkDeleteOpen(false)
  }

  const handleDelete = () => {
    if (!pendingDelete) {
      return
    }

    deleteLedgerRef.current = beginDeletes([pendingDelete.id])
    socket.emit(EVENTS.QUIZZ.DELETE, pendingDelete.id)
    armDeleteTimer()
    setPendingDelete(null)
  }

  const handleDuplicate = () => {
    if (!pendingDuplicate) {
      return
    }

    duplicateSourceRef.current = pendingDuplicate.id
    socket.emit(EVENTS.QUIZZ.DUPLICATE, pendingDuplicate.id)
    armDuplicateTimer()
    setPendingDuplicate(null)
  }

  const handleArchived = (id: string, archived: boolean) => {
    socket.emit(EVENTS.QUIZZ.SET_ARCHIVED, { id, archived })
    // ponytail: optimistic; failures surface via QUIZZ.ERROR
    toast.success(
      t(
        archived
          ? "manager:quizz.archivedToast"
          : "manager:quizz.unarchivedToast",
      ),
    )
  }

  const handleImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]

    if (!file) {
      return
    }

    const reader = new FileReader()

    const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv"

    reader.onload = (event) => {
      const text = String(event.target?.result ?? "")

      if (isCsv) {
        const subject =
          subjectFromImportFilename(file.name) ||
          t("manager:quizz.defaultSubject")
        const preview = prepareCsvImport(subject, text)

        if (preview.errors.length > 0 || !preview.quizz) {
          setImportPreview(preview)
          return
        }

        socket.emit(EVENTS.QUIZZ.SAVE, preview.quizz)
        return
      }

      let data: unknown = null

      try {
        data = JSON.parse(text)
      } catch {
        toast.error(t("manager:quizz.invalidJson"))

        return
      }

      const result = quizzValidator.safeParse(data)

      if (!result.success) {
        toast.error(t("manager:quizz.invalidJson"))

        return
      }

      socket.emit(EVENTS.QUIZZ.SAVE, result.data)
    }

    reader.onerror = () => {
      reader.abort()
      toast.error(
        t("manager:quizz.readError", {
          defaultValue: "Datei konnte nicht gelesen werden",
        }),
      )
    }

    reader.readAsText(file)
    e.target.value = ""
  }

  const confirmImport = () => {
    if (importPreview?.quizz) {
      socket.emit(EVENTS.QUIZZ.SAVE, importPreview.quizz)
    }
    setImportPreview(null)
  }

  const dismissImportPreview = () => {
    setImportPreview(null)
  }

  return {
    quizz,
    navigate,
    fileInputRef,
    showArchived,
    setShowArchived,
    search,
    setSearch,
    sortKey,
    setSortKey,
    pendingDelete,
    setPendingDelete,
    pendingDuplicate,
    setPendingDuplicate,
    bulkDeleteOpen,
    setBulkDeleteOpen,
    activeQuizz,
    archivedQuizz,
    hasMatches,
    handleExport,
    handleBulkDelete,
    handleDelete,
    handleDuplicate,
    handleArchived,
    handleImport,
    importPreview,
    confirmImport,
    dismissImportPreview,
  }
}
