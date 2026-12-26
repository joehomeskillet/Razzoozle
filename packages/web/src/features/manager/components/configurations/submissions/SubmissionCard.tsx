import { SUBMISSION_CATEGORIES } from "@razzoozle/common/constants"
import type { SubmissionCategory } from "@razzoozle/common/constants"
import type { Question, QuizzMeta } from "@razzoozle/common/types/game"
import type {
  Submission,
  SubmissionMeta,
} from "@razzoozle/common/types/submission"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Checkbox from "@razzoozle/web/components/Checkbox"
import Input from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import {
  rowRestState,
  rowShellBase,
  rowShellDensity,
} from "@razzoozle/web/features/manager/components/console"
import clsx from "clsx"
import { ChevronDown } from "lucide-react"
import { type Dispatch, type SetStateAction, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { formatDate } from "./formatDate"
import { QuestionPreview } from "./QuestionPreview"
import { StatusBadge } from "./StatusBadge"

interface SubmissionCardProps {
  s: SubmissionMeta
  /** A moderation request is waiting for the server. */
  busy: boolean
  previewId: string | null
  editingId: string | null
  editValue: string
  setEditValue: Dispatch<SetStateAction<string>>
  approvingId: string | null
  approveToCatalog: boolean
  setApproveToCatalog: Dispatch<SetStateAction<boolean>>
  rejectingId: string | null
  rejectReason: string
  setRejectReason: Dispatch<SetStateAction<string>>
  rejectCategory: SubmissionCategory | ""
  setRejectCategory: Dispatch<SetStateAction<SubmissionCategory | "">>
  quizzList: QuizzMeta[]
  fullById: (id: string) => Question | undefined
  recordById: (id: string) => Submission | undefined
  handleOpenApprove: (id: string) => () => void
  handleApprove: (id: string, quizzId: string) => () => void
  handleApproveToCatalog: (id: string) => () => void
  handleOpenEdit: (id: string, question: string) => () => void
  handleSaveEdit: (id: string) => () => void
  handleCancelEdit: () => void
  handleOpenReject: (id: string) => () => void
  handleCancelReject: () => void
  handleReject: (id: string) => () => void
  handleTogglePreview: (id: string) => () => void
}

const SubmissionCard = ({
  s,
  busy,
  previewId,
  editingId,
  editValue,
  setEditValue,
  approvingId,
  approveToCatalog,
  setApproveToCatalog,
  rejectingId,
  rejectReason,
  setRejectReason,
  rejectCategory,
  setRejectCategory,
  quizzList,
  fullById,
  recordById,
  handleOpenApprove,
  handleApprove,
  handleApproveToCatalog,
  handleOpenEdit,
  handleSaveEdit,
  handleCancelEdit,
  handleOpenReject,
  handleCancelReject,
  handleReject,
  handleTogglePreview,
}: SubmissionCardProps) => {
  const { t, i18n } = useTranslation()

  const previewOpen = previewId === s.id
  const fullQuestion = fullById(s.id)
  const isPending = s.status === "pending"
  // While a draft is open, only preview, save and cancel act on this card.
  const isEditing = isPending && editingId === s.id

  // A closing form takes its focused button along: go back to the one that opened it.
  const openForm = isEditing ? "edit" : isPending && rejectingId === s.id ? "reject" : null
  const lastForm = useRef(openForm)
  const editRef = useRef<HTMLButtonElement>(null)
  const rejectRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const closed = lastForm.current
    lastForm.current = openForm
    if (openForm || !closed) return
    const active = document.activeElement
    if (active && active !== document.body) return
    ;(closed === "edit" ? editRef : rejectRef).current?.focus()
  }, [openForm])

  return (
    <div
      className={clsx(
        rowShellBase,
        rowShellDensity.default,
        rowRestState,
      )}
    >
      {!isPending &&
        (() => {
          const rejRecord = recordById(s.id)

          return (
            <div className="mb-2 space-y-1.5">
              <StatusBadge status={s.status} />
              {/* WP-17 — surface the moderator note on rejected cards. */}
              {s.status === "rejected" && rejRecord?.rejectionReason && (
                <p className="text-sm text-[var(--ink)]">
                  {t("manager:submissions.rejectedBecause", { reason: rejRecord?.rejectionReason })}
                </p>
              )}
            </div>
          )
        })()}

      {isEditing ? (
        <Input
          autoFocus
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          variant="sm"
          className="min-h-11 w-full rounded-lg"
          aria-label={t("manager:submissions.edit")}
        />
      ) : (
        <p className="line-clamp-2 font-semibold text-[var(--ink)]">{s.question}</p>
      )}

      <p className="mt-1 text-sm text-[var(--ink-subtle)]">
        {t("manager:submissions.submittedBy", {
          name: s.submittedBy,
        })}
        {" · "}
        {t("manager:submissions.submittedAt", {
          date: formatDate(s.submittedAt, i18n?.language),
        })}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {isPending && !isEditing && (
          <>
            <Button
              variant="primary"
              size="sm"
              className="min-h-11"
              onClick={handleOpenApprove(s.id)}
              aria-expanded={approvingId === s.id}
            >
              {t("manager:submissions.approve")}
            </Button>

            <Button
              ref={editRef}
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={handleOpenEdit(s.id, s.question)}
              // One draft at a time: another card's Edit would replace it.
              disabled={editingId !== null}
            >
              {t("manager:submissions.edit")}
            </Button>
          </>
        )}

        <Button
          variant="ghost"
          size="sm"
          className="min-h-11"
          onClick={handleTogglePreview(s.id)}
          aria-expanded={previewOpen}
          classNameContent="gap-1.5"
        >
          {previewOpen
            ? t("manager:submissions.hidePreview")
            : t("manager:submissions.preview")}
          <ChevronDown
            className={clsx(
              "size-4 transition-transform",
              previewOpen && "rotate-180",
            )}
            aria-hidden
          />
        </Button>

        {isEditing && (
          <>
            <Button
              variant="primary"
              size="sm"
              className="min-h-11"
              disabled={busy}
              onClick={handleSaveEdit(s.id)}
            >
              {t("common:save")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={handleCancelEdit}
            >
              {t("common:cancel")}
            </Button>
          </>
        )}

        {isPending && !isEditing && rejectingId !== s.id && (
          <Button
            ref={rejectRef}
            variant="danger"
            size="sm"
            className="min-h-11"
            onClick={handleOpenReject(s.id)}
            aria-expanded={false}
          >
            {t("manager:submissions.reject")}
          </Button>
        )}
      </div>

      {previewOpen &&
        (fullQuestion ? (
          <QuestionPreview question={fullQuestion} />
        ) : (
          <p className="mt-3 rounded-lg bg-[var(--surface-2)] p-3 text-sm text-[var(--ink-subtle)]">
            {t("manager:submissions.previewLabels.loading")}
          </p>
        ))}

      {isPending && approvingId === s.id && (
        <div className="mt-3 space-y-2 rounded-lg bg-[var(--surface-2)] p-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--ink-muted)]">
            <Checkbox
              checked={approveToCatalog}
              onChange={(event) => setApproveToCatalog(event.target.checked)}
            />
            <span>{t("manager:catalog.approveToCatalog")}</span>
          </label>
          <p className="text-sm text-[var(--ink-subtle)]">
            {t("manager:catalog.approveToCatalogHint")}
          </p>
          {!approveToCatalog && (
            <p className="text-xs font-semibold tracking-wide text-[var(--ink-subtle)] uppercase">
              {t("manager:submissions.selectQuizz")}
            </p>
          )}
          {approveToCatalog ? (
            <Button
              variant="primary"
              size="sm"
              type="button"
              className="min-h-11 w-full p-3 font-medium"
              disabled={busy}
              onClick={handleApproveToCatalog(s.id)}
            >
              {t("manager:catalog.saveToCatalog")}
            </Button>
          ) : quizzList.length === 0 ? (
            <p className="text-sm text-[var(--ink-subtle)]">
              {t("manager:quizz.notFound")}
            </p>
          ) : (
            quizzList.map((quizz) => (
              <Button
                key={quizz.id}
                variant="secondary"
                size="sm"
                type="button"
                className="h-auto min-h-11 w-full p-3 font-medium"
                classNameContent="w-full justify-start"
                disabled={busy}
                onClick={handleApprove(s.id, quizz.id)}
              >
                <span className="min-w-0 text-left break-words text-[var(--ink)]">
                  {quizz.subject}
                </span>
              </Button>
            ))
          )}
        </div>
      )}

      {/* WP-17 — inline reject form: optional reason note + optional
          category override, then a confirm dialog. */}
      {isPending && rejectingId === s.id && (
        <div className="mt-3 space-y-3 rounded-lg bg-[var(--surface-2)] p-3">
          <div className="space-y-1.5">
            <label
              htmlFor={`reject-reason-${s.id}`}
              className="text-xs font-semibold tracking-wide text-[var(--ink-subtle)] uppercase"
            >
              {t("manager:submissions.rejectReason.label")}
            </label>
            <textarea
              autoFocus
              id={`reject-reason-${s.id}`}
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              rows={2}
              maxLength={500}
              placeholder={t("manager:submissions.rejectReason.placeholder")}
              className="w-full resize-y rounded-lg bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] outline-1 -outline-offset-1 outline-[var(--line)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`reject-category-${s.id}`}
              className="text-xs font-semibold tracking-wide text-[var(--ink-subtle)] uppercase"
            >
              {t("manager:submissions.category.label")}
            </label>
            <Select
              id={`reject-category-${s.id}`}
              value={rejectCategory}
              onChange={(event) =>
                setRejectCategory(event.target.value as SubmissionCategory | "")
              }
              className="text-sm"
            >
              <option value="">—</option>
              {SUBMISSION_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t(`manager:submissions.category.${cat}`, {
                    defaultValue: cat,
                  })}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-wrap gap-2">
            <AlertDialog
              trigger={
                <Button
                  variant="danger"
                  size="sm"
                  className="min-h-11"
                  disabled={busy}
                >
                  {t("manager:submissions.reject")}
                </Button>
              }
              title={t("manager:submissions.reject")}
              description={t("manager:submissions.confirmReject")}
              confirmLabel={t("manager:submissions.reject")}
              onConfirm={handleReject(s.id)}
            />
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={handleCancelReject}
            >
              {t("common:cancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export { SubmissionCard }
