import type { Quizz } from "@razzoozle/common/types/game"
import {
  type CsvErrorCode,
  DEFAULT_QUIZ_IMPORT_TIME,
  parseQuestionCsv,
} from "@razzoozle/common/utils/csvQuestionParser"
import { questionValidator, quizzValidator } from "@razzoozle/common/validators/quizz"

const DEFAULT_COOLDOWN = 5

export interface ImportRowError {
  /** 1-based line in the file. */
  line: number
  /** i18n key. */
  message: string
  /** Field the validator rejected. */
  field: string
}

export interface QuizzImportPreview {
  format: "csv" | "json"
  subject: string
  questions: string[]
  /** Quiz ready for title validation, or null if the file cannot be saved. */
  quizz: Quizz | null
  errors: ImportRowError[]
}

export const importTitleValidator = quizzValidator.shape.subject
const jsonImportValidator = quizzValidator.omit({ subject: true })

export function decodeQuizFile(buffer: ArrayBuffer, allowWindows1252: boolean) {
  const bytes = new Uint8Array(buffer)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le", { fatal: true }).decode(bytes)
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be", { fatal: true }).decode(bytes)
  }
  const content = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
    ? bytes.subarray(3)
    : bytes
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content)
  } catch (error) {
    if (!allowWindows1252) throw error
    return new TextDecoder("windows-1252").decode(content)
  }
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
  invalidCorrectAnswer: "manager:quizz.csv.invalidCorrectAnswer",
  ambiguousCorrectAnswer: "manager:quizz.csv.ambiguousCorrectAnswer",
}

/** Turns a CSV into a quiz. Every row goes through the editor's validator. */
export const prepareCsvImport = (
  subject: string,
  csvText: string,
): QuizzImportPreview => {
  const parsed = parseQuestionCsv(csvText)
  const errors: ImportRowError[] = parsed.errors.map(({ line, code }) => ({
    line: Math.max(1, line),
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
      time: row.timeLimitSeconds ?? DEFAULT_QUIZ_IMPORT_TIME,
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
    format: "csv",
    subject,
    questions: questions.map(({ question }) => question),
    quizz: questions.length > 0 ? { subject, questions } : null,
    errors: errors.sort((a, b) => a.line - b.line),
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

// Validation paths identify properties and array entries. Locate their starting
// lines in valid JSON, keeping punctuation inside quoted strings out of the scan.
function locateJsonLines(text: string) {
  let line = 1
  let depth = 0
  let previous = ""
  let key = ""
  let inQuestions = false
  let startsQuestion = false
  const fields = new Map<string, number>()
  const questions: number[] = []

  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[[\]{},:]|\r\n?|\n|[^\s"[\]{},:]+/g)) {
    if (token[0] === "\r" || token === "\n") {
      line += 1
      continue
    }
    if (depth === 1 && token[0] === '"' && (previous === "{" || previous === ",")) {
      key = JSON.parse(token) as string
      fields.set(key, line)
      if (key === "questions") questions.length = 0
    }
    if (inQuestions && depth === 2) {
      if (token === "]") inQuestions = false
      else if (token === ",") startsQuestion = true
      else if (startsQuestion) {
        questions.push(line)
        startsQuestion = false
      }
    }
    if (depth === 1 && token === "[" && previous === ":" && key === "questions") {
      inQuestions = true
      startsQuestion = true
    }
    if (token === "{" || token === "[") depth += 1
    if (token === "}" || token === "]") depth -= 1
    previous = token
  }
  return { fields, questions }
}

export function prepareJsonImport(filenameTitle: string, text: string): QuizzImportPreview {
  const preview: QuizzImportPreview = {
    format: "json", subject: filenameTitle, questions: [], quizz: null, errors: [],
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    const position = /\bposition (\d+)/i.exec(message)?.[1]
    const reportedLine = /\bline (\d+)/i.exec(message)?.[1]
    const line = reportedLine ? Number(reportedLine) : position || /unexpected end/i.test(message)
      ? text.slice(0, position ? Number(position) : text.length).split(/\r\n?|\n/).length
      : 1
    preview.errors.push({ line, message: "manager:quizz.invalidJson", field: "" })
    return preview
  }

  if (isRecord(data)) {
    if (typeof data.subject === "string") preview.subject = data.subject
    if (Array.isArray(data.questions)) {
      for (const question of data.questions as unknown[]) {
        if (!isRecord(question)) continue
        if (typeof question.question === "string") preview.questions.push(question.question)
        if (question.cooldown === undefined) question.cooldown = DEFAULT_COOLDOWN
        if (question.time === undefined) question.time = DEFAULT_QUIZ_IMPORT_TIME
      }
    }
  }
  const result = jsonImportValidator.safeParse(data)
  if (result.success) {
    preview.quizz = { subject: preview.subject, ...result.data }
  } else {
    const lines = locateJsonLines(text)
    preview.errors = result.error.issues.map(({ path, message }) => {
      const field = String(path[0] ?? "")
      const fieldLine = lines.fields.get(field) ?? 1
      return {
        line: field === "questions" && typeof path[1] === "number"
          ? lines.questions[path[1]] ?? fieldLine
          : fieldLine,
        message,
        field,
      }
    }).sort((a, b) => a.line - b.line)
  }
  return preview
}
