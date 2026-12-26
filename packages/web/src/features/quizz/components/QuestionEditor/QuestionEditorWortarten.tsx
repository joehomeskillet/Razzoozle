import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { reconcileWortartenTokens, tokensMatchSentence } from "@razzoozle/web/features/quizz/wortartenTokens"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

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
    <div className="z-10 flex flex-col gap-4 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-4 shadow-[var(--shadow-flat)]">
      <div className="flex flex-col gap-3">
        <label htmlFor={sentenceId} className="text-sm font-semibold text-ink">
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
          className="rounded-lg border border-hairline bg-surface px-3 py-2 text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          rows={3}
        />
      </div>

      {tokensOutdated && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-status-pending-bg px-3 py-2 text-sm text-status-pending-text">
          <p role="status">{t("quizz:wortarten.tokensOutdated")}</p>
          <button
            type="button"
            onClick={() => {
              sentenceEdit.current = null
              updateSentence(sentence)
            }}
            className="min-h-11 rounded-lg border border-hairline bg-surface px-3 font-semibold text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          >
            {t("quizz:wortarten.rebuildTokens")}
          </button>
        </div>
      )}

      {tokens.length > 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-ink">
            {t("quizz:wortarten.tokensLabel")}
          </p>

          {toastError && (
            <div
              className="rounded-lg border border-hairline bg-status-offline-bg px-3 py-2 text-sm text-status-offline-text"
              role="alert"
            >
              {toastError}
            </div>
          )}

          <div className="flex flex-col gap-2">
            {tokens.map((token, i) => {
              const isDisabled = disabledTokens.includes(i)
              return (
                <div
                  key={i}
                  className={`flex flex-wrap items-center gap-3 rounded-lg border border-hairline bg-surface px-3 py-2 ${
                    isDisabled ? "opacity-50" : ""
                  }`}
                >
                  <span
                    className={`min-w-0 basis-full font-semibold wrap-anywhere lg:flex-1 lg:basis-0 ${
                      isDisabled
                        ? "text-ink-muted"
                        : "text-ink"
                    }`}
                  >
                    {token}
                  </span>
                  <select
                    data-testid={`wortarten-editor-pos-${i}`}
                    value={solutions[i] ?? -1}
                    onChange={(e) => handlePosChange(i, Number(e.target.value))}
                    aria-label={`${t("quizz:wortarten.selectLabel")}: ${token}`}
                    disabled={isDisabled}
                    className={`min-h-11 min-w-11 flex-1 rounded-lg border border-hairline bg-surface py-2 pr-9 pl-2 text-sm lg:flex-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] aria-invalid:border-status-offline-text ${
                      isDisabled
                        ? "cursor-not-allowed text-ink-muted"
                        : "text-ink"
                    }`}
                  >
                    <option value={-1}>{t("quizz:wortarten.selectLabel")}</option>
                    {posOptions.map((label, idx) => (
                      <option key={idx} value={idx}>
                        {t(`quizz:wortarten.pos.${label}`, label)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    data-testid={`wortarten-editor-disable-${i}`}
                    onClick={() => handleToggleDisable(i)}
                    aria-label={
                      isDisabled
                        ? t(
                            "quizz:wortarten.enableTokenLabel",
                            "Wort aktivieren",
                          )
                        : t(
                            "quizz:wortarten.disableTokenLabel",
                            "Wort deaktivieren",
                          )
                    }
                    className={`flex size-11 shrink-0 items-center justify-center rounded-lg border border-hairline text-sm font-semibold transition-colors ${
                      isDisabled
                        ? "bg-surface-3 text-ink hover:bg-surface-4"
                        : "bg-surface text-ink hover:bg-surface-2"
                    } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]`}
                    title={
                      isDisabled
                        ? t(
                            "quizz:wortarten.enableTokenLabel",
                            "Wort aktivieren",
                          )
                        : t(
                            "quizz:wortarten.disableTokenLabel",
                            "Wort deaktivieren",
                          )
                    }
                  >
                    {isDisabled ? "✓" : "—"}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export default QuestionEditorWortarten
