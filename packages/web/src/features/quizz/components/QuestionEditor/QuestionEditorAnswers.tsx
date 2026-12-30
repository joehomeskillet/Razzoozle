import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import Checkbox from "@razzoozle/web/components/Checkbox"
import Radio from "@razzoozle/web/components/Radio"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/constants"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import clsx from "clsx"
import { useContext, useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  AddButton,
  Disclosure,
  EditorCard,
  insertAt,
  MathEntry,
  RemoveButton,
  UndoNotice,
  useRemoved,
} from "./editorParts"

/** Replace one answer line. Ungraded editors call this without a solutions array. */
export function applyAnswerDraft(answers: string[], index: number, value: string): string[] {
  const next = answers.slice()
  next[index] = value
  return next
}

const MAX_ANSWERS = 4

/** Entries nobody selects: optional examples and the lines of a study note. */
const AnswerLines = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const isMicroLesson = currentQuestion.type === "micro-lesson"
  const answers = currentQuestion.answers?.length ? currentQuestion.answers : [""]
  const [removed, setRemoved] = useRemoved<{ index: number; text: string }>(answers.length)
  const save = (next: string[]) => updateQuestion(currentIndex, { answers: next })

  const removeAnswer = (index: number) => {
    const text = answers[index]
    setRemoved(text.trim() ? { index, text } : null)
    save(answers.filter((_, i) => i !== index))
  }

  const lines = (
    <>
      <div className="flex flex-col gap-2">
        {answers.map((answer, i) => (
          <div key={i} className="flex items-start gap-2">
            <MathEntry
              path={["answers", i]}
              data-testid={`answer-input-${i}`}
              aria-label={t(isMicroLesson ? "quizz:microLesson.lineInputLabel" : "quizz:examples.inputLabel", { label: isMicroLesson ? i + 1 : ANSWERS_LABELS[i] })}
              placeholder={t(isMicroLesson ? "quizz:microLesson.addLinePlaceholder" : "quizz:examples.placeholder")}
              text={answer}
              onText={(text) => save(applyAnswerDraft(answers, i, text))}
            />
            {answers.length > 1 && (
              <RemoveButton
                label={t(isMicroLesson ? "quizz:microLesson.removeLineCountLabel" : "quizz:examples.remove")}
                onClick={() => removeAnswer(i)}
              />
            )}
          </div>
        ))}
      </div>
      {removed && (
        <UndoNotice
          onUndo={() => {
            save(insertAt(answers, removed.index, removed.text))
            setRemoved(null)
          }}
        />
      )}
      {answers.length < MAX_ANSWERS && (
        <AddButton
          label={t(isMicroLesson ? "quizz:microLesson.addLineCountLabel" : "quizz:examples.add")}
          onClick={() => save([...answers, ""])}
        />
      )}
    </>
  )

  if (isMicroLesson) {
    return (
      <EditorCard title={t("quizz:type.microLesson")} hint={t("quizz:noAnswers.microLesson")}>
        {lines}
      </EditorCard>
    )
  }

  return (
    <EditorCard hint={t(currentQuestion.type === "brainstorm" ? "quizz:noAnswers.brainstorm" : "quizz:noAnswers.wordCloud")}>
      <Disclosure label={t("quizz:examples.optional")} open={answers.some((answer) => answer.trim())}>
        {lines}
      </Disclosure>
    </EditorCard>
  )
}

