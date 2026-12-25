import { EVENTS } from "@razzoozle/common/constants"
import type { Quizz, QuizzWithId } from "@razzoozle/common/types/game"
import { quizzValidator } from "@razzoozle/common/validators/quizz"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useNavigate } from "@tanstack/react-router"
import { type ChangeEvent, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { type AckSummary, describeBatch, useAckQueue } from "../useAckQueue"
import { downloadQuizzJson } from "./downloadQuizzJson"
import { prepareCsvImport, type CsvImportPreview } from "./importQuizzFile"
import type { SortKey } from "./types"

// Checked before the file is read, because parsing blocks the main thread.
// JSON: a saved quiz fits one socket frame (WS_MAX_HTTP_BUFFER_BYTES, 10.9 MB).
// The export's indentation multiplied our tracked questions by up to 2.65.
// CSV: a short row grows about twelvefold as a quiz question. 1 MB of them
// would exceed the frame and block an old phone for seconds.
const MAX_JSON_IMPORT_MB = 32
const MAX_CSV_IMPORT_MB = 0.25

export const useQuizzManager = () => {
  const { quizz } = useConfig()
  const { socket } = useSocket()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { t } = useTranslation()
  const { busy, enqueue } = useAckQueue(EVENTS.QUIZZ.ERROR, (message) =>
    toast.error(t(message)),
  )
  // `busy` flips only after a render. A second click in the same turn still
  // sees the old value, so the lock is armed as soon as a request is accepted.
  const actionLock = useRef(false)
  actionLock.current = busy
  const holdActions = () => {
    if (socket.connected) actionLock.current = true
  }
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

  const notify = (successKey: string) => (summary: AckSummary) => {
    if (summary.error) toast.error(describeBatch(t, summary))
    else if (summary.ok > 1) toast.success(describeBatch(t, summary))
    else toast.success(t(successKey))
  }

  const deleteQuizz = (ids: string[]) =>
    enqueue(
      ids.map((id) => ({
        send: () => socket.emit(EVENTS.QUIZZ.DELETE, id),
        replies: {
          [EVENTS.QUIZZ.DELETE_SUCCESS]: (deleted) => deleted.id === id,
        },
      })),
      notify("manager:quizz.deleted"),
    )

  const handleExport = (id: string) => {
    if (actionLock.current) return

    let exported: QuizzWithId | null = null
    enqueue(
      [
        {
          send: () => socket.emit(EVENTS.QUIZZ.GET, id),
          replies: {
            [EVENTS.QUIZZ.DATA]: (data) => {
              if (data.id !== id) return false
              exported = data
              return true
            },
          },
        },
      ],
      (summary) => {
        if (!summary.error && exported) downloadQuizzJson(exported)
        notify("manager:quizz.exported")(summary)
      },
    )
    holdActions()
  }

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
          send: () => socket.emit(EVENTS.QUIZZ.DUPLICATE, id),
          replies: {
            [EVENTS.QUIZZ.DUPLICATE_SUCCESS]: ({ sourceId }) => sourceId === id,
          },
        },
      ],
      notify("manager:quizz.duplicated"),
    )
    setPendingDuplicate(null)
  }

  const handleArchived = (id: string, archived: boolean) => {
    // Archive may wait behind another action. Restore is the double-click.
    if (!archived && actionLock.current) return

    enqueue(
      [
        {
          send: () => socket.emit(EVENTS.QUIZZ.SET_ARCHIVED, { id, archived }),
          // No reply of its own; the refreshed config carries the flag.
          replies: {
            [EVENTS.MANAGER.CONFIG]: (config) =>
              config.quizz.some(
                (item) =>
                  item.id === id && Boolean(item.archived) === archived,
              ),
          },
        },
      ],
      notify(
        archived
          ? "manager:quizz.archivedToast"
          : "manager:quizz.unarchivedToast",
      ),
    )
    if (!archived) holdActions()
  }

  const saveImport = (imported: Quizz) =>
    enqueue(
      [
        {
          // Never repeated, so it needs no requestId and no place in the
          // server's limited replay cache.
          send: () => socket.emit(EVENTS.QUIZZ.SAVE, imported),
          replies: { [EVENTS.QUIZZ.SAVE_SUCCESS]: () => true },
        },
      ],
      notify("manager:quizz.imported"),
    )

  const handleImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]

    if (!file) {
      return
    }

    e.target.value = ""
    const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv"
    const limit = isCsv ? MAX_CSV_IMPORT_MB : MAX_JSON_IMPORT_MB

    if (file.size > limit * 1024 * 1024) {
      toast.error(t("manager:quizz.importTooLarge", { limit }))

      return
    }

    const reader = new FileReader()

    reader.onload = (event) => {
      const text = event.target?.result as string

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
        const [{ message: key, path }] = result.error.issues
        const message = t([key, "manager:quizz.invalidJson"])
        toast.error(
          path[0] === "questions" && typeof path[1] === "number"
            ? t("quizz:editor.slideError", { index: path[1] + 1, message })
            : message,
        )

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
    busy,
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
