import type { GameResult } from "@razzoozle/common/types/game"
import { ResultModalProvider } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import {
  button, cleanup, click, find, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import ResultExportMenu from "./ResultExportMenu"

vi.mock("@radix-ui/react-dropdown-menu", async () => (await import("./testDropdownMenu")).dropdownMenu)
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }))
vi.mock("react-i18next", async () => {
  const { createInstance } = await import("i18next")
  const { default: manager } = await import("@razzoozle/web/locales/de/manager.json")
  const i18n = createInstance()
  await i18n.init({ lng: "de", fallbackLng: false, resources: { de: { manager } } })
  return { useTranslation: () => ({ t: i18n.t, i18n }) }
})

const result: GameResult = {
  id: "r1", subject: "Quiz", date: "2026-12-28",
  players: [{ username: "=1+1", playerId: "a", points: 10, rank: 1 }],
  questions: [{
    question: "Q", type: "choice", cooldown: 3, time: 20, answers: ["A", "B"], solutions: [0],
    playerAnswers: [{ playerName: "=1+1", playerId: "a", answerId: 0 }],
  }],
}

const stored = new Map<string, string>()
const open = () => {
  setupDom()
  Object.assign(window, {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value) },
    },
  })
  const create = document.createElement.bind(document)
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) =>
    Object.assign(create(tag), tag === "a" && { click: () => {} })) as typeof document.createElement)
  render(
    <ResultModalProvider result={result} onClose={() => {}}>
      <ResultExportMenu />
    </ResultModalProvider>,
  )
}

const download = async (label: string) => {
  const createUrl = vi.spyOn(URL, "createObjectURL")
  click(button(label))
  const text = await (createUrl.mock.calls[0][0] as Blob).text()
  createUrl.mockRestore()
  return text.replace("\uFEFF", "").split("\r\n")
}

beforeEach(() => { stored.clear(); open() })
afterEach(() => { vi.restoreAllMocks(); cleanup() })

it("CSV: erste Zeile Rang;Name;Punkte, eine Formel als Name bleibt entschärft, die Komma-Wahl bleibt nach Neuladen", async () => {
  expect(await download("Plätze und Punkte (CSV)")).toEqual(['"Rang";"Name";"Punkte"', `"1";"'=1+1";"10"`, ""])
  expect((await download("Alle Antworten (CSV)"))[1]).toBe(`"1";"Q";"'=1+1";"A";"Ja";""`)

  click(button("Komma"))
  expect((await download("Plätze und Punkte (CSV)"))[0]).toBe('"Rang","Name","Punkte"')

  cleanup()
  open()
  expect(find((props) => props["aria-checked"] === true).children).toContain("Komma")
  expect((await download("Alle Antworten (CSV)"))[1]).toBe(`"1","Q","'=1+1","A","Ja",""`)
})

it("ein unbekannter gespeicherter Wert gilt als Strichpunkt", async () => {
  cleanup()
  stored.set("razzoozle_csv_separator", "|")
  open()
  expect((await download("Plätze und Punkte (CSV)"))[0]).toBe('"Rang";"Name";"Punkte"')
})
