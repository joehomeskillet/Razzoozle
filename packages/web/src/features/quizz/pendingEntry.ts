import { autoGenerateChunks } from "@razzoozle/common/utils/chunks"
import { chunkFits, questionMediaValidator } from "@razzoozle/common/validators/quizz"
import type { QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { v7 as uuid } from "uuid"

export const MAX_SEQUENCING_ITEMS = 16
const MAX_CHUNKS = 16

type Entry = Omit<QuestionWithId, "id">

interface PendingEntry<T> {
  /** With the typed entry taken over; the same object if there was none. */
  question: T
  /** Why the entry cannot be taken over, and the field it stands in. */
  issue?: { path: PropertyKey[]; message: string }
}

/** A YouTube page is not a media file. The preview pictures on img.youtube.com are. */
export const isYoutubePage = (url: string) =>
  /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)(?:[:/?#]|$)/i.test(url.trim())

/** Why a typed link cannot become a medium. */
export const mediaUrlProblem = (url: string) => {
  if (isYoutubePage(url)) return "quizz:question.media.youtubeUnsupported"
  const result = questionMediaValidator.safeParse({ url })
  return result.success ? undefined : result.error.issues[0].message
}

const words = (text: string) => text.trim().split(/\s+/).join(" ")

const chunkIssue = (chunks: string[]) => {
  if (chunks.length < 2) return "errors:quizz.tooFewChunks"
  if (chunks.length > MAX_CHUNKS) return "errors:quizz.tooManyChunks"
  if (!chunks.every(chunkFits)) return "errors:quizz.chunkTooLong"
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
      // A place in a picture leaves nothing to choose. Zones drawn on another
      // picture must be seen on the new one before they are saved.
      const isImage = question.type === "drop-pin" && !question.hotspots?.length
      const message = mediaUrlProblem(url) ?? (isImage ? undefined : "errors:quizz.mediaTypePending")
      if (message) return { question, issue: { path: ["media"], message } }
      question = { ...question, media: { type: "image", url } }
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
    const clearedDraft = { sentenceDraft: undefined, sentenceDraftChunks: undefined }
    if (words(sentence) === words(chunks.join(" "))) {
      return { question: { ...question, ...clearedDraft } }
    }
    const before = question.sentenceDraftChunks
    const changed = before !== undefined && JSON.stringify(before) !==
      JSON.stringify(chunks.filter((chunk) => chunk.trim()))
    const generated = autoGenerateChunks(sentence)
    const message = changed || !chunksAreGenerated(chunks) ? "errors:quizz.sentenceDraftPending" : chunkIssue(generated)
    if (message) return { question, issue: { path: ["sentenceDraft"], message } }
    return { question: { ...question, chunks: generated, ...clearedDraft } }
  }

  return { question }
}
