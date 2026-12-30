import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { createInstance } from "i18next"
import { useState } from "react"
import { I18nextProvider } from "react-i18next"
import type { DraftValue, PhoneQuestion } from "../../../features/game/phone/answers/types"
import { PhoneHead } from "../../../features/game/phone/PhoneHead"
import { usePhoneGame } from "../../../features/game/phone/phoneGame"
import { PhoneResult } from "../../../features/game/phone/states/PhoneResult"
import { useScene } from "../../../features/theme/scene"
import commonDe from "../../../locales/de/common.json"
import gameDe from "../../../locales/de/game.json"
import quizzDe from "../../../locales/de/quizz.json"
import commonFr from "../../../locales/fr/common.json"
import gameFr from "../../../locales/fr/game.json"
import quizzFr from "../../../locales/fr/quizz.json"

const { lang, dataset } = document.documentElement
const french = lang === "fr"
const long = dataset.phoneRun === "long"
const i18n = createInstance()
void i18n.init({
  lng: lang, initAsync: false, interpolation: { escapeValue: false },
  resources: { de: { common: commonDe, game: gameDe, quizz: quizzDe }, fr: { common: commonFr, game: gameFr, quizz: quizzFr } },
})

type Data = CommonStatusDataMap["SHOW_RESULT"]
type PhoneState = ReturnType<typeof usePhoneGame.getState>
const question = 6
const result = (data: Partial<Data>): Data => ({
  correct: false, message: "game:wrong", points: 0, myPoints: 2140, rank: 6, aheadOfMe: null, playerCount: 24, ...data,
})
const own = (data: Partial<PhoneQuestion>, value: DraftValue): PhoneState["own"] =>
  ({ question, data: { question: "", ...data }, value })
const board = (data: Partial<Data>, state: Partial<PhoneState> = {}) => function ResultFixture() {
  useScene("reveal", "phone")
  useState(() => usePhoneGame.setState(state))
  return (
    <I18nextProvider i18n={i18n}>
      <div className="flex h-dvh flex-col">
        <PhoneHead current={question} total={12} />
        <PhoneResult data={result(data)} questionNumber={question} />
      </div>
    </I18nextProvider>
  )
}

const city = french ? "Berne" : "Bern"
const options = ["Zurich", city, "Genève", "Bâle"]
const lake = long ? "Vierwaldstätterseeschifffahrtsgesellschaft" : french ? "Lac des Quatre-Cantons" : "Vierwaldstättersee"
const holiday = french ? "Vacances" : "Ferien"
const idea = french ? "Partir en randonnée." : "Barfuss wandern."
const correct: Partial<Data> = { correct: true, points: 977, myPoints: long ? 1_234_567 : 4635, rank: 1 }
const choice = { own: own({ type: "choice", answers: options }, 0) }
const wrong: Partial<Data> = { correctAnswer: city, correctIndices: [1] }
const missed: Partial<Data> = { ...wrong, message: "game:reveal.noAnswer", rank: 9, myPoints: 1630 }
const partial: Partial<Data> = { partial: true, points: 560, rank: 3 }
const pairs: [string, string][] = [
  ["Uri", "Altdorf"], [french ? "Vaud" : "Waadt", "Lausanne"], ["Jura", french ? "Delémont" : "Delsberg"], ["Thurgau", "Frauenfeld"],
]
const matchItems = pairs.map(([label, answer]) => ({ label, options: [answer, city] }))
const ambiguous = matchItems.map(item => ({ ...item, options: [...item.options, item.options[0]] }))
const towns = [french ? "Genève" : "Genf", city, french ? "Lucerne" : "Luzern", "Coire"]
const items = towns.map((label, i) => ({ id: String(i), label }))
const image = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 225"><path fill="powderblue" d="M0 0h400v225H0z"/><path fill="honeydew" stroke="slategray" d="m0 35 95 14 20 32 37-24 35 23 86-34 43 11 87-22v190H0z"/><path fill="none" stroke="steelblue" stroke-width="6" d="m0 144 120-13 37 7 28 27 113-4 29-19 73-9"/></svg>',
)
const playerPin = { x: 0.72, y: 0.59 }
const dropPin: Data["dropPin"] = {
  imageUrl: image, hotspotSpace: "image", hotspots: [{ x: 0.38, y: 0.49, w: 0.13, h: 0.24 }], playerPin,
}
const poll: Partial<Data> = { poll: true, message: "game:pollThanks", responses: [11, 7, 4, 2] }
const pollAnswer = own({ type: "poll", answers: french ? ["Randonnée", "Baignade", "Vélo", "Musée"] : ["Wandern", "Baden", "Velofahren", "Museum"] }, 0)
const cloud: Partial<Data> = { poll: true, message: "game:wordCloud.thanks" }
const word = { own: own({ type: "word-cloud" }, holiday) }

