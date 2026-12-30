import { createInstance } from "i18next"
import { useLayoutEffect, type JSX, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import Button from "../../../components/Button"
import { useLandscapeHeight } from "../../../components/landscapeFit"
import { Board, type BoardProps } from "../../../features/game/phone/Board"
import { FitText } from "../../../features/game/phone/FitText"
import { useScene, type Scene } from "../../../features/theme/scene"
import de from "../../../locales/de/game.json"
import fr from "../../../locales/fr/game.json"

const { lang, dataset } = document.documentElement
const long = dataset.phoneRun === "long"
const french = lang === "fr"
const name = long ? "W".repeat(40) : french ? "Éléonore François" : "Alexander Zimmermann"
const points = new Intl.NumberFormat(french ? "fr-CH" : "de-CH").format(long ? 1_234_567 : 9_840)
const words = french
  ? { head: "Question 6 sur 12", right: "Juste", wrong: "Malheureusement faux", solution: "La solution est", next: "Continuer", chosen: "2 choisies", submit: "Envoyer", question: "Quelle est la ville fédérale de la Suisse ?", soon: "Ça commence bientôt.", late: "Ta réponse est arrivée trop tard.", over: "La partie est terminée." }
  : { head: "Frage 6 von 12", right: "Richtig", wrong: "Leider falsch", solution: "Die Lösung ist", next: "Weiter", chosen: "2 gewählt", submit: "Abgeben", question: "Wie heisst die Bundesstadt der Schweiz?", soon: "Gleich geht es los.", late: "Deine Antwort kam zu spät.", over: "Das Spiel ist vorbei." }

const i18n = createInstance()
void i18n.init({ lng: lang, initAsync: false, resources: { de: { game: de }, fr: { game: fr } } })

// The frame of the later player page: a head above, the safe area below, the landscape of the root.
// It paints no ground of its own, body does so behind the landscape.
function Frame({ scene, children }: { scene: Scene; children: ReactNode }) {
  useScene(scene, "phone")
  const landscape = useLandscapeHeight("phone")
  useLayoutEffect(() => document.documentElement.style.setProperty("--landscape-h", `${landscape}px`), [landscape])
  return (
    <I18nextProvider i18n={i18n}>
      <div className="flex h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
        <header className="flex h-14 shrink-0 items-center bg-surface px-5 text-base text-ink">{words.head}</header>
        {children}
      </div>
    </I18nextProvider>
  )
}

const board = (scene: Scene, props: Omit<BoardProps, "testId">) => () => (
  <Frame scene={scene}><Board {...props} testId="board" /></Frame>
)
const Text = ({ children }: { children: ReactNode }) => <p className="phone-text">{children}</p>
const Word = ({ text }: { text: string }) => <FitText as="h1" text={text} max={88} min={32} className="font-semibold leading-tight" />
const Question = () => <h1 className="phone-question">{words.question}</h1>
const bar = <><span>{words.chosen}</span><Button className="phone-button">{words.submit}</Button></>

export const boards: Record<string, () => JSX.Element> = {
  right: board("reveal", {
    tone: "right", band: "yellow",
    above: <><Word text={words.right} /><FitText text="+977" max={180} className="font-extrabold leading-none" /></>,
    below: <><p className="phone-score">{points}</p><Text>{name}</Text></>,
  }),
  half: board("reveal", {
    tone: "half", band: "red", edge: 56,
    above: <Word text={words.right} />, below: <Text>{name}</Text>,
  }),
  choice: board("question", {
    tone: "scene", band: "blue", bar,
    above: <Question />,
    below: (
      <div className="phone-bleed grid auto-rows-fr grid-cols-2 gap-0.5 bg-ink text-xl font-semibold text-answer-text">
        <button type="button" className="min-h-11 bg-answer-1">Zürich</button>
        <button type="button" className="min-h-11 bg-answer-2">Bern</button>
        <button type="button" className="min-h-11 bg-answer-3">Genf</button>
        <button type="button" className="min-h-11 bg-answer-4">Basel</button>
      </div>
    ),
  }),
  list: board("reveal", {
    tone: "empty", edge: 50, bar,
    above: <><Word text={words.wrong} /><Text>{words.solution}</Text></>,
    below: (
      <ol className="phone-row">
        {Array.from({ length: 12 }, (_, index) => <li key={index} className="py-2">{`${index + 1}. Bern`}</li>)}
      </ol>
    ),
  }),
  typing: board("question", {
    tone: "scene", typing: true,
    above: (
      <>
        <Question />
        <input aria-label={words.question} className="phone-strip -mx-5 border-x-0 bg-surface px-5 text-ink" />
      </>
    ),
    bar: <Button className="phone-button w-full">{words.submit}</Button>,
  }),
  lobby: board("lobby", {
    tone: "scene", landscape: true, edge: 60,
    above: <><FitText as="p" text={name} max={40} min={32} className="font-semibold" /><Word text={words.soon} /></>,
    below: <Text>{words.question}</Text>,
  }),
  lobbyWithoutLandscape: board("lobby", { tone: "scene", above: <Word text={words.soon} /> }),
  notice: board("work", {
    tone: "main",
    above: <Word text={words.over} />,
    below: <><Text>{words.late}</Text><Button variant="stage" className="phone-button mt-auto">{words.next}</Button></>,
  }),
  accent: board("podium", { tone: "accent", edge: 56, above: <Word text={name} />, below: <Text>{points}</Text> }),
  team: board("ranking", { tone: "team", team: "green", above: <Word text="Wolf" />, below: <Text>{points}</Text> }),
}
