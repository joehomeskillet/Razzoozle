import { ACHIEVEMENTS_REGISTRY } from "@razzoozle/common/achievements"
import { createInstance } from "i18next"
import { useEffect, useLayoutEffect, useRef, type ComponentType } from "react"
import { I18nextProvider } from "react-i18next"
import deCommon from "../../../locales/de/common.json"
import deGame from "../../../locales/de/game.json"
import frCommon from "../../../locales/fr/common.json"
import frGame from "../../../locales/fr/game.json"
import { Route } from "../../../pages/trophies"

const { lang, dataset } = document.documentElement
const i18n = createInstance()
void i18n.init({
  lng: lang,
  initAsync: false,
  resources: { de: { common: deCommon, game: deGame }, fr: { common: frCommon, game: frGame } },
})
const Page = Route.options.component as ComponentType

function TrophiesFixture({ state = "collected" }: { state?: "collected" | "open" | "empty" | "all" }) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const counts = state === "empty" ? {} : state === "all"
      ? Object.fromEntries(ACHIEVEMENTS_REGISTRY.map(({ id }) => [id, 1]))
      : { streak_3: 3, first_correct: dataset.phoneRun === "long" ? 1_234_567 : 4 }
    localStorage.setItem("rahoot_achievements", JSON.stringify(counts))
    return () => localStorage.removeItem("rahoot_achievements")
  }, [state])
  useEffect(() => {
    if (state === "open") root.current?.querySelector<HTMLButtonElement>('[data-testid="trophies-open"]')?.click()
  }, [state])

  return <div ref={root}><I18nextProvider i18n={i18n}><Page /></I18nextProvider></div>
}

export const boards = {
  collected: TrophiesFixture,
  open: () => <TrophiesFixture state="open" />,
  empty: () => <TrophiesFixture state="empty" />,
  all: () => <TrophiesFixture state="all" />,
}
