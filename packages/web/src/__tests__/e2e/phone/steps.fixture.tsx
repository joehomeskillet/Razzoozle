import { createInstance } from "i18next"
import { useState, type JSX } from "react"
import { I18nextProvider } from "react-i18next"
import { BlankSteps } from "../../../features/game/phone/answers/BlankSteps"
import { MatchSteps } from "../../../features/game/phone/answers/MatchSteps"
import { OrderTiles } from "../../../features/game/phone/answers/OrderTiles"
import { SentenceTiles } from "../../../features/game/phone/answers/SentenceTiles"
import type { DraftValue, PhoneAnswerProps, PhoneQuestion } from "../../../features/game/phone/answers/types"
import { WordClassSteps } from "../../../features/game/phone/answers/WordClassSteps"
import { PhoneHead } from "../../../features/game/phone/PhoneHead"
import { PhoneQuestionBoard } from "../../../features/game/phone/PhoneQuestionBoard"
import { useScene } from "../../../features/theme/scene"
import deCommon from "../../../locales/de/common.json"
import deGame from "../../../locales/de/game.json"
import deQuizz from "../../../locales/de/quizz.json"
import frCommon from "../../../locales/fr/common.json"
import frGame from "../../../locales/fr/game.json"
import frQuizz from "../../../locales/fr/quizz.json"

const { lang, dataset } = document.documentElement
const long = dataset.phoneRun === "long"
const french = lang === "fr"

const i18n = createInstance()
void i18n.init({
  lng: lang, initAsync: false, interpolation: { escapeValue: false },
  resources: {
    de: { common: deCommon, game: deGame, quizz: deQuizz },
    fr: { common: frCommon, game: frGame, quizz: frQuizz },
  },
})

const clock = { seconds: 14, total: 20, endsAt: Date.now() + 3_600_000 }

function Preview({ field: Field, question, initial, verdict }: Pick<PhoneAnswerProps, "question" | "verdict"> & {
  field: (props: PhoneAnswerProps) => JSX.Element
  initial: DraftValue
}) {
  const [value, onChange] = useState(initial)
  useScene("question", "phone")
  return (
    <I18nextProvider i18n={i18n}>
      <div className="flex h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
        <PhoneHead current={6} total={12} clock={verdict ? null : clock} />
        <PhoneQuestionBoard question={question} clock={null}>
          <Field {...{ question, value, onChange, verdict }} onSubmit={() => {}} locked={Boolean(verdict)} prefix="" />
        </PhoneQuestionBoard>
      </div>
    </I18nextProvider>
  )
}

const towns = long
  ? ["Regierungsratspräsidentschaft", "La Chaux-de-Fonds und Le Locle", "W".repeat(40), "Glarus"]
  : ["Altdorf", french ? "Delémont" : "Delsberg", "Frauenfeld", french ? "Glaris" : "Glarus"]
const cantons = long
  ? ["Uri", "Verwaltungsratspräsidentin", "Appenzell Ausserrhoden", "W".repeat(40)]
  : ["Uri", "Jura", french ? "Thurgovie" : "Thurgau", french ? "Glaris" : "Glarus"]
const manyTowns = [...towns, "Sion", "Zug", "Aarau", "Bellinzona", "Genf", "Luzern", "Liestal", "Schwyz", "Stans", "Sarnen", "Appenzell"]
/** Drawn here so that no file is needed. */
const picture: PhoneQuestion["media"] = {
  type: "image",
  url: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="100%" height="100%" fill="teal"/><circle cx="50%" cy="50%" r="20%" fill="gold"/></svg>')}`,
}
const match = (options: string[]): PhoneQuestion => ({
  type: "matching", slotSeed: "fixture",
  question: french ? "Quel est le chef-lieu du canton ?" : "Welcher Hauptort gehört zum Kanton?",
  matchItems: cantons.map(label => ({ label, options })),
})
const blank: PhoneQuestion = {
  type: "fill-blank", slotSeed: "fixture", question: french ? "Complète les trous" : "Fülle die Lücken",
  segments: french
    ? ["L’Aar traverse ", " et se jette dans le Rhin près de ", "."]
    : ["Die Aare fliesst durch ", " und mündet bei ", " in den Rhein."],
  slotOptions: [[french ? "Berne" : "Bern", "Zug"], long ? towns : ["Olten", "Koblenz", "Thun", french ? "Bâle" : "Basel"]],
}
const wrongPart = { correct: false, right: [0, 2] }
const word: PhoneQuestion = {
  type: "wortarten", question: french ? "Quelle est la nature du mot ?" : "Welche Wortart ist das?",
  tokens: long
    ? ["Der", "kleine", "Donaudampfschifffahrtskapitän", "winkt", "laut."]
    : french ? ["Le", "petit", "chien", "aboie", "fort."] : ["Der", "kleine", "Hund", "bellt", "laut."],
  posSet: ["Nomen", "Verb", "Adjektiv", "Artikel"],
}
const order: PhoneQuestion = {
  type: "sequencing", question: french ? "Classe d’ouest en est" : "Ordne von West nach Ost",
  shuffledItems: (long ? [...towns, "Sion"] : french ? ["Coire", "Genève", "Lucerne", "Berne", "Sion"] : ["Chur", "Genf", "Luzern", "Bern", "Sion"])
    .map((label, index) => ({ id: String(index), label })),
}
const sentence: PhoneQuestion = {
  type: "sentence-builder", question: french ? "Que fait le chien ?" : "Was macht der Hund?",
  shuffledChunks: long
    ? ["laut", "Donaudampfschifffahrtskapitän", "winkt", "Der", "W".repeat(40)]
    : french ? ["fort", "chien", "aboie", "Le", "petit"] : ["laut", "Hund", "bellt", "Der", "kleine"],
}

