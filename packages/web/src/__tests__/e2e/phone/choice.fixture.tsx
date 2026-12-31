import { createInstance } from "i18next"
import { useState, type JSX, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import Button from "../../../components/Button"
import { ChoiceTiles } from "../../../features/game/phone/answers/ChoiceTiles"
import { ConfidenceRows } from "../../../features/game/phone/answers/ConfidenceRows"
import { MultiTiles } from "../../../features/game/phone/answers/MultiTiles"
import { TextField } from "../../../features/game/phone/answers/TextField"
import type { DraftValue, PhoneAnswerProps, PhoneQuestion } from "../../../features/game/phone/answers/types"
import { PhoneHead } from "../../../features/game/phone/PhoneHead"
import { PhoneQuestionBoard } from "../../../features/game/phone/PhoneQuestionBoard"
import { useScene } from "../../../features/theme/scene"
import commonDe from "../../../locales/de/common.json"
import de from "../../../locales/de/game.json"
import commonFr from "../../../locales/fr/common.json"
import fr from "../../../locales/fr/game.json"

const { lang, dataset } = document.documentElement
const long = dataset.phoneRun === "long"
const french = lang === "fr"

const i18n = createInstance()
void i18n.init({
  lng: lang, initAsync: false,
  resources: { de: { game: de, common: commonDe }, fr: { game: fr, common: commonFr } },
})

const words = french ? {
  city: "Quelle est la ville fédérale de la Suisse ?", cities: ["Zurich", "Berne", "Genève", "Bâle"],
  lake: "Quel est ce lac ?", lakes: ["Lac de Thoune", "Walensee", "Lac d’Uri", "Lac de Bienne"],
  balloon: "Pourquoi une montgolfière monte-t-elle ?",
  reasons: ["Parce que l’air chaud est plus léger que l’air froid tout autour", "Parce que le vent pousse l’enveloppe par en dessous", "Parce que le gaz brûle dans la nacelle et la propulse", "Parce que le soleil tire l’enveloppe vers le haut"],
  rivers: "Quelles rivières prennent leur source au Gothard ?", names: ["Aar", "Reuss", "Limmat", "Tessin"],
  sure: "Es-tu à l’aise avec les fractions ?", joker: "Tu as 1 joker", skip: "Passer",
} : {
  city: "Wie heisst die Bundesstadt der Schweiz?", cities: ["Zürich", "Bern", "Genf", "Basel"],
  lake: "Welcher See ist das?", lakes: ["Thunersee", "Walensee", "Urnersee", "Bielersee"],
  balloon: "Warum steigt ein Heissluftballon?",
  reasons: ["Weil warme Luft leichter ist als die kalte Luft rundherum", "Weil der Wind von unten gegen die Hülle drückt", "Weil das Gas im Korb verbrennt und Schub erzeugt", "Weil die Sonne die Hülle nach oben zieht"],
  rivers: "Welche Flüsse entspringen am Gotthard?", names: ["Aare", "Reuss", "Limmat", "Tessin"],
  sure: "Wie sicher bist du beim Bruchrechnen?", joker: "Du hast 1 Joker", skip: "Überspringen",
}
if (long) {
  words.city = `${words.city} ${"Donaudampfschifffahrtsgesellschaft ".repeat(6)}`
  words.cities[1] = "Vierwaldstätterseeschifffahrt"
  words.reasons = words.reasons.map(reason => `${reason}. ${reason}.`)
}

const clock = { seconds: 14, total: 20, endsAt: Date.now() + 3_600_000 }
const progress = long ? { current: 1_234, total: 5_678 } : { current: 9, total: 24 }

/** A picture that is wider or taller than its place, drawn here so that no file is needed. */
const picture = (width: number, height: number) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="teal"/><circle cx="50%" cy="50%" r="20%" fill="gold"/></svg>`,
)}`

function Frame({ children, timer }: { children: ReactNode; timer: Part["clock"] }) {
  useScene("question", "phone")
  return (
    <I18nextProvider i18n={i18n}>
      <div className="flex h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
        <PhoneHead current={6} total={12} clock={timer} />
        {children}
      </div>
    </I18nextProvider>
  )
}

const ask = (question: string, answers: string[], extra: Partial<PhoneQuestion> = {}): PhoneQuestion =>
  ({ question, answers, type: "choice", ...extra })

type Part = Partial<Parameters<typeof PhoneQuestionBoard>[0]>
const board = (
  Field: (props: PhoneAnswerProps) => JSX.Element, question: PhoneQuestion,
  { value: first = null, verdict, locked = false, prefix = "", clock: timer = clock, ...part }: Part & Partial<PhoneAnswerProps> = {},
) => function QuestionFixture() {
  const [value, setValue] = useState<DraftValue>(first)
  const [sent, setSent] = useState(locked)
  return (
    <Frame timer={timer}>
      <PhoneQuestionBoard clock={null} progress={timer ? undefined : progress} {...part} question={question}>
        <Field question={question} value={value} onChange={setValue} onSubmit={() => setSent(true)} locked={sent} verdict={sent ? verdict : undefined} prefix={prefix} />
      </PhoneQuestionBoard>
    </Frame>
  )
}

const city = ask(words.city, words.cities)
// Names that just fill half of a narrow phone, so that a mark has to find its own place.
const towns = ["Frauenfeld", "Winterthur", "Bellinzona", "Solothurn"]
const lake = (width: number, height: number) => ask(words.lake, words.lakes, { media: { type: "image", url: picture(width, height) } })

export const boards: Record<string, () => JSX.Element> = {
  short: board(ChoiceTiles, city),
  untimed: board(ChoiceTiles, city, { band: "yellow", clock: null }),
  picture: board(ChoiceTiles, lake(1600, 900)),
  rows: board(ChoiceTiles, ask(words.balloon, words.reasons)),
  several: board(MultiTiles, ask(words.rivers, words.names, { type: "multiple-select" }), { value: [1, 3] }),
  severalEmpty: board(MultiTiles, ask(words.rivers, words.names, { type: "multiple-select" })),
  sureSent: board(ConfidenceRows, ask(words.sure, [], { type: "confidence" }), { value: 1, locked: true }),
  sure: board(ConfidenceRows, ask(words.sure, [], { type: "confidence" })),
  item: board(ChoiceTiles, city, {
    band: "yellow", value: 1, locked: true,
    extra: <><span>{words.joker}</span><Button className="phone-button">{words.skip}</Button></>,
  }),
  wrong: board(ChoiceTiles, city, { value: 0, locked: true, verdict: { correct: false, right: [1] }, clock: null, progress: undefined }),
  marks: board(MultiTiles, ask(words.city, towns, { type: "multiple-select" }), { value: [0, 2] }),
  solo: board(ChoiceTiles, ask(words.city, towns), { prefix: "solo-", verdict: { correct: false, right: [1] } }),
  typing: board(TextField, ask(words.city, [], { type: "type-answer" })),
}
