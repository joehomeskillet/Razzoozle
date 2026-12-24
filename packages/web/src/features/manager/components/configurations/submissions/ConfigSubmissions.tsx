import { EVENTS } from "@razzoozle/common/constants"
import type { SubmissionCategory } from "@razzoozle/common/constants"
import type {
  Submission,
  SubmissionStatus,
} from "@razzoozle/common/types/submission"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { EmptyState } from "@razzoozle/web/features/manager/components/console"
import { listContainerMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import { CheckCircle2, Filter, Inbox, XCircle } from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import { useCallback, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { type AckRequest, useAckQueue } from "../useAckQueue"
import { SubmissionCard } from "./SubmissionCard"
import { SubmitLinkCard } from "./SubmitLinkCard"

interface ModerationResult {
  id: string
  status: SubmissionStatus
  /** Set for an edit: the text the refreshed list must show. */
  question?: string
}

const ConfigSubmissions = () => {
  const { socket, isConnected } = useSocket()
  const selectTab = useSelectConsoleTab()
  const { submissions, quizz: quizzList } = useConfig()
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus>("pending")
  const [approvingId, setApprovingId] = useState<string | null>(null)
  const [approveToCatalog, setApproveToCatalog] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValue, setEditValue] = useState("")
  const [previewId, setPreviewId] = useState<string | null>(null)
  // WP-17 — moderator reject form: which card's reject panel is open + the
  // optional reason note and optional category override captured before confirm.
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState("")
  const [rejectCategory, setRejectCategory] = useState<SubmissionCategory | "">(
    "",
  )
  // Full submissions (with the complete question object) fetched over the
  // existing socket contract; the config-context list is meta-only (text).
  const [full, setFull] = useState<Submission[]>([])
  const { t } = useTranslation()
  const { busy, enqueue } = useAckQueue(
    EVENTS.MANAGER.SUBMISSION_ERROR,
    (message) => toast.error(t(message)),
  )
  const reducedMotion = useReducedMotion()

  // Request the full submissions on mount and after a reconnect; refresh after any moderation action
  // so a just-approved/rejected/edited question drops out of the preview cache.
  const requestFull = useCallback(() => {
    socket.emit(EVENTS.MANAGER.LIST_SUBMISSIONS)
  }, [socket])

  useEffect(() => {
    if (isConnected) requestFull()
  }, [isConnected, requestFull])

  useEvent(
    EVENTS.MANAGER.SUBMISSIONS_DATA,
    useCallback((subs: Submission[]) => {
      setFull(subs)
    }, []),
  )

  // Moderation has no reply of its own; the refreshed config shows the result.
  // Panels stay open until the server confirms, so a failure loses no input.
  const moderate = (
    expected: ModerationResult,
    send: () => void,
    onSuccess: () => void,
  ) => {
    if (busy) return
    const request: AckRequest = {
      send,
      replies: {
        [EVENTS.MANAGER.CONFIG]: (config) =>
          config.submissions.some(
            (s) =>
              s.id === expected.id &&
              s.status === expected.status &&
              (expected.question === undefined ||
                s.question === expected.question),
          ),
      },
    }
    enqueue([request], ({ error }) => {
      if (error) {
        toast.error(t(error))
        return
      }
      onSuccess()
      requestFull()
    })
  }

  const fullById = (id: string) => full.find((s) => s.id === id)?.question
  // WP-17 — the meta list (config-context) omits category/rejectionReason; read
  // them from the full SUBMISSIONS_DATA record for the rejected-card display.
  const recordById = (id: string) => full.find((s) => s.id === id)

  const pending = submissions.filter((s) => s.status === "pending")
  const approved = submissions.filter((s) => s.status === "approved")
  const rejected = submissions.filter((s) => s.status === "rejected")

  // Filter chips. Nav-badge stays = pending count (computed elsewhere); these
  // counts are purely the per-section totals shown next to each chip.
  const statusFilters: { key: SubmissionStatus; label: string; count: number }[] =
    [
      {
        key: "pending",
        label: t("manager:submissions.statusFilter.pending"),
        count: pending.length,
      },
      {
        key: "approved",
        label: t("manager:submissions.statusFilter.approved"),
        count: approved.length,
      },
      {
        key: "rejected",
        label: t("manager:submissions.statusFilter.rejected"),
        count: rejected.length,
      },
    ]

  const visible = submissions.filter((s) => s.status === statusFilter)

  const handleOpenApprove = (id: string) => () => {
    setEditingId(null)
    setApproveToCatalog(false)
    setApprovingId((current) => (current === id ? null : id))
  }

  const approve = (id: string, target: { quizzId: string } | { toCatalog: true }) =>
    moderate(
      { id, status: "approved" },
      () => socket.emit(EVENTS.MANAGER.APPROVE_SUBMISSION, { id, ...target }),
      () => {
        setApprovingId(null)
        setApproveToCatalog(false)
        setPreviewId(null)
        toast.success(t("manager:submissions.approved"))
      },
    )

  const handleApprove = (id: string, quizzId: string) => () =>
    approve(id, { quizzId })

  const handleApproveToCatalog = (id: string) => () =>
    approve(id, { toCatalog: true })

  const handleOpenEdit = (id: string, question: string) => () => {
    setApprovingId(null)
    setApproveToCatalog(false)

    if (editingId === id) {
      setEditingId(null)

      return
    }

    setEditingId(id)
    setEditValue(question)
  }

  const handleSaveEdit = (id: string) => () => {
    const trimmed = editValue.trim()

    if (!trimmed) {
      return
    }

    // The server validates the FULL questionValidator object, not a bare
    // string. The inline editor only changes the question TEXT, so merge the
    // edited text back into the complete question object (from SUBMISSIONS_DATA)
    // and emit that — otherwise inline edits fail server-side validation.
    const fullQuestion = fullById(id)

    if (!fullQuestion) {
      toast.error(t("errors:submission.notFound"))
      return
    }

    moderate(
      { id, status: "pending", question: trimmed },
      () =>
        socket.emit(EVENTS.MANAGER.EDIT_SUBMISSION, {
          id,
          question: { ...fullQuestion, question: trimmed },
        }),
      () => {
        setEditingId(null)
        toast.success(t("manager:submissions.edited"))
      },
    )
  }

  const handleCancelEdit = () => {
    setEditingId(null)
  }

  const handleOpenReject = (id: string) => () => {
    setApprovingId(null)
    setApproveToCatalog(false)
    setEditingId(null)
    setRejectReason("")
    setRejectCategory("")
    setRejectingId((current) => (current === id ? null : id))
  }

  const handleCancelReject = () => {
    setRejectingId(null)
    setRejectReason("")
    setRejectCategory("")
  }

  const handleReject = (id: string) => () => {
    const trimmed = rejectReason.trim()
    // WP-17 — only attach optional fields when set so an empty form never
    // overwrites a previously-recorded reason/category with a blank value.
    moderate(
      { id, status: "rejected" },
      () =>
        socket.emit(EVENTS.MANAGER.REJECT_SUBMISSION, {
          id,
          ...(trimmed ? { reason: trimmed } : {}),
          ...(rejectCategory ? { category: rejectCategory } : {}),
        }),
      () => {
        handleCancelReject()
        setPreviewId(null)
        toast.success(t("manager:submissions.rejected"))
      },
    )
  }

  const handleTogglePreview = (id: string) => () => {
    setPreviewId((current) => (current === id ? null : id))
  }

  // Nothing has ever been submitted — keep the original full-screen empty state.
  if (submissions.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <PageHeader
          title={t("manager:tabs.submissions")}
          subtitle={t("manager:submissions.intro")}
        />
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-4">
          <EmptyState
            icon={Inbox}
            headline={t("manager:submissions.emptyHeadline")}
            hint={t("manager:submissions.empty")}
            action={{
              label: t("manager:tabs.catalog"),
              onClick: () => selectTab("catalog"),
            }}
          />

          <SubmitLinkCard />
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex shrink-0 flex-col gap-3">
        <PageHeader
          title={t("manager:tabs.submissions")}
          subtitle={t("manager:submissions.intro")}
        />
      </div>

      {/* Status filter chips — switch the visible section between
          Offen / Angenommen / Abgelehnt. */}
      <div className="mb-3">
        <FilterGroup label={t("manager:submissions.statusFilter.label")}>
          <Filter className="size-4 text-[var(--ink-faint)]" aria-hidden />
          {statusFilters.map((entry) => (
            <FilterPill
              key={entry.key}
              active={statusFilter === entry.key}
              count={entry.count}
              onClick={() => {
                setStatusFilter(entry.key)
                setApprovingId(null)
                setEditingId(null)
                setPreviewId(null)
                setRejectingId(null)
              }}
            >
              {entry.label}
            </FilterPill>
          ))}
        </FilterGroup>
      </div>

      {visible.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-4">
          <EmptyState
            icon={
              statusFilter === "approved"
                ? CheckCircle2
                : statusFilter === "rejected"
                  ? XCircle
                  : Inbox
            }
            headline={t("manager:submissions.statusEmpty.headline")}
            hint={t("manager:submissions.statusEmpty.hint")}
          />

          {statusFilter === "pending" && <SubmitLinkCard />}
        </div>
      ) : (
        <motion.div
          className="min-h-0 flex-1 space-y-3 p-0.5"
          {...listContainerMotion(reducedMotion)}
        >
          {visible.map((s, index) => (
            <SubmissionCard
              key={s.id}
              s={s}
              index={index}
              reducedMotion={reducedMotion}
              busy={busy}
              previewId={previewId}
              editingId={editingId}
              editValue={editValue}
              setEditValue={setEditValue}
              approvingId={approvingId}
              approveToCatalog={approveToCatalog}
              setApproveToCatalog={setApproveToCatalog}
              rejectingId={rejectingId}
              rejectReason={rejectReason}
              setRejectReason={setRejectReason}
              rejectCategory={rejectCategory}
              setRejectCategory={setRejectCategory}
              quizzList={quizzList}
              fullById={fullById}
              recordById={recordById}
              handleOpenApprove={handleOpenApprove}
              handleApprove={handleApprove}
              handleApproveToCatalog={handleApproveToCatalog}
              handleOpenEdit={handleOpenEdit}
              handleSaveEdit={handleSaveEdit}
              handleCancelEdit={handleCancelEdit}
              handleOpenReject={handleOpenReject}
              handleCancelReject={handleCancelReject}
              handleReject={handleReject}
              handleTogglePreview={handleTogglePreview}
            />
          ))}

          {statusFilter === "pending" && <SubmitLinkCard />}
        </motion.div>
      )}
    </div>
  )
}

export default ConfigSubmissions
