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
import { STATUS, type Status } from "@razzoozle/common/types/game/status"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import PlayerFinished from "@razzoozle/web/features/game/components/states/PlayerFinished"
import { mount, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import gameDe from "@razzoozle/web/locales/de/game.json"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import { createInstance, type i18n as I18n } from "i18next"
import { act, type ComponentProps, type ComponentType, type CSSProperties, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

const playerStoreListeners = vi.hoisted(() => new Set<() => void>())
let playerStoreSnapshot: typeof playerStore
const notifyPlayerStore = () => {
  playerStoreSnapshot = { ...playerStore }
  for (const listener of playerStoreListeners) listener()
}

const playerStore = vi.hoisted(() => ({
  gameId: "game-1" as string | null,
  player: null as { username: string; points: number } | null,
  status: null as { name: string; data: unknown } | null,
  experienceTransition: null as unknown,
  flowerBattlePlayerStatus: null as unknown,
  flowerBattlePowerup: { offer: null, selection: null },
  pyramidPlayerStatus: null as unknown,
  pyramidStepCount: 10 as number | null,
  deepSeaPlayerStatus: null as unknown,
  setGameId(gameId: string | null) {
    playerStore.gameId = gameId
    notifyPlayerStore()
  },
  setPlayer(player: { username?: string; points?: number }) {
    playerStore.player = { ...playerStore.player, ...player } as { username: string; points: number }
    notifyPlayerStore()
  },
  updatePoints(points: number) {
    playerStore.player = { ...playerStore.player, points } as { username: string; points: number }
    notifyPlayerStore()
  },
  setStatus(name: string, data: unknown) {
    playerStore.status = { name, data }
    notifyPlayerStore()
  },
  setExperienceTransition(transition: unknown) {
    playerStore.experienceTransition = transition
    notifyPlayerStore()
  },
  hydratePyramidPlayerStatus(status: unknown) {
    playerStore.pyramidPlayerStatus = status ?? null
    notifyPlayerStore()
  },
  hydrateDeepSeaPlayerStatus(status: unknown) {
    playerStore.deepSeaPlayerStatus = status ?? null
    notifyPlayerStore()
  },
  receiveFlowerBattlePlayerStatus(status: unknown) {
    playerStore.flowerBattlePlayerStatus = status ?? null
    notifyPlayerStore()
  },
  clearFlowerBattlePlayerStatus() {
    playerStore.flowerBattlePlayerStatus = null
    notifyPlayerStore()
  },
  receiveFlowerBattlePowerupApplied() {},
  receivePyramidExperienceTransition() {},
  reset() {
    playerStore.status = null
    playerStore.experienceTransition = null
    playerStore.flowerBattlePlayerStatus = null
    playerStore.pyramidPlayerStatus = null
    playerStore.deepSeaPlayerStatus = null
    notifyPlayerStore()
  },
}))

const socketHandlers = vi.hoisted(
  () => new Map<string, (_payload: unknown) => void>(),
)
const socket = vi.hoisted(() => ({
  emit: vi.fn(),
  connected: true,
  sendBuffer: [],
  timeout: (): unknown => socket,
}))

vi.mock("@razzoozle/web/features/game/stores/manager", async (importOriginal) => {
  const { useManagerStore: store } = await importOriginal<typeof import("@razzoozle/web/features/game/stores/manager")>()
  const { useSyncExternalStore } = await import("react")
  type State = ReturnType<typeof store.getState>
  // The static renderer also needs the current store snapshot after a message.
  const useStore = (select?: (_state: State) => unknown) => {
    const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
    return select ? select(state) : state
  }
  return { useManagerStore: Object.assign(useStore, store) }
})

vi.mock("@razzoozle/web/features/game/stores/player", async () => {
  const { useSyncExternalStore } = await import("react")
  const subscribe = (listener: () => void) => {
    playerStoreListeners.add(listener)
    return () => {
      playerStoreListeners.delete(listener)
    }
  }
  const usePlayerStore = (selector?: (_s: typeof playerStore) => unknown) => {
    const snapshot = useSyncExternalStore(
      subscribe,
      () => (playerStoreSnapshot ??= { ...playerStore }),
      () => playerStore,
    )
    return selector ? selector(snapshot) : snapshot
  }
  return {
    usePlayerStore: Object.assign(usePlayerStore, {
      getState: () => playerStore,
      setState: (patch: Record<string, unknown>) => {
        Object.assign(playerStore, patch)
        notifyPlayerStore()
      },
    }),
  }
})

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  socketClient: socket,
  useSocket: () => ({ isConnected: true, socket, clientId: "client-1" }),
  useClockSync: vi.fn(),
  useEvent: (event: string, handler: (_payload: unknown) => void) => {
    socketHandlers.set(event, handler)
  },
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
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
    <main style={{ "--color-primary": "rgb(255 248 170)" } as CSSProperties}>
      <nav>{toolbarAction}</nav>
      {children}
    </main>
  ),
}))

vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()
  return {
    ...actual,
    createDomDocument: () => {
      const document = actual.createDomDocument()
      const createElement = document.createElement
      return Object.assign(document, {
        createElementNS: (_namespace: string, tag: string) => createElement(tag),
        createElement: (tag: string) =>
          Object.assign(createElement(tag), {
            compareDocumentPosition: () => 0,
            replaceChildren(this: DomElement) {
              this.children.length = 0
            },
            insertBefore(this: DomElement, child: DomElement, sibling: DomElement) {
              child.parentNode?.removeChild(child)
              child.parentNode = this
              this.children.splice(this.children.indexOf(sibling), 0, child)
            },
          }),
      })
    },
  }
})

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning",
  () => ({ default: () => null }),
)

vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

vi.mock("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService", async (importOriginal) => ({
  ...await importOriginal<typeof import("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService")>(),
  fireFeedback: vi.fn(),
}))

// Static on purpose: dynamic imports in a hook run into its timeout under load.
import { Route as BeamerRoute } from "@razzoozle/web/pages/display/play"
import { Route as PlayerRoute } from "@razzoozle/web/pages/party/$gameId"
import { Route as HostRoute } from "@razzoozle/web/pages/party/manager/$gameId"
import { Route as SatelliteRoute } from "@razzoozle/web/pages/satellite/$gameId"
import hostWire from "./fixtures/finale-host.json"

const PlayerGamePage = PlayerRoute.options.component!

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
  (route as { options: { component: ComponentType } }).options.component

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
  status: { name: Status; data: unknown } | null,
) => {
  const store = useManagerStore.getState()
  store.setGameId("game-1")
  if (status) store.setStatus(status.name, status.data as never)
  else store.resetStatus()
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
} as const)
// A beamer that has missed FINISHED: its last status is still the final question
// when the envelope arrives.
const lastQuestion = {
  name: STATUS.SELECT_ANSWER,
  data: { question: "Welches Tier?", answers: ["Igel", "Reh"], time: 15 },
} as const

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

const findElement = (
  node: DomElement,
  matches: (_node: DomElement) => boolean,
): DomElement | undefined => {
  if (matches(node)) return node
  for (const child of node.children) {
    if ((child as DomElement).nodeType !== 1) continue
    const match = findElement(child as DomElement, matches)
    if (match) return match
  }
}

const click = (button: DomElement | undefined) => {
  const key = button && Object.keys(button).find((name) => name.startsWith("__reactProps$"))
  if (!button || !key) throw new Error("Missing button")
  return act(async () => Reflect.get(button, key).onClick())
}

