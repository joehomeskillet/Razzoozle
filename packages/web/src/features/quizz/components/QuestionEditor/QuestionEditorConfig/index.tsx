import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { sliderNearestTarget, sliderToleranceRange } from "@razzoozle/common/utils/slider"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Input from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import ConfigField from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigField"
import ConfigNumberInput from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigNumberInput"
import ConfigSection from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigSection"
import QuestionEditorAIAssist from "@razzoozle/web/features/quizz/components/QuestionEditorAIAssist"
import { QUESTION_TEXT_ID } from "@razzoozle/web/features/quizz/components/QuestionEditor/editorParts"
import { QuestionTypeSelector } from "@razzoozle/web/features/quizz/components/QuestionTypeSelector"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import {
  buildTypePatch,
  getClearedNonEmptyFields,
  isBlankQuestion,
} from "@razzoozle/web/features/quizz/questionTypeTransition"
import clsx from "clsx"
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
  const timingHelpId = `${issueId}-timing`
  const pointsId = useId()
  const pointsHintId = `${pointsId}-hint`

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
      t("boolean.true"),
      t("boolean.false"),
    ] as [string, string],
  }

  const handleUpdateQuestion = (key: string) => (value: string | number) => {
    updateQuestion(currentIndex, { [key]: value })
  }

  const applyTypeChange = (patch: Partial<Question>) => {
    const { id, type, bonus, practice } = currentQuestion
    const wasUnscored = isUnscoredQuestionType(type)
    const blank = isBlankQuestion(currentQuestion, typeOptions)
    if (isUnscoredQuestionType(patch.type)) {
      // Keep the scoring choices in this editor session, outside unscored questions.
      if (!wasUnscored) scoringDrafts.current.set(id, { bonus, practice })
      updateQuestion(currentIndex, { ...patch, bonus: undefined, practice: undefined }, blank)
    } else {
      updateQuestion(currentIndex, { ...patch, ...(wasUnscored && scoringDrafts.current.get(id)) }, blank)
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
      // The next thing to type is the question. A word list has no text of its own.
      if (next !== "vokabelliste" && !currentQuestion.question.trim()) {
        document.getElementById(QUESTION_TEXT_ID)?.focus()
      }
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
      return t("quizz:typechange.genericWarning")
    }

    // Build list of field labels
    const labels = [...new Set(cleared.map((field) => FIELD_LABELS[field] ?? field))]
      .map((labelKey) => t(labelKey))
      .join(", ")

    return t("quizz:typechange.fieldLossWarning", { fields: labels })
  }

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
  const acceptedRange = currentType === "slider" && min != null && max != null && correct != null
    ? sliderToleranceRange(min, max, correct, step)
    : undefined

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
        title={t("quizz:typechange.confirmTitle")}
        description={getDialogDescription()}
        confirmLabel={t("quizz:typechange.confirmButton")}
        onConfirm={handleConfirmTypeChange}
      />

      <QuestionTypeSelector
        currentType={currentType}
        onTypeChange={handleTypeChange}
        excludeTypes={excludeTypes}
        showDescription
      />
    </>
  )

  if (section === "type") return typePicker

  return (
    <aside
      className={clsx(
        "flex flex-col gap-3",
        !section &&
          "console-scroll z-10 m-4 min-h-0 shrink-0 rounded-theme border border-hairline bg-surface p-4 shadow-flat sm:mx-6 xl:mx-4 xl:mt-6 xl:w-72 xl:overflow-y-auto",
      )}
    >
      {typePicker && (
        <ConfigSection title={t("quizz:question.config.questionType")}>
          {typePicker}
        </ConfigSection>
      )}

      {currentType === "slider" && (
        <ConfigSection title={t("quizz:slider.title")}>
          <div className="grid grid-cols-6 gap-x-2 gap-y-2">
            {SLIDER_FIELDS.map(({ field, labelKey }) => {
              const value = currentQuestion[field]
              const stepError = field === "step" && (value ?? 1) <= 0
              // Same limit as the validators: a number the answer protocol (f64) keeps exact.
              const boundsError = Math.abs(value ?? 0) > Number.MAX_SAFE_INTEGER
              const stepErrorId = `${sliderErrorId}-step`
              const boundsErrorId = `${sliderErrorId}-${field}-bounds`
              const ownErrors = clsx(stepError && stepErrorId, boundsError && boundsErrorId)
              const offGrid = field === "correct" && nearestTarget !== undefined
              const showRange = field === "correct" && acceptedRange

              return (
                <div key={field} className={clsx("flex min-w-0 flex-col gap-1", field === "min" || field === "max" ? "col-span-3" : "col-span-2")}>
                  <label className="flex flex-1 flex-col justify-end gap-1">
                    <span className="text-xs font-medium text-ink-muted">{t(labelKey)}</span>
                    <Input
                      type="number"
                      step="any"
                      value={value ?? ""}
                      onChange={setNum(field)}
                      className="w-full"
                      {...issueProps(field)}
                      {...(ownErrors && { "aria-invalid": true })}
                      aria-describedby={clsx(
                        ownErrors || issueProps(field)["aria-describedby"],
                        offGrid && offGridHintId,
                        showRange && acceptedRangeId,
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
                </div>
              )
            })}
            <div className="col-span-2 flex min-w-0 flex-col gap-1">
              <label className="flex flex-1 flex-col justify-end gap-1">
                <span className="text-xs font-medium text-ink-muted">{t("quizz:slider.unit")}</span>
                <Input
                  value={currentQuestion.unit ?? ""}
                  onChange={setUnit}
                  placeholder={t("quizz:slider.unitPlaceholder")}
                  className="w-full"
                  {...issueProps("unit")}
                />
              </label>
              {issueText("unit")}
            </div>
          </div>
          {acceptedRange && (
            <p id={acceptedRangeId} className="text-sm font-semibold text-ink">
              {t("quizz:slider.acceptedRange", acceptedRange)}
            </p>
          )}
          {nearestTarget !== undefined && (
            <p
              id={offGridHintId}
              role="status"
              className="w-full rounded-lg bg-status-pending-bg px-3 py-1.5 text-sm font-medium text-status-pending-text"
            >
              {t("quizz:slider.offGridHint", { value: nearestTarget })}
            </p>
          )}
        </ConfigSection>
      )}

      <ConfigSection title={t("quizz:question.config.timings")}>
        <div className="grid grid-cols-2 items-end gap-2">
          <ConfigField>
            <ConfigField.Label
              label={t("quizz:question.config.questionDisplay")}
              unit={t("quizz:question.config.secondsRange", { min: COOLDOWN_MIN, max: COOLDOWN_MAX })}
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
              aria-describedby={clsx(timingHelpId, issueProps("cooldown")["aria-describedby"])}
            />
            {issueText("cooldown")}
          </ConfigField>

          <ConfigField>
            <ConfigField.Label
              label={t("quizz:question.config.answerTime")}
              unit={t("quizz:question.config.secondsRange", { min: TIME_MIN, max: TIME_MAX })}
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
          </ConfigField>
        </div>
        <p id={timingHelpId} className="text-xs text-ink-subtle">
          {t("quizz:question.config.questionDisplayHint")}
        </p>
      </ConfigSection>

      {isUnscoredQuestionType(currentQuestion.type) ? (
        <ConfigSection title={t("quizz:question.config.scoring")}>
          <p className="text-sm text-ink-subtle">{t("quizz:question.config.unscored")}</p>
        </ConfigSection>
      ) : (
        <ConfigSection title={t("quizz:question.config.scoring")} labelFor={pointsId}>
          <Select
            id={pointsId}
            className="w-full"
            aria-describedby={pointsHintId}
            value={currentQuestion.practice ? "none" : currentQuestion.bonus ? "double" : "normal"}
            onChange={({ target }) => updateQuestion(currentIndex, {
              bonus: target.value === "double",
              practice: target.value === "none",
            })}
          >
            <option value="normal">{t("quizz:question.config.pointsNormal")}</option>
            <option value="double">{t("quizz:question.config.pointsDouble")}</option>
            <option value="none">{t("quizz:question.config.pointsNone")}</option>
          </Select>
          <p id={pointsHintId} className="text-xs text-ink-subtle">
            {t("quizz:question.config.pointsHint")}
          </p>
        </ConfigSection>
      )}

      {/* AI-Assist Section */}
      <QuestionEditorAIAssist />
    </aside>
  )
}

export default QuestionEditorConfig
