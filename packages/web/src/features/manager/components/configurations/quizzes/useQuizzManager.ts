import { EVENTS } from "@razzoozle/common/constants"
import type { Quizz } from "@razzoozle/common/types/game"
import { quizzValidator } from "@razzoozle/common/validators/quizz"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useNavigate } from "@tanstack/react-router"
import { type ChangeEvent, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { type AckSummary, describeBatch, useAckQueue } from "../useAckQueue"
import { downloadQuizzJson } from "./downloadQuizzJson"
import { prepareCsvImport, type CsvImportPreview } from "./importQuizzFile"
import type { SortKey } from "./types"

type QuizzRequest =
  | { type: "delete" | "duplicate" | "export"; id: string }
  | { type: "archive"; id: string; archived: boolean }
  | { type: "import" }

export const useQuizzManager = () => {
  const { quizz } = useConfig()
  const { socket } = useSocket()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { enqueue, resolve, reject } = useAckQueue<QuizzRequest>()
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

  useEvent(EVENTS.QUIZZ.ERROR, (message) => {
    if (!reject(message)) toast.error(t(message))
  })

  useEvent(EVENTS.QUIZZ.DELETE_SUCCESS, ({ id }) => {
    resolve((request) => request.type === "delete" && request.id === id)
  })

  useEvent(EVENTS.QUIZZ.DUPLICATE_SUCCESS, ({ sourceId }) => {
    resolve((request) => request.type === "duplicate" && request.id === sourceId)
  })

  useEvent(EVENTS.QUIZZ.SAVE_SUCCESS, () => {
    resolve((request) => request.type === "import")
  })

  // Archiving has no reply of its own; the refreshed config carries the flag.
  useEvent(EVENTS.MANAGER.CONFIG, (config) => {
    resolve(
      (request) =>
        request.type === "archive" &&
        config.quizz.some(
          (item) =>
            item.id === request.id &&
            Boolean(item.archived) === request.archived,
        ),
    )
  })

  // The editor uses QUIZZ.DATA too, so only the requested export downloads.
  useEvent(EVENTS.QUIZZ.DATA, (data) => {
    if (
      resolve((request) => request.type === "export" && request.id === data.id)
    ) {
      downloadQuizzJson(data)
    }
  })

  const notify = (successKey: string) => (summary: AckSummary) => {
    if (summary.error) toast.error(describeBatch(t, summary))
    else if (summary.ok > 1) toast.success(describeBatch(t, summary))
    else toast.success(t(successKey))
  }

  const deleteQuizz = (ids: string[]) =>
    enqueue(
      ids.map((id) => ({
        key: { type: "delete", id },
        send: () => socket.emit(EVENTS.QUIZZ.DELETE, id),
      })),
      notify("manager:quizz.deleted"),
    )

  const handleExport = (id: string) =>
    enqueue(
      [
        {
          key: { type: "export", id },
          send: () => socket.emit(EVENTS.QUIZZ.GET, id),
        },
      ],
      notify("manager:quizz.exported"),
    )

  const handleBulkDelete = (ids: string[]) => {
    deleteQuizz(ids)
    setBulkDeleteOpen(false)
  }

  const handleDelete = () => {
    if (!pendingDelete) {
      return
    }

    deleteQuizz([pendingDelete.id])
    setPendingDelete(null)
  }

  const handleDuplicate = () => {
    if (!pendingDuplicate) {
      return
    }

    const { id } = pendingDuplicate
    enqueue(
      [
        {
          key: { type: "duplicate", id },
          send: () => socket.emit(EVENTS.QUIZZ.DUPLICATE, id),
        },
      ],
      notify("manager:quizz.duplicated"),
    )
    setPendingDuplicate(null)
  }

  const handleArchived = (id: string, archived: boolean) =>
    enqueue(
      [
        {
          key: { type: "archive", id, archived },
          send: () => socket.emit(EVENTS.QUIZZ.SET_ARCHIVED, { id, archived }),
        },
      ],
      notify(
        archived
          ? "manager:quizz.archivedToast"
          : "manager:quizz.unarchivedToast",
      ),
    )

  const saveImport = (imported: Quizz) =>
    enqueue(
      [
        {
          key: { type: "import" },
          send: () => socket.emit(EVENTS.QUIZZ.SAVE, imported),
        },
      ],
      notify("manager:quizz.imported"),
    )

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
        const subject = file.name.replace(/\.csv$/i, "").trim() || file.name
        setImportPreview(prepareCsvImport(subject, text))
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

      saveImport(result.data)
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
    if (importPreview?.quizz) saveImport(importPreview.quizz)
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
