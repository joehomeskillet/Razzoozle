export interface ParsedQuestionRow {
  question: string
  answers: string[]
  correctAnswerIndexes: number[]
  timeLimitSeconds?: number
  type?: string
  /** 1-based line of this record in the original file. */
  line: number
  /** The cells this question was read from. */
  source: ImportRow
}

/** The cells of one row as text, so that a rejected row can be corrected. */
export interface ImportRow {
  line: number
  question: string
  answers: [string, string, string, string]
  /** One or more 1-based positions, or the text of one answer. */
  correct: string
  time: string
  type?: string
  /** `correct` comes from the correctIndex column: numbers only, never text. */
  positionsOnly?: boolean
}

export const DEFAULT_QUIZ_IMPORT_TIME = 20

export type CsvErrorCode =
  | "emptyFile"
  | "missingHeaders"
  | "unclosedQuote"
  | "textAfterQuote"
  | "extraColumns"
  | "emptyQuestion"
  | "tooFewAnswers"
  | "invalidCorrectIndex"
  | "invalidCorrectAnswer"
  | "ambiguousCorrectAnswer"

export interface CsvRowError {
  /** 1-based line of the record in the original file, 0 for an empty file. */
  line: number
  code: CsvErrorCode
  message: string
  /** Missing when the cells cannot be trusted, e.g. a broken quote. */
  row?: ImportRow
}

export interface ParseResult {
  questions: ParsedQuestionRow[]
  errors: CsvRowError[]
}

interface CsvRecord {
  line: number
  cells: string[]
  /** A closing quote is followed by more text, so the cells are unreliable. */
  malformed: boolean
}

/** Splits into records. Quoted cells may hold the delimiter, "" and newlines. */
function parseRecords(source: string, delimiter: string) {
  const records: CsvRecord[] = []
  let cell = ""
  let cells: string[] = []
  let inQuotes = false
  let quoteClosed = false
  let malformed = false
  let line = 1
  let recordLine = 1
  let recordStart = 0

  const endCell = () => {
    cells.push(cell.trim())
    cell = ""
    quoteClosed = false
  }

  const endRecord = (end: number) => {
    endCell()
    // A row of empty cells is still a record. Only a blank line is none.
    if (source.slice(recordStart, end).trim()) {
      records.push({ line: recordLine, cells, malformed })
    }
    cells = []
    malformed = false
  }

  for (let i = 0; i < source.length; i++) {
    const char = source[i]

    if (inQuotes) {
      if (char === "\n") line += 1
      if (char !== '"') {
        cell += char
      } else if (source[i + 1] === '"') {
        cell += '"'
        i += 1
      } else {
        inQuotes = false
        quoteClosed = true
      }
    } else if (char === delimiter) {
      endCell()
    } else if (char === "\n") {
      endRecord(i)
      line += 1
      recordLine = line
      recordStart = i + 1
    } else if (quoteClosed) {
      if (char.trim()) malformed = true
    } else if (char === '"' && cell.trim() === "") {
      // Only a quote at the start of a cell opens it: 'Was heisst "Haus"?' is text.
      inQuotes = true
      cell = ""
    } else {
      cell += char
    }
  }

  if (inQuotes) return { records, unclosedQuoteLine: recordLine }
  endRecord(source.length)

  return { records, unclosedQuoteLine: null }
}

const textAfterQuote = (line: number): CsvRowError => ({
  line,
  code: "textAfterQuote",
  message: "Text after a closing quote",
})

const headerAliases = new Map(Object.entries({
  frage: "question",
  antwort1: "answer1",
  antwort2: "answer2",
  antwort3: "answer3",
  antwort4: "answer4",
  zeit: "timelimit",
}))

const normalizeHeader = (cell: string) => {
  const key = cell.toLowerCase()
  return headerAliases.get(key.replace(/\s+/g, "")) ?? key
}

