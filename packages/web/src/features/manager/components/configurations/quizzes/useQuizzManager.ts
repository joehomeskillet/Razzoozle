import { EVENTS } from "@razzoozle/common/constants"
import type { Question, Quizz, QuizzWithId } from "@razzoozle/common/types/game"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { wordMatcher } from "@razzoozle/web/utils/searchWords"
import { useNavigate } from "@tanstack/react-router"
import { type ChangeEvent, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"

import { type AckSummary, describeBatch, useAckQueue } from "../useAckQueue"
import { downloadQuizzJson } from "./downloadQuizzJson"
import {
  decodeQuizFile,
  importTitleValidator,
  prepareCsvImport,
  prepareJsonImport,
  type QuizzImportPreview,
} from "./importQuizzFile"
import { compareQuizzes, useQuizSort } from "./quizSort"

// Checked before the file is read, because parsing blocks the main thread.
// JSON: a saved quiz fits one socket frame (WS_MAX_HTTP_BUFFER_BYTES, 10.9 MB).
// The export's indentation multiplied our tracked questions by up to 2.65.
// CSV: a short row grows about twelvefold as a quiz question. 1 MB of them
// would exceed the frame and block an old phone for seconds.
const MAX_JSON_IMPORT_MB = 32
const MAX_CSV_IMPORT_MB = 0.25

const HAS_ASSIGNMENTS = "errors:assignments.hasAssignments"
const UNCERTAIN_SAVE_ERRORS = new Set([
  "errors:connection.timeout",
  "errors:connection.interrupted",
  "errors:connection.offline",
])

// The last sent import, while the server may have saved it without saying so.
// The same content is sent with the same ID, so the server answers instead of
// saving a second quiz. Outlives the dialog and the page, not a change of file.
let unconfirmedImport: { file: string; content: string; requestId: string } | null = null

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
  const { sortKey, setSortKey } = useQuizSort()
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
  const [importOpen, setImportOpen] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importReading, setImportReading] = useState(false)
  const [importSaving, setImportSaving] = useState(false)
  const importRead = useRef(0)
  const importReadingRef = useRef(false)
  const currentPreviewId = useRef(0)
  const previewFile = useRef("")
  const [importPreview, setImportPreview] = useState<QuizzImportPreview | null>(
    null,
  )
  const importConfirmed = useRef(false)

  // Live search + sort applied to both the active and archived sections.
  const { activeQuizz, archivedQuizz, archiveHits, hasMatches } = useMemo(() => {
    const matches = wordMatcher(search)
    const matchesSearch = (subject: string) => !matches || matches(subject)

    const sortFn = compareQuizzes(sortKey)
    const active = quizz
      .filter((q) => !q.archived && matchesSearch(q.subject))
      .sort(sortFn)
    const archived = quizz
      .filter((q) => q.archived && matchesSearch(q.subject))
      .sort(sortFn)

    return {
      activeQuizz: active,
      archivedQuizz: archived,
      archiveHits: matches ? archived.length : 0,
      hasMatches: active.length > 0 || archived.length > 0,
    }
  }, [quizz, search, sortKey])

  const notify = (successKey: string) => (summary: AckSummary) => {
    if (summary.error) toast.error(describeBatch(t, summary))
    else if (summary.ok > 1) toast.success(describeBatch(t, summary))
    else toast.success(t(successKey))
  }

  const deleteQuizz = (ids: string[], onDeleted?: (ids: string[]) => void) => {
    const succeeded: string[] = []
    // The queue keeps only the first failure. Keep the actionable reason even if it arrives later.
    let assignmentError: string | undefined
    enqueue(
      ids.map((id) => ({
        send: () => socket.emit(EVENTS.QUIZZ.DELETE, id),
        replies: {
          [EVENTS.QUIZZ.DELETE_SUCCESS]: (deleted) => {
            if (deleted.id !== id) return false
            succeeded.push(id)
            return true
          },
          [EVENTS.QUIZZ.ERROR]: (message) => {
            if (message === HAS_ASSIGNMENTS) assignmentError = message
            return message
          },
        },
      })),
      (summary) => {
        onDeleted?.(succeeded)
        const error = assignmentError ?? summary.error
        if (error) {
          const failed = quizz.filter(q => ids.includes(q.id) && !succeeded.includes(q.id))
          const reason = describeBatch(t, { ...summary, error })
          toast.error([reason, ...failed.map(q => q.subject)].join(" · "))
        } else notify("manager:quizz.deleted")(summary)
      },
    )
  }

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

  const handleBulkDelete = (ids: string[], onDeleted?: (ids: string[]) => void) => {
    deleteQuizz(ids, onDeleted)
    setBulkDeleteOpen(false)
  }

  const handleDelete = (onDeleted?: (ids: string[]) => void) => {
    if (!pendingDelete) {
      return
    }

    deleteQuizz([pendingDelete.id], onDeleted)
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

  const handleArchived = (id: string, archived: boolean, onRejected?: () => void) => {
    // Archive may wait behind another action. Restore is the double-click.
    if (!archived && actionLock.current) return onRejected?.()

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
      (summary) => {
        if (summary.error) onRejected?.()
        notify(archived ? "manager:quizz.archivedToast" : "manager:quizz.unarchivedToast")(summary)
      },
    )
    if (!archived) holdActions()
  }

  const saveImport = (
    imported: Quizz,
    requestId: string,
    content: string,
    previewId: number,
  ) =>
    enqueue(
      [
        {
          requestId,
          send: () => {
            unconfirmedImport = { file: previewFile.current, content, requestId }
            socket.emit(EVENTS.QUIZZ.SAVE, { ...imported, requestId })
          },
          // The queue drops replies that name another request.
          replies: { [EVENTS.QUIZZ.SAVE_SUCCESS]: () => true },
        },
      ],
      (summary) => {
        notify("manager:quizz.imported")(summary)
        const confirmed = !summary.error || !UNCERTAIN_SAVE_ERRORS.has(summary.error)
        if (confirmed && unconfirmedImport?.requestId === requestId) {
          unconfirmedImport = null
        }
        if (previewId !== currentPreviewId.current) return
        importConfirmed.current = false
        setImportSaving(false)
        if (!summary.error) dismissImportPreview()
      },
    )

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]

    if (!file) {
      return
    }

    e.target.value = ""
    if (importConfirmed.current) return
    const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv"
    const limit = isCsv ? MAX_CSV_IMPORT_MB : MAX_JSON_IMPORT_MB

    if (file.size > limit * 1024 * 1024) {
      setImportError(t("manager:quizz.importTooLarge", { limit }))

      return
    }

    const read = ++importRead.current
    importReadingRef.current = true
    setImportReading(true)
    const subject = file.name.replace(/\.(csv|json)$/i, "").trim() || file.name
    let text: string
    try {
      const buffer = await file.arrayBuffer()
      if (read !== importRead.current) return
      text = decodeQuizFile(buffer, isCsv)
    } catch {
      if (read === importRead.current) {
        importReadingRef.current = false
        setImportReading(false)
        setImportError(t("manager:quizz.readError"))
      }
      return
    }

    importReadingRef.current = false
    setImportReading(false)
    importConfirmed.current = false
    setImportSaving(false)
    currentPreviewId.current = read
    previewFile.current = `${file.name}:${file.size}`
    if (unconfirmedImport?.file !== previewFile.current) unconfirmedImport = null
    setImportError(null)
    setImportPreview(isCsv ? prepareCsvImport(subject, text) : prepareJsonImport(subject, text))
  }

  const setImportTitle = (subject: string) => {
    if (importConfirmed.current) return
    setImportPreview((preview) => preview && { ...preview, subject })
  }

  const dismissImportPreview = () => {
    if (importConfirmed.current) return
    // Ignore reads that finish after Escape or a new file selection.
    importRead.current++
    importReadingRef.current = false
    setImportReading(false)
    currentPreviewId.current = 0
    setImportOpen(false)
    setImportError(null)
    setImportPreview(null)
  }

  const confirmImport = (questions?: Question[]) => {
    const nextQuestions = Array.isArray(questions) ? questions : importPreview?.quizz?.questions
    const previewId = currentPreviewId.current
    if (
      !importPreview ||
      !nextQuestions?.length ||
      importConfirmed.current ||
      importReadingRef.current ||
      previewId === 0
    ) {
      return
    }
    const title = importTitleValidator.safeParse(importPreview.subject.trim())
    if (!title.success) return
    const imported: Quizz = {
      ...(importPreview.quizz ?? { subject: title.data, questions: nextQuestions }),
      subject: title.data,
      questions: nextQuestions,
    }
    const content = JSON.stringify(imported)
    const requestId = unconfirmedImport?.content === content ? unconfirmedImport.requestId : uuid()
    importConfirmed.current = true
    setImportSaving(true)
    setImportError(null)
    saveImport(imported, requestId, content, previewId)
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
    archiveHits,
    hasMatches,
    busy,
    handleExport,
    handleBulkDelete,
    handleDelete,
    handleDuplicate,
    handleArchived,
    handleImport,
    importOpen,
    setImportOpen,
    importError,
    importReading,
    importSaving,
    importPreview,
    setImportTitle,
    confirmImport,
    dismissImportPreview,
  }
}
