import type { Question } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { questionValidator } from "@razzoozle/common/validators/quizz"
import type { QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"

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
