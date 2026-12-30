import {
  createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider,
} from "@tanstack/react-router"
import { createInstance } from "i18next"
import { useLayoutEffect, useState } from "react"
import { I18nextProvider } from "react-i18next"
import commonDe from "../../../locales/de/common.json"
import gameDe from "../../../locales/de/game.json"
import commonFr from "../../../locales/fr/common.json"
import gameFr from "../../../locales/fr/game.json"
import { Route } from "../../../pages/quizz/$id/study"

const { lang, dataset } = document.documentElement
const fr = lang === "fr"
const i18n = createInstance()
void i18n.init({
  lng: lang, initAsync: false, interpolation: { escapeValue: false },
  resources: { de: { common: commonDe, game: gameDe }, fr: { common: commonFr, game: gameFr } },
})

const title = fr ? "Géographie suisse" : "Schweizer Geografie"
const bern = fr ? "Berne" : "Bern"
const choice = {
  type: "choice",
  question: dataset.phoneRun === "long"
    ? "Welche Stadt ist die Bundesstadt der Schweiz, und welche beiden Kammern des Parlaments tagen dort?"
    : fr ? "Quelle est la ville fédérale de la Suisse ?" : "Wie heisst die Bundesstadt der Schweiz?",
  answers: ["Zurich", bern, "Genève"],
  solutions: [1],
  explanation: fr ? "Le gouvernement et le Parlement y siègent depuis 1848." : "Seit 1848 tagen Bundesrat und Parlament in Bern.",
}
const image = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 225"><path fill="powderblue" d="M0 0h400v225H0z"/><path fill="honeydew" stroke="slategray" d="m0 35 95 14 20 32 37-24 35 23 86-34 43 11 87-22v190H0z"/><path fill="none" stroke="steelblue" stroke-width="6" d="m0 144 120-13 37 7 28 27 113-4 29-19 73-9"/></svg>',
)
const studyPath = "/quizz/fixture/study"
const root = createRootRoute()
const study = createRoute({
  getParentRoute: () => root,
  path: "/quizz/$id/study",
  component: Route.options.component,
})
const routeTree = root.addChildren([study])

const board = (question?: object, last = false) => function StudyFixture() {
  const [router] = useState(() => createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [studyPath] }),
  }))
  useLayoutEffect(() => {
    const fetch = window.fetch
    window.fetch = (input, init) => {
      if (input !== "/api" + studyPath) return fetch(input, init)
      return Promise.resolve(question
        ? Response.json({ subject: title, questions: last ? [question] : [question, choice] })
        : new Response("game_live", { status: 403 }))
    }
    return () => { window.fetch = fetch }
  }, [])
  return <I18nextProvider i18n={i18n}><RouterProvider router={router} /></I18nextProvider>
}

export const boards = {
  "25-choice": board(choice),
  "25-pairs": board({
    type: "matching",
    question: fr ? "Associe chaque canton à son chef-lieu." : "Ordne jedem Kanton seine Hauptstadt zu.",
    leftItems: [
      { label: "Uri", options: [bern, "Altdorf"], correctIndex: 1 },
      { label: fr ? "Vaud" : "Waadt", options: ["Lausanne", bern], correctIndex: 0 },
    ],
  }),
  "25-order": board({
    type: "sequencing",
    question: fr ? "Classe les villes de l’ouest à l’est." : "Ordne die Städte von Westen nach Osten.",
    items: [{ id: "a", label: "Genève" }, { id: "b", label: bern }, { id: "c", label: "Chur" }],
    correctOrder: ["a", "b", "c"],
  }),
  "25-gaps": board({
    type: "fill-blank",
    question: fr ? "Complète la phrase." : "Ergänze den Satz.",
    segments: fr ? ["La ville fédérale est", "."] : ["Die Bundesstadt heisst", "."],
    slots: [{ options: ["Zurich", bern], correctIndex: 1 }],
  }),
  "25-pin": board({
    type: "drop-pin",
    question: fr ? "Où la rivière rejoint-elle le lac ?" : "Wo mündet der Fluss in den See?",
    media: { type: "image", url: image },
    hotspots: [{ x: 0.58, y: 0.51, w: 0.13, h: 0.24 }],
    hotspotSpace: "image",
  }),
  "25-poll": board({
    type: "poll",
    question: fr ? "Quelle ville préfères-tu ?" : "Welche Stadt gefällt dir am besten?",
    answers: [bern, "Genève"],
  }),
  "25-note": board({
    type: "micro-lesson",
    question: fr ? "À retenir" : "Merke dir",
    answers: fr
      ? ["La Suisse compte 26 cantons.", "Berne est la ville fédérale."]
      : ["Die Schweiz hat 26 Kantone.", "Bern ist die Bundesstadt."],
  }, true),
  "25-locked": board(),
}
