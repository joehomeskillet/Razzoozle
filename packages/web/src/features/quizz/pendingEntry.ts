import { autoGenerateChunks } from "@razzoozle/common/utils/chunks"
import { questionMediaValidator } from "@razzoozle/common/validators/quizz"
import type { QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { v7 as uuid } from "uuid"

export const MAX_SEQUENCING_ITEMS = 16
const MAX_CHUNKS = 16
const MAX_CHUNK_LENGTH = 40

type Entry = Omit<QuestionWithId, "id">

interface PendingEntry<T> {
  /** With the typed entry taken over; the same object if there was none. */
  question: T
  /** Why the entry cannot be taken over, and the field it stands in. */
  issue?: { path: PropertyKey[]; message: string }
}

const words = (text: string) => text.trim().split(/\s+/).join(" ")

const chunkIssue = (chunks: string[]) => {
  if (chunks.length < 2) return "errors:quizz.tooFewChunks"
  if (chunks.length > MAX_CHUNKS) return "errors:quizz.tooManyChunks"
  if (chunks.some((chunk) => Array.from(chunk).length > MAX_CHUNK_LENGTH)) return "errors:quizz.chunkTooLong"
}

/** True if new chunks from another sentence lose no work done by hand. */
const chunksAreGenerated = (chunks: string[]) => {
  const filled = chunks.filter((chunk) => chunk.trim())
  const generated = autoGenerateChunks(filled.join(" "))
  return filled.length === generated.length && filled.every((chunk, i) => chunk === generated[i])
}

/**
 * Text typed next to an "add" button counts as entered when the teacher saves:
 * leaving it out would report an incomplete question as saved.
 */
export const adoptPendingEntry = <T extends Entry>(input: T): PendingEntry<T> => {
  let question = input
  if (question.mediaUrlDraft !== undefined && (question.type as string) !== "vokabelliste") {
    const url = question.mediaUrlDraft.trim()
    if (url && url !== question.media?.url) {
      const result = questionMediaValidator.safeParse({ url })
      const message = result.success ? "errors:quizz.mediaTypePending" : result.error.issues[0].message
      return { question, issue: { path: ["media"], message } }
    }
    question = { ...question, mediaUrlDraft: undefined }
  }

  if (question.type === "sequencing") {
    const label = question.sequencingDraft?.trim()
    if (!label) return { question }
    const items = question.items ?? []
    const refuse = (message: string) => ({ question, issue: { path: ["sequencingDraft"], message } })
    if (items.length >= MAX_SEQUENCING_ITEMS) return refuse("errors:quizz.sequencingMaxItems")
    if (items.some((item) => item.label.trim() === label)) return refuse("errors:quizz.sequencingDuplicateLabel")
    const id = uuid()
    return {
      question: {
        ...question,
        items: [...items, { id, label }],
        correctOrder: [...(question.correctOrder ?? []), id],
        sequencingDraft: undefined,
      },
    }
  }

  if (question.type === "sentence-builder") {
    const sentence = question.sentenceDraft?.trim()
    if (!sentence) return { question }
    const chunks = question.chunks ?? []
    if (words(sentence) === words(chunks.join(" "))) {
      return { question: { ...question, sentenceDraft: undefined } }
    }
    const generated = autoGenerateChunks(sentence)
    const message = chunksAreGenerated(chunks) ? chunkIssue(generated) : "errors:quizz.sentenceDraftPending"
    if (message) return { question, issue: { path: ["sentenceDraft"], message } }
    return { question: { ...question, chunks: generated, sentenceDraft: undefined } }
  }

  return { question }
}
