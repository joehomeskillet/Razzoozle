import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import Markdown from "@razzoozle/web/components/Markdown"
import {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "@razzoozle/web/features/game/utils/constants"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import clsx from "clsx"
import { Check } from "lucide-react"
import { useContext, useEffect, useId } from "react"
import { useTranslation } from "react-i18next"
import {
  AddButton,
  Disclosure,
  EditorCard,
  EntryInput,
  FieldIssue,
  focusNextField,
  insertAt,
  RemoveButton,
  UndoNotice,
  useRemoved,
} from "./editorParts"
import { syncMarkdownPreview } from "./QuestionEditorTitle"

/** Non-color shape differentiator matching AnswerButton (design.md guardrail #3). */
const AnswerShapeIcon = ({ index }: { index: number }) => {
  const shape = index % 4

  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className="size-3.5 shrink-0"
    >
      {shape === 0 && <polygon points="12,3 22,21 2,21" />}
      {shape === 1 && <polygon points="12,2 22,12 12,22 2,12" />}
      {shape === 2 && <circle cx="12" cy="12" r="10" />}
      {shape === 3 && <rect x="3" y="3" width="18" height="18" rx="1.5" />}
    </svg>
  )
}

/** Replace one answer line. Ungraded editors call this without a solutions array. */
export function applyAnswerDraft(answers: string[], index: number, value: string): string[] {
  const next = answers.slice()
  next[index] = value
  return next
}

const MAX_ANSWERS = 4

/** Changing, adding, removing and restoring the answers of the open question. */
const useAnswers = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { type } = currentQuestion
  const isBoolean = type === "boolean"
  const isUnscored = isUnscoredQuestionType(type)
  const isSingleSolution = !type || type === "choice" || isBoolean
  const stored = currentQuestion.answers ?? []
  const answers = isBoolean && stored.length < 2
    ? [stored[0] ?? "", ""]
    : stored.length ? stored : [""]
  const solutions = currentQuestion.solutions ?? []
  const [removed, setRemoved] = useRemoved<{ index: number; text: string; marked: boolean }>(answers.length)

  const save = (nextAnswers: string[], nextSolutions: number[]) => {
    updateQuestion(
      currentIndex,
      isUnscored ? { answers: nextAnswers } : { answers: nextAnswers, solutions: nextSolutions },
    )
  }

  const updateAnswer = (index: number, value: string) => {
    updateQuestion(currentIndex, { answers: applyAnswerDraft(answers, index, value) })
  }

  const addAnswer = () => {
    updateQuestion(currentIndex, { answers: [...answers, ""] })
  }

  const removeAnswer = (index: number) => {
    const text = answers[index]
    const marked = solutions.includes(index)
    setRemoved(text.trim() || marked ? { index, text, marked } : null)
    save(
      answers.filter((_, i) => i !== index),
      solutions
        .filter((s) => s !== index && s >= 0 && s < answers.length)
        .map((s) => (s > index ? s - 1 : s)),
    )
  }

  const undoRemoval = removed && (() => {
    const { index, text } = removed
    const kept = solutions.map((s) => (s >= index ? s + 1 : s))
    // Another answer may have been marked instead, and only one can be right.
    const marked = removed.marked && !(isSingleSolution && kept.length > 0)
    save(
      insertAt(answers, index, text),
      marked ? [...kept, index].sort((a, b) => a - b) : kept,
    )
    setRemoved(null)
  })

  return { answers, solutions, isUnscored, isSingleSolution, updateAnswer, addAnswer, removeAnswer, undoRemoval }
}

