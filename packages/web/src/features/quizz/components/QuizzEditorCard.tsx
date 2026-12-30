import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import type { QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import QuestionPreview from "@razzoozle/web/features/quizz/components/QuestionPreview"
import { twMerge } from "@razzoozle/web/utils/twMerge"
import clsx from "clsx"
import { useState, type KeyboardEvent, type MouseEvent } from "react"
import { useTranslation } from "react-i18next"

/** DOM id of a slide's select button, used to move the focus there. */
export const slideElementId = (questionId: string) => `slide-${questionId}`

const menuItemClass = "flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-sm focus-visible:-outline-offset-2 data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-surface-3"

interface Props {
  question: QuestionWithId
  index: number
  isActive: boolean
  tabStop: boolean
  canDelete: boolean
  selectionMode: boolean
  selected: boolean
  onClick: (event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>) => void
  onFocus: () => void
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void
  onToggleSelect: () => void
  onDuplicate: () => void
  onDelete: () => void
  onMove: () => void
  instructionsId?: string
  incomplete: boolean
  saving: boolean
  onSaveToCatalog: () => void
}

const QuizzEditorCard = ({
  question,
  index,
  isActive,
  tabStop,
  canDelete,
  selectionMode,
  selected,
  onClick,
  onFocus,
  onKeyDown,
  onToggleSelect,
  onDuplicate,
  onDelete,
  onMove,
  instructionsId,
  incomplete,
  saving,
  onSaveToCatalog,
}: Props) => {
  const { t } = useTranslation("quizz")
  const [deleteOpen, setDeleteOpen] = useState(false)
  const id = slideElementId(question.id)
  const descriptionId = `${id}-description`
  const questionText = Array.from(mathToPlain(question.question?.trim() ?? ""))
  const questionStart = questionText.length > 60
    ? `${questionText.slice(0, 60).join("").trimEnd()}…`
    : questionText.join("")

  return (
    <div className={clsx(
      "group flex h-13 select-none items-center rounded-theme border-l-3",
      isActive ? "border-brand-primary bg-surface-2" : "border-transparent",
      !isActive && (selected ? "bg-accent-tint" : "bg-surface"),
    )}>
      {selectionMode && (
        <label className="grid size-11 shrink-0 cursor-pointer place-items-center">
          <input
            type="checkbox"
            tabIndex={-1}
            className="size-5 rounded border border-hairline text-brand-primary accent-brand-primary focus:ring-0 focus:ring-offset-0"
            aria-label={t("quizz:selectSlideLabel", { index: index + 1 })}
            checked={selected}
            onChange={onToggleSelect}
          />
        </label>
      )}
      <div
        id={id}
        role="button"
        tabIndex={tabStop ? 0 : -1}
        aria-current={isActive ? "true" : undefined}
        aria-pressed={selectionMode ? selected : undefined}
        aria-label={t("quizz:slideLabel", { index: index + 1 })}
        aria-describedby={instructionsId ? `${descriptionId} ${instructionsId}` : descriptionId}
        onClick={onClick}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        className="flex h-full min-w-0 flex-1 cursor-grab items-center gap-2 rounded-lg px-1 focus-visible:-outline-offset-2"
      >
        <span className="w-9 shrink-0 text-center text-xl font-semibold text-ink-muted tabular-nums md:max-lg:w-6">
          {index + 1}
        </span>
        <div id={descriptionId} className="flex min-w-0 flex-1">
          <QuestionPreview question={question} incomplete={incomplete} />
        </div>
      </div>

      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <Button
            variant="ghost"
            size="sm"
            tabIndex={tabStop ? 0 : -1}
            aria-label={t("quizz:list.actionsFor", { index: index + 1 })}
            className={clsx(
              "shrink-0 self-end px-2 text-xs text-ink-muted md:max-lg:px-1",
              !isActive && "pointer-fine:pointer-events-none pointer-fine:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 data-[state=open]:opacity-100",
            )}
            onFocus={onFocus}
          >
            {t("quizz:list.actions")}
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            collisionPadding={8}
            className="console-shell console-scroll z-60 max-h-(--radix-dropdown-menu-content-available-height) min-w-40 overflow-y-auto rounded-theme border border-hairline bg-surface p-1 shadow-flat"
          >
            <DropdownMenu.Item className={menuItemClass} disabled={!canDelete} onSelect={onMove}>
              {t("quizz:list.move")}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={menuItemClass} onSelect={onDuplicate}>
              {t("quizz:list.duplicate")}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={menuItemClass} disabled={saving} onSelect={onSaveToCatalog}>
              {t("quizz:list.toCatalog")}
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className={twMerge(menuItemClass, "text-status-offline-text data-highlighted:bg-status-offline-bg")}
              disabled={!canDelete}
              title={canDelete ? undefined : t("quizz:editor.keepOneQuestion")}
              onSelect={() => setDeleteOpen(true)}
            >
              {t("quizz:list.remove")}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <AlertDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("quizz:question.deleteQuestion")}
        description={questionStart
          ? t("quizz:question.deleteQuestionConfirm", { index: index + 1, question: questionStart })
          : t("quizz:question.deleteQuestionConfirmEmpty", { index: index + 1 })}
        confirmLabel={t("common:delete")}
        onConfirm={onDelete}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          document.getElementById(id)?.focus()
        }}
      />
    </div>
  )
}

export default QuizzEditorCard