export const boards = {
  "02-correct": board(correct),
  "03-trophy": board({ ...correct, rank: 2, achievements: ["streak_3"] }, { previousRank: 4 }),
  "04-partial": board({ ...partial, points: 420, aheadOfMe: long ? "W".repeat(40) : "Elif" }),
  "05-wrong": board(wrong, choice),
  "05-lake": board({ correctAnswer: lake, correctIndices: [1] }, { own: own({ type: "choice", answers: ["Bodensee", lake] }, 0) }),
  "06-missed": board(missed, { ...choice, ranOut: question }),
  "06-late": board(missed, { ...choice, late: question }),
  "06-closed": board(missed, choice),
  "07-multiple": board(
    { correctAnswer: "Reuss, Tessin", correctIndices: [1, 3] },
    { own: own({ type: "multiple-select", answers: ["Aare", "Reuss", "Limmat", "Tessin"] }, [1, 2]) },
  ),
  "08-pairs": board({ ...partial, correctMatchPairs: pairs }, { own: own({ type: "matching", matchItems }, [0, 0, 1, 1]) }),
  "08-pairs-unknown": board({ ...partial, correctMatchPairs: pairs }, { own: own({ type: "matching", matchItems: ambiguous }, [0, 0, 1, 1]) }),
  "08-gaps": board({ ...partial, correctOptions: [city, "Bâle"] }, {
    own: own({ type: "fill-blank", slotOptions: [[city, "Genève"], ["Bâle", "Zurich"]] }, [0, 1]),
  }),
  "08-words": board({ ...partial, correctTokenPos: [{ token: french ? "Chat" : "Katze", pos: "Nomen" }, { token: french ? "court" : "rennt", pos: "Verb" }] }, {
    own: own({ type: "wortarten", tokens: french ? ["Chat", "court"] : ["Katze", "rennt"], posSet: ["Nomen", "Verb"] }, [0, 0]),
  }),
  "09-order": board({ correctOrder: items.map(item => item.id), items }),
  "09-sentence": board({ correctChunks: french ? ["C’est", "un", "chat."] : ["Das", "ist", "eine", "Katze."] }),
  "10-pin": board({ dropPin }, { own: own({ type: "drop-pin" }, playerPin) }),
  "11-slider": board({ ...correct, points: 907, correctAnswer: "4634 m" }, { own: own({ type: "slider", unit: "m" }, 4600) }),
  "12-text": board({ correctAnswer: lake }, { own: own({ type: "type-answer" }, french ? "Lac de Zurich" : "Zürichsee") }),
  "65-poll": board(poll, { own: pollAnswer }),
  "65-confidence": board({ ...poll, message: "game:confidence.thanks", responses: [3, 11, 5] },
    { own: own({ type: "confidence" }, 1) }),
  "65-old-server": board({ ...poll, responses: undefined }, { own: pollAnswer, answered: { question, count: 17 } }),
  "66-cloud": board({ ...cloud, textResponses: { [holiday]: 4, Glace: 3, [french ? "Piscine" : "Badi"]: 2 } }, word),
  "66-cloud-only": board({ ...cloud, textResponses: { [holiday]: 1 } }, word),
  "67-ideas": board({ poll: true, message: "game:brainstorm.thanks", textResponses: { [idea]: 1, Sport: 16 } },
    { own: own({ type: "brainstorm" }, idea) }),
  "reload": board({ ...wrong, playerCount: undefined }),
}
