import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { questionValidator } from "@razzoozle/common/validators/quizz"
import { formatFillBlankSentence } from "@razzoozle/web/features/game/utils/fill-blank-spacing"
import type { QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { solutionLine } from "@razzoozle/web/features/quizz/components/QuestionPreview"

type PreparedQuestion =
  | { question: Question; error?: undefined; path?: undefined }
  | { question?: undefined; error: string; path: PropertyKey[] }

/**
 * Turn an editor question into the catalog payload, with the same cleanup and
 * check as saving a quiz. Returns the error key of the first problem instead of
 * a question the server would reject.
 */
export const prepareCatalogQuestion = ({
  id: _id,
  ...rest
}: QuestionWithId): PreparedQuestion => {
  const question = dropEmptyAnswers(projectQuestionForSave(rest))
  const result = questionValidator.safeParse(question)

  if (result.success) {
    return { question }
  }

  const { message, path } = result.error.issues[0]

  // Structural issues carry zod's own English text, which has no translation.
  return {
    error: message.startsWith("errors:") ? message : "errors:catalog.invalid",
    path,
  }
}

export const parseTags = (value: string) => [
  ...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean)),
]

/** Keep the answer order. Only choice questions store indices into answers. */
export function catalogAnswers(question: Question, t: Parameters<typeof solutionLine>[1]) {
  const { type = "choice", solutions = [] } = question
  const solution = (text: string) => ({ text, correct: true })
  switch (type) {
    case "type-answer":
      return (question.acceptedAnswers ?? []).map(solution)
    case "matching":
      return (question.leftItems ?? []).map(item => solution(`${item.label} – ${item.options[item.correctIndex]}`))
    case "fill-blank":
      if (!question.segments?.length) return (question.slots ?? []).map(slot => solution(slot.options[slot.correctIndex]))
      return [solution(formatFillBlankSentence(question.segments, (question.slots ?? []).map(slot => slot.options[slot.correctIndex])))]
    case "wortarten":
      return (question.tokens ?? []).flatMap((token, index) => question.disabledTokens?.includes(index)
        ? [] : [solution(`${token} – ${question.posSet?.[solutions[index]] ?? ""}`)])
    case "sequencing":
    case "sentence-builder":
    case "mathematik":
    case "slider": {
      const line = solutionLine(question, t)
      return line ? [solution(type === "mathematik" && question.unit ? `${line} ${question.unit}` : line)] : []
    }
    case "drop-pin":
      return []
    default:
      return (question.answers ?? []).map((text, index) => ({
        text, correct: !isUnscoredQuestionType(type) && solutions.includes(index),
      }))
  }
}
