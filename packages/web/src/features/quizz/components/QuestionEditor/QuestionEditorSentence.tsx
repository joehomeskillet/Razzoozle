import { autoGenerateChunks } from "@razzoozle/common/utils/chunks"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { ArrowDown, ArrowUp, Minus, Plus } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

const QuestionEditorSentence = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")

  const chunks = currentQuestion.chunks ?? []
  const [localSentence, setLocalSentence] = useState(currentQuestion.sentenceDraft ?? chunks.join(" "))

  const changeSentence = (sentence: string) => {
    setLocalSentence(sentence)
    // Until its chunks are generated, the sentence is an open entry of this question.
    const open = sentence.trim() !== "" && sentence !== chunks.join(" ")
    updateQuestion(currentIndex, { sentenceDraft: open ? sentence : undefined })
  }

  const updateChunk = (index: number, value: string) => {
    const next = chunks.map((c, i) => (i === index ? value : c))
    updateQuestion(currentIndex, { chunks: next, sentenceDraft: undefined })
  }

  const addChunk = () => {
    if (chunks.length >= 16) {
      return
    }
    updateQuestion(currentIndex, { chunks: [...chunks, ""] })
  }

  const removeChunk = (index: number) => {
    if (chunks.length <= 2) {
      return
    }
    const next = chunks.filter((_, i) => i !== index)
    updateQuestion(currentIndex, { chunks: next, sentenceDraft: undefined })
  }

  const moveChunkUp = (index: number) => {
    if (index <= 0) {
      return
    }
    const next = [...chunks]
    const temp = next[index]!
    next[index] = next[index - 1]!
    next[index - 1] = temp
    updateQuestion(currentIndex, { chunks: next, sentenceDraft: undefined })
  }

  const moveChunkDown = (index: number) => {
    if (index >= chunks.length - 1) {
      return
    }
    const next = [...chunks]
    const temp = next[index]!
    next[index] = next[index + 1]!
    next[index + 1] = temp
    updateQuestion(currentIndex, { chunks: next, sentenceDraft: undefined })
  }

  const handleAutoGenerate = () => {
    if (localSentence.trim()) {
      const generated = autoGenerateChunks(localSentence)
      updateQuestion(currentIndex, { chunks: generated, sentenceDraft: undefined })
    }
  }

  return (
    <div className="z-10 flex flex-col gap-4 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-4 shadow-[var(--shadow-flat)]">
      <div className="flex flex-col gap-3">
        <label className="text-sm font-semibold text-ink-muted">
          {t("quizz:sentenceBuilder.sentenceLabel", {
            defaultValue: "Correct sentence",
          })}
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            data-testid="sentence-builder-sentence"
            value={localSentence}
            onChange={(e) => changeSentence(e.target.value)}
            className="min-h-11 min-w-0 flex-1 basis-48 rounded-lg border border-[var(--border-hairline)] bg-surface px-3 py-2 text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            placeholder={t("quizz:sentenceBuilder.sentencePlaceholder", {
              defaultValue: "Type the correct sentence...",
            })}
          />
          <button
            type="button"
            onClick={handleAutoGenerate}
            disabled={!localSentence.trim()}
            className="bg-surface-3 enabled:hover:bg-surface-2 flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2 font-semibold text-ink transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          >
            {t("quizz:sentenceBuilder.autoGenerate", {
              defaultValue: "Auto-generate",
            })}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-ink-muted">
            {t("quizz:sentenceBuilder.chunksLabel", {
              defaultValue: "Chunks",
            })}
          </div>
          <button
            type="button"
            onClick={addChunk}
            disabled={chunks.length >= 16}
            aria-label={t("quizz:sentenceBuilder.addChunk", {
              defaultValue: "Add chunk",
            })}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-surface-4 text-ink-medium transition-colors enabled:hover:bg-surface-5 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          >
            <Plus className="size-5" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {chunks.map((chunk, i) => (
            <div key={i} className="flex flex-wrap items-stretch gap-2">
              <input
                className="min-h-11 min-w-0 flex-1 basis-full sm:basis-0 rounded-lg border border-[var(--border-hairline)] bg-surface px-3 py-2 text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                placeholder={t("quizz:sentenceBuilder.chunkPlaceholder", {
                  defaultValue: "Chunk",
                })}
                value={chunk}
                onChange={(e) => updateChunk(i, e.target.value)}
              />
              <button
                type="button"
                onClick={() => moveChunkUp(i)}
                disabled={i === 0}
                aria-label={t("quizz:sentenceBuilder.moveUp", {
                  defaultValue: "Move up",
                })}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-surface-4 text-ink-medium transition-colors enabled:hover:bg-surface-5 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <ArrowUp className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => moveChunkDown(i)}
                disabled={i === chunks.length - 1}
                aria-label={t("quizz:sentenceBuilder.moveDown", {
                  defaultValue: "Move down",
                })}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-surface-4 text-ink-medium transition-colors enabled:hover:bg-surface-5 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <ArrowDown className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => removeChunk(i)}
                disabled={chunks.length <= 2}
                aria-label={t("quizz:sentenceBuilder.removeChunk", {
                  index: i + 1,
                  defaultValue: "Remove chunk",
                })}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-status-offline-bg text-status-offline-text transition-colors enabled:hover:bg-surface-2 in-[.console-shell]:enabled:hover:bg-danger-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <Minus className="size-5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold text-ink-medium">
          {t("quizz:sentenceBuilder.preview", {
            defaultValue: "Players will see these chips shuffled",
          })}
        </p>
        <div className="flex flex-wrap gap-2">
          {chunks.map((chunk, i) => (
            <span
              key={i}
              className="inline-flex max-w-full items-center rounded-full wrap-anywhere bg-surface-3 px-3 py-1 text-sm text-ink-muted"
            >
              {chunk || "—"}
            </span>
          ))}
        </div>
      </div>

      {chunks.length < 2 && (
        <p className="text-sm text-status-pending-text">
          {t("quizz:sentenceBuilder.minChunksRequired", {
            defaultValue: "At least 2 chunks required",
          })}
        </p>
      )}
    </div>
  )
}

export default QuestionEditorSentence
