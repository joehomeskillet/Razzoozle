import * as RadixDialog from "@radix-ui/react-dialog"
import type { GameResult } from "@razzoozle/common/types/game"
import { ResultModalContent, type ResultView } from "@razzoozle/web/features/manager/components/ResultModal"
import { ResultModalProvider } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import {
  button, cleanup, click, find, findAll, hasText, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@radix-ui/react-dropdown-menu", async () => (await import("./testDropdownMenu")).dropdownMenu)
vi.mock("react-i18next", async () => {
  const { createInstance } = await import("i18next")
  const { default: manager } = await import("@razzoozle/web/locales/de/manager.json")
  const { default: common } = await import("@razzoozle/web/locales/de/common.json")
  const { default: quizz } = await import("@razzoozle/web/locales/de/quizz.json")
  const i18n = createInstance()
  await i18n.init({ lng: "de", fallbackLng: false, resources: { de: { manager, common, quizz } } })
  return { useTranslation: () => ({ t: i18n.t, i18n }) }
})

const result: GameResult = {
  id: "r1",
  subject: "Bruchrechnen",
  date: "2026-12-28T13:53:00",
  players: [
    { username: "Noah", playerId: "n", points: 1000, rank: 1 },
    { username: "Arda", playerId: "a", points: 900, rank: 2 },
    { username: "Elif", playerId: "e", points: 0, rank: 3 },
  ],
  questions: [
    {
      question: "Ein Halb plus ein Halb?", type: "choice", cooldown: 3, time: 110, answers: ["1", "2"], solutions: [0],
      playerAnswers: [
        { playerName: "Noah", playerId: "n", answerId: 0 },
        { playerName: "Arda", playerId: "a", answerId: 0 },
        { playerName: "Elif", playerId: "e", answerId: 1 },
      ],
    },
    {
      question: "Ein Drittel von neun?", type: "choice", cooldown: 3, time: 20, answers: ["6", "3"], solutions: [1],
      playerAnswers: [
        { playerName: "Noah", playerId: "n", answerId: 1 },
        { playerName: "Arda", playerId: "a", answerId: 0 },
      ],
    },
    {
      question: "Wie war es?", type: "poll", cooldown: 3, time: 20, answers: ["Gut", "Schlecht"],
      playerAnswers: [{ playerName: "Noah", playerId: "n", answerId: 0 }],
    },
  ],
}

const Dialog = ({ shown, onView }: { shown: GameResult; onView?: (view: ResultView) => void }) => {
  const [view, setView] = useState<ResultView>("fragen")
  return (
    <RadixDialog.Root open>
      <ResultModalProvider result={shown} onClose={() => {}}>
        <ResultModalContent
          view={view}
          onViewChange={(next) => { setView(next); onView?.(next) }}
          onShare={() => {}}
        />
      </ResultModalProvider>
    </RadixDialog.Root>
  )
}

const show = (view: ResultView) =>
  perform(() => find((props) => props.type === "radio" && props.value === view).onChange())
const names = () => ["Noah", "Arda", "Elif"].filter((name) => hasText(name))

beforeEach(setupDom)
afterEach(cleanup)

it("Namen sofort sichtbar, ein Klick blendet alle aus, in beiden Ansichten", () => {
  render(<Dialog shown={result} />)
  expect(names()).toEqual(["Noah", "Arda", "Elif"])

  click(button("Namen ausblenden"))
  expect(names()).toEqual([])
  expect(hasText("Person 3")).toBe(true)

  show("personen")
  expect(names()).toEqual([])
  expect(hasText("Person 3")).toBe(true)

  click(button("Namen anzeigen"))
  expect(names()).toEqual(["Noah", "Arda", "Elif"])
})

it("Nach Person: Durchschnitt, Prozentzeile und Antworten mit Text für Vorleseprogramme", () => {
  render(<Dialog shown={result} />)
  expect(hasText("1 von 3")).toBe(true)
  show("personen")

  expect(hasText("3 Lernende, im Schnitt 1 von 2 richtig")).toBe(true)
  expect(hasText("1 von 3")).toBe(false)
  expect(findAll((props) => props["data-percent"] !== undefined).map((props) => [props["data-percent"], props.className.includes("font-semibold")]))
    .toEqual([[67, false], [33, true]])

  const verdicts = (label: string) => findAll((props) => props.role === "img" && props["aria-label"] === label).length
  expect(verdicts("Richtig")).toBe(3)
  expect(verdicts("Falsch")).toBe(2)
  expect(verdicts("Keine Antwort")).toBe(1)
  // Three people and the row above them, for the poll.
  expect(verdicts("Ohne Wertung")).toBe(4)
})

it("liest Formeln im Fragetitel und im Knopfnamen als Klartext", () => {
  const question = { ...result.questions[0], question: "Berechne \\(\\frac{3}{4}\\)" }
  render(<Dialog shown={{ ...result, questions: [question] }} />)
  show("personen")
  expect(find((props) => props.title === "Berechne 3/4")["aria-label"]).toBe("Frage 1: Berechne 3/4")
})

it("ein Klick auf eine Frage öffnet sie", () => {
  const onView = vi.fn()
  render(<Dialog shown={result} onView={onView} />)
  show("personen")
  expect(hasText("Ein Drittel von neun?")).toBe(false)

  click(find((props) => props["aria-label"] === "Frage 2: Ein Drittel von neun?"))
  expect(onView).toHaveBeenLastCalledWith("fragen")
  expect(hasText("Ein Drittel von neun?")).toBe(true)
  expect(hasText("2 von 3")).toBe(true)
})

it("Nach Frage: Zeitlimit mit Abstand, Datum im Kopf", () => {
  render(<Dialog shown={result} />)
  expect(hasText("110\u00a0s Zeitlimit")).toBe(true)
  expect(hasText("Montag, 28. Dezember 2026, 13:53")).toBe(true)
})

it("Ergebnis ohne Fragen zeigt nur die Plätze", () => {
  render(<Dialog shown={{ ...result, questions: [] }} />)

  expect(findAll((props) => props.scope === "col").map((props) => props.children)).toEqual(["Platz", "Name", "Punkte"])
  expect(names()).toEqual(["Noah", "Arda", "Elif"])
  expect(findAll((props) => props.type === "radio")).toEqual([])
  expect(findAll((props) => props["aria-label"] === "Nächste Frage")).toEqual([])
  expect(hasText("im Schnitt")).toBe(false)
  expect(findAll((props) => props.scope === "row" && props.children === "Alle")).toEqual([])
})
