import { createInstance } from "i18next"
import { useState, type JSX } from "react"
import { I18nextProvider } from "react-i18next"
import mask from "../../../assets/experiences/pyramid/optimized/maya-masks/maya-mask-blue.png?inline"
import { NumberField } from "../../../features/game/phone/answers/NumberField"
import { SliderBoard } from "../../../features/game/phone/answers/SliderBoard"
import { TextField } from "../../../features/game/phone/answers/TextField"
import type { DraftValue, PhoneQuestion } from "../../../features/game/phone/answers/types"
import { PhoneHead } from "../../../features/game/phone/PhoneHead"
import { PhoneQuestionBoard } from "../../../features/game/phone/PhoneQuestionBoard"
import { toPayload } from "../../../features/game/phone/useAnswerDraft"
import { useScene } from "../../../features/theme/scene"
import deErrors from "../../../locales/de/errors.json"
import de from "../../../locales/de/game.json"
import frErrors from "../../../locales/fr/errors.json"
import fr from "../../../locales/fr/game.json"

const { lang, dataset } = document.documentElement
const french = lang === "fr"
const long = dataset.phoneRun === "long"
const longQuestion = long || dataset.phoneRun === "keyboard"
const i18n = createInstance()
void i18n.init({ lng: lang, initAsync: false, resources: { de: { game: de, errors: deErrors }, fr: { game: fr, errors: frErrors } } })

const slider: PhoneQuestion = {
  type: "slider", min: 0, max: 5000, step: 100, unit: "m",
  question: french ? "Quelle est l’altitude de la pointe Dufour ?" : "Wie hoch ist die Dufourspitze?",
}
const text: PhoneQuestion = {
  type: "type-answer", question: french ? "Quel lac se trouve près de Lucerne ?" : "Welcher See liegt bei Luzern?",
}
const number: PhoneQuestion = {
  type: "mathematik", unit: "km", question: french ? "Quelle est la longueur de l’Aar ?" : "Wie lang ist die Aare?",
}
const cloud: PhoneQuestion = { type: "word-cloud", question: french ? "Qu’est-ce que l’été pour toi ?" : "Was gehört für dich zum Sommer?" }
const idea: PhoneQuestion = { type: "brainstorm", question: french ? "Comment économiser l’électricité ?" : "Wie können wir Strom sparen?" }
const picturedText: PhoneQuestion = {
  type: "type-answer", question: french ? "De quelle couleur est le masque ?" : "Welche Farbe hat die Maske?",
  media: { type: "image", url: mask },
}
const clock = { seconds: 14, total: 20, endsAt: Date.now() + 3_600_000 }
const background = french
  ? "Avant de répondre, regarde le plan de la région. Imagine que tu suis le cours de l’Aar depuis les Alpes, que tu traverses les collines et que tu passes devant les villages. Pense aux cours d’eau et aux lacs que tu rencontres en chemin, aux ponts et aux bateaux, puis repense à la carte que nous avons dessinée ensemble en classe. Sur cette carte, nous avons aussi marqué les villes où la rivière change de direction. Souviens-toi des symboles dans la légende. Tu peux les retrouver sur le plan et suivre les fleuves jusqu’aux lacs. Puis reviens à la question."
  : "Schau dir vor der Antwort die Karte der Region an. Stell dir vor, du folgst der Aare aus den Alpen durch die Hügel und vorbei an den Dörfern. Denk an die Flüsse und Seen auf dem Weg, an die Brücken und an die Schiffe. Erinnere dich dann an die Karte, die wir in der Klasse gemeinsam gezeichnet haben. Dort haben wir auch die Städte markiert, an denen der Fluss seine Richtung ändert. Schau in die Legende und suche die Symbole auf der Karte. Folge den Flüssen bis zu den Seen und lies dann die Frage noch einmal."
const withBackground = (question: PhoneQuestion) => ({ ...question, question: `${background}\n\n**${question.question}**` })

function Preview({ question, initial, locked = false, sending }: {
  question: PhoneQuestion; initial: DraftValue; locked?: boolean; sending?: boolean
}) {
  const [value, onChange] = useState(initial)
  const Field = question.type === "slider" ? SliderBoard : question.type === "mathematik" ? NumberField : TextField
  useScene("question", "phone")
  return (
    <I18nextProvider i18n={i18n}>
      <div className="flex h-dvh flex-col" data-testid="typing-frame">
        <PhoneHead current={6} total={12} sound={false} clock={question.media || question.type === "slider" ? clock : null} />
        <PhoneQuestionBoard question={question} clock={null} band={question.media ? "blue" : undefined}>
          <Field {...{ question, value, onChange, locked, sending }} prefix="" onSubmit={answer => {
            document.documentElement.dataset.answer = JSON.stringify(toPayload(question, answer))
          }} />
        </PhoneQuestionBoard>
      </div>
    </I18nextProvider>
  )
}

export const boards = {
  sliderUntouched: () => <Preview question={slider} initial={null} />,
  sliderSet: () => <Preview question={long ? { ...slider, max: 2_000_000 } : slider} initial={long ? 1_234_567 : 4600} />,
  text: () => <Preview question={longQuestion ? withBackground(text) : text} initial={french ? "Lac des Quatre" : "Vierwaldst"} />,
  number: () => <Preview question={longQuestion ? withBackground(number) : number} initial="290" />,
  textEmpty: () => <Preview question={text} initial="" />,
  numberEmpty: () => <Preview question={number} initial="" />,
  numberSign: () => <Preview question={number} initial="-" />,
  cloudEmpty: () => <Preview question={cloud} initial="" />,
  ideaEmpty: () => <Preview question={idea} initial="" />,
  picturedText: () => <Preview question={picturedText} initial={french ? "Bleu" : "Blau"} />,
  lockedText: () => <Preview question={text} initial="Vierwaldst" locked />,
  lockedNumber: () => <Preview question={number} initial="290" locked />,
  sentText: () => <Preview question={text} initial="Vierwaldst" locked sending />,
  sentNumber: () => <Preview question={number} initial="290" locked sending />,
  lockedSlider: () => <Preview question={slider} initial={4600} locked />,
} satisfies Record<string, () => JSX.Element>
