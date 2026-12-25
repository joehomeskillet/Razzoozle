import type { Quizz } from "@razzoozle/common/types/game"
import {
  type CsvErrorCode,
  parseQuestionCsv,
} from "@razzoozle/common/utils/csvQuestionParser"
import { questionValidator } from "@razzoozle/common/validators/quizz"

const DEFAULT_COOLDOWN = 5
const DEFAULT_TIME = 30

export interface ImportRowError {
  /** 1-based line in the file. */
  line: number
  /** i18n key. */
  message: string
  /** CSV column the validator rejected. */
  field: string
}

export interface CsvImportPreview {
  /** The valid rows as a quiz, or null when there are none. */
  quizz: Quizz | null
  errors: ImportRowError[]
}

const PARSER_MESSAGES: Record<CsvErrorCode, string> = {
  emptyFile: "manager:quizz.csv.emptyFile",
  missingHeaders: "manager:quizz.csv.missingHeaders",
  unclosedQuote: "manager:quizz.csv.unclosedQuote",
  textAfterQuote: "manager:quizz.csv.textAfterQuote",
  extraColumns: "manager:quizz.csv.extraColumns",
  emptyQuestion: "errors:quizz.questionEmpty",
  tooFewAnswers: "errors:quizz.tooFewAnswers",
  invalidCorrectIndex: "manager:quizz.csv.invalidCorrectIndex",
}

/** Turns a CSV into a quiz. Every row goes through the editor's validator. */
export const prepareCsvImport = (
  subject: string,
  csvText: string,
): CsvImportPreview => {
  const parsed = parseQuestionCsv(csvText)
  const errors: ImportRowError[] = parsed.errors.map(({ line, code }) => ({
    line,
    message: PARSER_MESSAGES[code],
    field: "",
  }))
  const questions: Quizz["questions"] = []

  for (const row of parsed.questions) {
    const result = questionValidator.safeParse({
      question: row.question,
      type: row.type,
      answers: row.answers,
      solutions: [row.correctAnswerIndex],
      time: row.timeLimitSeconds ?? DEFAULT_TIME,
      cooldown: DEFAULT_COOLDOWN,
    })

    if (result.success) {
      questions.push(result.data)
      continue
    }

    const { message, path } = result.error.issues[0]
    const field = String(path[0] ?? "type")
    errors.push({
      line: row.line,
      message: message.startsWith("errors:")
        ? message
        : "manager:quizz.csv.invalidField",
      field: field === "time" ? "timeLimit" : field,
    })
  }

  return {
    quizz: questions.length > 0 ? { subject, questions } : null,
    errors: errors.sort((a, b) => a.line - b.line),
  }
}