const hasRequiredHeaders = (record: CsvRecord | undefined) => {
  const cells = record?.cells.map(normalizeHeader) ?? []
  return ["question", "answer1", "answer2"].every((column) => cells.includes(column)) &&
    (cells.includes("correctindex") || cells.includes("richtig"))
}

type CorrectColumn = "richtig" | "position" | "correctIndex"

const toNumber = (cell: string) => (/^\d+$/.test(cell) ? Number(cell) : -1)

export interface ParsedCorrectCell {
  indexes: number[]
  complete: boolean
  ambiguous: boolean
  invalidParts: string[]
}

/** Parses `correct` against filled answers. Returns matched indexes and whether every part resolved cleanly. */
export function parseCorrectCell(
  cell: string,
  answers: readonly string[],
  column: CorrectColumn = "richtig",
): ParsedCorrectCell {
  const trimmed = cell.trim()
  if (!trimmed || answers.length === 0) {
    return {
      indexes: [],
      complete: false,
      ambiguous: false,
      invalidParts: trimmed ? [trimmed] : [],
    }
  }

  const parts = trimmed.split(/[,;]/).map((part) => part.trim())
  const literal = column === "richtig" ? answers.indexOf(trimmed) : -1
  // An answer that reads "1,2" wins over the list of the same spelling.
  if (parts.length > 1 && literal !== -1) {
    return { indexes: [literal], complete: true, ambiguous: false, invalidParts: [] }
  }

  const indexes: number[] = []
  const invalidParts: string[] = []
  let complete = true

  for (const part of parts) {
    const number = toNumber(part)
    let index = column === "correctIndex" || number === -1 ? number : number - 1
    if (column === "richtig") {
      if (answers[index] === undefined) {
        if (parts.length > 1) {
          complete = false
          invalidParts.push(part)
          continue
        }
        index = literal
      } else if (parts.length === 1 && answers.some((answer, other) => answer === part && other !== index)) {
        return { indexes: [], complete: false, ambiguous: true, invalidParts: [part] }
      }
    }
    if (!answers[index]) {
      complete = false
      invalidParts.push(part)
      continue
    }
    indexes.push(index)
  }

  if (indexes.length === 0) complete = false
  return { indexes: [...new Set(indexes)], complete, ambiguous: false, invalidParts }
}

/** Positions count filled answers. Only Richtig accepts an answer's text. */
function readCorrectCell(cell: string, answers: string[], column: CorrectColumn) {
  const result = parseCorrectCell(cell, answers, column)
  if (result.ambiguous) return "ambiguous"
  return result.complete ? result.indexes : null
}

const rowError = (
  row: ImportRow,
  code: CsvErrorCode,
  message: string,
): CsvRowError => ({ line: row.line, code, message, row })

/** Checks the cells of one row, for a file and for a row corrected by hand. */
export function parseImportRow(
  row: ImportRow,
  column: CorrectColumn = row.positionsOnly ? "position" : "richtig",
): { question: ParsedQuestionRow } | { error: CsvRowError } {
  const question = row.question.trim()
  if (!question) {
    return { error: rowError(row, "emptyQuestion", "Empty question text") }
  }

  const answers = row.answers.map((answer) => answer.trim()).filter(Boolean)
  if (answers.length < 2) {
    return { error: rowError(row, "tooFewAnswers", "At least 2 answers required") }
  }

  const correct = row.correct.trim()
  const indexes = readCorrectCell(correct, answers, column)
  if (indexes === "ambiguous") {
    return {
      error: rowError(row, "ambiguousCorrectAnswer", "Richtig names a position and a different answer"),
    }
  }
  if (!indexes) {
    return {
      error: column === "correctIndex"
        ? rowError(row, "invalidCorrectIndex", `Invalid correctIndex: ${correct}`)
        : rowError(row, "invalidCorrectAnswer", `Invalid Richtig: ${correct}`),
    }
  }

  const time = row.time.trim()
  const type = row.type || "choice"

  return {
    question: {
      line: row.line,
      source: row,
      question,
      answers,
      correctAnswerIndexes: indexes,
      timeLimitSeconds: time ? Number(time) : DEFAULT_QUIZ_IMPORT_TIME,
      type: type === "choice" && indexes.length > 1 ? "multiple-select" : type,
    },
  }
}

