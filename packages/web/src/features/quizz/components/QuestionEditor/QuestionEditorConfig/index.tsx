import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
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
import { Clock, Timer } from "lucide-react"
import { useRef, useState } from "react"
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
}

const QuestionEditorConfig = ({ excludeTypes }: QuestionEditorConfigProps) => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")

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

  // Same limits as the validators: a number the answer protocol (f64) keeps exact.
  const sliderOutOfRange = SLIDER_FIELDS.some(
    ({ field }) => Math.abs(currentQuestion[field] ?? 0) > Number.MAX_SAFE_INTEGER,
  )
  const sliderStepInvalid = (currentQuestion.step ?? 1) <= 0

  return (
    <aside className="z-10 m-4 flex shrink-0 flex-col gap-6 self-start overflow-visible rounded-2xl bg-white p-4 shadow-sm xl:mt-6 xl:w-72 xl:overflow-auto console-scroll">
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

      {/* Fragetyp Section */}
      <ConfigSection title={t("quizz:question.config.questionType", { defaultValue: "Fragetyp" })}>
        <QuestionTypeSelector
          currentType={currentType}
          onTypeChange={handleTypeChange}
          excludeTypes={excludeTypes}
        />
      </ConfigSection>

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
          />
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
          />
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
            <div className="flex flex-col gap-4 pb-4 border-b border-[var(--line)]">
              <div className="grid gap-4 grid-cols-2">
                {SLIDER_FIELDS.map(({ field, labelKey }) => (
                  <label key={field} className="flex flex-col gap-2">
                    <span className="text-xs font-semibold text-[var(--ink-muted)]">
                      {t(labelKey)}
                    </span>
                    <input
                      type="number"
                      step="any"
                      value={currentQuestion[field] ?? ""}
                      onChange={setNum(field)}
                      className="h-8 rounded-md border border-[var(--line)] px-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink-muted)]"
                    />
                  </label>
                ))}
                <label className="flex flex-col gap-2 col-span-2">
                  <span className="text-xs font-semibold text-[var(--ink-muted)]">
                    {t("quizz:slider.unit")}
                  </span>
                  <input
                    type="text"
                    value={currentQuestion.unit ?? ""}
                    onChange={setUnit}
                    placeholder={t("quizz:slider.unitPlaceholder")}
                    className="h-8 rounded-md border border-[var(--line)] px-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink-muted)]"
                  />
                </label>
              </div>
              {sliderStepInvalid && (
                <p className="text-xs text-ink-muted">{t("errors:quizz.sliderStepPositive")}</p>
              )}
              {sliderOutOfRange && (
                <p className="text-xs text-ink-muted">{t("errors:quizz.sliderBounds")}</p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={currentQuestion.bonus ?? false}
                onChange={toggleBonus}
                className="h-4 w-4 cursor-pointer rounded border-[var(--line)] accent-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink-muted)]"
              />
              <span className="text-sm font-semibold text-[var(--ink)]">
                {t("quizz:type.bonusQuestion")}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={currentQuestion.practice ?? false}
                onChange={togglePractice}
                className="h-4 w-4 cursor-pointer rounded border-[var(--line)] accent-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink-muted)]"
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
