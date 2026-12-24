/**
 * End of game on the three presenter routes (host, beamer, satellite) and on
 * the player's phone.
 *
 * Renders the REAL chain socket event → route → Podium / FinalePresenter /
 * PlayerFinished with payloads recorded from a played game. Regression: the terminal
 * `game:experience` envelope that classic games also receive replaced the podium
 * with an empty stage, and the "Gesamtrangliste" printed the payload as JSON.
 */
import { EVENTS } from "@razzoozle/common/constants"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { Player } from "@razzoozle/common/types/game"
import { STATUS } from "@razzoozle/common/types/game/status"
import gameDe from "@razzoozle/web/locales/de/game.json"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import { createInstance, type i18n as I18n } from "i18next"
import type { ComponentType, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

const store = vi.hoisted(() => ({
  gameId: "game-1",
  status: null as { name: string; data: unknown } | null,
  experienceTransition: null as unknown,
  terminalView: null as string | null,
  setGameId: vi.fn(),
  setPlayers: vi.fn(),
  setStatus(name: string, data: unknown) {
    store.status = { name, data }
  },
  setExperienceTransition(transition: { terminalView?: string } | null) {
    store.experienceTransition = transition
    store.terminalView = transition?.terminalView ?? null
  },
}))

const playerStore = vi.hoisted(() => ({
  player: null as { username: string; points: number } | null,
  status: null as { name: string; data: unknown } | null,
  experienceTransition: null as unknown,
  flowerBattlePlayerStatus: null,
  flowerBattlePowerup: { offer: null, selection: null },
  pyramidPlayerStatus: null,
  deepSeaPlayerStatus: null,
  setStatus(name: string, data: unknown) {
    playerStore.status = { name, data }
  },
  setExperienceTransition(transition: unknown) {
    playerStore.experienceTransition = transition
  },
}))

const socketHandlers = vi.hoisted(
  () => new Map<string, (_payload: unknown) => void>(),
)

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (selector?: (_s: typeof store) => unknown) =>
    selector ? selector(store) : store,
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: (selector?: (_s: typeof playerStore) => unknown) =>
    selector ? selector(playerStore) : playerStore,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  socketClient: { emit: vi.fn() },
  useSocket: () => ({ isConnected: true, socket: { emit: vi.fn() } }),
  useClockSync: vi.fn(),
  useEvent: (event: string, handler: (_payload: unknown) => void) => {
    socketHandlers.set(event, handler)
  },
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (definition: object) => definition,
  useNavigate: () => vi.fn(),
  useParams: () => ({ gameId: "game-1" }),
  useSearch: () => ({ gameId: "game-1" }),
  useBlocker: () => ({ status: "idle" }),
}))

vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({
    children,
    toolbarAction,
  }: {
    children: ReactNode
    toolbarAction?: ReactNode
  }) => (
    <main>
      <nav>{toolbarAction}</nav>
      {children}
    </main>
  ),
}))

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning",
  () => ({ default: () => null }),
)

vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

// Static on purpose: dynamic imports in a hook run into its timeout under load.
import { Route as BeamerRoute } from "@razzoozle/web/pages/display/play"
import { PlayerGamePage } from "@razzoozle/web/pages/party/$gameId"
import { Route as HostRoute } from "@razzoozle/web/pages/party/manager/$gameId"
import { Route as SatelliteRoute } from "@razzoozle/web/pages/satellite/$gameId"
// The server test for endScreen=top3 asserts that it sends exactly this.
import top3Teams from "../../../../../rust/protocol/fixtures/finale-top3-teams.json"

const player = (username: string, points: number): Player => ({
  id: username,
  clientId: username,
  connected: true,
  username,
  points,
  streak: 0,
})

const PLAYERS = [
  player("Fuchs", 2103),
  player("Igel", 1850),
  player("Dachs", 1732),
  player("Hase", 1664),
  player("Eule", 0),
]

const FINISHED = {
  subject: "Wintertiere",
  top: PLAYERS,
  recap: { hardestQuestion: null, superlatives: [] },
  autoMode: false,
  endScreen: "full",
}

type View = NonNullable<ExperienceTransition["terminalView"]>

const envelope = (mode: string, terminalView: View): ExperienceTransition => ({
  mode,
  phase: "game_complete",
  phaseStartedAtServerMs: 1798147059505,
  revision: 1,
  answered: 2,
  total: 2,
  terminalView,
  resultsProjection: {
    displayResults: PLAYERS.map(({ username, points }, index) => ({
      username,
      points,
      rank: index + 1,
    })),
  },
})

const pageOf = (route: unknown) =>
  (route as { component: ComponentType }).component

const pages = {
  host: pageOf(HostRoute),
  beamer: pageOf(BeamerRoute),
  satellite: pageOf(SatelliteRoute),
  player: PlayerGamePage,
}
type RouteName = keyof typeof pages

let i18n: I18n