/** Entries nobody selects: optional examples and the lines of a study note. */
const AnswerLines = () => {
  const { currentQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const { answers, updateAnswer, addAnswer, removeAnswer, undoRemoval } = useAnswers()
  const isMicroLesson = currentQuestion.type === "micro-lesson"

  const lines = (
    <>
      <div className="flex flex-col gap-2">
        {answers.map((answer, i) => (
          <div key={i} className="flex items-start gap-2">
            <EntryInput
              path={["answers", i]}
              data-testid={`answer-input-${i}`}
              aria-label={t(isMicroLesson ? "quizz:microLesson.lineInputLabel" : "quizz:examples.inputLabel", { label: isMicroLesson ? i + 1 : ANSWERS_LABELS[i] })}
              placeholder={t(isMicroLesson ? "quizz:microLesson.addLinePlaceholder" : "quizz:examples.placeholder")}
              value={answer}
              onChange={(e) => updateAnswer(i, e.target.value)}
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
      {undoRemoval && <UndoNotice onUndo={undoRemoval} />}
      {answers.length < MAX_ANSWERS && (
        <AddButton
          label={t(isMicroLesson ? "quizz:microLesson.addLineCountLabel" : "quizz:examples.add")}
          onClick={addAnswer}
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

/** Coloured tiles for the answers the players choose from. */
const AnswerTiles = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { issue, setIssue } = useContext(EditorFeedbackContext)
  const { t } = useTranslation(["quizz", "errors"])
  const baseId = useId()
  const {
    answers, solutions, isUnscored, isSingleSolution, updateAnswer, addAnswer, removeAnswer, undoRemoval,
  } = useAnswers()
  const isBoolean = currentQuestion.type === "boolean"
  const isMultiSelect = currentQuestion.type === "multiple-select"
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

  const toggleSolution = (index: number) => {
    const others = solutions.filter((s) => s !== index)
    const next = isSingleSolution || !solutions.includes(index)
      ? [...(isSingleSolution ? [] : solutions), index]
      : others.length > 0 ? others : [index]
    updateQuestion(currentIndex, { solutions: next })
  }

  return (
    <div data-editor-fields className="z-10 flex flex-col gap-2" onKeyDown={focusNextField}>
      {/* Keeps its height, so the tiles stay where they are once the rule is met. */}
      <p
        id={ruleId}
        role={isSolutionError ? "alert" : rule ? "status" : undefined}
        className={clsx(
          "min-h-5 px-3 text-sm",
          isSolutionError
            ? "-my-1 rounded-lg bg-status-offline-bg py-1 font-medium text-status-offline-text"
            : "text-ink-medium",
        )}
      >
        {currentQuestion.type === "poll"
          ? t("quizz:type.pollDesc")
          : rule && (blankMarkedText ? !issue && blankMarkedText : t(rule))}
      </p>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {answers.map((answer, i) => {
          const isSelected = solutions.includes(i)
          const label = ANSWERS_LABELS[i % ANSWERS_LABELS.length]
          const inputId = `${baseId}-answer-${i}`
          const labelId = `${inputId}-label`
          const issueId = `${inputId}-issue`

          return (
            <div
              key={i}
              className={clsx(
                "grid grid-cols-[1fr_auto] content-start items-center gap-x-2 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] p-3 shadow-[var(--shadow-flat)]",
                ANSWERS_COLORS[i % ANSWERS_COLORS.length],
              )}
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-fit items-center gap-1.5 rounded-md bg-[var(--surface)]/40 px-2 text-sm font-bold text-answer-text md:text-base"
              >
                <AnswerShapeIcon index={i} />
                <span>{label}</span>
              </span>
              {/* Tab reaches the text before the controls above it. */}
              <div className="col-span-2 row-start-2 min-w-0">
                <label id={labelId} htmlFor={inputId} className="sr-only">
                  {t("quizz:answerInputLabel", { label })}
                </label>
                <input
                  id={inputId}
                  type="text"
                  data-testid={`answer-input-${i}`}
                  aria-labelledby={labelId}
                  data-field-message={issueId}
                  className="min-h-11 w-full rounded-lg border-0 bg-[var(--surface)]/40 px-3 py-2 font-semibold text-answer-text placeholder:font-normal placeholder:text-answer-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                  placeholder={t("quizz:addAnswerPlaceholder")}
                  value={answer}
                  onChange={(e) => updateAnswer(i, e.target.value)}
                />
                <FieldIssue
                  id={issueId}
                  path={["answers", i]}
                  className="mt-2 rounded-lg bg-status-offline-bg px-3 py-1.5 text-status-offline-text"
                />
              </div>
              <div className="col-start-2 row-start-1 flex min-h-11">
                {!isUnscored && (
                  <button
                    type="button"
                    onClick={() => toggleSolution(i)}
                    disabled={isBoolean && i >= 2}
                    aria-pressed={isSelected}
                    aria-label={t("quizz:markAnswerCorrectLabel", { label })}
                    aria-describedby={rule ? ruleId : undefined}
                    data-field-message={rule && i === firstToMark ? ruleId : undefined}
                    className={clsx(
                      "group flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] aria-invalid:outline-2 aria-invalid:outline-offset-2 aria-invalid:outline-answer-text disabled:cursor-not-allowed disabled:opacity-40",
                      // On a phone, the rule stays in view above the second tile.
                      isSolutionError && "scroll-mt-52",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={clsx(
                        "flex size-7 items-center justify-center rounded-full border-2 transition group-enabled:group-hover:shadow-[var(--shadow-flat)]",
                        isSelected
                          ? "border-answer-text bg-[var(--surface)] text-status-online-text"
                          : "border-answer-text supports-[color:color-mix(in_oklab,black,white)]:border-answer-text/70 bg-transparent supports-[color:color-mix(in_oklab,black,white)]:bg-[var(--surface)]/30 group-aria-invalid:border-status-offline-text group-aria-invalid:bg-status-offline-bg",
                      )}
                    >
                      {isSelected && <Check className="size-4 stroke-5" />}
                    </span>
                  </button>
                )}
                {answers.length > 2 && (
                  <RemoveButton
                    label={t("quizz:typeAnswer.removeAcceptedAnswer", { index: label })}
                    onClick={() => removeAnswer(i)}
                    className="text-answer-text supports-[color:color-mix(in_oklab,black,white)]:enabled:hover:bg-[var(--surface)]/40"
                  />
                )}
              </div>
              {answer.trim() !== "" && (
                <div
                  hidden
                  ref={(preview) => syncMarkdownPreview(preview, answer)}
                  className="col-span-2 px-3 pt-2 text-sm text-answer-text"
                >
                  <Markdown>{answer}</Markdown>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {undoRemoval && <UndoNotice label={t("quizz:editor.answerRemoved")} onUndo={undoRemoval} />}
      {!isBoolean && answers.length < MAX_ANSWERS && (
        <AddButton label={t("quizz:addAnswerCountLabel")} onClick={addAnswer} />
      )}
    </div>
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

  return <AnswerTiles key={key} />
}

export default QuestionEditorAnswers
