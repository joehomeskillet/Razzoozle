import type { GameResult } from "@razzoozle/common/types/game"
import type { TFunction } from "i18next"
import { expect, it, vi } from "vitest"
import { buildQuestionsCsv, exportResultJson } from "./resultExport"

it("csv_has_plain_formulas", async () => {
  const fraction = String.raw`\(\frac{3}{4}\)`
  const equation = String.raw`\(=1\)`
  const result: GameResult = {
    id: "result", date: "2026-12-30", subject: "Quiz", players: [],
    questions: [{
      question: fraction, type: "choice", time: 20, cooldown: 5,
      answers: [equation, "5*3*2 = ?"], solutions: [0],
      playerAnswers: [{ playerName: "Ada", answerId: 0 }, { playerName: "Ben", answerId: 1 }],
    }],
  }
  const name = (value: string) => value
  const labels = {
    questionNo: "No.", question: "Question", player: "Player", answer: "Answer",
    correct: "Correct", responseMs: "Time", yes: "Yes", no: "No",
  }
  const csv = buildQuestionsCsv(result, labels, name, ((key: string) => key) as TFunction, ";")

  expect(csv).not.toContain("\\frac")
  expect(csv).toContain(`"1";"3/4";"Ada";"'=1";"Yes";""`)
  expect(csv).toContain('"1";"3/4";"Ben";"5*3*2 = ?";"No";""')

  const download = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:result")
  vi.stubGlobal("document", { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } })
  try {
    exportResultJson(result, name, true)
    const blob = download.mock.calls[0][0]
    if (!(blob instanceof Blob)) throw new Error("Expected a JSON download")
    const json = JSON.parse(await blob.text())
    expect(json.questions).toEqual(result.questions)
  } finally {
    download.mockRestore()
    vi.unstubAllGlobals()
  }
})