export const boards: Record<string, () => JSX.Element> = {
  matchFirst: () => <Preview field={MatchSteps} question={match(towns)} initial={[null, null, null, null]} />,
  matchTwelve: () => <Preview field={MatchSteps} question={match(manyTowns.slice(0, 12))} initial={[0, null, null, null]} />,
  match: () => <Preview field={MatchSteps} question={match(towns)} initial={[0, null, null, null]} />,
  matchMany: () => <Preview field={MatchSteps} question={match(manyTowns)} initial={[0, 1, null, null]} />,
  matchReview: () => <Preview field={MatchSteps} question={match(towns)} initial={[0, 1, 2, 3]} />,
  matchPicture: () => <Preview field={MatchSteps} question={{ ...match(towns), media: picture }} initial={[0, null, null, null]} />,
  matchPictureReview: () => <Preview field={MatchSteps} question={{ ...match(towns), media: picture }} initial={[0, 1, 2, 3]} />,
  matchVerdict: () => <Preview field={MatchSteps} question={match(towns)} initial={[0, 1, null, null]} verdict={{ correct: false, right: null }} />,
  matchMarks: () => <Preview field={MatchSteps} question={match(towns)} initial={[0, 2, 1, 3]} verdict={wrongPart} />,
  blankFirst: () => <Preview field={BlankSteps} question={blank} initial={[null, null]} />,
  blank: () => <Preview field={BlankSteps} question={blank} initial={[0, null]} />,
  blankReview: () => <Preview field={BlankSteps} question={blank} initial={[0, 1]} />,
  blankMarks: () => <Preview field={BlankSteps} question={blank} initial={[0, 0]} verdict={{ correct: false, right: [0] }} />,
  wordClassFirst: () => <Preview field={WordClassSteps} question={word} initial={Array(5).fill(null)} />,
  wordClassReview: () => <Preview field={WordClassSteps} question={word} initial={[3, 2, 0, 1, 2]} />,
  wordClassMarks: () => <Preview field={WordClassSteps} question={word} initial={[3, 1, 0, 1, 0]} verdict={wrongPart} />,
  wordClass: () => <Preview field={WordClassSteps} question={word} initial={[3, 2, null, null, null]} />,
  orderEmpty: () => <Preview field={OrderTiles} question={order} initial={[]} />,
  order: () => <Preview field={OrderTiles} question={order} initial={[1, 3]} />,
  orderFull: () => <Preview field={OrderTiles} question={order} initial={[1, 4, 3, 2, 0]} />,
  orderMarks: () => <Preview field={OrderTiles} question={order} initial={[1, 4, 3, 2, 0]} verdict={wrongPart} />,
  orderMissed: () => <Preview field={OrderTiles} question={order} initial={[]} verdict={{ correct: false, right: null }} />,
  sentenceEmpty: () => <Preview field={SentenceTiles} question={sentence} initial={[]} />,
  sentence: () => <Preview field={SentenceTiles} question={sentence} initial={[3, 4, 1]} />,
  sentencePicture: () => <Preview field={SentenceTiles} question={{ ...sentence, media: picture }} initial={[]} />,
  sentenceFull: () => <Preview field={SentenceTiles} question={sentence} initial={[3, 4, 1, 2, 0]} />,
  // «Der kleine Hund laut bellt»: only the last two words stand in the wrong place.
  sentenceMarks: () => <Preview field={SentenceTiles} question={sentence} initial={[3, 4, 1, 0, 2]} verdict={{ correct: false, right: [3, 4, 1] }} />,
  sentenceRight: () => <Preview field={SentenceTiles} question={sentence} initial={[3, 4, 1, 2, 0]} verdict={{ correct: true, right: null }} />,
  // An assignment keeps the solution back.
  sentenceHidden: () => <Preview field={SentenceTiles} question={sentence} initial={[3, 4, 1, 0, 2]} verdict={{ correct: false, right: null }} />,
}