/** One line per answer to choose from. Those left blank are dropped when saving. */
const AnswerRows = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { issue, setIssue } = useContext(EditorFeedbackContext)
  const { t } = useTranslation(["quizz", "errors"])
  const baseId = useId()
  const { type } = currentQuestion
  const isBoolean = type === "boolean"
  const isMultiSelect = type === "multiple-select"
  const isUnscored = isUnscoredQuestionType(type)
  const isSingleSolution = !isUnscored && !isMultiSelect
  const stored = currentQuestion.answers ?? []
  const solutions = currentQuestion.solutions ?? []
  const answers = Array.from(
    { length: Math.max(isBoolean ? 2 : MAX_ANSWERS, stored.length) },
    (_, i) => stored[i] ?? "",
  )
  const [openedWith] = useState(stored.length)
  const ruleId = `${baseId}-rule`
  const isSolutionError = issue?.questionId === currentQuestion.id && issue.path[0] === "solutions"

  const correct = new Set(solutions.filter((index) => answers[index]?.trim())).size
  const rule = isMultiSelect && correct < 2
    ? "errors:quizz.solutionsMin2"
    : isSingleSolution && correct < 1
      ? "errors:quizz.noSolution"
      : null
  // Saving drops blank answers, so the mark on one of them counts for nothing.
  const blankMarked = rule ? answers.findIndex((answer, i) => solutions.includes(i) && !answer.trim()) : -1
  const blankMarkedText = blankMarked < 0
    ? null
    : t("quizz:editor.emptyMarkedAnswer", { label: ANSWERS_LABELS[blankMarked % ANSWERS_LABELS.length] })
  const firstToMark = isMultiSelect
    ? Math.max(0, answers.findIndex((answer, i) => answer.trim() && !solutions.includes(i)))
    : 0

  // The save check no longer sees the blank answer and only reports a missing solution.
  useEffect(() => {
    if (!isSolutionError || !blankMarkedText) return
    setIssue({ questionId: currentQuestion.id, path: ["answers", blankMarked], message: blankMarkedText })
  }, [isSolutionError, blankMarkedText, blankMarked, currentQuestion.id, setIssue])

  const updateAnswer = (index: number, value: string) => {
    const next = applyAnswerDraft(answers, index, value)
    // Lines that were only offered and are blank again do not count as a change.
    while (next.length > openedWith && next.at(-1) === "" && !solutions.includes(next.length - 1)) next.pop()
    updateQuestion(currentIndex, { answers: next })
  }

  const toggleSolution = (index: number) => {
    const others = solutions.filter((s) => s !== index)
    const next = isSingleSolution || !solutions.includes(index)
      ? [...(isSingleSolution ? [] : solutions), index]
      : others.length > 0 ? others : [index]
    updateQuestion(currentIndex, {
      solutions: next,
      // A mark must not point past the stored answers.
      ...(index >= stored.length && { answers: answers.slice(0, index + 1) }),
    })
  }

  // An older single choice may hold several marks, which radios cannot show.
  const Mark = isMultiSelect || solutions.length > 1 ? Checkbox : Radio

  return (
    <EditorCard>
      {/* Keeps its height, so the answers stay where they are once the rule is met. */}
      <p
        id={ruleId}
        role={isSolutionError ? "alert" : rule ? "status" : undefined}
        className={clsx(
          "min-h-5 text-sm",
          isSolutionError
            ? "-mt-1 -mb-3 rounded-lg bg-status-offline-bg px-3 py-1 font-medium text-status-offline-text"
            : "-mb-2 text-ink-medium",
        )}
      >
        {type === "poll"
          ? t("quizz:type.pollDesc")
          : rule && (blankMarkedText ? !issue && blankMarkedText : t(rule))}
      </p>

      <div
        role="group"
        aria-label={t("quizz:canvas.answers")}
        className={clsx("grid gap-2", isBoolean && "sm:grid-cols-2 sm:gap-4")}
      >
        {answers.map((answer, i) => {
          const isSelected = solutions.includes(i)
          const isLocked = isBoolean && i >= 2
          const label = ANSWERS_LABELS[i % ANSWERS_LABELS.length]

          return (
            <div key={i} className="flex min-w-0 items-start gap-2">
              <span aria-hidden="true" className="flex h-11 w-4 shrink-0 items-center justify-center text-sm font-semibold text-ink-medium">
                {label}
              </span>
              <div className={clsx(
                "flex min-w-0 flex-1 flex-col sm:gap-2",
                !isBoolean && "in-[.console-shell]:flex-row in-[.console-shell]:items-start in-[.console-shell]:gap-2 sm:flex-row sm:items-start",
              )}>
                <MathEntry
                  path={["answers", i]}
                  data-testid={`answer-input-${i}`}
                  aria-label={t("quizz:answerInputLabel", { label })}
                  placeholder={t("quizz:addAnswerPlaceholder")}
                  text={answer}
                  onText={(text) => updateAnswer(i, text)}
                />
                {!isUnscored && (
                  <label
                    className={clsx(
                      "flex min-h-11 shrink-0 items-center gap-1.5 rounded-theme border border-transparent px-3 text-sm sm:px-2",
                      // Beside the field, the words take two lines until there is room for one.
                      !isBoolean && "sm:max-xl:w-30 xl:w-44.25 max-sm:in-[.console-shell]:w-30 max-sm:in-[.console-shell]:px-2",
                      isSelected ? "font-semibold text-ink sm:border-ink sm:bg-surface-2" : "text-ink-muted sm:border-hairline",
                      isLocked ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-surface-2",
                    )}
                  >
                    <Mark
                      name={`${baseId}-correct`}
                      checked={isSelected}
                      onChange={() => toggleSolution(i)}
                      disabled={isLocked}
                      aria-label={t("quizz:markAnswerCorrectLabel", { label })}
                      aria-describedby={rule ? ruleId : undefined}
                      data-field-message={rule && i === firstToMark ? ruleId : undefined}
                      data-issue-path={isSolutionError && issue.path.length === 1 && i === firstToMark ? "solutions" : `solutions.${i}`}
                      className={clsx(
                        "size-4 shrink-0 aria-invalid:outline-2 aria-invalid:outline-offset-2 aria-invalid:outline-status-offline-text",
                        // On a phone, the rule stays in view above the second answer.
                        isSolutionError && "scroll-mt-52",
                      )}
                    />
                    <span className="min-w-0 leading-tight">
                      {t(isSelected ? "quizz:canvas.isCorrect" : "quizz:canvas.markCorrect")}
                    </span>
                  </label>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </EditorCard>
  )
}

const QuestionEditorAnswers = () => {
  const { currentQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const { id, type } = currentQuestion
  // What was removed or folded out belongs to one question and one type.
  const key = `${id}:${type}`

  if (type === "confidence") return <EditorCard hint={t("quizz:noAnswers.confidence")} />
  if (type === "word-cloud" || type === "brainstorm" || type === "micro-lesson") {
    return <AnswerLines key={key} />
  }
  if (type !== "boolean" && !currentQuestion.answers) return null

  return <AnswerRows key={key} />
}

export default QuestionEditorAnswers
