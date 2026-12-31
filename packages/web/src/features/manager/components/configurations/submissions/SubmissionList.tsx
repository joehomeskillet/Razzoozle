import { SUBMISSION_CATEGORIES, type SubmissionCategory } from "@razzoozle/common/constants"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import type { Submission, SubmissionMeta } from "@razzoozle/common/types/submission"
import Button from "@razzoozle/web/components/Button"
import Checkbox from "@razzoozle/web/components/Checkbox"
import { quizCoverUrl } from "@razzoozle/web/features/characters/art/cover"
import type { TFunction } from "i18next"
import { ChevronRight, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import ListRow from "../../console/ListRow"
import { CoverImage, WorkspaceList } from "../../console/workspace"

export interface ReviewRow {
  entry: SubmissionMeta
  record?: Submission
  undo?: boolean
}

export const reviewQuestion = ({ entry, record }: ReviewRow) =>
  (record?.question.type === "sentence-builder" && record.question.chunks?.join(" ")) || entry.question

export const reviewTitle = (row: ReviewRow) => mathToPlain(reviewQuestion(row))

export const reviewCategory = (record: Submission | undefined, t: TFunction) => {
  const category = record?.category
  return category && (SUBMISSION_CATEGORIES.includes(category) ? t("manager:submissions.category." + category) : category)
}

const motifs: Partial<Record<SubmissionCategory, string>> = {
  science: "rz:lab", history: "rz:history", geography: "rz:geometry", technology: "rz:computer",
}

export const reviewCover = ({ entry, record }: ReviewRow) =>
  quizCoverUrl(entry.id, record?.category && motifs[record.category])

export function reviewDates(language?: string) {
  const formatter = new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" })
  return (value?: string) => value && Number.isFinite(Date.parse(value)) ? formatter.format(new Date(value)) : ""
}

interface Props {
  rows: ReviewRow[]
  activeId?: string
  checked: ReadonlySet<string>
  busy: boolean
  bulkMode: boolean
  onSelect: (_id: string, _trigger: HTMLButtonElement) => void
  onToggle: (_id: string) => void
  onUndo: (_row: ReviewRow, _opener: HTMLElement) => void
  onDelete: (_row: ReviewRow, _opener: HTMLElement) => void
}

export function SubmissionList({ rows, activeId, checked, busy, bulkMode, onSelect, onToggle, onUndo, onDelete }: Props) {
  const { t, i18n } = useTranslation()
  const formatDate = reviewDates(i18n?.resolvedLanguage)
  return (
    <WorkspaceList label={t("manager:tabs.submissions")}>
      {rows.map((row) => {
        const { entry, record, undo } = row
        const { id, status } = entry
        const title = reviewTitle(row)
        const target = record?.target
        // Day and time stay on one line.
        const date = formatDate(status === "pending" ? entry.submittedAt : record?.decidedAt).replaceAll(" ", "\u00a0")
        const metaId = "submission-meta-" + id
        const linkId = "submission-target-" + id
        const outcome =
          status === "approved" && target?.kind === "quiz" && target.subject ? target.subject
            : status === "approved" && target?.kind === "catalog" ? t("manager:submissions.editor.catalog")
              : status === "rejected" && record?.rejectionReason ? record.rejectionReason
                : record?.targetDeleted ? t("manager:submissions.targetDeleted")
                  : status === "approved" && record && !target ? t("manager:submissions.targetNotRecorded")
                    : t("manager:submissions.statusFilter." + status)
        const quizLink = status === "approved" && target?.kind === "quiz" && target.subject && !undo
          ? <a id={linkId} href={"/manager/quizz/" + encodeURIComponent(target.id)} className="text-sm text-brand-primary underline decoration-2 underline-offset-4">
              {target.subject}
            </a>
          : undefined
        const meta = (status === "pending"
          ? [reviewCategory(record, t), entry.submittedBy, date]
          : [undo || quizLink ? t("manager:submissions.statusFilter." + status) : outcome, date]).filter(Boolean).join(" · ")
        return (
          <div key={id} data-testid={"submission-row-" + id}>
            <ListRow title={title} className="workspace-row" selected={id === activeId}
              meta={meta ? <span id={metaId}>{meta}</span> : undefined}
              choice={undo ? undefined : {
                id: "submission-open-" + id, "aria-label": title, "aria-current": id === activeId || undefined,
                "aria-describedby": [meta && metaId, quizLink && linkId].filter(Boolean).join(" ") || undefined,
                tabIndex: -1, workspace: {
                  cover: <CoverImage src={reviewCover(row)} motif="classic" />,
                  wrapTitle: true, unselectedMark: <ChevronRight className="size-4" />,
                },
                onClick: (event) => onSelect(id, event.currentTarget),
              }}
              selection={bulkMode && !undo && <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
                <Checkbox data-testid={"submission-select-" + id} aria-label={t("manager:submissions.selectRow", { question: title })}
                  checked={checked.has(id)} disabled={busy} onChange={() => onToggle(id)} />
              </label>}
              actions={!undo && status !== "pending" ? [{
                key: "delete", icon: Trash2, label: t("manager:submissions.delete"), disabled: busy, destructive: true,
                onClick: (event) => { if (event?.currentTarget instanceof HTMLElement) onDelete(row, event.currentTarget) },
              }] : undefined}
              overflow={undo && <Button variant="ghost" size="sm" type="button" data-testid={"submission-undo-" + id}
                className="rounded-sm underline decoration-2 underline-offset-4" disabled={busy}
                onClick={(event) => onUndo(row, event.currentTarget)}>{t("manager:submissions.undo")}</Button>}
              footer={quizLink} />
          </div>
        )
      })}
    </WorkspaceList>
  )
}
