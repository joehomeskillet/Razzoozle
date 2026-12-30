/**
 * Dev-only preview of the console result dialog with a crowded quiz result.
 * Open via Vite: /result-modal-preview.html — question 1 is a free-text question
 * with 18 different answers, questions 2 and 3 are choice questions. The first
 * name uses all 20 allowed characters. Used by e2e/result-modal.spec.ts.
 */

import type { GameResult } from "@razzoozle/common/types/game"
import { createElement, useState } from "react"
import { createRoot } from "react-dom/client"

import "@fontsource-variable/rubik/wght.css"
import { loadRouteTranslations } from "../i18n"
import ResultModal, { type ResultView } from "../features/manager/components/ResultModal"

const PLAYER_COUNT = 18
const names = Array.from({ length: PLAYER_COUNT }, (_, i) =>
  i === 0 ? "Maximilianahuber2026" : `Person ${i + 1}`,
)

const result: GameResult = {
  id: "result-modal-preview",
  subject: "Allgemeinwissen für die ganze Klasse 7b",
  date: "2026-12-24T00:00:00.000Z",
  players: names.map((username, i) => ({
    username,
    points: (PLAYER_COUNT - i) * 100,
    rank: i + 1,
  })),
  questions: [
    {
      question: "Wie heisst die Hauptstadt der Schweiz?",
      type: "type-answer",
      cooldown: 3,
      time: 20,
      acceptedAnswers: ["Antwort 1"],
      playerAnswers: names.map((playerName, i) => ({
        playerName,
        answerId: 0,
        answerText: `Antwort ${i + 1}`,
      })),
    },
    {
      question: "Welche Farbe hat der Himmel?",
      type: "choice",
      cooldown: 3,
      time: 20,
      answers: ["Blau", "Grün", "Rot", "Gelb"],
      solutions: [0],
      playerAnswers: names.map((playerName, i) => ({
        playerName,
        answerId: i % 4,
      })),
    },
    {
      question: "Welche Zahl ist gerade?",
      type: "choice",
      cooldown: 3,
      time: 20,
      answers: ["Eins", "Zwei", "Drei", "Fünf"],
      solutions: [1],
      playerAnswers: names.map((playerName, i) => ({
        playerName,
        answerId: i % 4,
      })),
    },
  ],
}

const root = document.getElementById("root")

if (!root) {
  throw new Error("Root element not found")
}

const Preview = () => {
  const [open, setOpen] = useState(true)
  const [view, onViewChange] = useState<ResultView>("fragen")

  return open && createElement(ResultModal, {
    result, view, onViewChange, onShare: () => {}, onClose: () => setOpen(false),
  })
}

await loadRouteTranslations("/manager/config/results")
createRoot(root).render(createElement(Preview))
