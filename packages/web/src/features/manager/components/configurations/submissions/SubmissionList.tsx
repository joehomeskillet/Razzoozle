import { mathToPlain } from "@razzoozle/common/utils/mathText"
import type { Submission, SubmissionMeta } from "@razzoozle/common/types/submission"
import Button from "@razzoozle/web/components/Button"
import Checkbox from "@razzoozle/web/components/Checkbox"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import clsx from "clsx"
import { Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  rowBodyFocusState, rowDestructiveAction, rowHoverState, rowListClass,
  rowMetaClass, rowRestState, rowSelectedState, rowShellPadding, rowTitleClass,
} from "../../console/rowStyles"

export interface ReviewRow {
  entry: SubmissionMeta
  record?: Submission
  undo?: boolean
}

export const reviewTitle = ({ entry, record }: ReviewRow) => mathToPlain(
  (record?.question.type === "sentence-builder" && record.question.chunks?.join(" ")) || entry.question,
)

interface Props {
  rows: ReviewRow[]
  activeId?: string
  checked: ReadonlySet<string>
  busy: boolean
  onSelect: (_id: string) => void
  onToggle: (_id: string) => void
  onUndo: (_row: ReviewRow, _opener: HTMLElement) => void
  onDelete: (_row: ReviewRow, _opener: HTMLElement) => void
}

export function SubmissionList({ rows, activeId, checked, busy, onSelect, onToggle, onUndo, onDelete }: Props) {
  const { t, i18n } = useTranslation()
  const dates = new Intl.DateTimeFormat(i18n?.resolvedLanguage, { dateStyle: "short", timeStyle: "short" })
  const format = (value?: string) => value && Number.isFinite(Date.parse(value)) ? dates.format(new Date(value)) : ""
  return (
    <ul className={rowListClass}>
      {rows.map((row) => {
        const { entry, record, undo } = row
        const { id, status } = entry
        const type = record && (record.question.type ?? "choice")
        const title = reviewTitle(row)
        const target = record?.target
        const reason = record?.rejectionReason
        const date = format(status === "pending" ? entry.submittedAt : record?.decidedAt)
        const active = id === activeId
        const metaId = "submission-meta-" + id
        return (
          <li key={id} data-testid={"submission-row-" + id} className={clsx(
            rowShellPadding, "flex items-center gap-2",
            active ? rowSelectedState : rowRestState,
          )}>
            {!undo && <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
              <Checkbox data-testid={"submission-select-" + id} aria-label={t("manager:submissions.selectRow", { question: title })}
                checked={checked.has(id)} disabled={busy} onChange={() => onToggle(id)} />
            </label>}
            <div className="min-w-0 flex-1">
              {undo ? <p className={rowTitleClass}>{title}</p> : (
                <button type="button" id={"submission-open-" + id} aria-describedby={metaId} aria-current={active || undefined}
                  onClick={() => onSelect(id)}
                  className={clsx("block min-h-11 w-full rounded-lg text-left", rowTitleClass, rowBodyFocusState, !active && rowHoverState)}>
                  {title}
                </button>
              )}
              <p id={metaId} className={clsx(rowMetaClass, "wrap-anywhere")}>
                {status === "pending" ? [entry.submittedBy, type && t(TYPE_META_BY_ID[type]?.labelKey ?? "quizz:type.unknown"), date].filter(Boolean).join(" · ")
                  : undo ? t("manager:submissions.statusFilter." + status)
                    : <>
                      {status === "approved" && target?.kind === "quiz" && target.subject ? (
                        <a href={"/manager/quizz/" + encodeURIComponent(target.id)} className="text-brand-primary underline">
                          {target.subject}
                        </a>
                      ) : status === "approved" && target?.kind === "catalog" ? t("manager:submissions.editor.catalog")
                        : status === "rejected" && reason ? reason
                          : record?.targetDeleted ? t("manager:submissions.targetDeleted")
                            : status === "approved" && record && !target ? t("manager:submissions.targetNotRecorded")
                              : t("manager:submissions.statusFilter." + status)}
                      {date && " · " + date}
                    </>}
              </p>
            </div>
            {undo ? (
              <Button variant="ghost" size="sm" type="button" data-testid={"submission-undo-" + id} disabled={busy}
                onClick={(event) => onUndo(row, event.currentTarget)}>{t("manager:submissions.undo")}</Button>
            ) : status !== "pending" && (
              <Button variant="ghost" size="icon" type="button" disabled={busy}
                className={clsx("shrink-0 text-ink-muted", rowDestructiveAction)}
                aria-label={t("manager:submissions.delete")} title={t("manager:submissions.delete")}
                onClick={(event) => onDelete(row, event.currentTarget)}><Trash2 aria-hidden /></Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
