import Radio from "@razzoozle/web/components/Radio"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { useContext, useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { AddButton, EntryInput, insertAt, RemoveButton, UndoNotice, useRemoved } from "./editorParts"

export type SlotDraft = {
  options: string[]
  correctIndex: number
}

type Props = {
  slot: SlotDraft
  groupIndex: number
  onChange: (next: SlotDraft) => void
  i18nPrefix?: "fillBlank" | "matching"
  testIdPrefix?: string
}

const MAX_OPTIONS = 12

/** Shared options + correctIndex picker for fill-blank and matching editors. */
export function QuestionEditorSlotOptions({
  slot,
  groupIndex,
  onChange,
  i18nPrefix = "fillBlank",
  testIdPrefix = "slot",
}: Props) {
  const { t } = useTranslation(["quizz", "errors"])
  const options = slot.options.length >= 2 ? slot.options : ["", ""]
  const [removed, setRemoved] = useRemoved<{ index: number; text: string; correct: boolean }>(options.length)
  const [chosenSince, setChosenSince] = useState(false)
  const field = i18nPrefix === "matching" ? "leftItems" : "slots"
  const { issue } = useContext(EditorFeedbackContext)
  const unmarked = [field, groupIndex, "correctIndex"].every((part, i) => part === issue?.path[i])
  const ruleId = useId()

  const setOption = (idx: number, value: string) => {
    const next = options.slice()
    next[idx] = value
    onChange({
      options: next,
      correctIndex: Math.min(slot.correctIndex, next.length - 1),
    })
  }

  const addOption = () => {
    onChange({ options: [...options, ""], correctIndex: slot.correctIndex })
  }

  const removeOption = (idx: number) => {
    const next = options.filter((_, i) => i !== idx)
    let correctIndex = slot.correctIndex
    if (idx === correctIndex) correctIndex = 0
    else if (idx < correctIndex) correctIndex -= 1
    setChosenSince(false)
    setRemoved(options[idx].trim() ? { index: idx, text: options[idx], correct: idx === slot.correctIndex } : null)
    onChange({ options: next, correctIndex: Math.min(correctIndex, next.length - 1) })
  }

  const undoRemoval = removed && (() => {
    const { index, text, correct } = removed
    onChange({
      options: insertAt(options, index, text),
      // Removing the right one marked the first. A choice made since then stays.
      correctIndex: correct && !chosenSince
        ? index
        : slot.correctIndex + (slot.correctIndex >= index ? 1 : 0),
    })
    setRemoved(null)
  })

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="sr-only">
        {t(`quizz:${i18nPrefix}.groupLegend`, { index: groupIndex + 1 })}
      </legend>
      <p className="text-sm text-ink-subtle">
        <span className="font-medium text-ink-muted">
          {t(`quizz:${i18nPrefix}.optionsLabel`, { index: groupIndex + 1 })}
        </span>
        {" · "}
        <span id={ruleId} className={unmarked ? "font-medium text-status-offline-text" : undefined}>
          {t("errors:quizz.noSolution")}
        </span>
      </p>
      {options.map((opt, idx) => (
        <div key={idx} className="flex items-start gap-2">
          <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
            <Radio
              name={`${testIdPrefix}-correct`}
              checked={slot.correctIndex === idx}
              onChange={() => {
                setChosenSince(true)
                onChange({ options, correctIndex: idx })
              }}
              aria-label={t(`quizz:${i18nPrefix}.correctOption`, { index: idx + 1 })}
              // After a failed save, the rule above is the message of the first option.
              data-field-message={idx === 0 ? ruleId : undefined}
              data-testid={`${testIdPrefix}-correct-${idx}`}
            />
          </label>
          <EntryInput
            path={[field, groupIndex, "options", idx]}
            value={opt}
            onChange={(e) => setOption(idx, e.target.value)}
            placeholder={t(`quizz:${i18nPrefix}.optionPlaceholder`)}
            data-testid={`${testIdPrefix}-opt-${idx}`}
          />
          {options.length > 2 && (
            <RemoveButton
              label={t(`quizz:${i18nPrefix}.removeOption`, { index: idx + 1 })}
              onClick={() => removeOption(idx)}
            />
          )}
        </div>
      ))}
      {undoRemoval && <UndoNotice onUndo={undoRemoval} />}
      {options.length < MAX_OPTIONS && (
        <AddButton
          label={t("quizz:addAnswerCountLabel")}
          onClick={addOption}
          data-testid={`${testIdPrefix}-add-opt`}
        />
      )}
    </fieldset>
  )
}

export default QuestionEditorSlotOptions
