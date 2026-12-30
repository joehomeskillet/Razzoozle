import { createInstance } from "i18next"
import { useEffect, useLayoutEffect, useState, type JSX, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { Landscape } from "../../../components/Landscape"
import { useLandscapeHeight } from "../../../components/landscapeFit"
import { Board } from "../../../features/game/phone/Board"
import { ConnectionNotice } from "../../../features/game/phone/ConnectionNotice"
import { PhoneNotice } from "../../../features/game/phone/PhoneNotice"
import type { NoticeId } from "../../../features/game/phone/notices"
import { useScene } from "../../../features/theme/scene"
import deCommon from "../../../locales/de/common.json"
import deGame from "../../../locales/de/game.json"
import frCommon from "../../../locales/fr/common.json"
import frGame from "../../../locales/fr/game.json"

const { lang } = document.documentElement
const french = lang === "fr"
const i18n = createInstance()
void i18n.init({
  lng: lang,
  initAsync: false,
  resources: { de: { common: deCommon, game: deGame }, fr: { common: frCommon, game: frGame } },
})

function Frame({ children }: { children: ReactNode }) {
  const height = useLandscapeHeight("phone")
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--landscape-h", `${height}px`)
    return () => { document.documentElement.style.removeProperty("--landscape-h") }
  }, [height])
  return (
    <I18nextProvider i18n={i18n}>
      <div className="relative isolate flex h-dvh flex-col font-display">
        {height > 0 && (
          <div className="landscape pointer-events-none absolute inset-x-0 bottom-0 -z-10" style={{ height }}>
            <Landscape surface="phone" />
          </div>
        )}
        {children}
      </div>
    </I18nextProvider>
  )
}

function Connection({ restores }: { restores: boolean }) {
  useScene("question", "phone")
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    if (!restores) return
    const timer = setTimeout(() => setConnected(true), 1150)
    return () => clearTimeout(timer)
  }, [restores])
  return (
    <ConnectionNotice connected={connected} synced={connected} canAnswer>
      <Board
        tone="scene"
        above={<h1 className="phone-question">
          {french ? "Quelle est la ville fédérale de la Suisse\u202f?" : "Wie heisst die Bundesstadt der Schweiz?"}
        </h1>}
        below={
          <div className="phone-bleed grid grid-cols-2 gap-0.5 bg-ink text-xl font-semibold text-answer-text">
            <button type="button" className="min-h-11 bg-answer-1">Zürich</button>
            <button type="button" className="min-h-11 bg-answer-2">Bern</button>
          </div>
        }
      />
    </ConnectionNotice>
  )
}

const ids = ["late", "otherTab", "kicked", "ended", "gone", "paused", "full", "locked", "notFound", "crash"] satisfies NoticeId[]
const notices = Object.fromEntries(ids.map(id => [
  id,
  function NoticeFixture() {
    useScene(id === "paused" ? "lobby" : "work", "phone")
    return <Frame><PhoneNotice id={id} onAction={() => {}} onSecond={() => {}} /></Frame>
  },
]))

export const boards: Record<string, () => JSX.Element> = {
  ...notices,
  connectionLost: () => <Frame><Connection restores={false} /></Frame>,
  connectionRestored: () => <Frame><Connection restores /></Frame>,
}
