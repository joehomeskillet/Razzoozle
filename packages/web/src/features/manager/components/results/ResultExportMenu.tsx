import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import Button from "@razzoozle/web/components/Button"
import { useResultModal } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import {
  exportQuestionsCsv,
  exportResultCsv,
  exportResultJson,
  readCsvSeparator,
  saveCsvSeparator,
  type CsvSeparator,
} from "@razzoozle/web/features/manager/utils/resultExport"
import { Check, ChevronDown } from "lucide-react"
import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const itemClass =
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink-muted outline-none data-highlighted:bg-surface-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-primary"

// Exports what is on screen: hidden names are missing from the files as well.
const ResultExportMenu = () => {
  const { result, players, showNames, playerAwards } = useResultModal()
  const { t } = useTranslation()
  const [separator, setSeparator] = useState(readCsvSeparator)
  const [open, setOpen] = useState(false)

  // Dialog and menu bring different versions of the Radix layer, so the dialog
  // would take Escape for itself. Same way out as in OverflowMenu.
  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener("keydown", closeOnEscape, true)
    return () => window.removeEventListener("keydown", closeOnEscape, true)
  }, [open])

  const chooseSeparator = (next: string) => {
    setSeparator(next as CsvSeparator)
    saveCsvSeparator(next as CsvSeparator)
  }

  const exportTable = () => {
    exportResultCsv(
      result,
      {
        rank: t("manager:result.table.rank"),
        player: t("manager:resultView.name"),
        points: t("manager:result.table.points"),
        flowerBattle: {
          team: t("game:teams.teamLeaderboard"),
          growth: t("game:flowerBattlePlayerStatus.growthLabel"),
          name: (teamId) => t(`game:teams.${teamId}`, { defaultValue: teamId }),
        },
        ...(playerAwards.some(({ playerIndex }) => playerIndex !== undefined) && {
          awards: { title: t("game:recap.awardsTitle"), entries: playerAwards },
        }),
      },
      players.name,
      separator,
    )
    toast.success(t("manager:result.export.done"))
  }

  const exportAnswers = () => {
    exportQuestionsCsv(
      result,
      {
        questionNo: t("manager:result.table.questionNo"),
        question: t("manager:result.table.question"),
        player: t("manager:result.table.player"),
        answer: t("manager:result.table.answer"),
        correct: t("manager:result.table.correctIncorrect"),
        responseMs: t("manager:result.table.responseMs"),
        yes: t("manager:result.table.yes"),
        no: t("manager:result.table.no"),
      },
      players.name,
      t,
      separator,
    )
    toast.success(t("manager:result.export.done"))
  }

  const exportJson = () => {
    exportResultJson(result, players.name, showNames)
    toast.success(t("manager:result.export.done"))
  }

  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <Button type="button" variant="secondary" size="sm">
          <span>{t("manager:resultView.export")}</span>
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          // Portaled out of the dialog: re-pin the console tokens.
          className="console-shell console-scroll animate-menu-in z-60 max-h-(--radix-dropdown-menu-content-available-height) min-w-52 overflow-y-auto rounded-theme border border-hairline bg-surface p-1 shadow-flat"
        >
          <DropdownMenu.Item className={itemClass} onSelect={exportTable}>
            {t("manager:resultView.exportTable")}
          </DropdownMenu.Item>
          <DropdownMenu.Item className={itemClass} onSelect={exportAnswers}>
            {t("manager:resultView.exportAnswers")}
          </DropdownMenu.Item>
          <DropdownMenu.Item className={itemClass} onSelect={exportJson}>
            {t("manager:resultView.exportJson")}
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 border-t border-line" />
          <DropdownMenu.RadioGroup
            aria-label={t("manager:resultView.separator")}
            value={separator}
            onValueChange={chooseSeparator}
          >
            <DropdownMenu.Label className="px-3 py-2 text-sm font-semibold text-ink">
              {t("manager:resultView.separator")}
            </DropdownMenu.Label>
            {([[";", "semicolon"], [",", "comma"]] as const).map(([value, name]) => (
              <DropdownMenu.RadioItem
                key={value}
                value={value}
                className={itemClass}
                // The choice belongs to the next export, so the menu stays open.
                onSelect={(event) => event.preventDefault()}
              >
                <span className="size-4 shrink-0">
                  <DropdownMenu.ItemIndicator>
                    <Check className="size-4" aria-hidden />
                  </DropdownMenu.ItemIndicator>
                </span>
                {t(`manager:resultView.${name}`)}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export default ResultExportMenu
