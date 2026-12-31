import type { PlayerTeamStanding } from "@razzoozle/common/types/game/socket"
import { teamArt } from "@razzoozle/web/features/characters/art/team"
import de from "@razzoozle/web/locales/de/game.json"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"
import { worldExtra } from "../../worldExtra"
import { PhoneTeamStanding } from "../PhoneTeamStanding"

const characters = vi.hoisted(() => ({ mode: "full" }))
vi.mock("@razzoozle/web/features/characters/useCharacters", () => ({
  useCharacters: (place: string) => place === "moment" ? characters.mode : "wrong place",
}))

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, resources: { de: { game: de } } })

function markup(standing: PlayerTeamStanding | null, flower?: { growthStage: number; maxGrowthStage: number }, innerHeight = 844) {
  vi.stubGlobal("window", { innerHeight })
  const world = flower && worldExtra({
    flower: {
      ...flower, gameId: "worlds", teamId: "yellow", questionIndex: 1, revision: "1",
      victoryResolved: false, isWinner: false, winnerTeamIds: [], activeEffects: [], sunPoints: 0,
    },
    pyramid: null, pyramidStepCount: null, deepSea: null, aheadOfMe: null,
  })
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <PhoneTeamStanding standing={standing} team="yellow" world={world}>
        <p>Richtig</p>
      </PhoneTeamStanding>
    </I18nextProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

it("team_standing_board", () => {
  const second = markup({ rank: 2, points: 31905, teamAhead: "red" })
  for (const label of ["Team Biber", "Zwischenstand, Platz", "2", "hinter Team Fuchs", "31’905 Punkte"]) {
    expect(second).toContain(`>${label}<`)
  }
  const first = markup({ rank: 1, points: 49000, teamAhead: "red" })
  expect(first).toContain(">49’000 Punkte<")
  expect(first).not.toContain("hinter Team")
  expect(markup(null)).toBe("<p>Richtig</p>")
})

it("flower_team_standing_precedes_growth", () => {
  const html = markup({ rank: 2, points: 31905, teamAhead: "red" }, { growthStage: 8, maxGrowthStage: 10 })
  const order = ["Team Biber", "Zwischenstand, Platz", ">2<", "Eure Blüte: 8 von 10"].map(label => html.indexOf(label))
  expect(order).not.toContain(-1)
  expect(order).toEqual([...order].sort((a, b) => a - b))
})

it("team_standing_shows_the_own_animal_where_it_has_room", () => {
  const standing = { rank: 2, points: 31905, teamAhead: "red" as const }
  const pictures = (html: string) => [...html.replaceAll("&#x27;", "'").matchAll(/<img src="[^"]*"[^>]*>/gu)].map(([tag]) => tag)
  const [own, ...others] = pictures(markup(standing))
  expect(own).toContain(`src="${teamArt.yellow}" alt=""`)
  expect(own).not.toContain("phone-emblem")
  expect(others).toEqual([])
  expect(pictures(markup(standing, undefined, 479))).toEqual([])
  characters.mode = "off"
  expect(pictures(markup(standing))).toEqual([])
  characters.mode = "full"
})
