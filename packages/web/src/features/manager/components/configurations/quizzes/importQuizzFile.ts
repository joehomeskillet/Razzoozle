import { QUESTION_TYPES, type QuestionType } from "@razzoozle/common/constants"
import type { Quizz } from "@razzoozle/common/types/game"
import {
  parseQuestionCsv,
  type ParsedQuestionRow,
} from "@razzoozle/common/utils/csvQuestionParser"
import {
  questionValidator,
  quizzValidator,
} from "@razzoozle/common/validators/quizz"

export interface ImportRowError {
  line: number
  message: string
}

export interface CsvImportPreview {
  quizz: Quizz | null
  errors: ImportRowError[]
  validCount: number
}

const DEFAULT_COOLDOWN = 5
const DEFAULT_TIME = 30

function isQuestionType(value: string | undefined): value is QuestionType {
  return (
    value != null && (QUESTION_TYPES as readonly string[]).includes(value)
  )
}

function clampTime(value: number | undefined): number {
  if (value == null || !Number.isFinite(value)) return DEFAULT_TIME
  return Math.min(120, Math.max(5, Math.round(value)))
}

function rowToQuestion(row: ParsedQuestionRow): unknown {
  return {
    question: row.question,
    type: row.type,
    answers: row.answers,
    solutions: [row.correctAnswerIndex],
    time: clampTime(row.timeLimitSeconds),
    cooldown: DEFAULT_COOLDOWN,
  }
}

/**
 * Turn a teacher CSV into a quiz the existing quizz validator accepts.
 * Row errors keep the original file line. Valid rows go through questionValidator.
 */
export function prepareCsvImport(
  subject: string,
  csvText: string,
): CsvImportPreview {
  const parsed = parseQuestionCsv(csvText)
  const errors: ImportRowError[] = [...parsed.errors]
  const questions: Quizz["questions"] = []

  for (const row of parsed.questions) {
    if (!isQuestionType(row.type)) {
      errors.push({
        line: row.line,
        message: `Unknown question type: ${row.type ?? ""}`,
      })
      continue
    }

    const result = questionValidator.safeParse(rowToQuestion(row))
    if (!result.success) {
      errors.push({
        line: row.line,
        message: result.error.issues[0]?.message ?? "errors:quizz.failedToSave",
      })
      continue
    }

    questions.push(result.data)
  }

  if (questions.length === 0) {
    return { quizz: null, errors, validCount: 0 }
  }

  const quizz = quizzValidator.safeParse({ subject, questions })
  if (!quizz.success) {
    return {
      quizz: null,
      errors: [
        ...errors,
        {
          line: 0,
          message: quizz.error.issues[0]?.message ?? "errors:quizz.failedToSave",
        },
      ],
      validCount: questions.length,
    }
  }

  return { quizz: quizz.data, errors, validCount: questions.length }
}

export function subjectFromImportFilename(name: string): string {
  return name.trim().replace(/\.(csv|json)$/i, "").trim()
}
