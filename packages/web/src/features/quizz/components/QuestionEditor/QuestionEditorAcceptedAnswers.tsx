import Select from "@razzoozle/web/components/Select"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useId } from "react"
import { useTranslation } from "react-i18next"
import { AddButton, EditorCard, EntryInput, insertAt, RemoveButton, UndoNotice, useRemoved } from "./editorParts"

type MatchMode = NonNullable<
  ReturnType<typeof useQuizzEditor>["currentQuestion"]["matchMode"]
>

const MATCH_MODES: MatchMode[] = ["exact", "normalized", "fuzzy"]
const MAX_ACCEPTED_ANSWERS = 20

const QuestionEditorAcceptedAnswers = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const matchModeId = useId()
  const stored = currentQuestion.acceptedAnswers ?? []
  // The first field is there from the start.
  const acceptedAnswers = stored.length ? stored : [""]
  const [removed, setRemoved] = useRemoved<{ index: number; text: string }>(acceptedAnswers.length)

  const save = (next: string[]) => {
    updateQuestion(currentIndex, { acceptedAnswers: next })
  }

  const removeAnswer = (index: number) => {
    const text = acceptedAnswers[index]
    setRemoved(text.trim() ? { index, text } : null)
    save(acceptedAnswers.filter((_, i) => i !== index))
  }

  return (
    <EditorCard title={t("quizz:typeAnswer.acceptedAnswersLabel")} hint={t("quizz:typeAnswer.minAnswersRequired")}>
      <div className="flex flex-col gap-2">
        {acceptedAnswers.map((answer, i) => (
          <div key={i} className="flex items-start gap-2">
            <EntryInput
              path={["acceptedAnswers", i]}
              aria-label={t("quizz:typeAnswer.acceptedAnswerItemLabel", { index: i + 1 })}
              placeholder={t("quizz:typeAnswer.acceptedAnswerPlaceholder")}
              value={answer}
              onChange={(e) => save(acceptedAnswers.map((a, at) => (at === i ? e.target.value : a)))}
            />
            {acceptedAnswers.length > 1 && (
              <RemoveButton
                label={t("quizz:typeAnswer.removeAcceptedAnswer", { index: i + 1 })}
                onClick={() => removeAnswer(i)}
              />
            )}
          </div>
        ))}
      </div>
      {removed && (
        <UndoNotice
          label={t("quizz:editor.answerRemoved")}
          onUndo={() => {
            save(insertAt(acceptedAnswers, removed.index, removed.text))
            setRemoved(null)
          }}
        />
      )}
      {acceptedAnswers.length < MAX_ACCEPTED_ANSWERS && (
        <AddButton
          label={t("quizz:typeAnswer.addAcceptedAnswer")}
          onClick={() => save([...acceptedAnswers, ""])}
        />
      )}

      <div className="flex flex-col items-start gap-1">
        <label htmlFor={matchModeId} className="block text-sm font-medium text-ink-muted">
          {t("quizz:typeAnswer.matchMode.label")}
        </label>
        <Select
          id={matchModeId}
          data-issue-path="matchMode"
          value={currentQuestion.matchMode ?? "normalized"}
          onChange={(e) =>
            updateQuestion(currentIndex, {
              matchMode: e.target.value as MatchMode,
            })
          }
        >
          {MATCH_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {t(`quizz:typeAnswer.matchMode.${mode}`)}
            </option>
          ))}
        </Select>
      </div>
    </EditorCard>
  )
}

export default QuestionEditorAcceptedAnswers
