import { quizzValidator } from "@razzoozle/common/validators/quizz"
import { describe, expect, it } from "vitest"

import { checkImportRow, prepareCsvImport, prepareJsonImport } from "./importQuizzFile"

const HEADER = "question,answer1,answer2,correctIndex,timeLimit,type"

it("keeps covers on JSON import and accepts older exports without one", () => {
  const quiz = prepareCsvImport("Mathe", `${HEADER}\nWhat?,Ja,Nein,0,20,choice`).quizz
  const read = (cover?: string) => prepareJsonImport("Quiz", JSON.stringify({ ...quiz, cover })).quizz
  expect(read()).not.toBeNull()
  expect(read()).not.toHaveProperty("cover")
  expect(read("rz:animals")?.cover).toBe("rz:animals")
  expect(read("rz:future")).toMatchObject({ subject: "Mathe", cover: undefined })
  expect(read("/media/questions/map.png")?.cover).toBe("/media/questions/map.png")
  expect(read("/media/../bad")).toBeNull()
})

it("rejects unknown slider precision in a JSON import", () => {
  const preview = prepareJsonImport("Quiz", JSON.stringify({
    questions: [{
      question: "Guess", type: "slider", min: 0, max: 100, correct: 26, step: 1,
      cooldown: 5, time: 20, precision: "medium",
    }],
  }))

  expect(preview.quizz).toBeNull()
  expect(preview.errors).toEqual([
    { line: 1, message: "errors:quizz.invalidPayload", field: "questions" },
  ])
})

