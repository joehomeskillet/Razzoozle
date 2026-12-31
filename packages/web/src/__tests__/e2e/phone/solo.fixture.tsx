import type { SoloQuestion } from "@razzoozle/common/types/game"
import { createInstance } from "i18next"
import { useEffect, useState, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import SoloFooterControls from "../../../features/game/components/solo/SoloFooterControls"
import NameScreen from "../../../features/game/components/solo/SoloNameScreen"
import { PhoneSoloFinish } from "../../../features/game/phone/solo/PhoneSoloFinish"
import { PhoneSoloFrame } from "../../../features/game/phone/solo/PhoneSoloFrame"
import { PhoneSoloQuestion, PhoneSoloReading } from "../../../features/game/phone/solo/PhoneSoloQuestion"
import { useSoloStore, type SoloQuestionResult } from "../../../features/game/stores/solo"
import { sceneFromStatus, useScene } from "../../../features/theme/scene"
import commonDe from "../../../locales/de/common.json"
import errorsDe from "../../../locales/de/errors.json"
import gameDe from "../../../locales/de/game.json"
import joinDe from "../../../locales/de/join.json"
import quizzDe from "../../../locales/de/quizz.json"
import commonFr from "../../../locales/fr/common.json"
import errorsFr from "../../../locales/fr/errors.json"
import gameFr from "../../../locales/fr/game.json"
import joinFr from "../../../locales/fr/join.json"
import quizzFr from "../../../locales/fr/quizz.json"

const { lang, dataset } = document.documentElement
const french = lang === "fr"
const long = dataset.phoneRun === "long"
const i18n = createInstance()
void i18n.init({
  lng: lang, initAsync: false, fallbackNS: ["game", "join"], interpolation: { escapeValue: false },
  resources: {
    de: { common: commonDe, errors: errorsDe, game: gameDe, join: joinDe, quizz: quizzDe },
    fr: { common: commonFr, errors: errorsFr, game: gameFr, join: joinFr, quizz: quizzFr },
  },
})
const T = ({ children }: { children: ReactNode }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider>

type Mode = ReturnType<typeof useSoloStore.getState>["mode"]
interface Setup {
  mode?: Mode
  /** Without an answer the question is open. */
  answer?: Partial<SoloQuestionResult>
  /** The answer did not arrive. */
  lost?: boolean
}

const name = long ? "Maximiliane-Alexandra Wolkenstein-Trostburg" : "Levin"
const board = (question: SoloQuestion, { mode = "ranked", answer, lost }: Setup = {}) => function SoloFixture() {
  useState(() => {
    const result = answer && { questionIndex: 2, correct: false, points: 0, achievements: [], ...answer }
    useSoloStore.setState({
      quizzId: "quiz", submissionId: "run", mode, currentIndex: 2, questions: Array(10).fill(question),
      phase: result ? "result" : "answering", answers: result ? [result] : [], lastResult: result ?? null, answerEndsAt: undefined,
      ...(lost && { submitAnswer: async () => "retryable" as const }),
    })
  })
  useEffect(() => {
    if (!lost) return
    // The tiles come a moment after the question.
    const id = setInterval(() => {
      const tile = document.querySelector<HTMLElement>("[data-testid=solo-choice-tile-0]")
      tile?.click()
      if (tile) clearInterval(id)
    }, 20)
    return () => clearInterval(id)
  }, [])
  const { phase, autoAdvance, toggleAutoAdvance, nextQuestion, currentIndex, questions } = useSoloStore()
  useScene(sceneFromStatus(phase), "phone")
  return (
    <T>
      <PhoneSoloFrame
        current={3} total={10}
        label={mode === "practice" ? "game:phone.solo.practiceHead" : undefined}
        account={mode === "assignment" && (
          <>
            <p className="min-w-0 grow basis-32 truncate font-semibold">{name}</p>
            <p>{i18n.t("game:assignments.dueAt", { time: "18:00" })}</p>
            <button type="button" className="ml-auto min-h-11 min-w-11 underline underline-offset-4">{i18n.t("game:assignments.logout")}</button>
          </>
        )}
      >
        <PhoneSoloQuestion
          quizzId="quiz" question={question}
          footer={<SoloFooterControls
            visible={phase === "result"} assignment={mode === "assignment"} onEnd={mode === "practice" ? () => {} : undefined}
            {...{ autoAdvance, toggleAutoAdvance, nextQuestion, currentIndex, questions }}
          />}
        />
      </PhoneSoloFrame>
    </T>
  )
}

const ask = (type: SoloQuestion["type"], question: string, extra: Partial<SoloQuestion> = {}): SoloQuestion =>
  ({ type, question, time: 60, cooldown: 5, ...extra })
const city = french ? "Berne" : "Bern"
const cities = ask("choice", french ? "Quelle est la ville fédérale de la Suisse ?" : "Wie heisst die Bundesstadt der Schweiz?", {
  answers: ["Zurich", long ? "Vierwaldstätterseeschifffahrt" : city, "Genève", "Bâle"],
})
const picture = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><rect width="100%" height="100%" fill="powderblue"/><path fill="none" stroke="steelblue" stroke-width="24" d="m0 576 480-52 148 28 112 108 452-16 116-76 292-36"/></svg>',
)
const wide = ask("choice", french ? "Quelle est cette rivière ?" : "Welcher Fluss ist das?", {
  answers: ["Aare", "Reuss", "Limmat", "Tessin"], media: { type: "image", url: picture },
})
const rivers = ask("multiple-select", french ? "Quelles rivières prennent leur source au Gothard ?" : "Welche Flüsse entspringen am Gotthard?", {
  answers: ["Aare", "Reuss", "Limmat", "Tessin"],
})
const lake = french ? "Lac des Quatre-Cantons" : "Vierwaldstättersee"
const typed = ask("type-answer", french ? "Au bord de quel lac se trouve Lucerne ?" : "An welchem See liegt Luzern?")
const height = ask("slider", french ? "Quelle est l’altitude de la pointe Dufour ?" : "Wie hoch ist die Dufourspitze?", { min: 0, max: 6000, step: 10, unit: "m" })
const pairs = [["Uri", "Altdorf"], ["Jura", french ? "Delémont" : "Delsberg"], [french ? "Thurgovie" : "Thurgau", "Frauenfeld"], [french ? "Vaud" : "Waadt", "Lausanne"]]
const capitals = ask("matching", french ? "Associe chaque canton à son chef-lieu." : "Ordne jedem Kanton den Hauptort zu.", {
  leftItems: pairs.map(([label], correctIndex) => ({ label, options: pairs.map(([, town]) => town), correctIndex })),
})
const towns = [french ? "Genève" : "Genf", city, french ? "Lucerne" : "Luzern", "Coire"]
const route = ask("sequencing", french ? "Range les villes d’ouest en est." : "Ordne die Städte von West nach Ost.", {
  shuffledItems: towns.map((label, index) => ({ id: String(index), label })),
})
const words = french ? ["fort", "chien", "aboie", "Le"] : ["laut", long ? "Donaudampfschifffahrtskapitän" : "Hund", "bellt", "Der"]
const sentence = ask("sentence-builder", french ? "Que fait le chien ?" : "Was macht der Hund?", { shuffledChunks: words })
const said = (...order: number[]) => order.map(index => words[index]).join(" ")
const map = ask("drop-pin", french ? "Où se trouve Lucerne ?" : "Wo liegt Luzern?", { media: { type: "image", url: picture }, hotspotSpace: "image" })
const mood = ask("poll", french ? "Que préfères-tu faire en été ?" : "Was machst du im Sommer am liebsten?", {
  answers: french ? ["Randonnée", "Baignade", "Vélo", "Musée"] : ["Wandern", "Baden", "Velofahren", "Museum"],
})
const wrong = { answerId: 0, correctAnswer: cities.answers![1] }

const run = (correct: number): SoloQuestionResult[] =>
  Array.from({ length: 10 }, (_, questionIndex) => ({ questionIndex, correct: questionIndex < correct, points: 0, achievements: [] }))
const rows = ["Nuria", "Samuel", name, "Jonas", "Amadou"].map((playerName, index) => ({
  playerName, score: long ? 1_234_567 - index : [9840, 7415, 5240, 4120, 900][index], answeredAt: "", isOwnResult: index === 2,
}))
type Finish = Partial<Parameters<typeof PhoneSoloFinish>[0]>
const finish = (props: Finish = {}) => function FinishFixture() {
  useScene("podium", "phone")
  return (
    <T>
      <PhoneSoloFinish
        playerName={name} points={rows[2].score} answers={run(8)} leaderboard={rows}
        onReplay={() => {}} onStudy={() => {}} {...props}
      />
    </T>
  )
}
const start = (props: Partial<Parameters<typeof NameScreen>[0]> = {}) => function NameFixture() {
  useScene("start", "phone")
  return <T><NameScreen subject={french ? "Géographie suisse" : "Schweizer Geografie"} onStart={() => {}} {...props} /></T>
}

export const boards = {
  "00-name": start(),
  "00-name-practice": start({ hint: i18n.t("game:practice.banner") }),
  "00-name-refused": start({ invalidName: "x" }),
  "01-reading": function ReadingFixture() {
    useScene("question", "phone")
    return <T><PhoneSoloFrame current={3} total={10}><PhoneSoloReading question={{ ...wide, submittedBy: name }} /></PhoneSoloFrame></T>
  },
  "02-open": board(cities),
  "02-open-text": board(typed),
  "02-open-steps": board(capitals),
  "03-lost": board(cities, { mode: "assignment", lost: true }),
  "22-right": board(cities, { answer: { answerId: 1, correct: true, points: long ? 1_234_567 : 850 } }),
  "22-right-picture": board(wide, { answer: { answerId: 0, correct: true, points: 850 } }),
  "22-right-slider": board(height, { answer: { answerId: 4600, correct: true, points: 907, correctAnswer: "4634 m" } }),
  "23-wrong": board(cities, { answer: wrong }),
  "23-wrong-several": board(rivers, { answer: { answerIds: [0, 1], correctAnswer: "Reuss, Tessin" } }),
  "23-wrong-text": board(typed, { answer: { answerText: french ? "Lac de Zurich" : "Zürichsee", correctAnswer: lake } }),
  "23-wrong-order": board(route, { answer: { answerText: '["0","2","1","3"]', correctAnswer: towns.join(" → ") } }),
  "23-wrong-sentence": board(sentence, { answer: { answerText: said(3, 1, 0, 2), correctAnswer: said(3, 1, 2, 0) } }),
  "23-wrong-pin": board(map, { answer: { answerText: '{"x":0.72,"y":0.59}', dropPin: { imageUrl: picture, hotspotSpace: "image", hotspots: [{ x: 0.38, y: 0.49, w: 0.13, h: 0.24 }] } } }),
  "23-partial": board(capitals, { answer: { points: 500, answerText: "[0,1,3,2]", correctAnswer: pairs.map(pair => pair.join(" → ")).join(" · ") } }),
  "23-missed": board(cities, { answer: { ...wrong, answerId: undefined, missed: true } }),
  "23-poll": board(mood, { answer: { poll: true, answerId: 1 } }),
  "24-finish": finish(),
  "24-finish-few": finish({ answers: run(1) }),
  "24-finish-unsent": finish({
    leaderboard: [], onRetry: () => {}, onStudy: undefined,
    problem: "errors:game.submitNetworkMessage",
  }),
  "26-practice": board(cities, { mode: "practice", answer: { answerId: 1, correct: true, points: 850 } }),
  "27-assignment": board(cities, { mode: "assignment", answer: wrong }),
}