// PollingSocketClient captured the four server messages on the host socket
// during a synthetic six-player classic game. The child's socket ID was normalized.
it("replays the host finale and both toolbar toggles without remounting the podium", async () => {
  const store = useManagerStore.getState()
  store.setGameId("private-finale")
  store.resetStatus()
  store.setExperienceTransition(null)
  socket.emit.mockClear()
  const Host = pages.host
  const container = await mount(<I18nextProvider i18n={i18n}><Host /></I18nextProvider>)
  const replay = (index: number) =>
    act(async () => {
      const [event, payload] = hostWire[index] as [string, unknown]
      receive(event, payload)
    })
  const findById = (id: string) =>
    findElement(container, (node) => node.getAttribute("data-testid") === id)
  const toggle = () => {
    const toolbar = findElement(container, (node) => node.tagName === "NAV")
    return click(toolbar && findElement(toolbar, (node) => node.tagName === "BUTTON"))
  }
  const expectToolbar = (html: string, label: string) => {
    const toolbar = (/<nav>.*?<\/nav>/.exec(html))?.[0]
    expect(toolbar).toContain(label)
    expect(toolbar).toContain("bg-surface")
    expect(toolbar).toContain("text-field-ink")
  }

  try {
    await replay(0)
    await replay(1)
    const podium = findById("podium")
    expect(podium).toBeDefined()
    const podiumHtml = renderPage("host")
    expect(podiumHtml).toContain("Fuchs")
    expect(podiumHtml).toContain("600")
    expectToolbar(podiumHtml, managerDe.after.allPlaces)
    expectNoJson(podiumHtml)

    await toggle()
    expect(socket.emit).toHaveBeenLastCalledWith(
      EVENTS.MANAGER.SHOW_LEADERBOARD,
      expect.objectContaining({
        gameId: "private-finale",
        screen: STATUS.FINISHED,
        terminalView: "recap_leaderboard",
      }),
      expect.any(Function),
    )
    await replay(2)
    expect(findById("podium")).toBe(podium)
    expect(podium?.parentNode?.hasAttribute("hidden")).toBe(true)
    const standings = renderPage("host")
    expectToolbar(standings, "Zurück")
    expect(rowsOf(standings)).toEqual([
      "Platz 1 1. Fuchs 600 Punkte",
      "Platz 2 2. Igel 500 Punkte",
      "Platz 3 3. Dachs 400 Punkte",
      "Platz 4 4. Hase 300 Punkte",
      "Platz 5 5. Eule 200 Punkte",
      "Platz 6 6. Reh 100 Punkte",
    ])
    expectNoJson(standings)

    await toggle()
    expect(socket.emit).toHaveBeenLastCalledWith(
      EVENTS.MANAGER.SHOW_LEADERBOARD,
      expect.objectContaining({
        gameId: "private-finale",
        screen: STATUS.FINISHED,
        terminalView: "final_results",
      }),
      expect.any(Function),
    )
    await replay(3)
    expect(findById("podium")).toBe(podium)
    expect(podium?.parentNode?.hasAttribute("hidden")).toBe(false)
    expect(rowsOf(renderPage("host"))).toHaveLength(0)

    // Exercise the timed awards interstitial as well as the podium itself.
    await act(async () => receive(EVENTS.GAME.STATUS, finished({
      recap: {
        superlatives: [
          { key: "fastest_finger", winnerName: "Fuchs", value: 1200 },
          { key: "most_correct", winnerName: "Igel", value: 2 },
        ],
      },
    })))
    const recap = findById("recap-sequence")
    expect(recap).toBeDefined()
    await click(findById("recap-advance"))
    await replay(2)
    await replay(3)
    expect(findById("recap-sequence")).toBe(recap)
    expect(findById("recap-final-advance")).toBeUndefined()
    await click(findById("recap-advance"))
    expect(findById("recap-final-advance")).toBeDefined()
  } finally {
    await resetHarness()
  }
})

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

      expect(html).toContain("Rangliste")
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
    ["recap_leaderboard", "Rangliste"],
  ] as const)(
    "recovers on the satellite after a reload into %s",
    (view, landmark) => {
      const store = useManagerStore.getState()
      store.resetStatus()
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

  it("labels the host switch Beste drei and leaves the beamer and satellite toolbar free of host actions", () => {
    const status = finished({ endScreen: "top3", quizId: "quiz-1" })
    const transition = envelope("classic", "final_results")

    expect(render("host", transition, status)).toContain(managerDe.after.top3)
    for (const route of ["beamer", "satellite", "player"] as const) {
      const html = render(route, transition, status)
      for (const label of [managerDe.after.again, managerDe.after.result, managerDe.after.top3, managerDe.after.allPlaces]) {
        expect(html).not.toContain(`>${label}<`)
      }
    }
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
    expect(html).toContain("Fuchs")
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

    it("shows the ground of the scene behind the results and names the team", () => {
      const data = envelope(mode, "final_results")
      const withTeams = mode !== "deepSeaEscape"
      if (withTeams) {
        data.resultsProjection!.displayResults = []
        data.resultsProjection!.teamStandings = [{ teamId: "red", points: 900, playerCount: 2 }]
      }
      const results = render("host", data, finished())
        .split('data-testid="finale-container"')[1]!.split("</section>")[0]!
      expect(results).toContain("Fuchs")
      expect(results).not.toContain("bg-secondary")
    })
  },
)

// Growth decides the battle, so a winner can have fewer points than a loser. The
// envelope names the winners: the results never show another ranking first.
describe("flowerBattle winners", () => {
  const transition = (winnerTeamIds: string[]) => {
    const data = envelope("flowerBattle", "final_results")
    data.resultsProjection = {
      displayResults: [],
      teamStandings: [
        { teamId: "red", points: 900, playerCount: 2 },
        { teamId: "green", points: 800, playerCount: 2 },
        { teamId: "blue", points: 700, playerCount: 2 },
      ],
      winnerTeamIds,
    }
    return data
  }
  const teamsOn = (route: RouteName) =>
    [...renderPage(route).matchAll(/<li.*?<\/li>/g)].map(([row]) =>
      row.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    )

  it.each(["host", "beamer", "satellite"] as const)(
    "ranks the winner first on the %s, even with fewer points",
    (route) => {
      useManagerStore.getState().reset()
      renderPage(route)
      receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
        gameId: "game-1",
        currentQuestion: { current: 2, total: 2 },
        status: { name: STATUS.FINISHED },
        players: [],
      })
      const winnerFirst = [
        "Platz 1 1 Adler Punkte: 700 700",
        "Platz 2 2 Fuchs Punkte: 900 900",
        "Platz 3 3 Wolf Punkte: 800 800",
      ]

      // A display that pairs after the finale gets the envelope first.
      receive(EVENTS.EXPERIENCE.TRANSITION, transition(["blue"]))
      expect(teamsOn(route)).toEqual(winnerFirst)
      receive(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, { gameId: "game-1", winnerTeamIds: ["blue"] })
      expect(teamsOn(route)).toEqual(winnerFirst)

      // The previous game of this screen ends late.
      receive(EVENTS.FLOWER_BATTLE.GAME_COMPLETED, { gameId: "game-0", winnerTeamIds: ["red"] })
      expect(teamsOn(route)).toEqual(winnerFirst)
    },
  )

  it("gives teams that share the win the same rank", () => {
    useManagerStore.getState().reset()
    renderPage("beamer")
    receive(EVENTS.EXPERIENCE.TRANSITION, transition(["blue", "green"]))
    expect(teamsOn("beamer").map((row) => row.slice(0, row.indexOf(" Punkte")))).toEqual([
      "Platz 1 1 Wolf",
      "Platz 1 1 Adler",
      "Platz 3 3 Fuchs",
    ])
  })

  // The host can remove the last member of a team that has already grown to the
  // top. The team still wins, but only teams with members have standings.
  it.each(["host", "beamer", "satellite"] as const)(
    "shows a winner without members on the %s",
    (route) => {
      useManagerStore.getState().reset()
      renderPage(route)
      receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
        gameId: "game-1",
        currentQuestion: { current: 2, total: 2 },
        status: { name: STATUS.FINISHED },
        players: [],
      })
      const data = transition(["red"])
      const results = data.resultsProjection!
      results.teamStandings = results.teamStandings!.filter(
        ({ teamId }) => teamId !== "red",
      )
      receive(EVENTS.EXPERIENCE.TRANSITION, data)
      expect(teamsOn(route)).toEqual([
        "Platz 1 1 Fuchs Punkte: 0 0",
        "Platz 2 2 Wolf Punkte: 800 800",
        "Platz 3 3 Adler Punkte: 700 700",
      ])
    },
  )
})

