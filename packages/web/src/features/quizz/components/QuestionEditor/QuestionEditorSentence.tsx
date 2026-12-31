import { autoGenerateChunks } from "@razzoozle/common/utils/chunks"
import Button from "@razzoozle/web/components/Button"
import { RichText } from "@razzoozle/web/components/RichText"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { ArrowDown, ArrowUp } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { AddButton, EditorCard, insertAt, MathEntry, RemoveButton, UndoNotice, useRemoved } from "./editorParts"

const MAX_CHUNKS = 16

const QuestionEditorSentence = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")

  const sentenceId = useId()
  const chunks = currentQuestion.chunks ?? []
  const filledChunks = chunks.filter((chunk) => chunk.trim())
  const [removed, setRemoved] = useRemoved<{ index: number; text: string }>(chunks.length)
  const [localSentence, setLocalSentence] = useState(currentQuestion.sentenceDraft ?? chunks.join(" "))

  const changeSentence = (sentence: string) => {
    setLocalSentence(sentence)
    // Until its chunks are generated, the sentence is an open entry of this question.
    const open = sentence.trim() !== "" && sentence !== chunks.join(" ")
    updateQuestion(currentIndex, open
      ? { sentenceDraft: sentence }
      : { sentenceDraft: undefined, sentenceDraftChunks: undefined })
  }

  const updateChunks = (next: string[]) => {
    updateQuestion(currentIndex, {
      chunks: next,
      sentenceDraftChunks: currentQuestion.sentenceDraft ? currentQuestion.sentenceDraftChunks ?? filledChunks : undefined,
    })
  }

  const updateChunk = (index: number, value: string) => {
    const next = chunks.map((c, i) => (i === index ? value : c))
    updateChunks(next)
  }

  const addChunk = () => {
    updateChunks([...chunks, ""])
  }

  const removeChunk = (index: number) => {
    setRemoved(chunks[index].trim() ? { index, text: chunks[index] } : null)
    const next = chunks.filter((_, i) => i !== index)
    updateChunks(next)
  }

  const moveChunkUp = (index: number) => {
    if (index <= 0) {
      return
    }
    const next = [...chunks]
    const temp = next[index]!
    next[index] = next[index - 1]!
    next[index - 1] = temp
    updateChunks(next)
  }

  const moveChunkDown = (index: number) => {
    if (index >= chunks.length - 1) {
      return
    }
    const next = [...chunks]
    const temp = next[index]!
    next[index] = next[index + 1]!
    next[index + 1] = temp
    updateChunks(next)
  }

  const handleAutoGenerate = () => {
    if (localSentence.trim()) {
      const generated = autoGenerateChunks(localSentence)
      setRemoved(null)
      updateQuestion(currentIndex, { chunks: generated, sentenceDraft: undefined, sentenceDraftChunks: undefined })
    }
  }

  return (
    <EditorCard title={t("quizz:type.sentenceBuilder")} hint={t("quizz:sentenceBuilder.minChunksRequired")}>
      <div className="flex flex-col gap-1">
        <label htmlFor={sentenceId} className="block text-sm font-medium text-ink-muted">
          {t("quizz:sentenceBuilder.sentenceLabel")}
        </label>
        <div className="flex flex-wrap items-start gap-2">
          <MathEntry
            path={["sentenceDraft"]}
            id={sentenceId}
            className="basis-48"
            data-testid="sentence-builder-sentence"
            text={localSentence}
            onText={changeSentence}
            placeholder={t("quizz:sentenceBuilder.sentencePlaceholder")}
          />
          <Button variant="secondary" size="sm" onClick={handleAutoGenerate} disabled={!localSentence.trim()}>
            {t("quizz:sentenceBuilder.autoGenerate")}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-ink-muted">{t("quizz:sentenceBuilder.chunksLabel")}</p>
        {chunks.map((chunk, i) => (
          <div key={i} className="flex flex-wrap items-start gap-2">
            <MathEntry
              path={["chunks", i]}
              className="basis-full sm:basis-0"
              placeholder={t("quizz:sentenceBuilder.chunkPlaceholder")}
              text={chunk}
              onText={(text) => updateChunk(i, text)}
            />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => moveChunkUp(i)}
              disabled={i === 0}
              aria-label={t("quizz:sentenceBuilder.moveUp")}
            >
              <ArrowUp aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => moveChunkDown(i)}
              disabled={i === chunks.length - 1}
              aria-label={t("quizz:sentenceBuilder.moveDown")}
            >
              <ArrowDown aria-hidden />
            </Button>
            {chunks.length > 2 && (
              <RemoveButton
                label={t("quizz:sentenceBuilder.removeChunk", { index: i + 1 })}
                onClick={() => removeChunk(i)}
              />
            )}
          </div>
        ))}
        {removed && (
          <UndoNotice
            onUndo={() => {
              updateChunks(insertAt(chunks, removed.index, removed.text))
              setRemoved(null)
            }}
          />
        )}
        {chunks.length < MAX_CHUNKS && (
          <AddButton label={t("quizz:sentenceBuilder.addChunk")} onClick={addChunk} data-issue-path={chunks.length ? undefined : "chunks"} />
        )}
      </div>

      {filledChunks.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-ink-subtle">{t("quizz:sentenceBuilder.preview")}</p>
          <div className="flex flex-wrap gap-2">
            {filledChunks.map((chunk, i) => (
              <span
                key={i}
                className="inline-flex max-w-full items-center rounded-sm wrap-anywhere bg-surface-3 px-3 py-1 text-sm text-ink-muted"
              >
                <RichText text={chunk} plainFallback />
              </span>
            ))}
          </div>
        </div>
      )}
    </EditorCard>
  )
}

export default QuestionEditorSentence
