import * as RadixDialog from "@radix-ui/react-dialog"
import Button from "@razzoozle/web/components/Button"
import { RESULT_MODAL_TITLE_ID } from "@razzoozle/web/features/manager/components/ResultModal"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import {
  exportQuestionsCsv,
  exportResultCsv,
  exportResultJson,
  type QuestionsCsvLabels,
} from "@razzoozle/web/features/manager/utils/resultExport"
import { ChevronLeft, ChevronRight, Download, FileJson, FileText, X } from "lucide-react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const ResultModalHeader = () => {
  const { result, questionIndex, total, goNext, goPrev, displayName, showNames, playerAwards } =
    useResultModal()
  const { t } = useTranslation()

  // Dependency-free CSV export of the final ranking (rank, player, points),
  // built client-side from the already-loaded GameResult. `displayName` honours
  // the anonymise toggle, so masked names export as "Spieler N".
  const handleExportCsv = () => {
    exportResultCsv(
      result,
      {
        rank: t("manager:result.table.rank", { defaultValue: "Rang" }),
        player: t("manager:result.table.player"),
        points: t("manager:result.table.points"),
        flowerBattle: {
          team: t("game:teams.teamLeaderboard"),
          growth: t("game:flowerBattlePlayerStatus.growthLabel"),
          name: (teamId) => t(`game:flowerBattle.teams.${teamId}`, { defaultValue: teamId }),
        },
        ...(playerAwards.some(({ playerIndex }) => playerIndex !== undefined) && {
          awards: { title: t("game:recap.awardsTitle"), entries: playerAwards },
        }),
      },
      displayName,
    )

    toast.success(t("manager:result.export.done"))
  }

  const handleExportJson = () => {
    exportResultJson(result, displayName, showNames)
    toast.success(t("manager:result.export.done"))
  }

  // Export per-question per-player answers as CSV.
  const handleExportQuestionsCsv = () => {
    const labels: QuestionsCsvLabels = {
      questionNo: t("manager:result.table.questionNo"),
      question: t("manager:result.table.question", { defaultValue: "Frage" }),
      player: t("manager:result.table.player"),
      answer: t("manager:result.table.answer"),
      correct: t("manager:result.table.correctIncorrect", {
        defaultValue: "Korrekt",
      }),
      responseMs: t("manager:result.table.responseMs", {
        defaultValue: "Antwortzeit (ms)",
      }),
      yes: t("manager:result.table.yes", { defaultValue: "Ja" }),
      no: t("manager:result.table.no", { defaultValue: "Nein" }),
    }

    exportQuestionsCsv(result, labels, displayName, t)
    toast.success(t("manager:result.export.done"))
  }

  return (
    // Title and close button share the first row, the toolbar gets its own row.
    // Same order in the DOM and on screen, so the focus never jumps back up.
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 border-b border-line px-5 pt-3 pb-1">
      <RadixDialog.Title asChild>
        <h2
          id={RESULT_MODAL_TITLE_ID}
          className="min-w-0 flex-1 text-lg font-semibold wrap-anywhere hyphens-auto text-ink max-sm:line-clamp-2 sm:truncate"
        >
          {result.subject}
        </h2>
      </RadixDialog.Title>
      {/* Radix Close closes the dialog (→ onOpenChange → onClose); no manual
          onClick needed. */}
      <RadixDialog.Close asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("manager:result.aria.close")}
          className="shrink-0"
        >
          <X aria-hidden />
        </Button>
      </RadixDialog.Close>
      <div className="flex w-full flex-wrap items-center sm:gap-2">
        {/* Whitespace-nowrap keeps the "1 von 5" counter on one line; the
            separator string already carries its own spaces, so we don't add
            extra ones. */}
        <span className="mr-auto text-sm whitespace-nowrap text-ink-medium tabular-nums">
          {questionIndex + 1}
          {t("manager:result.paginationOf")}
          {total}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("manager:result.export.csv", { defaultValue: "CSV" })}
          title={t("manager:result.export.csv", { defaultValue: "CSV" })}
          onClick={handleExportCsv}
        >
          <Download aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("manager:aria.exportQuestionsCsv")}
          title={t("manager:aria.exportQuestionsCsv")}
          onClick={handleExportQuestionsCsv}
        >
          <FileText aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("manager:result.export.json", {
            defaultValue: "JSON",
          })}
          title={t("manager:result.export.json", { defaultValue: "JSON" })}
          onClick={handleExportJson}
        >
          <FileJson aria-hidden />
        </Button>
        {/* aria-disabled, not disabled: a disabled button drops the focus when
            it is used to reach the first or last question. goPrev and goNext
            already stop there. */}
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
    </div>
  )
}

export default ResultModalHeader
