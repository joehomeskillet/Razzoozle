import * as RadixDialog from "@radix-ui/react-dialog"
import Button from "@razzoozle/web/components/Button"
import { Segmented } from "@razzoozle/web/components/ui/Segmented"
import {
  RESULT_MODAL_TITLE_ID,
  type ResultViewProps,
} from "@razzoozle/web/features/manager/components/ResultModal"
import ResultExportMenu from "@razzoozle/web/features/manager/components/results/ResultExportMenu"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import { formatMoment } from "@razzoozle/web/utils/formatWhen"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { useTranslation } from "react-i18next"

const ResultModalHeader = ({ view, onViewChange, onShare }: ResultViewProps) => {
  const { result, questionIndex, total, goNext, goPrev } = useResultModal()
  const { t, i18n } = useTranslation()

  return (
    // Title and close button share the first row, the toolbar gets its own row.
    // Same order in the DOM and on screen, so the focus never jumps back up.
    <div className="flex shrink-0 flex-wrap items-start gap-x-3 gap-y-2 border-b border-line px-5 pt-3 pb-2">
      <div className="min-w-0 flex-1 pt-2">
        <RadixDialog.Title asChild>
          <h2
            id={RESULT_MODAL_TITLE_ID}
            className="text-xl font-bold wrap-anywhere hyphens-auto text-ink max-sm:line-clamp-2 sm:truncate"
          >
            {result.subject}
          </h2>
        </RadixDialog.Title>
        <p className="text-sm text-ink-subtle">{formatMoment(result.date, i18n?.language)}</p>
      </div>
      {/* Radix Close closes the dialog (→ onOpenChange → onClose); no manual
          onClick needed. */}
      <RadixDialog.Close asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("manager:result.aria.close")}
          className="-mr-3 shrink-0"
        >
          <X aria-hidden />
        </Button>
      </RadixDialog.Close>
      <div className="basis-full" />
      {total > 0 && (
        <div className="mr-auto flex flex-wrap items-center gap-2">
          <Segmented
            label={t("manager:tabs.results")}
            hideLabel
            value={view}
            options={[
              { value: "fragen", label: t("manager:resultView.byQuestion") },
              { value: "personen", label: t("manager:resultView.byPerson") },
            ]}
            onChange={onViewChange}
          />
          {/* Whitespace-nowrap keeps the "1 von 5" counter on one line; the
              separator string already carries its own spaces, so we don't add
              extra ones. */}
          {view === "fragen" && (
            <span className="text-sm whitespace-nowrap text-ink-medium tabular-nums">
              {questionIndex + 1}
              {t("manager:result.paginationOf")}
              {total}
            </span>
          )}
        </div>
      )}
      <div className="flex items-center gap-2 max-sm:w-full sm:ml-auto">
        <Button type="button" variant="secondary" size="sm" className="rounded-sm" onClick={onShare}>
          {t("manager:resultView.share")}
        </Button>
        <ResultExportMenu />
        {/* aria-disabled, not disabled: a disabled button drops the focus when
            it is used to reach the first or last question. goPrev and goNext
            already stop there. */}
        {total > 0 && view === "fragen" && (
          <div className="flex max-sm:ml-auto">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("manager:result.aria.prevQuestion")}
              aria-disabled={questionIndex === 0}
              onClick={goPrev}
              className="aria-disabled:opacity-60"
            >
              <ChevronLeft aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("manager:result.aria.nextQuestion")}
              aria-disabled={questionIndex === total - 1}
              onClick={goNext}
              className="aria-disabled:opacity-60"
            >
              <ChevronRight aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

export default ResultModalHeader
