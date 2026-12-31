import { ACHIEVEMENTS_REGISTRY } from "@razzoozle/common/achievements"
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from "@tanstack/react-router"
import { createInstance } from "i18next"
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react"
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
  const [ready, setReady] = useState(false)
  const [router] = useState(() => createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ["/trophies"] }),
  }))
  useLayoutEffect(() => {
    const counts = state === "empty" ? {} : state === "all"
      ? Object.fromEntries(ACHIEVEMENTS_REGISTRY.map(({ id }) => [id, 1]))
      : { streak_3: 3, first_correct: dataset.phoneRun === "long" ? 1_234_567 : 4 }
    localStorage.setItem("rahoot_achievements", JSON.stringify(counts))
    setReady(true)
    return () => localStorage.removeItem("rahoot_achievements")
  }, [state])
  useEffect(() => {
    if (ready && state === "open") root.current?.querySelector<HTMLButtonElement>('[data-testid="trophies-open"]')?.click()
  }, [ready, state])

  return <div ref={root}><I18nextProvider i18n={i18n}><RouterContextProvider router={router}>
    {ready && <Page />}
  </RouterContextProvider></I18nextProvider></div>
}

export const boards = {
  collected: TrophiesFixture,
  open: () => <TrophiesFixture state="open" />,
  empty: () => <TrophiesFixture state="empty" />,
  all: () => <TrophiesFixture state="all" />,
}