describe("prepareCsvImport", () => {
  it("builds a quiz the shared validator accepts", () => {
    const preview = prepareCsvImport("Mathe", `${HEADER}\n"What, is 2+2?",3,4,1,,`)

    expect(preview.errors).toEqual([])
    expect(preview.quizz?.questions[0]).toMatchObject({
      question: "What, is 2+2?",
      solutions: [1],
      time: 20,
    })
    expect(quizzValidator.safeParse(preview.quizz).success).toBe(true)
  })

  it("reports what the validators reject with line and column, and keeps the rest", () => {
    const preview = prepareCsvImport(
      "Geo",
      [
        HEADER,
        "Hauptstadt?,Bern,Basel,0,20,choice",
        "Zu lang?,Ja,Nein,0,500,choice",
        "",
        "Typ?,Ja,Nein,0,20,quatsch",
        "Mehrere?,Ja,Nein,0,20,multiple-select",
      ].join("\r\n"),
    )

    expect(preview.quizz?.questions).toHaveLength(1)
    expect(preview.errors).toEqual([
      { line: 3, message: "errors:quizz.timeRange", field: "timeLimit" },
      { line: 5, message: "errors:quizz.invalidQuestionType", field: "type" },
      { line: 6, message: "errors:quizz.solutionsMin2", field: "solutions" },
    ])
  })

  it("offers nothing to import when no row is valid", () => {
    expect(prepareCsvImport("Leer", "").quizz).toBeNull()
  })

  it("rejected_row_keeps_its_cells", () => {
    const good = "Gut?;Ja;Nein;Vielleicht;Nie;1;20"
    const preview = prepareCsvImport(
      "Sieben",
      [
        "Frage;Antwort 1;Antwort 2;Antwort 3;Antwort 4;Richtig;Zeit",
        ...Array<string>(5).fill(good),
        "Falsch?;Eins;Zwei;Drei;Vier;5;20",
      ].join("\n"),
    )

    expect(preview.rejected).toEqual([{
      line: 7,
      question: "Falsch?",
      answers: ["Eins", "Zwei", "Drei", "Vier"],
      correct: "5",
      time: "20",
      field: "correct",
      message: "manager:quizz.csv.invalidCorrectAnswer",
    }])

    const fixed = checkImportRow({ ...preview.rejected[0], correct: "3" })
    expect(fixed).toMatchObject({ question: { type: "choice", solutions: [2], time: 20 } })
  })

  it("keeps the meaning of a zero-based row that is rejected for its time", () => {
    const preview = prepareCsvImport(
      "Zahlen",
      `${HEADER}\n2 + 2?,2,4,1,500,`,
    )
    const [row] = preview.rejected

    expect(row).toMatchObject({ correct: "2", field: "time" })
    expect(checkImportRow({ ...row, time: "20" }))
      .toMatchObject({ question: { solutions: [1] } })
  })

  it("imports several correct answers and names the cell to fix otherwise", () => {
    const preview = prepareCsvImport(
      "Mehrere",
      [
        "Frage;Antwort 1;Antwort 2;Antwort 3;Antwort 4;Richtig;Zeit;Type",
        "Zwei?;Ja;Jawohl;Nein;Nie;1,2;20;choice",
        "Eine?;Ja;Jawohl;Nein;Nie;1;20;multiple-select",
        "Allein?;Ja;;;;1;20;",
      ].join("\n"),
    )

    expect(preview.quizz?.questions).toMatchObject([
      { type: "multiple-select", solutions: [0, 1] },
    ])
    expect(preview.rejected.map(({ line, field }) => [line, field]))
      .toEqual([[3, "correct"], [4, "answer2"]])
  })

  it("numbers_as_answers", () => {
    const preview = prepareCsvImport(
      "Zahlen",
      "Frage;Antwort 1;Antwort 2;Antwort 3;Antwort 4;Richtig\nZwei?;2;1;3;4;1,2",
    )

    expect(preview.errors).toEqual([])
    expect(preview.quizz?.questions).toMatchObject([
      { type: "multiple-select", answers: ["2", "1", "3", "4"], solutions: [0, 1] },
    ])
  })

  it("valid_rows_keep_their_line", () => {
    const preview = prepareCsvImport(
      "Zeilen",
      `${HEADER}\n\n"Erste\nFrage?",Ja,Nein,0,20,\nFalsch?,Ja,Nein,9,20,\nLetzte?,Ja,Nein,1,20,`,
    )

    expect(preview.quizz?.questions.map(({ question }) => question))
      .toEqual(["Erste\nFrage?", "Letzte?"])
    expect(preview.lines).toEqual([3, 6])
    expect(preview.rejected.map(({ line }) => line)).toEqual([5])
  })

  it("all_invalid_rows_keep_their_line", () => {
    const preview = prepareCsvImport(
      "Zeilen",
      `${HEADER}\nFalsch?,Ja,Nein,9,20,\nZu lang?,Ja,Nein,0,500,`,
    )

    expect(preview.quizz).toBeNull()
    expect(preview.lines).toEqual([])
    expect(preview.rejected.map(({ line, field }) => [line, field]))
      .toEqual([[2, "correct"], [3, "time"]])
  })

  it("formula_survives_import", () => {
    const formula = String.raw`\(\frac{3}{4}\)`
    const question = `Berechne ${formula}`
    const answers = ["5$", formula]
    const importFormula = (correct: string) => prepareCsvImport(
      "Mathe",
      `Frage;Antwort 1;Antwort 2;Richtig\n${question};${answers.join(";")};${correct}`,
    )

    const preview = importFormula(formula)
    expect(preview.errors).toEqual([])
    expect(preview.quizz?.questions).toMatchObject([{ question, answers, solutions: [1] }])

    const invalid = importFormula("1,7")
    expect(invalid.quizz).toBeNull()
    expect(invalid.rejected).toMatchObject([{ question, correct: "1,7", field: "correct" }])
    const [row] = invalid.rejected
    expect(row.answers).toEqual(["5$", formula, "", ""])
    expect(checkImportRow({ ...row, correct: "1,2" })).toMatchObject({
      question: { question, answers, type: "multiple-select", solutions: [0, 1] },
    })
  })

  it("does not offer a row of an unknown type for correction", () => {
    const preview = prepareCsvImport("Typ", `${HEADER}\nTyp?,Ja,Nein,9,20,quatsch`)

    expect(preview.rejected).toEqual([])
    expect(preview.errors).toHaveLength(1)
  })

  it("keeps invalidCorrectIndex on rejected rows from correctIndex", () => {
    const preview = prepareCsvImport(
      "Index",
      "question,answer1,answer2,correctIndex\nWelche?,A,B,\"0,9\"",
    )

    expect(preview.rejected).toEqual([{
      line: 2,
      question: "Welche?",
      answers: ["A", "B", "", ""],
      correct: "1,10",
      time: "20",
      positionsOnly: true,
      field: "correct",
      message: "manager:quizz.csv.invalidCorrectIndex",
    }])
  })
})
