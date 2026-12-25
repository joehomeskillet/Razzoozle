export interface ParsedQuestionRow {
  question: string
  answers: string[]
  correctAnswerIndex: number
  timeLimitSeconds?: number
  type?: string
  /** 1-based line of this record in the original file. */
  line: number
}

export type CsvErrorCode =
  | "emptyFile"
  | "missingHeaders"
  | "unclosedQuote"
  | "textAfterQuote"
  | "extraColumns"
  | "emptyQuestion"
  | "tooFewAnswers"
  | "invalidCorrectIndex"

export interface CsvRowError {
  /** 1-based line of the record in the original file, 0 for an empty file. */
  line: number
  code: CsvErrorCode
  message: string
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

const requiredHeaders = ["question", "answer1", "answer2", "correctindex"]

const hasRequiredHeaders = (record: CsvRecord | undefined) => {
  const cells = record?.cells.map((cell) => cell.toLowerCase()) ?? []
  return requiredHeaders.every((column) => cells.includes(column))
}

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

  const header = headerRecord.cells.map((cell) => cell.toLowerCase())
  const qIdx = header.indexOf("question")
  const a1Idx = header.indexOf("answer1")
  const a2Idx = header.indexOf("answer2")
  const correctIdx = header.indexOf("correctindex")

  if (qIdx === -1 || a1Idx === -1 || a2Idx === -1 || correctIdx === -1) {
    return {
      questions: [],
      errors: [
        {
          line: headerRecord.line,
          code: "missingHeaders",
          message:
            "Missing required headers: question, answer1, answer2, correctIndex",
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
    const questionText = cols[qIdx]

    if (!questionText) {
      errors.push({ line: record.line, code: "emptyQuestion", message: "Empty question text" })
      continue
    }

    const answers = [a1Idx, a2Idx, a3Idx, a4Idx]
      .map((idx) => cols[idx] ?? "")
      .filter(Boolean)

    if (answers.length < 2) {
      errors.push({
        line: record.line,
        code: "tooFewAnswers",
        message: "At least 2 answers required",
      })
      continue
    }

    // correctIndex counts the filled answers and skips empty answer columns.
    const correctCell = cols[correctIdx] ?? ""
    const correctAnswerIndex = /^\d+$/.test(correctCell) ? Number(correctCell) : -1
    if (!answers[correctAnswerIndex]) {
      errors.push({
        line: record.line,
        code: "invalidCorrectIndex",
        message: `Invalid correctIndex: ${correctCell}`,
      })
      continue
    }

    const timeCell = cols[timeIdx]

    questions.push({
      line: record.line,
      question: questionText,
      answers,
      correctAnswerIndex,
      timeLimitSeconds: timeCell ? Number(timeCell) : 30,
      type: cols[typeIdx] || "choice",
    })
  }

  return { questions, errors }
}
