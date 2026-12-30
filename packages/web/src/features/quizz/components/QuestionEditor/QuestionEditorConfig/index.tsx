import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Select from "@razzoozle/web/components/Select"
import ConfigField from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigField"
import ConfigNumberInput from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigNumberInput"
import ConfigSection from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigSection"
import QuestionEditorAIAssist from "@razzoozle/web/features/quizz/components/QuestionEditorAIAssist"
import { Disclosure, QUESTION_TEXT_ID } from "@razzoozle/web/features/quizz/components/QuestionEditor/editorParts"
import { QuestionTypeSelector } from "@razzoozle/web/features/quizz/components/QuestionTypeSelector"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import {
  buildTypePatch,
  getClearedNonEmptyFields,
  isBlankQuestion,
} from "@razzoozle/web/features/quizz/questionTypeTransition"
import useScreenSize from "@razzoozle/web/hooks/useScreenSize"
import clsx from "clsx"
import { useId, useRef, useState, type PropsWithChildren } from "react"
import { useTranslation } from "react-i18next"
import toast from "react-hot-toast"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"

// Mirror the authoritative server bounds (packages/common quizz validator:
// cooldown 3–15, time 5–120) so the editor clamps before save and never
// produces a value the backend would reject.
const COOLDOWN_MIN = 3
const COOLDOWN_MAX = 15
const TIME_MIN = 5
const TIME_MAX = 120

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

/** The right column of the editor. On a phone it folds out below the question. */
const SettingsColumn = ({ children }: PropsWithChildren) => {
  const { t } = useTranslation("quizz")
  const { width } = useScreenSize()

  return (
    <aside className="console-scroll shrink-0 border-t border-line px-3 py-1 md:w-47.75 md:overflow-y-auto md:border-t-0 md:px-1 lg:w-62.5">
      <Disclosure label={t("quizz:canvas.settings")} open={width >= 768} summaryClassName="md:hidden">
        <div className="flex flex-col gap-3 pb-2">{children}</div>
      </Disclosure>
    </aside>
  )
}

interface QuestionEditorConfigProps {
  excludeTypes?: QuestionTypeKey[]
  section?: "type" | "details"
  /** Validation error of one field here, shown at that field. */
  issue?: { field: string; message: string }
}

const QuestionEditorConfig = ({ excludeTypes, section, issue }: QuestionEditorConfigProps) => {
  const { currentQuestion, currentIndex, updateQuestion, questions, isManager, applyToQuestions } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const issueId = useId()
  const timingHelpId = `${issueId}-timing`
  const pointsId = useId()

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
  const isMemo = currentType === "micro-lesson"
  const canApplyAll = isManager && questions.length > 1
  const { time, cooldown, bonus, practice } = currentQuestion
  const scoring = { bonus: !practice && !!bonus, practice: !!practice }
  const typeOptions = {
    booleanAnswers: [
      t("boolean.true"),
      t("boolean.false"),
    ] as [string, string],
  }

  const handleUpdateQuestion = (key: string) => (value: string | number) => {
    updateQuestion(currentIndex, { [key]: value })
  }

  const applyAll = (label: string, patch: Parameters<typeof applyToQuestions>[1], count: number) => (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="self-start px-1 text-accent-contrast"
      classNameContent="text-left"
      onClick={() => {
        if (applyToQuestions("all", patch)) toast.success(t("quizz:list.settingsApplied", { count }))
        else toast(t("quizz:bulk.noChanges"))
      }}
    >
      {label}
    </Button>
  )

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

  const sections = (
    <>
      {typePicker && (
        <ConfigSection title={t("quizz:question.config.questionType")}>
          {typePicker}
        </ConfigSection>
      )}

      <ConfigSection title={t("quizz:question.config.timings")}>
        <div className={clsx("grid gap-x-2 gap-y-1", !isMemo && "grid-cols-2")}>
          {!isMemo && (
            <ConfigField>
              <ConfigField.Label
                label={t("quizz:question.config.questionDisplay")}
                unit={t("quizz:question.config.secondsRange", { min: COOLDOWN_MIN, max: COOLDOWN_MAX })}
              />
              {/* Keyed per question: an uncommitted entry must not reach the next slide.
                  The panel itself stays mounted, it holds drafts for all questions. */}
              <ConfigField.Control>
                <ConfigNumberInput
                  key={currentQuestion.id}
                  value={cooldown}
                  min={COOLDOWN_MIN}
                  max={COOLDOWN_MAX}
                  onChange={handleUpdateQuestion("cooldown")}
                  {...issueProps("cooldown")}
                  aria-describedby={clsx(timingHelpId, issueProps("cooldown")["aria-describedby"])}
                />
                {issueText("cooldown")}
              </ConfigField.Control>
            </ConfigField>
          )}

          <ConfigField>
            <ConfigField.Label
              label={t(isMemo ? "quizz:question.config.displayTime" : "quizz:question.config.answerTime")}
              unit={t("quizz:question.config.secondsRange", { min: TIME_MIN, max: TIME_MAX })}
            />
            <ConfigField.Control>
              <ConfigNumberInput
                key={currentQuestion.id}
                value={time}
                min={TIME_MIN}
                max={TIME_MAX}
                onChange={handleUpdateQuestion("time")}
                {...issueProps("time")}
              />
              {issueText("time")}
            </ConfigField.Control>
          </ConfigField>
        </div>
        {!isMemo && (
          <p id={timingHelpId} className="text-xs text-ink-subtle">
            {t("quizz:question.config.questionDisplayHint")}
          </p>
        )}
        {canApplyAll && applyAll(t("quizz:bulk.applyTimes"), isMemo ? { time } : { time, cooldown }, questions.length)}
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
            value={practice ? "none" : bonus ? "double" : "normal"}
            onChange={({ target }) => updateQuestion(currentIndex, {
              bonus: target.value === "double",
              practice: target.value === "none",
            })}
          >
            <option value="normal">{t("quizz:question.config.pointsNormal")}</option>
            <option value="double">{t("quizz:question.config.pointsDouble")}</option>
            <option value="none">{t("quizz:question.config.pointsNone")}</option>
          </Select>
          {canApplyAll && applyAll(t("quizz:bulk.applyPoints"), scoring, questions.filter((question) => !isUnscoredQuestionType(question.type)).length)}
        </ConfigSection>
      )}

      {/* AI-Assist Section */}
      <QuestionEditorAIAssist />
    </>
  )

  return section
    ? <aside className="flex flex-col gap-3">{sections}</aside>
    : <SettingsColumn>{sections}</SettingsColumn>
}

export default QuestionEditorConfig
