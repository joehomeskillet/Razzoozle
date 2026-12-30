import { useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { ChevronDown } from "lucide-react"
import Button from "@razzoozle/web/components/Button"
import { TYPE_META_BY_ID, type QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
import { QuestionTypePicker } from "./QuestionTypePicker"

export interface QuestionTypeSelectorProps {
  currentType: QuestionTypeKey
  onTypeChange: (next: QuestionTypeKey) => void
  excludeTypes?: QuestionTypeKey[]
  showDescription?: boolean
}

export function QuestionTypeSelector({
  currentType,
  onTypeChange,
  excludeTypes,
  showDescription = false,
}: QuestionTypeSelectorProps) {
  const { t } = useTranslation("quizz")
  const descriptionId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [isOpen, setIsOpen] = useState(false)

  const currentTypeMeta = Object.hasOwn(TYPE_META_BY_ID, currentType) ? TYPE_META_BY_ID[currentType] : undefined
  const CurrentTypeIcon = currentTypeMeta?.icon

  const selectTypeLabel = t("quizz:type.selectType")
  const currentTypeLabel = currentTypeMeta ? t(currentTypeMeta.labelKey) : ""
  const triggerAriaLabel = currentTypeLabel
    ? `${selectTypeLabel}: ${currentTypeLabel}`
    : selectTypeLabel

  return (
    <div className="min-w-0">
      <Button
        ref={triggerRef}
        type="button"
        variant="secondary"
        className="w-full aria-expanded:bg-accent-tint"
        classNameContent="w-full justify-between text-left"
        data-testid="question-type-trigger"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={triggerAriaLabel}
        aria-describedby={showDescription && currentTypeMeta ? descriptionId : undefined}
        onClick={() => {
          triggerRef.current?.focus()
          setIsOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault()
            setIsOpen(true)
          }
        }}
      >
        <span className="flex min-w-0 items-center gap-2">
          {CurrentTypeIcon && (
            <CurrentTypeIcon className="size-5 shrink-0" aria-hidden />
          )}
          <span className="min-w-0 wrap-anywhere">{currentTypeLabel || selectTypeLabel}</span>
        </span>
        <ChevronDown className={isOpen ? "rotate-180" : undefined} aria-hidden />
      </Button>
      {showDescription && currentTypeMeta && (
        <p id={descriptionId} className="mt-1 text-xs text-ink-subtle">{t(currentTypeMeta.descKey)}</p>
      )}

      <QuestionTypePicker
        open={isOpen}
        onOpenChange={setIsOpen}
        onPick={onTypeChange}
        currentType={currentType}
        excludeTypes={excludeTypes}
      />
    </div>
  )
}

export default QuestionTypeSelector
