import type { ReactNode, Ref } from "react"
import { RichText } from "@razzoozle/web/components/RichText"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import { useTranslation } from "react-i18next"
import { CoverImage, StatusMark, WorkspaceDetail, type WorkspaceDetailProps } from "../../console/workspace"
import { reviewCategory, reviewCover, reviewDates, reviewQuestion, reviewTitle, type ReviewRow } from "./SubmissionList"
import { SubmissionQuestionView } from "./SubmissionQuestionView"

interface Props {
  row?: ReviewRow
  count: number
  selectionSummary?: string
  previewError?: ReactNode
  actions: ReactNode
  region: Ref<HTMLElement>
}

export function SubmissionDetail({ row, count, selectionSummary, previewError, actions, region }: Props) {
  const { t, i18n } = useTranslation()
  const record = row?.record
  const title = count ? t("manager:bulk.selected", { count }) : row ? reviewTitle(row) : ""
  const question = row && !count ? reviewQuestion(row) : undefined
  const type = record?.question.type ?? "choice"
  const category = reviewCategory(record, t)
  const facts: NonNullable<WorkspaceDetailProps["facts"]>[number][] = []
  if (row && !count) {
    const formatDate = reviewDates(i18n?.resolvedLanguage)
    const submitted = formatDate(row.entry.submittedAt)
    const decided = formatDate(record?.decidedAt)
    const pending = row.entry.status === "pending"
    if (submitted) facts.push({ label: t("manager:submissions.submittedOn"), value: submitted })
    if (!pending && decided) facts.push({ label: t("manager:submissions.decidedOn"), value: decided })
    if (row.entry.submittedBy) facts.push({
      label: t(pending ? "manager:submissions.editor.gameName" : "manager:submissions.submittedBy"),
      value: <>
        <span>{row.entry.submittedBy}</span>
        {pending && <p className="mt-1 font-normal text-ink-subtle">{t("manager:submissions.editor.gameNameHint")}</p>}
      </>,
    })
  }
  return (
    <section ref={region} tabIndex={-1} aria-label={title} data-testid="submission-detail">
      <WorkspaceDetail title={question ? <RichText text={question} plainFallback /> : title}
        cover={row && !count && <div className="relative flex h-36 items-center overflow-hidden *:rounded-none">
          <CoverImage src={reviewCover(row)} motif="classic" />
          {category && <div className="absolute bottom-2 left-2"><StatusMark>{category}</StatusMark></div>}
        </div>}
        eyebrow={row && !count && <div className="flex flex-wrap gap-2">
          {record && <StatusMark>{t(TYPE_META_BY_ID[type]?.labelKey ?? "quizz:type.unknown")}</StatusMark>}
          <StatusMark>{t("manager:submissions.statusFilter." + row.entry.status)}</StatusMark>
        </div>}
        meta={count ? selectionSummary : undefined}
        facts={facts}
        extraActions={actions && <div className="w-full" data-testid="submission-actions">{actions}</div>}>
        {row && !count && (record ? <SubmissionQuestionView question={record.question} showQuestion={record.question.question !== question} />
          : previewError ?? <p role="status" className="text-ink-subtle">{t("manager:submissions.previewLabels.loading")}</p>)}
      </WorkspaceDetail>
    </section>
  )
}