// Pending the server projection and shared finale-top3-teams.json contract fixture.
it.todo("shows only the top three in both experience finale views on host and beamer")

// Wire messages of a classic game as the second-placed player received them.
const PLAYER_WIRE = {
  full: [
    '["game:status",{"name":"FINISHED","data":{"subject":"F1 Kurzquiz","top":[{"id":"s1","clientId":"c1","connected":true,"username":"Fuchs","points":2111,"streak":2},{"id":"s2","clientId":"c2","connected":true,"username":"Igel","points":1861,"streak":2},{"id":"s3","clientId":"c3","connected":true,"username":"Dachs","points":1755,"streak":2}],"rank":2,"recap":{"myRecap":{"accuracyPct":100,"achievements":["first_correct","participation","perfect_game"],"correct":2,"fastestMs":1302,"peakStreak":2,"rank":2,"wrong":0}},"endScreen":"full"}}]',
    '["game:experience",{"mode":"classic","phase":"game_complete","phaseStartedAtServerMs":1798155460215,"revision":1,"answered":2,"total":2,"terminalView":"final_results","resultsProjection":{"playerRank":2,"displayResults":[{"username":"Fuchs","points":2111,"rank":1},{"username":"Igel","points":1861,"rank":2},{"username":"Dachs","points":1755,"rank":3}]},"payload":{"mode":"classic"}}]',
  ],
  private: [
    '["game:status",{"name":"FINISHED","data":{"subject":"F1 Kurzquiz","top":[{"id":"1","username":"Igel","points":1861}],"recap":{"myRecap":{"accuracyPct":100,"achievements":["first_correct"],"correct":2,"fastestMs":1302,"peakStreak":2,"wrong":0}},"endScreen":"private"}}]',
    '["game:experience",{"mode":"classic","phase":"game_complete","phaseStartedAtServerMs":1798155460215,"revision":1,"answered":2,"total":2,"terminalView":"final_results","resultsProjection":{"displayResults":[]},"payload":{"mode":"classic"}}]',
  ],
}

