import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { shuffleChunksWithGuard } from "@razzoozle/common/utils/chunks"
import type { PreviewPayload } from "@razzoozle/web/features/quizz/preview/protocol"

/** Only the play-time fields of build_select_answer_data, without a clock or a session. */
export function localPreview(q: Question): PreviewPayload["select"] {
  const { question, type, answers, time, media, min, max, step, unit, bonus, practice, submittedBy } = q
  return {
    question, type, answers, time, media, min, max, step, unit, bonus, practice, submittedBy,
    totalPlayer: 1,
    shuffledChunks: type === "sentence-builder" && q.chunks ? shuffleChunksWithGuard(q.chunks) : undefined,
  }
}

export function previewPayload(question: Question): PreviewPayload {
  return {
    select: localPreview(question),
    index: 0,
    total: 1,
    run: 1,
    playable: false,
    right: isUnscoredQuestionType(question.type) ? undefined : question.solutions,
  }
}
