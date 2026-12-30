import { createInstance } from "i18next"
import { useLayoutEffect, useMemo, useState, type JSX, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import type { PinPoint } from "../../../features/game/components/answers/HotspotImage"
import { MicroLesson } from "../../../features/game/phone/answers/MicroLesson"
import { PinMap } from "../../../features/game/phone/answers/PinMap"
import { PhoneQuestionBoard } from "../../../features/game/phone/PhoneQuestionBoard"
import type { PhoneQuestion } from "../../../features/game/phone/answers/types"
import { useLandscapeHeight } from "../../../components/landscapeFit"
import { useScene, type Scene } from "../../../features/theme/scene"
import de from "../../../locales/de/game.json"
import fr from "../../../locales/fr/game.json"

const { lang, dataset } = document.documentElement
const long = dataset.phoneRun === "long"
const french = lang === "fr"

const words = french
  ? {
      head: "Question 6 sur 12",
      pinQuestion: long ? "Où est la ville fédérale ?" : "Où se trouve Berne ?",
      lessonTitle: long ? "La ville fédérale suisse" : "La ville fédérale",
      slides: [
        "En 1848, la jeune Suisse cherchait un siège pour le Conseil fédéral et le Parlement. Berne, Zurich et Lucerne étaient en lice. Berne l’a emporté.",
        "La vieille ville de Berne est située dans une boucle de l’Aar.",
        "Depuis lors, le Palais fédéral se trouve au centre-ville.",
      ],
    }
  : {
      head: "Frage 6 von 12",
      pinQuestion: long ? "Wo liegt die Bundesstadt?" : "Wo liegt Bern?",
      lessonTitle: long ? "Die Bundesstadt Bern" : "Die Bundesstadt",
      slides: [
        "1848 suchte die junge Schweiz einen Sitz für Bundesrat und Parlament. Zur Wahl standen Bern, Zürich und Luzern. Bern gewann.",
        "Die Berner Altstadt liegt gut geschützt in einer Schlaufe der Aare.",
        "Seither steht das Bundeshaus mitten in der Stadt.",
      ],
    }

const i18n = createInstance()
void i18n.init({ lng: lang, initAsync: false, resources: { de: { game: de }, fr: { game: fr } } })

const cssToken = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

function swissMapDataUrl(): string {
  const water = cssToken("--surface-3", "aliceblue")
  const land = cssToken("--schnee", "ivory")
  const ink = cssToken("--ink", "midnightblue")
  const lake = cssToken("--see", "teal")
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -8 384 288" width="768" height="576">
  <rect x="-6" y="-8" width="384" height="288" fill="${water}"/>
  <path d="M4.8 205.3L6.5 195.9L17.8 190.0L16.2 175.8L12.9 171.1L19.4 158.1L17.0 152.2L29.9 140.4L42.8 131.0L45.3 120.4L42.8 110.9L64.7 97.9L77.6 82.6L93.0 63.7L79.2 60.2L87.3 49.6L87.3 43.7L103.5 44.8L105.1 51.9L119.6 51.9L122.9 43.7L130.1 43.7L136.6 33.0L153.6 36.6L169.7 37.8L185.9 29.5L203.7 35.4L218.2 24.8L203.7 22.4L206.9 11.8L215.8 7.1L228.7 13.0L234.4 21.2L240.9 26.0L252.2 21.2L265.1 24.8L291.0 38.9L303.9 49.6L295.0 67.3L291.0 79.1L289.4 95.6L299.1 95.6L320.9 101.5L323.3 110.9L339.5 121.5L349.2 118.0L362.9 103.8L370.2 110.9L367.8 129.8L363.7 145.1L371.0 148.7L355.7 155.8L350.8 147.5L339.5 149.9L335.4 156.9L345.1 173.5L341.9 187.6L335.4 193.5L327.4 177.0L308.8 185.3L292.6 184.1L287.8 164.0L280.5 161.7L273.2 171.1L274.0 182.9L270.0 193.5L252.2 214.8L257.0 230.1L253.0 241.9L242.5 230.1L235.2 208.9L219.9 206.5L206.1 191.2L206.9 167.6L194.8 172.3L176.2 190.0L181.9 204.1L171.4 220.7L159.2 230.1L142.3 224.2L133.4 223.0L119.6 232.5L103.5 236.0L92.1 230.1L88.1 220.7L77.6 212.4L72.7 204.1L76.8 191.2L72.7 174.6L50.1 166.4L32.3 174.6L28.3 182.9L33.1 192.3L22.6 200.6Z" fill="${land}" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round"/>
  <ellipse cx="52.5" cy="168.7" rx="26" ry="6" transform="rotate(-22 52.5 168.7)" fill="${lake}"/>
  <ellipse cx="78.4" cy="114.5" rx="13" ry="3" transform="rotate(-48 78.4 114.5)" fill="${lake}"/>
  <ellipse cx="281.3" cy="30.7" rx="17" ry="4" transform="rotate(22 281.3 30.7)" fill="${lake}"/>
  <ellipse cx="224.7" cy="74.3" rx="14" ry="2.6" transform="rotate(28 224.7 74.3)" fill="${lake}"/>
  <circle cx="124.5" cy="108.6" r="2.6" fill="${ink}"/>
  <circle cx="213.4" cy="59.0" r="2.6" fill="${ink}"/>
  <circle cx="136.6" cy="36.6" r="2.6" fill="${ink}"/>
  <circle cx="20.2" cy="197.1" r="2.6" fill="${ink}"/>
  <circle cx="246.5" cy="219.5" r="2.6" fill="${ink}"/>
  <circle cx="293.4" cy="120.4" r="2.6" fill="${ink}"/>
</svg>`.trim()
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function Frame({ scene, question, clock = null, children }: {
  scene: Scene
  question: PhoneQuestion
  clock?: Parameters<typeof PhoneQuestionBoard>[0]["clock"]
  children: ReactNode
}) {
  useScene(scene, "phone")
  const landscape = useLandscapeHeight("phone")
  useLayoutEffect(() => document.documentElement.style.setProperty("--landscape-h", `${landscape}px`), [landscape])
  return (
    <I18nextProvider i18n={i18n}>
      <PhoneQuestionBoard question={question} clock={clock}>
        <div className="flex h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
          <header className="flex h-14 shrink-0 items-center bg-surface px-5 text-base text-ink">{words.head}</header>
          {children}
        </div>
      </PhoneQuestionBoard>
    </I18nextProvider>
  )
}

const CLOCK = { seconds: 14, total: 20, endsAt: Date.now() + 3_600_000 }

function PinFixture({
  initialValue = null,
  initialZoom = false,
  initialKeyboard = false,
  imageUrl,
}: {
  initialValue?: PinPoint | null
  initialZoom?: boolean
  initialKeyboard?: boolean
  imageUrl?: string
}) {
  const [value, setValue] = useState<PinPoint | null>(initialValue)
  const resolvedUrl = useMemo(() => imageUrl ?? swissMapDataUrl(), [imageUrl])
  const question: PhoneQuestion = {
    question: words.pinQuestion,
    type: "drop-pin",
    media: { type: "image", url: resolvedUrl },
    hotspotSpace: "image",
  }
  return (
    <Frame scene="question" question={question} clock={CLOCK}>
      <PinMap
        question={question}
        value={value}
        onChange={(next) => setValue(next as PinPoint | null)}
        onSubmit={() => {}}
        locked={false}
        prefix=""
        initialZoom={initialZoom}
        initialKeyboard={initialKeyboard}
      />
    </Frame>
  )
}

function LessonFixture() {
  const question: PhoneQuestion = {
    question: words.lessonTitle,
    type: "micro-lesson",
    answers: words.slides,
  }
  return (
    <Frame scene="question" question={question}>
      <MicroLesson
        question={question}
        value={null}
        onChange={() => {}}
        onSubmit={() => {}}
        locked={false}
        prefix=""
      />
    </Frame>
  )
}

export const boards: Record<string, () => JSX.Element> = {
  pin: () => <PinFixture />,
  pinZoomed: () => <PinFixture initialValue={{ x: 0.34, y: 0.41 }} initialZoom />,
  pinKeyboard: () => <PinFixture initialValue={{ x: 0.34, y: 0.41 }} initialKeyboard />,
  pinError: () => <PinFixture imageUrl="https://broken.invalid/map.png" />,
  microLesson: () => <LessonFixture />,
}
