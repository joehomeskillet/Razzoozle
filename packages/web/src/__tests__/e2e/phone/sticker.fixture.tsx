import { createInstance } from "i18next"
import { useLayoutEffect, type JSX, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { DEFAULT_THEME } from "../../../../../common/src/types/theme"
import Button, { buttonClass } from "../../../components/Button"
import TrophySticker from "../../../features/game/components/TrophySticker"
import { rasterize } from "../../../features/game/utils/stickerExport"
import { SharedBoard, SharedFrame } from "../../../features/results/SharePage"
import { useScene } from "../../../features/theme/scene"
import deGame from "../../../locales/de/game.json"
import deResults from "../../../locales/de/results.json"
import frGame from "../../../locales/fr/game.json"
import frResults from "../../../locales/fr/results.json"

const { lang, dataset } = document.documentElement
const long = dataset.phoneRun === "long"
const french = lang === "fr"
const name = long ? "W".repeat(40) : french ? "Éléonore" : "Nuria"
const subject = french ? "Géographie de la Suisse" : "Schweizer Geografie"
const points = long ? 1_234_567 : 9840
const names = [name, "Levin", "Matteo", "Mia", "Elif", "Jonas", "Lena", "Alexander Zimmermann"]

const i18n = createInstance()
void i18n.init({
  lng: lang,
  initAsync: false,
  resources: { de: { game: deGame, results: deResults }, fr: { game: frGame, results: frResults } },
  interpolation: { escapeValue: false },
})

const sticker = (
  <I18nextProvider i18n={i18n}>
    <TrophySticker rank={1} name={name} points={points} subject={subject} playerCount={24} />
  </I18nextProvider>
)

// The sticker is 540 px wide, a phone shows it scaled down.
function Sticker(): JSX.Element {
  const scale = Math.min(1, window.innerWidth / 540)
  return (
    <div style={{ width: 540 * scale, height: 675 * scale }}>
      <div style={{ width: 540, transform: `scale(${scale})`, transformOrigin: "top left" }}>{sticker}</div>
    </div>
  )
}

function Shared(): JSX.Element {
  useScene("podium", "phone")
  const t = i18n.getFixedT(lang, "results")
  const button = (label: string): ReactNode => (
    <Button type="button" variant="stage" size="lg" className="phone-button shrink-0">{label}</Button>
  )
  return (
    <I18nextProvider i18n={i18n}>
      <SharedFrame theme={DEFAULT_THEME}>
        <SharedBoard
          title={subject}
          dated={t("share.datedTitle", { date: "25.12.2026" })}
          players={names.map((username, index) => ({ username, points: points - index * 410 }))}
          actions={
            <>
              {button(t("share.shareLink"))}
              {button(t("share.createSticker"))}
              <a href="/" className={buttonClass("primary", "lg") + " phone-button shrink-0"}>{t("share.playSelf")}</a>
              <a href="/" className="inline-flex min-h-11 items-center self-center text-base font-semibold underline underline-offset-4">
                {t("share.hostYourOwn")}
              </a>
            </>
          }
        />
      </SharedFrame>
    </I18nextProvider>
  )
}

// Draws the card the way the share page does it, from a wrapper far off screen.
async function drawSticker(): Promise<string> {
  const node = document.body.appendChild(document.createElement("div"))
  node.style.cssText = "position: fixed; left: -99999px; top: 0"
  const root = createRoot(node)
  flushSync(() => root.render(sticker))
  await new Promise((resolve) => setTimeout(resolve, 50))
  const blob = await rasterize(node, undefined)
  root.unmount()
  node.remove()
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.readAsDataURL(blob)
  })
}

function Drawn(): JSX.Element {
  useLayoutEffect(() => { Object.assign(window, { drawSticker }) }, [])
  return <Sticker />
}

export const boards: Record<string, () => JSX.Element> = { sticker: Drawn, shared: Shared }