beforeAll(async () => {
  i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["game", "manager"],
    resources: { de: { game: gameDe, manager: managerDe } },
    interpolation: { escapeValue: false },
  })
})

const renderPage = (route: RouteName) => {
  const Page = pages[route]
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <Page />
    </I18nextProvider>,
  )
}

const render = (
  route: RouteName,
  transition: ExperienceTransition,
  status: typeof store.status,
) => {
  store.status = status
  store.setExperienceTransition(transition)
  return renderPage(route)
}

const receive = (event: string, payload: unknown) => {
  const handler = socketHandlers.get(event)
  if (!handler) throw new Error(`no handler for ${event}`)
  handler(payload)
}

const finished = (data: object = {}) => ({
  name: STATUS.FINISHED,
  data: { ...FINISHED, ...data },
})
// The paired beamer never receives FINISHED in classic games: its last status
// is still the final question when the envelope arrives.
const lastQuestion = {
  name: STATUS.SELECT_ANSWER,
  data: { question: "Welches Tier?", answers: ["Igel", "Reh"], time: 15 },
}

const rowsOf = (html: string) =>
  [...html.matchAll(/<li[^>]*final-standings-row-\d+.*?<\/li>/g)].map(([row]) =>
    row
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  )

const expectNoJson = (html: string) => {
  expect(html).not.toContain("displayResults")
  expect(html).not.toContain("&quot;")
  expect(html).not.toContain("<pre")
}

const CLASSIC_SCREENS = [
  ["host", finished()],
  ["satellite", finished()],
  ["beamer", lastQuestion],
  ["satellite", lastQuestion],
] as const

describe("classic finale", () => {
  it.each(CLASSIC_SCREENS)("shows the podium on the %s", (route, status) => {
    const html = render(route, envelope("classic", "final_results"), status)

    expect(html).toContain('data-testid="podium"')
    for (const { username, points } of PLAYERS.slice(0, 3)) {
      expect(html).toContain(username)
      expect(html).toContain(String(points))
    }
    expectNoJson(html)
  })

  it.each(CLASSIC_SCREENS)(
    "lists rank, name and points on the %s after the toggle",
    (route, status) => {
      const html = render(
        route,
        envelope("classic", "recap_leaderboard"),
        status,
      )

      expect(html).toContain("Gesamtrangliste")
      expect(rowsOf(html)).toEqual([
        "Platz 1 1. Fuchs 2103 Punkte",
        "Platz 2 2. Igel 1850 Punkte",
        "Platz 3 3. Dachs 1732 Punkte",
        "Platz 4 4. Hase 1664 Punkte",
        "Platz 5 5. Eule 0 Punkte",
      ])
      expectNoJson(html)
    },
  )

  // After a reload the satellite gets two messages: FINISHED without `data`
  // (withheld by the server), then the safe results envelope.
  it.each([
    ["final_results", 'data-testid="podium"'],
    ["recap_leaderboard", "Gesamtrangliste"],
  ] as const)(
    "recovers on the satellite after a reload into %s",
    (view, landmark) => {
      store.status = null
      store.setExperienceTransition(null)
      renderPage("satellite")

      receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
        gameId: "game-1",
        currentQuestion: { current: 2, total: 2 },
        status: { name: STATUS.FINISHED },
        players: PLAYERS,
      })
      expect(renderPage("satellite")).not.toContain('data-testid="podium"')

      receive(EVENTS.EXPERIENCE.TRANSITION, envelope("classic", view))
      const html = renderPage("satellite")
      expect(html).toContain(landmark)
      expect(html).toContain("Fuchs")
      expect(html).toContain("2103")
      expectNoJson(html)
    },
  )

  it("offers the toggle in the host toolbar", () => {
    const podium = render(
      "host",
      envelope("classic", "final_results"),
      finished(),
    )
    expect(podium).toMatch(/<nav><button.*?Gesamtrangliste.*?<\/nav>/)

    const standings = render(
      "host",
      envelope("classic", "recap_leaderboard"),
      finished(),
    )
    expect(standings).toMatch(/<nav><button.*?Zurück.*?<\/nav>/)
  })

  it("keeps endScreen=top3 to three players in both views", () => {
    for (const view of ["final_results", "recap_leaderboard"] as const) {
      const html = render(
        "host",
        envelope("classic", view),
        finished({ endScreen: "top3" }),
      )
      expect(html).toContain("Dachs")
      expect(html).not.toContain("Hase")
    }
  })

  // Two players skip the staged reveal, so the last step is in the markup.
  it.each(CLASSIC_SCREENS)(
    "offers stickers on the host only (%s)",
    (route, status) => {
      const top = PLAYERS.slice(0, 2)
      const transition = envelope("classic", "final_results")
      transition.resultsProjection?.displayResults.splice(2)
      const html = render(
        route,
        transition,
        status.name === STATUS.FINISHED ? finished({ top }) : status,
      )

      expect(html).toContain("Igel")
      expect(html.includes("Sticker erstellen")).toBe(route === "host")
    },
  )

  it("titles the team standings above the podium", () => {
    const html = render(
      "host",
      envelope("classic", "final_results"),
      finished({
        teamStandings: [{ teamId: "red", points: 3767, playerCount: 3 }],
      }),
    )
    expect(html).toContain("Team-Rangliste")
    expect(html).toContain("Rot")
  })
})

