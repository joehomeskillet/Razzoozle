import { rowListClass } from "../../console/rowStyles"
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
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { mergeSubmissions } from "@razzoozle/web/features/manager/hooks/useManagerConfig"
import { CheckCircle2, Inbox, XCircle } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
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
  const { submissions, quizz: quizzList } = useConfig()
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus>("pending")
  const activeFilter = useRef<HTMLButtonElement>(null)
  const focusAfterReject = useRef(false)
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
      setFull((current) => mergeSubmissions(current, subs))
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
  // A draft whose card is gone (moderated elsewhere) must not keep blocking
  // the other cards' Edit buttons.
  const openDraftId = pending.some((s) => s.id === editingId) ? editingId : null
  // Same filter as the play list: an archived quiz never shows up there.
  const approvalTargets = quizzList.filter((quizz) => !quizz.archived)

  // Approve and reject leave a draft alone: only its own card could lose it,
  // and that card offers neither while the draft is open.
  const handleOpenApprove = (id: string) => () => {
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
    if (rejectingId === id) handleCancelReject()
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
    setRejectReason("")
    setRejectCategory("")
    setRejectingId((current) => (current === id ? null : id))
  }

  const handleCancelReject = () => {
    setRejectingId(null)
    setRejectReason("")
    setRejectCategory("")
  }

  useEffect(() => {
    if (!focusAfterReject.current) return
    focusAfterReject.current = false
    if (!document.activeElement || document.activeElement === document.body) {
      activeFilter.current?.focus()
    }
  }, [rejectingId, submissions])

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
        focusAfterReject.current = true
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
          />

          <SubmitLinkCard />
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4">
        <PageHeader
          title={t("manager:tabs.submissions")}
          subtitle={t("manager:submissions.intro")}
        />
      </div>

      {/* Status filter chips — switch the visible section between
          Offen / Angenommen / Abgelehnt. */}
      <div className="mb-3">
        <FilterGroup label={t("manager:submissions.statusFilter.label")}>
          {statusFilters.map((entry) => (
            <FilterPill
              key={entry.key}
              ref={statusFilter === entry.key ? activeFilter : undefined}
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
        <div
          className={`min-h-0 flex-1 ${rowListClass}`}
          ref={listMotion("submissions", visible.length)}
        >
          {visible.map((s) => (
            <SubmissionCard
              key={s.id}
              s={s}
              busy={busy}
              previewId={previewId}
              editingId={openDraftId}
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
              quizzList={approvalTargets}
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
        </div>
      )}
    </div>
  )
}

export default ConfigSubmissions
