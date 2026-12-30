import Button from "@razzoozle/web/components/Button"
import { fieldClasses } from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { reconcileWortartenTokens, tokensMatchSentence } from "@razzoozle/web/features/quizz/wortartenTokens"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { EditorCard, FieldIssue } from "./editorParts"

// Fixed German POS label set (v1). Matches rust/protocol/src/quizz.rs — the
// server evaluates `answerText` against these EXACT strings via `posSet`, so
// this list must stay in lockstep with the backend contract.
const POS_LABELS = [
  "Nomen",
  "Verb",
  "Adjektiv",
  "Artikel",
  "Pronomen",
  "Adverb",
  "Präposition",
  "Konjunktion",
]

const QuestionEditorWortarten = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const sentenceId = useId()
  const [toastError, setToastError] = useState<string>("")
  const warningTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(warningTimer.current), [])

  const sentence = currentQuestion.sentence ?? ""
  const tokens = currentQuestion.tokens ?? []
  const solutions = currentQuestion.solutions ?? []
  const disabledTokens = currentQuestion.disabledTokens ?? []
  const wordList = { sentence, tokens, solutions, disabledTokens }
  const sentenceEdit = useRef<typeof wordList | null>(null)

  const storedPosSet = currentQuestion.posSet ?? []
  const posOptions = [...storedPosSet, ...POS_LABELS.filter((label) => !storedPosSet.includes(label))]
  const tokensOutdated = !tokensMatchSentence(sentence, tokens)

  const updateSentence = (nextSentence: string, previous = wordList) => {
    updateQuestion(currentIndex, {
      sentence: nextSentence,
      ...reconcileWortartenTokens(previous, nextSentence),
      posSet: storedPosSet.length ? storedPosSet : POS_LABELS,
    })
  }

  const handlePosChange = (tokenIndex: number, posIndex: number) => {
    sentenceEdit.current = null
    const next = tokens.map((_, i) => solutions[i] ?? -1)
    next[tokenIndex] = posIndex
    updateQuestion(currentIndex, {
      solutions: next,
      posSet: posIndex < storedPosSet.length ? storedPosSet : posOptions,
    })
  }

  // Toggle disable/enable a token. Prevent disabling if it would be the last active token.
  const handleToggleDisable = (tokenIndex: number) => {
    const isCurrentlyDisabled = disabledTokens.includes(tokenIndex)

    if (!isCurrentlyDisabled) {
      // Check if this is the last active token
      const activeCount = tokens.filter((_, idx) => !disabledTokens.includes(idx)).length
      if (activeCount === 1) {
        setToastError(
          t(
            "quizz:wortarten.allTokensDisabledError",
            "Mindestens ein Wort muss aktiv sein",
          ),
        )
        clearTimeout(warningTimer.current)
        warningTimer.current = setTimeout(() => setToastError(""), 3000)
        return
      }

      // Disable this token
      sentenceEdit.current = null
      updateQuestion(currentIndex, {
        disabledTokens: [...disabledTokens, tokenIndex].sort((a, b) => a - b),
      })
    } else {
      // Enable this token
      sentenceEdit.current = null
      updateQuestion(currentIndex, {
        disabledTokens: disabledTokens.filter((idx) => idx !== tokenIndex),
        solutions: tokens.map((_, i) => solutions[i] ?? -1),
      })
    }
  }

  return (
    <EditorCard title={t("quizz:type.wortarten")}>
      <div className="flex flex-col gap-1">
        <label htmlFor={sentenceId} className="block text-sm font-medium text-ink-muted">
          {t("quizz:wortarten.sentence")}
        </label>
        <textarea
          id={sentenceId}
          value={sentence}
          onChange={(event) => {
            // A word can temporarily merge with its neighbour while typing.
            sentenceEdit.current ??= wordList
            updateSentence(event.target.value, sentenceEdit.current)
          }}
          onBlur={() => { sentenceEdit.current = null }}
          placeholder={t("quizz:wortarten.sentencePlaceholder")}
          data-field-message={`${sentenceId}-issue`}
          data-issue-path="sentence"
          className={`px-3 placeholder:font-normal aria-invalid:border-status-offline-text ${fieldClasses}`}
          rows={2}
        />
        <FieldIssue id={`${sentenceId}-issue`} path={["sentence"]} />
      </div>

      {tokensOutdated && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-status-pending-bg px-3 py-2 text-sm text-status-pending-text">
          <p role="status">{t("quizz:wortarten.tokensOutdated")}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              sentenceEdit.current = null
              updateSentence(sentence)
            }}
          >
            {t("quizz:wortarten.rebuildTokens")}
          </Button>
        </div>
      )}

      {tokens.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-ink-muted">
            {t("quizz:wortarten.tokensLabel")}
          </p>

          {toastError && (
            <p
              className="rounded-lg bg-status-offline-bg px-3 py-2 text-sm text-status-offline-text"
              role="alert"
            >
              {toastError}
            </p>
          )}

          {tokens.map((token, i) => {
            const isDisabled = disabledTokens.includes(i)
            const issueId = `${sentenceId}-word-${i}-issue`
            return (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span
                  className={`min-w-0 basis-full font-semibold wrap-anywhere lg:flex-1 lg:basis-0 ${
                    isDisabled ? "text-ink-subtle line-through" : "text-ink"
                  }`}
                >
                  {token}
                </span>
                <Select
                  data-testid={`wortarten-editor-pos-${i}`}
                  data-issue-path={`solutions.${i}`}
                  data-field-message={issueId}
                  value={solutions[i] ?? -1}
                  onChange={(e) => handlePosChange(i, Number(e.target.value))}
                  aria-label={`${t("quizz:wortarten.selectLabel")}: ${token}`}
                  disabled={isDisabled}
                  className="min-w-0 flex-1 lg:w-48 lg:flex-none aria-invalid:border-status-offline-text"
                >
                  <option value={-1}>{t("quizz:wortarten.selectLabel")}</option>
                  {posOptions.map((label, idx) => (
                    <option key={idx} value={idx}>
                      {t(`quizz:wortarten.pos.${label}`, label)}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="secondary"
                  size="sm"
                  className="shrink-0 lg:w-36"
                  data-testid={`wortarten-editor-disable-${i}`}
                  data-issue-path={`disabledTokens.${i}`}
                  onClick={() => handleToggleDisable(i)}
                >
                  {t(isDisabled ? "quizz:wortarten.enableTokenLabel" : "quizz:wortarten.disableTokenLabel")}
                </Button>
                <FieldIssue id={issueId} path={["solutions", i]} className="basis-full text-status-offline-text" />
              </div>
            )
          })}
        </div>
      )}
    </EditorCard>
  )
}

export default QuestionEditorWortarten