describe.each(["flowerBattle", "pyramidClimb", "deepSeaEscape"])(
  "%s finale",
  (mode) => {
    it.each(["host", "beamer", "satellite"] as const)(
      "shows results and standings on the %s",
      (route) => {
        // Only the host gets the raw status while an experience mode runs.
        const status = route === "host" ? finished() : null

        const results = render(route, envelope(mode, "final_results"), status)
        expect(results).toContain('data-testid="finale-container"')
        expect(results).toContain("Fuchs")
        expectNoJson(results)

        const standings = render(
          route,
          envelope(mode, "recap_leaderboard"),
          status,
        )
        expect(rowsOf(standings)).toHaveLength(PLAYERS.length)
        expectNoJson(standings)
      },
    )
  },
)

describe.each([
  ["flowerBattle", "host"],
  ["flowerBattle", "beamer"],
  ["pyramidClimb", "host"],
  ["pyramidClimb", "beamer"],
] as const)("%s finale with four teams and endScreen=top3", (mode, route) => {
  it(`ranks three teams on the ${route}`, () => {
    const html = render(
      route,
      { ...envelope(mode, "final_results"), resultsProjection: top3Teams },
      route === "host" ? finished({ endScreen: "top3" }) : null,
    )

    expect(html.match(/<li/g)).toHaveLength(3)
    for (const team of ["Rot", "Blau", "Grün"]) expect(html).toContain(team)
    expect(html).not.toContain("Gelb")
  })
})

// Wire messages of a classic game as the second-placed player received them.
const PLAYER_WIRE = {
  full: [
    '["game:status",{"name":"FINISHED","data":{"subject":"F1 Kurzquiz","top":[{"id":"s1","clientId":"c1","connected":true,"username":"Fuchs","points":2111,"streak":2},{"id":"s2","clientId":"c2","connected":true,"username":"Igel","points":1861,"streak":2},{"id":"s3","clientId":"c3","connected":true,"username":"Dachs","points":1755,"streak":2}],"rank":2,"recap":{"myRecap":{"accuracyPct":100,"achievements":["first_correct","participation","perfect_game"],"correct":2,"fastestMs":1302,"peakStreak":2,"rank":2,"wrong":0}},"endScreen":"full"}}]',
    '["game:experience",{"mode":"classic","phase":"game_complete","phaseStartedAtServerMs":1798155460215,"revision":1,"answered":2,"total":2,"terminalView":"final_results","resultsProjection":{"playerRank":2,"displayResults":[{"username":"Fuchs","points":2111,"rank":1},{"username":"Igel","points":1861,"rank":2},{"username":"Dachs","points":1755,"rank":3}]},"payload":{"mode":"classic"}}]',
  ],
  private: [
    '["game:status",{"name":"FINISHED","data":{"subject":"F1 Kurzquiz","top":[{"id":"s2","clientId":"c2","connected":true,"username":"Igel","points":1861,"streak":2}],"rank":2,"recap":{"myRecap":{"accuracyPct":100,"achievements":["first_correct"],"correct":2,"fastestMs":1302,"peakStreak":2,"rank":2,"wrong":0}},"endScreen":"private"}}]',
    '["game:experience",{"mode":"classic","phase":"game_complete","phaseStartedAtServerMs":1798155460215,"revision":1,"answered":2,"total":2,"terminalView":"final_results","resultsProjection":{"playerRank":2,"displayResults":[{"username":"Igel","points":1861,"rank":2}]},"payload":{"mode":"classic"}}]',
  ],
}

describe("player end screen in classic games", () => {
  it.each(["full", "private"] as const)(
    "shows the own rank and points with endScreen=%s",
    (endScreen) => {
      playerStore.player = { username: "Igel", points: 1861 }
      playerStore.status = null
      playerStore.experienceTransition = null
      renderPage("player")

      for (const message of PLAYER_WIRE[endScreen]) {
        const [event, payload] = JSON.parse(message) as [string, unknown]
        receive(event, payload)
      }
      const html = renderPage("player")

      expect(html).toContain("F1 Kurzquiz")
      expect(html).toContain("2. Platz")
      expect(html).toContain("1861 Pkt.")
      expect(html.includes("Fuchs")).toBe(endScreen === "full")
      // The experience block would push PlayerFinished off the screen.
      expect(html).not.toContain('data-testid="finale-container"')
      expect(html).not.toContain("displayResults")
    },
  )
})
