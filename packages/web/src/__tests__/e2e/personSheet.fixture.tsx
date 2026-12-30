// Mounted by personSheet.spec.ts: the real result dialog with one person's sheet open.
import "@fontsource-variable/rubik/wght.css"
import "@razzoozle/web/index.css"
import "@razzoozle/web/features/manager/components/console/tokens.css"
import ResultModal from "@razzoozle/web/features/manager/components/ResultModal"
import common from "@razzoozle/web/locales/de/common.json"
import game from "@razzoozle/web/locales/de/game.json"
import manager from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { createRoot } from "react-dom/client"
import { I18nextProvider } from "react-i18next"

const count = Number(new URLSearchParams(window.location.search).get("questions") ?? 12)
const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260"><rect width="400" height="260" fill="whitesmoke" stroke="gray" stroke-width="4"/><path d="M0 200 120 80l90 90 70-60 120 110" fill="none" stroke="gray" stroke-width="6"/></svg>')}`
const result = {
  id: "r1",
  subject: "Bruchrechnen",
  date: "2026-12-28T13:53:00",
  players: [
    { username: "Mia Keller", playerId: "m", points: 900, rank: 1 },
    { username: "Noah", playerId: "n", points: 800, rank: 2 },
  ],
  questions: Array.from({ length: count }, (_, i) => i === 1 || i === 5 ? {
    question: `Wo liegt die Mitte, Aufgabe ${i + 1}?`,
    type: "drop-pin" as const,
    cooldown: 3,
    time: 20,
    media: { type: "image" as const, url: PICTURE },
    hotspots: [{ x: 0.4, y: 0.35, w: 0.2, h: 0.3 }],
    hotspotSpace: "image" as const,
    playerAnswers: [{ playerName: "Mia Keller", playerId: "m", answerId: null, answerText: i === 1 ? '{"x":0.5,"y":0.5}' : '{"x":0.15,"y":0.75}' }],
  } : ({
    question: `Welcher Bruch ist die Hälfte, Aufgabe ${i + 1}?`,
    type: "choice" as const,
    cooldown: 3,
    time: 20,
    answers: ["1/2", "3/4"],
    solutions: [0],
    // Question 8 stays unanswered, the other fourth ones are wrong.
    playerAnswers: i === 7 ? [] : [{ playerName: "Mia Keller", playerId: "m", answerId: i % 4 === 3 ? 1 : 0 }],
  })),
}

const i18n = createInstance()
await i18n.init({ lng: "de", ns: ["common", "manager", "game"], resources: { de: { common, manager, game } } })
createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18n}>
    <main className="console-shell">Liste hinter dem Fenster</main>
    <ResultModal
      result={result}
      view="personen"
      person="m"
      onPersonChange={() => {}}
      onViewChange={() => {}}
      onShare={() => {}}
      onClose={() => {}}
    />
  </I18nextProvider>,
)