const MODES = ["classic", "flowerBattle", "pyramidClimb", "deepSeaEscape"] as const

/** The finale as it arrives on the player page. */
const playerFinale = (endScreen: keyof typeof PLAYER_WIRE, mode: (typeof MODES)[number]) => {
  playerStore.player = { username: "Igel", points: 1861 }
  playerStore.status = null
  playerStore.experienceTransition = null
  renderPage("player")
  for (const message of PLAYER_WIRE[endScreen]) {
    const [event, payload] = JSON.parse(message) as [string, Record<string, unknown>]
    receive(event, event === EVENTS.EXPERIENCE.TRANSITION ? { ...payload, mode } : payload)
  }
  return renderPage("player")
}

describe("player end screen", () => {
  it.each(MODES)("shows the own place and points once in %s", (mode) => {
    const html = playerFinale("full", mode)
    expect(html.split('data-testid="finale-container"')).toHaveLength(2)
    expect(html).toContain("Igel, Platz ")
    expect(html).toContain("mit 1’861 Punkten")
    expect(html).toContain('data-testid="player-finished-new-game"')
    expect(html).toContain('href="/"')
    // The names of the others stand behind the table.
    expect(html).toContain('id="finish-ranking"')
    expect(html).not.toContain("Fuchs")
    expect(html).not.toContain("displayResults")
  })

  it.each(MODES)("shows no place in a private %s game, whatever the last round left behind", (mode) => {
    Object.assign(playerStore, {
      flowerBattlePlayerStatus: mode === "flowerBattle"
        ? { gameId: "game-1", teamId: "red", growthStage: 4, maxGrowthStage: 10, activeEffects: [], victoryResolved: false } : null,
      pyramidPlayerStatus: mode === "pyramidClimb"
        ? { gameId: "game-1", teamId: "red", stepCount: 10, rank: 2, step: 5, targetTeamIds: [] } : null,
      deepSeaPlayerStatus: mode === "deepSeaEscape" ? { gameId: "game-1", playerId: "p1", rank: 2, progress: 0.8 } : null,
    })
    try {
      const html = playerFinale("private", mode)
      expect(html).toContain("Plätze werden heute nicht gezeigt.")
      expect(html).not.toMatch(/Platz \d|\d\. Platz/)
      expect(html).not.toContain('id="finish-ranking"')
      expect(html).toContain('data-testid="player-finished-new-game"')
    } finally {
      playerStore.reset()
    }
  })

  // A phone that was open before the update still runs the old end screen.
  it("old_phone_survives_private_finale", () => {
    playerStore.player = { username: "Igel", points: 1861 }
    const [, { data }] = JSON.parse(PLAYER_WIRE.private[0]!) as [string, { data: ComponentProps<typeof PlayerFinished>["data"] }]
    const html = renderToStaticMarkup(<I18nextProvider i18n={i18n}><PlayerFinished data={data} /></I18nextProvider>)
    expect(html).toContain("—")
    expect(html).toContain("1’861 Pkt.")
    expect(html).not.toContain("Platz")
  })

  it("old_phone_lists_everyone_or_the_first_three", async () => {
    playerStore.player = { username: "Reh", points: 0 }
    const top = [...PLAYERS, player("Reh", 0)]
    for (const [endScreen, visible] of [["full", 6], ["top3", 3]] as const) {
      const container = await mount(
        <I18nextProvider i18n={i18n}>
          <PlayerFinished data={{ subject: FINISHED.subject, top, endScreen, rank: 6 }} />
        </I18nextProvider>,
      )
      try {
        await click(findElement(container, (node) => node.getAttribute("aria-expanded") === "false"))
        for (const [index, { username }] of top.entries()) {
          expect(!!findElement(container, (node) => Reflect.get(node, "textContent") === username)).toBe(index < visible)
        }
      } finally {
        await resetHarness()
      }
    }
  })
})
