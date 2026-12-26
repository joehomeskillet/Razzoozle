// Real catalogs: a key that is missing there falls back to the German default.
import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import { PyramidPlayerStatus } from "@razzoozle/web/experiences/pyramid/PyramidPlayerStatus"
import de from "@razzoozle/web/locales/de/game.json"
import en from "@razzoozle/web/locales/en/game.json"
import es from "@razzoozle/web/locales/es/game.json"
import fr from "@razzoozle/web/locales/fr/game.json"
import it_ from "@razzoozle/web/locales/it/game.json"
import zh from "@razzoozle/web/locales/zh/game.json"
import { DeepSeaPlayerStatus } from "../DeepSeaPlayerStatus"

const catalogs = { de, en, es, fr, it: it_, zh }

const pill = (lng: string, game: object, testId: string, status: ReactNode) => {
  const i18n = createInstance()
  void i18n.init({ lng, fallbackLng: false, ns: ["game"], defaultNS: "game", initAsync: false, resources: { [lng]: { game } } })
  const html = renderToStaticMarkup(<I18nextProvider i18n={i18n}>{status}</I18nextProvider>)
  return new RegExp(`data-testid="${testId}".*?</svg>([^<]+)</span>`).exec(html)?.[1]
}

describe("rank on the player status of the worlds", () => {
  it.each(Object.entries(catalogs))("reads ranks 1 and 4 from the %s catalog", (lng, game) => {
    for (const [rank, text] of [[1, game.rank["1"]], [4, game.rank.other.replace("{{rank}}", "4")]] as const) {
      expect(pill(lng, game, "deep-sea-player-status-rank-pill", (
        <DeepSeaPlayerStatus
          playerState={{ playerId: "p1", name: "Mia", rank, score: 0, streak: 0, answered: false, progress: 0 }}
        />
      ))).toBe(text)
      expect(pill(lng, game, "pyramid-player-status-rank-pill", (
        <PyramidPlayerStatus
          teamState={{ teamId: "red", name: "Rot", rank, score: 0, step: 0, delta: 0, answeredCount: 0, memberCount: 1 }}
        />
      ))).toBe(text)
    }
  })
})
