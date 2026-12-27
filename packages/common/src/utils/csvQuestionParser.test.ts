import { describe, expect, it } from "vitest"
import { parseQuestionCsv } from "./csvQuestionParser"

describe("csvQuestionParser Utility (Issue #479 / SDD #479)", () => {
  it("rejects a Richtig position that also names a different answer", () => {
    const result = parseQuestionCsv(
      "Frage;Antwort 1;Antwort 2;Antwort 3;Antwort 4;Richtig\n" +
      "1 + 2 = ?;2;3;4;5;3\n" +
      "1 + 1 = ?;1;2;3;4;2\n" +
      "2 + 3 = ?;4;5;6;7;5",
    )
    expect(result.errors).toEqual([
      expect.objectContaining({ line: 2, code: "ambiguousCorrectAnswer" }),
    ])
    expect(result.questions.map(({ correctAnswerIndex }) => correctAnswerIndex)).toEqual([1, 1])
  })

  it("reads German columns with one-based positions or the answer text", () => {
    const result = parseQuestionCsv(
      "Frage;Antwort 1;Antwort2;Antwort 3;Antwort 4;Richtig;Zeit\n" +
      "Erste?;Eins;Zwei;Drei;Vier;2;25\n" +
      "Zweite?;Eins;Zwei;;Vier;Vier;\n" +
      "Dritte?;Eins;Zwei;;;0;",
    )
    expect(result.questions.map(({ correctAnswerIndex, timeLimitSeconds }) =>
      [correctAnswerIndex, timeLimitSeconds])).toEqual([[1, 25], [2, 20]])
    expect(result.errors).toEqual([expect.objectContaining({
      code: "invalidCorrectAnswer", line: 4,
    })])
  })
  const validCsv = `question,answer1,answer2,answer3,answer4,correctIndex,timeLimit,type
Was ist HTML?,Hypertext,Prototyp,Design,Datenbank,0,20,choice
Wie viel ist 2+2?,3,4,,,1,15,choice`

  it("parses valid CSV lines correctly", () => {
    const res = parseQuestionCsv(validCsv)

    expect(res.errors).toHaveLength(0)
    expect(res.questions).toHaveLength(2)
    expect(res.questions[0].question).toBe("Was ist HTML?")
    expect(res.questions[0].answers).toEqual(["Hypertext", "Prototyp", "Design", "Datenbank"])
    expect(res.questions[0].correctAnswerIndex).toBe(0)
  })

  it("reports error on missing required headers", () => {
    const invalidHeaderCsv = `title,optionA,optionB\nFoo,Bar,Baz`
    const res = parseQuestionCsv(invalidHeaderCsv)

    expect(res.questions).toHaveLength(0)
    expect(res.errors).toHaveLength(1)
    expect(res.errors[0].message).toContain("Missing required headers")
  })

  it("reports error for invalid correctIndex range", () => {
    const badIndexCsv = `question,answer1,answer2,correctIndex\nTest?,A,B,5`
    const res = parseQuestionCsv(badIndexCsv)

    expect(res.questions).toHaveLength(0)
    expect(res.errors).toHaveLength(1)
    expect(res.errors[0].message).toContain("Invalid correctIndex")
  })

  it("reports error for lines with fewer than 2 answers", () => {
    const singleAnsCsv = `question,answer1,answer2,correctIndex\nTest?,A,,0`
    const res = parseQuestionCsv(singleAnsCsv)

    expect(res.questions).toHaveLength(0)
    expect(res.errors[0].message).toContain("At least 2 answers required")
  })

  it("handles empty CSV input gracefully", () => {
    const res = parseQuestionCsv("")

    expect(res.questions).toHaveLength(0)
    expect(res.errors[0].message).toBe("CSV file is empty")
  })

  it("exports parseQuestionCsv function component", () => {
    expect(typeof parseQuestionCsv).toBe("function")
  })

  it("keeps commas inside quoted cells and reports the original line", () => {
    const csv = `question,answer1,answer2,correctIndex

"What, is it?",Yes,No,0`
    const res = parseQuestionCsv(csv)

    expect(res.errors).toHaveLength(0)
    expect(res.questions).toHaveLength(1)
    expect(res.questions[0]?.question).toBe("What, is it?")
    expect(res.questions[0]?.line).toBe(3)
  })

  it("accepts a semicolon delimiter and escaped quotes", () => {
    const csv = `question;answer1;answer2;correctIndex
"Say ""hi""";Ja;Nein;0`
    const res = parseQuestionCsv(csv)

    expect(res.errors).toHaveLength(0)
    expect(res.questions[0]?.question).toBe('Say "hi"')
    expect(res.questions[0]?.answers).toEqual(["Ja", "Nein"])
    expect(res.questions[0]?.correctAnswerIndex).toBe(0)
  })

  it("detects the separator from quoted headers and reports surplus fields", () => {
    const res = parseQuestionCsv(
      'question;answer1;answer2;correctIndex;"note,a,b,c,d,e"\n' +
      'Gut?;Ja;Nein;0;"two\nlines"\nZuviel?;Ja;Nein;1;note;surplus',
    )

    expect(res.questions.map(({ line }) => line)).toEqual([2])
    expect(res.errors).toEqual([
      expect.objectContaining({ line: 4, code: "extraColumns" }),
    ])
  })

  it("keeps the file line number when a blank line precedes a bad row", () => {
    const csv = `question,answer1,answer2,correctIndex

,Ja,Nein,0`
    const res = parseQuestionCsv(csv)

    expect(res.questions).toHaveLength(0)
    expect(res.errors[0]?.line).toBe(3)
    expect(res.errors[0]?.message).toContain("Empty question text")
  })

  it("keeps quotes inside an unquoted cell and newlines inside a quoted one", () => {
    const csv = 'question,answer1,answer2,correctIndex\r\nWas heisst "Haus"?,house,"two\r\nlines",1\r\n,A,B,0'
    const res = parseQuestionCsv(csv)

    expect(res.questions[0]?.question).toBe('Was heisst "Haus"?')
    expect(res.questions[0]?.answers).toEqual(["house", "two\nlines"])
    expect(res.errors).toEqual([
      expect.objectContaining({ line: 4, code: "emptyQuestion" }),
    ])
  })

  it("reports a row of empty cells and skips only blank lines", () => {
    const csv = 'question,answer1,answer2,correctIndex\nA?,Ja,Nein,0\n,,,\n  \n\nB?,Ja,Nein,1\n"",,,\n'
    const res = parseQuestionCsv(csv)

    expect(res.questions.map(({ line }) => line)).toEqual([2, 6])
    expect(res.errors.map(({ line, code }) => [line, code])).toEqual([
      [3, "emptyQuestion"],
      [7, "emptyQuestion"],
    ])
  })

  it("rejects a row with text after a closing quote and keeps the others", () => {
    const csv = `question,answer1,answer2,correctIndex
"Frage"x,Ja,Nein,0
"Er sagt "Hallo, Welt"",Ja,Nein,0
"Gut?" ,"Ja",Nein,0`
    const res = parseQuestionCsv(csv)

    expect(res.questions.map(({ question }) => question)).toEqual(["Gut?"])
    expect(res.errors.map(({ line, code }) => [line, code])).toEqual([
      [2, "textAfterQuote"],
      [3, "textAfterQuote"],
    ])
  })

  it("reports text after a closing quote in the header", () => {
    const res = parseQuestionCsv('"question"x,answer1,answer2,correctIndex\nA?,Ja,Nein,0')

    expect(res.questions).toEqual([])
    expect(res.errors).toEqual([
      expect.objectContaining({ line: 1, code: "textAfterQuote" }),
    ])
  })

  it("reports an unclosed quote at its line and keeps the rows before it", () => {
    const csv = `question,answer1,answer2,correctIndex
Gut?,Ja,Nein,0
"Offen?,Ja,Nein,0
Verschluckt?,Ja,Nein,0`
    const res = parseQuestionCsv(csv)

    expect(res.questions).toHaveLength(1)
    expect(res.errors).toEqual([
      expect.objectContaining({ line: 3, code: "unclosedQuote" }),
    ])
  })

  it("counts correctIndex by filled answer when a column is empty", () => {
    const csv = `question,answer1,answer2,answer3,answer4,correctIndex
Vierte?,A,B,,D,2
Zu hoch?,A,B,,D,3
Kaputt?,A,B,C,,1x`
    const res = parseQuestionCsv(csv)

    expect(res.questions).toHaveLength(1)
    expect(res.questions[0]?.answers).toEqual(["A", "B", "D"])
    expect(res.questions[0]?.correctAnswerIndex).toBe(2)
    expect(res.errors.map(({ line, code }) => [line, code])).toEqual([
      [3, "invalidCorrectIndex"],
      [4, "invalidCorrectIndex"],
    ])
  })
})
