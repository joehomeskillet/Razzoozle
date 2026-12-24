export interface ParsedQuestionRow {
  question: string
  answers: string[]
  correctAnswerIndex: number
  timeLimitSeconds?: number
  type?: string
  /** 1-based line of this record in the original file. */
  line: number
}

export interface ParseResult {
  questions: ParsedQuestionRow[]
  errors: Array<{ line: number; message: string }>
}

interface CsvRecord {
  line: number
  cells: string[]
}

function detectDelimiter(headerLine: string): "," | ";" {
  let commas = 0
  let semis = 0
  let inQuotes = false

  for (let i = 0; i < headerLine.length; i++) {
    const char = headerLine[i]

    if (char === '"') {
      if (inQuotes && headerLine[i + 1] === '"') {
        i += 1
        continue
      }
      inQuotes = !inQuotes
      continue
    }

    if (inQuotes) continue
    if (char === ",") commas += 1
    else if (char === ";") semis += 1
  }

  return semis > commas ? ";" : ","
}

/** Split records on comma or semicolon. Quotes may contain the delimiter and newlines. */
function parseRecords(csvText: string, delimiter: "," | ";"): CsvRecord[] {
  const source = csvText.replace(/^\uFEFF/, "")
  const records: CsvRecord[] = []
  let cell = ""
  let cells: string[] = []
  let inQuotes = false
  let line = 1
  let recordLine = 1

  const pushRecord = () => {
    cells.push(cell.trim())
    cell = ""
    const blank = cells.every((value) => value === "")
    if (!blank) {
      records.push({ line: recordLine, cells })
    }
    cells = []
  }

  for (let i = 0; i < source.length; i++) {
    const char = source[i]

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        if (char === "\n") line += 1
        cell += char
      }
      continue
    }

    if (char === '"') {
      inQuotes = true
      continue
    }

    if (char === delimiter) {
      cells.push(cell.trim())
      cell = ""
      continue
    }

    if (char === "\n" || char === "\r") {
      pushRecord()
      if (char === "\r" && source[i + 1] === "\n") i += 1
      line += 1
      recordLine = line
      continue
    }

    cell += char
  }

  if (cell.length > 0 || cells.length > 0) {
    pushRecord()
  }

  return records
}

function firstPhysicalLine(csvText: string): string {
  const source = csvText.replace(/^\uFEFF/, "")
  let inQuotes = false
  let end = source.length

  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (char === '"') {
      if (inQuotes && source[i + 1] === '"') {
        i += 1
        continue
      }
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && (char === "\n" || char === "\r")) {
      end = i
      break
    }
  }

  return source.slice(0, end)
}

export function parseQuestionCsv(csvText: string): ParseResult {
  const questions: ParsedQuestionRow[] = []
  const errors: Array<{ line: number; message: string }> = []
  const headerLine = firstPhysicalLine(csvText)
  const delimiter = detectDelimiter(headerLine)
  const records = parseRecords(csvText, delimiter)

  const headerRecord = records[0]
  if (!headerRecord) {
    return { questions: [], errors: [{ line: 0, message: "CSV file is empty" }] }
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
    const cols = record.cells
    const questionText = cols[qIdx]

    if (!questionText) {
      errors.push({ line: record.line, message: "Empty question text" })
      continue
    }

    const answers: string[] = []
    if (cols[a1Idx]) answers.push(cols[a1Idx])
    if (cols[a2Idx]) answers.push(cols[a2Idx])
    if (a3Idx !== -1 && cols[a3Idx]) answers.push(cols[a3Idx])
    if (a4Idx !== -1 && cols[a4Idx]) answers.push(cols[a4Idx])

    if (answers.length < 2) {
      errors.push({ line: record.line, message: "At least 2 answers required" })
      continue
    }

    const parsedCorrect = parseInt(cols[correctIdx] ?? "", 10)
    if (
      Number.isNaN(parsedCorrect) ||
      parsedCorrect < 0 ||
      parsedCorrect >= answers.length
    ) {
      errors.push({
        line: record.line,
        message: `Invalid correctIndex: ${cols[correctIdx] ?? ""}`,
      })
      continue
    }

    const timeRaw = timeIdx !== -1 ? cols[timeIdx] : ""
    const timeLimit = timeRaw ? parseInt(timeRaw, 10) : 30
    const qType = typeIdx !== -1 && cols[typeIdx] ? cols[typeIdx] : "choice"

    questions.push({
      line: record.line,
      question: questionText,
      answers,
      correctAnswerIndex: parsedCorrect,
      timeLimitSeconds: timeLimit,
      type: qType,
    })
  }

  return { questions, errors }
}
