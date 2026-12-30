import type { ReactNode, Ref } from "react"
import { SUBMISSION_CATEGORIES } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import { useTranslation } from "react-i18next"
import { reviewTitle, type ReviewRow } from "./SubmissionList"
import { SubmissionQuestionView } from "./SubmissionQuestionView"

interface Props {
  row?: ReviewRow
  count: number
  actions: ReactNode
  heading: Ref<HTMLHeadingElement>
  onBack: () => void
}

export function SubmissionDetail({ row, count, actions, heading, onBack }: Props) {
  const { t } = useTranslation()
  const record = row?.record
  const title = count ? t("manager:bulk.selected", { count }) : row && reviewTitle(row)
  return (
    <section data-testid="submission-detail" aria-labelledby="submission-detail-title" className="min-w-0 space-y-3">
      <Button type="button" variant="ghost" className="md:hidden" onClick={onBack}>{t("common:back")}</Button>
      {title && <h2 ref={heading} id="submission-detail-title" tabIndex={-1}
        className={(count ? "" : "sr-only ") + "text-base font-semibold wrap-anywhere text-ink"}>{title}</h2>}
      <div className="flex flex-wrap items-center gap-2" data-testid="submission-actions">{actions}</div>
      {row && !count && (record ? (
        <>
          <dl className="grid gap-2 border-b border-line pb-3 text-base sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="font-semibold text-ink">{t("manager:submissions.editor.gameName")}</dt>
              <dd className="wrap-anywhere text-ink">{record.submittedBy || "–"}</dd>
              <dd className="text-sm text-ink-subtle">{t("manager:submissions.editor.gameNameHint")}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-semibold text-ink">{t("manager:submissions.category.label")}</dt>
              <dd className="wrap-anywhere text-ink">{record.category
                ? SUBMISSION_CATEGORIES.includes(record.category) ? t("manager:submissions.category." + record.category) : record.category
                : t("manager:submissions.editor.noCategory")}</dd>
            </div>
          </dl>
          <SubmissionQuestionView question={record.question} />
        </>
      ) : <p role="status" className="text-ink-subtle">{t("manager:submissions.previewLabels.loading")}</p>)}
    </section>
  )
}