/** correctIndex counts from 0, a corrected row from 1 like Richtig. */
const toPositions = (cell: string) =>
  cell
    .split(/([,;])/)
    .map((part) => (toNumber(part.trim()) === -1 ? part : String(Number(part) + 1)))
    .join("")

export function parseQuestionCsv(csvText: string): ParseResult {
  const questions: ParsedQuestionRow[] = []
  const errors: CsvRowError[] = []
  const source = csvText.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
  const comma = parseRecords(source, ",")
  const semicolon = hasRequiredHeaders(comma.records[0])
    ? null
    : parseRecords(source, ";")
  const { records, unclosedQuoteLine } = semicolon && (
    hasRequiredHeaders(semicolon.records[0]) ||
    (semicolon.records[0]?.cells.length ?? 0) > (comma.records[0]?.cells.length ?? 0)
  ) ? semicolon : comma

  if (unclosedQuoteLine !== null) {
    errors.push({
      line: unclosedQuoteLine,
      code: "unclosedQuote",
      message: "Unclosed quote",
    })
  }

  const headerRecord = records[0]
  if (!headerRecord) {
    if (errors.length === 0) {
      errors.push({ line: 0, code: "emptyFile", message: "CSV file is empty" })
    }
    return { questions, errors }
  }

  if (headerRecord.malformed) {
    return { questions, errors: [textAfterQuote(headerRecord.line)] }
  }

  const header = headerRecord.cells.map(normalizeHeader)
  const qIdx = header.indexOf("question")
  const a1Idx = header.indexOf("answer1")
  const a2Idx = header.indexOf("answer2")
  const correctIdx = header.indexOf("correctindex")
  const richtigIdx = header.indexOf("richtig")

  if (qIdx === -1 || a1Idx === -1 || a2Idx === -1 || (correctIdx === -1 && richtigIdx === -1)) {
    return {
      questions: [],
      errors: [
        {
          line: headerRecord.line,
          code: "missingHeaders",
          message:
            "Missing required headers: question, answer1, answer2, and correctIndex or Richtig",
        },
      ],
    }
  }

  const a3Idx = header.indexOf("answer3")
  const a4Idx = header.indexOf("answer4")
  const timeIdx = header.indexOf("timelimit")
  const typeIdx = header.indexOf("type")

  for (const record of records.slice(1)) {
    if (record.malformed) {
      errors.push(textAfterQuote(record.line))
      continue
    }

    const cols = record.cells
    if (cols.length > header.length) {
      errors.push({
        line: record.line,
        code: "extraColumns",
        message: "More fields than header columns",
      })
      continue
    }

    const column: CorrectColumn = correctIdx === -1 ? "richtig" : "correctIndex"
    const row: ImportRow = {
      line: record.line,
      question: cols[qIdx] ?? "",
      answers: [cols[a1Idx] ?? "", cols[a2Idx] ?? "", cols[a3Idx] ?? "", cols[a4Idx] ?? ""],
      correct: cols[correctIdx === -1 ? richtigIdx : correctIdx] ?? "",
      time: cols[timeIdx] || String(DEFAULT_QUIZ_IMPORT_TIME),
      // Only an explicit type: the row keeps it while its cells are corrected.
      ...(cols[typeIdx] && { type: cols[typeIdx] }),
    }
    const result = parseImportRow(row, column)
    const editable: ImportRow = column === "correctIndex"
      ? { ...row, correct: toPositions(row.correct), positionsOnly: true }
      : row

    if ("error" in result) {
      errors.push({ ...result.error, row: editable })
      continue
    }

    questions.push({ ...result.question, source: editable })
  }

  return { questions, errors }
}
