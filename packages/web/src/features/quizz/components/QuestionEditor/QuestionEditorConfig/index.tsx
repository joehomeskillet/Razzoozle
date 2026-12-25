import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { decimalPlaces, sliderNearestTarget } from "@razzoozle/common/utils/slider"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Input from "@razzoozle/web/components/Input"
import ConfigField from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigField"
import ConfigNumberInput from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigNumberInput"
import ConfigSection from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigSection"
import QuestionEditorAIAssist from "@razzoozle/web/features/quizz/components/QuestionEditorAIAssist"
import { QuestionTypeSelector } from "@razzoozle/web/features/quizz/components/QuestionTypeSelector"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import {
  buildTypePatch,
  getClearedNonEmptyFields,
} from "@razzoozle/web/features/quizz/questionTypeTransition"
import clsx from "clsx"
import { Clock, Timer } from "lucide-react"
import { useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"

// Mirror the authoritative server bounds (packages/common quizz validator:
// cooldown 3–15, time 5–120) so the editor clamps before save and never
// produces a value the backend would reject.
const COOLDOWN_MIN = 3
const COOLDOWN_MAX = 15
const TIME_MIN = 5
const TIME_MAX = 120

/**
 * Slider number while typing. Empty stays empty. Everything else is stored, also
 * the "0" on the way to 0.5: the hint and both validators judge the result.
 */
export function parseSliderNumber(raw: string): number | undefined {
  const value = raw.trim() === "" ? Number.NaN : Number(raw)
  return Number.isFinite(value) ? value : undefined
}

const SLIDER_FIELDS: Array<{
  field: "min" | "max" | "correct" | "step"
  labelKey: string
}> = [
  { field: "min", labelKey: "quizz:slider.min" },
  { field: "max", labelKey: "quizz:slider.max" },
  { field: "correct", labelKey: "quizz:slider.correct" },
  { field: "step", labelKey: "quizz:slider.step" },
]

/**
 * Map field names to user-friendly i18n labels for the confirmation dialog.
 */
const FIELD_LABELS: Record<string, string> = {
  solutions: "quizz:typechange.fieldLabels.solutions",
  answers: "quizz:typechange.fieldLabels.answers",
  acceptedAnswers: "quizz:typechange.fieldLabels.acceptedAnswers",
  matchMode: "quizz:typechange.fieldLabels.matchMode",
  chunks: "quizz:typechange.fieldLabels.chunks",
  items: "quizz:typechange.fieldLabels.items",
  correctOrder: "quizz:typechange.fieldLabels.correctOrder",
  segments: "quizz:typechange.fieldLabels.segments",
  slots: "quizz:typechange.fieldLabels.slots",
  leftItems: "quizz:typechange.fieldLabels.leftItems",
  hotspots: "quizz:typechange.fieldLabels.hotspots",
  hotspotSpace: "quizz:typechange.fieldLabels.hotspots",
  min: "quizz:typechange.fieldLabels.min",
  max: "quizz:typechange.fieldLabels.max",
  correct: "quizz:typechange.fieldLabels.correct",
  step: "quizz:typechange.fieldLabels.step",
  unit: "quizz:typechange.fieldLabels.unit",
  sentence: "quizz:typechange.fieldLabels.sentence",
  tokens: "quizz:typechange.fieldLabels.tokens",
  posSet: "quizz:typechange.fieldLabels.posSet",
  disabledTokens: "quizz:typechange.fieldLabels.disabledTokens",
  tolerance: "quizz:typechange.fieldLabels.tolerance",
  decimals: "quizz:typechange.fieldLabels.decimals",
  question: "quizz:question.inputLabel",
  vokabel: "quizz:vokabel.wordList",
}

interface QuestionEditorConfigProps {
  excludeTypes?: QuestionTypeKey[]
  section?: "type" | "details"
  /** Validation error of one field here, shown at that field. */
  issue?: { field: string; message: string }
}

const QuestionEditorConfig = ({ excludeTypes, section, issue }: QuestionEditorConfigProps) => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const sliderErrorId = useId()
  const issueId = useId()

  const [pendingChange, setPendingChange] = useState<{
    questionId: string
    type: QuestionTypeKey
  } | null>(null)
  const pendingType = pendingChange && pendingChange.questionId === currentQuestion.id
    ? pendingChange.type
    : null
  if (pendingChange && !pendingType) setPendingChange(null)
  const scoringDrafts = useRef(new Map<string, Pick<Question, "bonus" | "practice">>())
  const currentType = (currentQuestion.type ?? "choice") as QuestionTypeKey
  const typeOptions = {
    booleanAnswers: [
      t("boolean.true", { defaultValue: "Wahr" }),
      t("boolean.false", { defaultValue: "Falsch" }),
    ] as [string, string],
  }

  const handleUpdateQuestion = (key: string) => (value: string | number) => {
    updateQuestion(currentIndex, { [key]: value })
  }

  const applyTypeChange = (patch: Partial<Question>) => {
    const { id, bonus, practice } = currentQuestion
    if (isUnscoredQuestionType(patch.type)) {
      // Keep the scoring choices in this editor session, outside unscored questions.
      if (!scoringDrafts.current.has(id)) scoringDrafts.current.set(id, { bonus, practice })
      updateQuestion(currentIndex, { ...patch, bonus: undefined, practice: undefined })
    } else {
      updateQuestion(currentIndex, { ...patch, ...scoringDrafts.current.get(id) })
      scoringDrafts.current.delete(id)
    }
  }

  const getTypeChangeLoss = (patch: Partial<Question>) =>
    getClearedNonEmptyFields(currentQuestion, patch, typeOptions).filter((field) => field !== "bonus")

  const handleTypeChange = (next: QuestionTypeKey) => {
    if (next === currentType) return
    const patch = buildTypePatch(currentQuestion, next, typeOptions)
    const cleared = getTypeChangeLoss(patch)

    if (cleared.length === 0) {
      // Non-destructive transition: apply immediately without dialog
      applyTypeChange(patch)
    } else {
      // Destructive transition: show confirmation dialog
      setPendingChange({ questionId: currentQuestion.id, type: next })
    }
  }

  const handleConfirmTypeChange = () => {
    if (!pendingType) return
    applyTypeChange(buildTypePatch(currentQuestion, pendingType, typeOptions))
    setPendingChange(null)
  }

  const getDialogDescription = (): string => {
    if (!pendingType) return ""

    const patch = buildTypePatch(currentQuestion, pendingType, typeOptions)
    const cleared = getTypeChangeLoss(patch)

    if (cleared.length === 0) {
      return t("quizz:typechange.genericWarning", {
        defaultValue: "Einige eingegebene Inhalte gehen bei diesem Wechsel verloren.",
      })
    }

    // Build list of field labels
    const labels = [...new Set(cleared.map((field) => FIELD_LABELS[field] ?? field))]
      .map((labelKey) => t(labelKey))
      .join(", ")

    return t("quizz:typechange.fieldLossWarning", {
      defaultValue: `Folgende Felder werden gelöscht: ${labels}`,
      fields: labels,
    })
  }

  const toggleBonus = () =>
    updateQuestion(currentIndex, {
      bonus: !currentQuestion.bonus,
      practice: false,
    })

  const togglePractice = () =>
    updateQuestion(currentIndex, {
      practice: !currentQuestion.practice,
      bonus: false,
    })

  const setNum =
    (field: "min" | "max" | "correct" | "step") =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      updateQuestion(currentIndex, { [field]: parseSliderNumber(e.target.value) })
    }

  const setUnit = (e: React.ChangeEvent<HTMLInputElement>) =>
    updateQuestion(currentIndex, { unit: e.target.value })

  const { min, max, correct, step } = currentQuestion
  const nearestTarget = min != null && max != null && correct != null
    ? sliderNearestTarget(min, max, correct, step)
    : undefined
  const offGridHintId = `${sliderErrorId}-off-grid`
  const acceptedRangeId = `${sliderErrorId}-accepted-range`
  const acceptedRange = (() => {
    if (currentType !== "slider" || min == null || max == null || correct == null ||
      min >= max || correct < min || correct > max || (step ?? 1) <= 0 ||
      Math.max(Math.abs(min), Math.abs(max), step ?? 0) > Number.MAX_SAFE_INTEGER) return

    // Rust scores against 5% of the range or one explicitly authored step.
    const tolerance = Math.max((max - min) * 0.05, step ?? 0)
    const digits = Math.max(decimalPlaces(min) + 2, decimalPlaces(max) + 2,
      decimalPlaces(correct), decimalPlaces(step ?? 0))
    const round = (value: number) => digits > 100 ? value : Number(value.toFixed(digits))
    return {
      min: round(Math.max(min, correct - tolerance)),
      max: round(Math.min(max, correct + tolerance)),
    }
  })()

  const issueProps = (field: string) => ({
    name: field,
    "aria-invalid": issue?.field === field || undefined,
    "aria-describedby": issue?.field === field ? issueId : undefined,
  })
  const issueText = (...fields: string[]) => issue && fields.includes(issue.field) && (
    <p id={issueId} role="alert" className="text-xs font-medium text-status-offline-text">
      {t(issue.message)}
    </p>
  )

  const typePicker = section !== "details" && (
    <>
      {/* Type Change Confirmation Dialog */}
      <AlertDialog
        open={pendingType !== null}
        onOpenChange={(open) => {
          if (!open) setPendingChange(null)
        }}
        title={t("quizz:typechange.confirmTitle", {
          defaultValue: "Fragetyp wechseln?",
        })}
        description={getDialogDescription()}
        confirmLabel={t("quizz:typechange.confirmButton", {
          defaultValue: "Wechsel bestätigen",
        })}
        onConfirm={handleConfirmTypeChange}
      />

      <QuestionTypeSelector
        currentType={currentType}
        onTypeChange={handleTypeChange}
        excludeTypes={excludeTypes}
      />
    </>
  )

  if (section === "type") return typePicker

  return (
    <aside
      className={clsx(
        "flex flex-col gap-6",
        !section &&
          "console-scroll z-10 m-4 min-h-0 shrink-0 rounded-2xl bg-surface p-4 shadow-sm sm:mx-6 xl:mx-4 xl:mt-6 xl:w-72 xl:overflow-y-auto",
      )}
    >
      {typePicker && (
        <ConfigSection title={t("quizz:question.config.questionType", { defaultValue: "Fragetyp" })}>
          {typePicker}
        </ConfigSection>
      )}

      {/* Timings Section */}
      <ConfigSection title={t("quizz:question.config.timings")}>
        <ConfigField>
          <ConfigField.Label
            icon={<Clock className="size-4" />}
            label={t("quizz:question.config.questionDisplay")}
          />
          {/* Keyed per question: an uncommitted entry must not reach the next slide.
              The panel itself stays mounted, it holds drafts for all questions. */}
          <ConfigNumberInput
            key={currentQuestion.id}
            value={currentQuestion.cooldown}
            min={COOLDOWN_MIN}
            max={COOLDOWN_MAX}
            onChange={handleUpdateQuestion("cooldown")}
            {...issueProps("cooldown")}
          />
          {issueText("cooldown")}
          <ConfigField.Description>
            {t("quizz:question.config.questionDisplayHint", {
              defaultValue: "Dauer bevor Antworten erscheinen ({{min}}–{{max}} Sek.).",
              min: COOLDOWN_MIN,
              max: COOLDOWN_MAX,
            })}
          </ConfigField.Description>
        </ConfigField>

        <ConfigField>
          <ConfigField.Label
            icon={<Timer className="size-4" />}
            label={t("quizz:question.config.answerTime")}
          />
          <ConfigNumberInput
            key={currentQuestion.id}
            value={currentQuestion.time}
            min={TIME_MIN}
            max={TIME_MAX}
            onChange={handleUpdateQuestion("time")}
            {...issueProps("time")}
          />
          {issueText("time")}
          <ConfigField.Description>
            {t("quizz:question.config.answerTimeHint", {
              defaultValue: "Zeit, die Spieler zum Antworten haben ({{min}}–{{max}} Sek.).",
              min: TIME_MIN,
              max: TIME_MAX,
            })}
          </ConfigField.Description>
        </ConfigField>
      </ConfigSection>

      {/* Options Section */}
      {!isUnscoredQuestionType(currentQuestion.type) && (
        <ConfigSection title={t("quizz:question.config.options", { defaultValue: "Optionen" })}>
          {currentType === "slider" && (
            <div className="flex flex-col gap-4 border-b border-line pb-4">
              <div className="grid grid-cols-2 gap-4">
                {SLIDER_FIELDS.map(({ field, labelKey }) => {
                  const value = currentQuestion[field]
                  const stepError = field === "step" && (value ?? 1) <= 0
                  // Same limit as the validators: a number the answer protocol (f64) keeps exact.
                  const boundsError = Math.abs(value ?? 0) > Number.MAX_SAFE_INTEGER
                  const stepErrorId = `${sliderErrorId}-step`
                  const boundsErrorId = `${sliderErrorId}-${field}-bounds`
                  const ownErrors = clsx(stepError && stepErrorId, boundsError && boundsErrorId)
                  const offGrid = field === "correct" && nearestTarget !== undefined
                  const rangeHint = field === "correct" && acceptedRange

                  return (
                    <div key={field} className="flex flex-col gap-2">
                      <label className="flex flex-col gap-2">
                        <span className="text-xs font-semibold text-ink-muted">{t(labelKey)}</span>
                        <Input
                          type="number"
                          step="any"
                          variant="sm"
                          value={value ?? ""}
                          onChange={setNum(field)}
                          className="min-h-11 w-full"
                          {...issueProps(field)}
                          {...(ownErrors && { "aria-invalid": true })}
                          aria-describedby={clsx(
                            ownErrors || issueProps(field)["aria-describedby"],
                            offGrid && offGridHintId,
                            rangeHint && acceptedRangeId,
                          ) || undefined}
                        />
                      </label>
                      {stepError && (
                        <p id={stepErrorId} className="text-xs font-medium text-status-offline-text">
                          {t("errors:quizz.sliderStepPositive")}
                        </p>
                      )}
                      {boundsError && (
                        <p id={boundsErrorId} className="text-xs font-medium text-status-offline-text">
                          {t("errors:quizz.sliderBounds")}
                        </p>
                      )}
                      {/* An error the field shows itself already reads the same. */}
                      {!ownErrors && issueText(field)}
                      {rangeHint && (
                        <p id={acceptedRangeId} className="text-xs text-ink-muted">
                          {t("quizz:slider.acceptedRange", rangeHint)}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
              {nearestTarget !== undefined && (
                <p
                  id={offGridHintId}
                  role="status"
                  className="w-full rounded-lg bg-status-pending-bg px-3 py-1.5 text-sm font-medium text-status-pending-text"
                >
                  {t("quizz:slider.offGridHint", { value: nearestTarget })}
                </p>
              )}
              <label className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-ink-muted">{t("quizz:slider.unit")}</span>
                <Input
                  variant="sm"
                  value={currentQuestion.unit ?? ""}
                  onChange={setUnit}
                  placeholder={t("quizz:slider.unitPlaceholder")}
                  className="min-h-11 w-full"
                  {...issueProps("unit")}
                />
              </label>
              {issueText("unit")}
            </div>
          )}

          <div className="flex flex-col gap-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={currentQuestion.bonus ?? false}
                onChange={toggleBonus}
                className="size-4 cursor-pointer rounded border-line accent-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              />
              <span className="text-sm font-semibold text-[var(--ink)]">
                {t("quizz:type.bonusQuestion")}
              </span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={currentQuestion.practice ?? false}
                onChange={togglePractice}
                className="size-4 cursor-pointer rounded border-line accent-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              />
              <span className="text-sm font-semibold text-[var(--ink)]">
                {t("quizz:type.practiceQuestion")}
              </span>
            </label>
          </div>
        </ConfigSection>
      )}

      {/* AI-Assist Section */}
      <QuestionEditorAIAssist />
    </aside>
  )
}

export default QuestionEditorConfig
