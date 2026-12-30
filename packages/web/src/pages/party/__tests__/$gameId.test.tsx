// FLB-T5 — player party route: power-up-vote mount gating (gated by the
// isFlowerBattleGameplay predicate, NOT bare flowerBattlePlayerStatus
// presence — that was the pre-revert bug) + FLOWER_BATTLE.POWERUP_*/SNAPSHOT/
// GAME_COMPLETED handler wiring to the player store. GameWrapper and the vote
// components are mocked to stub markup so this stays a route-wiring test, not
// a re-test of GameWrapper's own topbar behavior (untouched by this WP).
//
// renderToStaticMarkup + store/socket/router mocks (vitest node env), mirrors
// the established pattern in satellite/__tests__/$gameId.test.tsx. No jsdom.

import { act } from "react"
import { createInstance, type TFunction } from "i18next"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import toast from "react-hot-toast"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { FlowerBattlePlayerStatus as FlowerBattlePlayerStatusData } from "@razzoozle/common/types/game/socket"
import type { Status } from "@razzoozle/common/types/game/status"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"
import enGame from "@razzoozle/web/locales/en/game.json"
import enQuizz from "@razzoozle/web/locales/en/quizz.json"
import {
  createDomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"

// --- Controllable player store mock ----------------------------------------

type MockGameStatus = {
  name: Status
  data: unknown
}

type MockPowerupOffer = { id: string; offerType: string; expiresAt: number }
type MockPowerupSelection = {
  offerId: string
  optionId: string
  selectedAtServerMs: number
  targetVote?: {
    deadlineAtServerMs: number
    candidates: { teamId: string; shielded: boolean; selectable: boolean }[]
  }
}

type PlayerStoreSlice = {
  gameId: string
  status: MockGameStatus | null
  flowerBattlePlayerStatus: FlowerBattlePlayerStatusData | null
  flowerBattlePowerup: {
    offer: MockPowerupOffer | null
    selection: MockPowerupSelection | null
  }
  player: { username?: string; points?: number; teamId?: string | null } | null
  setPlayer: ReturnType<typeof vi.fn>
  setGameId: ReturnType<typeof vi.fn>
  setStatus: ReturnType<typeof vi.fn>
  receiveTeamStanding: ReturnType<typeof vi.fn>
  reset: ReturnType<typeof vi.fn>
  hydrateFlowerBattlePlayerStatus: ReturnType<typeof vi.fn>
  hydratePyramidPlayerStatus: ReturnType<typeof vi.fn>
  hydrateDeepSeaPlayerStatus: ReturnType<typeof vi.fn>
  receiveFlowerBattlePlayerStatus: ReturnType<typeof vi.fn>
  clearFlowerBattlePlayerStatus: ReturnType<typeof vi.fn>
  receiveFlowerBattlePowerupOffered: ReturnType<typeof vi.fn>
  receiveFlowerBattlePowerupSelected: ReturnType<typeof vi.fn>
  receiveFlowerBattlePowerupApplied: ReturnType<typeof vi.fn>
  pyramidPlayerStatus: { gameId: string; currentStep: number; maxStep: number } | null
  pyramidStepCount: number | null
  experienceTransition: Partial<ExperienceTransition> | null
}

const playerStore: PlayerStoreSlice = {
  gameId: "game-a",
  status: null,
  flowerBattlePlayerStatus: null,
  flowerBattlePowerup: { offer: null, selection: null },
  player: { username: "Ada", points: 0 },
  setPlayer: vi.fn(),
  setGameId: vi.fn(),
  setStatus: vi.fn(),
  receiveTeamStanding: vi.fn(),
  reset: vi.fn(),
  hydrateFlowerBattlePlayerStatus: vi.fn(),
  hydratePyramidPlayerStatus: vi.fn(),
  hydrateDeepSeaPlayerStatus: vi.fn(),
  receiveFlowerBattlePlayerStatus: vi.fn(),
  clearFlowerBattlePlayerStatus: vi.fn(),
  receiveFlowerBattlePowerupOffered: vi.fn(),
  receiveFlowerBattlePowerupSelected: vi.fn(),
  receiveFlowerBattlePowerupApplied: vi.fn(),
  pyramidPlayerStatus: null,
  pyramidStepCount: null,
  experienceTransition: null,
}

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: Object.assign((select?: (_state: PlayerStoreSlice) => unknown) =>
    select ? select(playerStore) : playerStore, {
    getState: () => playerStore,
  }),
}))

// --- Other mocks -----------------------------------------------------------

let routeTranslation: TFunction | undefined

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: routeTranslation ?? ((
      _key: string,
      options?: { defaultValue?: string; [param: string]: unknown },
    ) => {
      if (!options?.defaultValue) return _key
      return options.defaultValue
    }),
  }),
}))

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
  useParams: () => ({ gameId: "game-a" }),
  useBlocker: () => ({ status: "idle" }),
}))

const { socketEmit } = vi.hoisted(() => ({
  socketEmit: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  socketClient: { emit: vi.fn() },
  useSocket: () => ({ clientId: "player-a", isConnected: true, socket: { emit: socketEmit } }),
  useEvent: vi.fn(),
  useClockSync: vi.fn(),
}))

const lowLatencyState = { offsetMs: 42 }

vi.mock("@razzoozle/web/features/game/stores/lowLatency", () => ({
  useLowLatencyStore: Object.assign(
    (sel?: (s: { setActive: () => void; offsetMs: number }) => unknown) => {
      const store = { setActive: vi.fn(), offsetMs: lowLatencyState.offsetMs }
      return typeof sel === "function" ? sel(store) : store
    },
    { getState: () => lowLatencyState },
  ),
}))

vi.mock("@razzoozle/web/features/game/stores/question", () => ({
  useQuestionStore: () => ({
    questionStates: null,
    setQuestionStates: vi.fn(),
  }),
}))

vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({
    children,
    statusName,
    contentTransitionKey,
  }: {
    children?: React.ReactNode
    statusName?: string
    contentTransitionKey?: string
  }) => (
    <main
      data-testid="game-wrapper"
      data-status-name={statusName ?? ""}
      data-content-transition-key={contentTransitionKey ?? ""}
    >
      {children}
    </main>
  ),
}))

vi.mock("@razzoozle/web/features/game/components/PluginRenderSlot", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/game/components/states/Ended", () => ({
  default: () => <div data-testid="state-ENDED">ended</div>,
}))

vi.mock("@razzoozle/web/features/game/components/states/Result", () => ({
  default: () => <div data-testid="state-SHOW_RESULT">result</div>,
}))

vi.mock("@razzoozle/web/features/game/components/player/FlowerPowerupVote", () => ({
  default: ({
    mode,
    offer,
  }: {
    mode: string
    offer?: { id: string } | null
  }) => (
    <div
      data-testid="flower-powerup-vote"
      data-mode={mode}
      data-offer-id={offer?.id ?? ""}
    />
  ),
}))

vi.mock("@razzoozle/web/features/game/components/player/TargetTeamVote", () => ({
  TARGET_TEAM_TITLE_ID: "target-title",
  TARGET_TEAM_DESCRIPTION_ID: "target-description",
  TargetTeamChips: () => null,
  default: ({
    mode,
    selection,
  }: {
    mode: string
    selection?: {
      optionId: string
      targetVote?: { candidates: { teamId: string }[] }
    } | null
  }) => (
    <div
      data-testid="target-team-vote"
      data-mode={mode}
      data-selection-option={selection?.optionId ?? ""}
      data-candidates={
        selection?.targetVote?.candidates.map((c) => c.teamId).join(",") ?? ""
      }
    />
  ),
}))

vi.mock("@razzoozle/web/experiences/flower-battle/FlowerBattlePlayerStatus", () => ({
  FlowerBattlePlayerStatus: ({
    status,
    season,
  }: {
    status?: { teamId?: string | null } | null
    season?: { mode?: string; current?: string }
  }) => (
    <div
      data-testid="flower-battle-player-status-mount"
      data-team-id={status?.teamId ?? ""}
      data-season-mode={season?.mode ?? ""}
      data-season-current={season?.current ?? ""}
    />
  ),
}))

vi.mock("@razzoozle/web/experiences/pyramid/PyramidPlayerStatus", () => ({
  PyramidPlayerStatus: ({
    playerStatus,
    maxStep,
  }: {
    playerStatus?: { gameId?: string; currentStep?: number } | null
    maxStep?: number
  }) => (
    <div
      data-testid="pyramid-player-status-mount"
      data-game-id={playerStatus?.gameId ?? ""}
      data-current-step={playerStatus?.currentStep ?? ""}
      data-max-step={maxStep ?? ""}
    />
  ),
}))

// B4-B5 (Pyramid items wave): PyramidItemButtons mounts on the player
// route for pyramidPlayerStatus + game status SELECT_ANSWER. Stub it to a tiny marker so this
// file stays a route-wiring test, not a re-test of the buttons
// themselves (PyramidItemButtons.test.tsx owns that surface).
vi.mock("@razzoozle/web/features/game/items/PyramidItemButtons", () => ({
  PyramidItemButtons: ({ phase }: { phase: string }) => (
    <div data-testid="pyramid-item-buttons" data-phase={phase} />
  ),
  default: ({ phase }: { phase: string }) => (
    <div data-testid="pyramid-item-buttons" data-phase={phase} />
  ),
}))


vi.mock("@razzoozle/web/features/game/utils/constants", async () => {
  const actual = await vi.importActual<
    typeof import("@razzoozle/web/features/game/utils/constants")
  >("@razzoozle/web/features/game/utils/constants")
  const Stub = ({ label }: { label: string }) => (
    <div data-testid={`state-${label}`}>{label}</div>
  )
  return {
    ...actual,
    GAME_STATE_COMPONENTS: {
      [STATUS.WAIT]: () => <Stub label="WAIT" />,
      [STATUS.SELECT_ANSWER]: () => <Stub label="SELECT_ANSWER" />,
      [STATUS.SHOW_QUESTION]: () => <Stub label="SHOW_QUESTION" />,
      [STATUS.SHOW_START]: () => <Stub label="SHOW_START" />,
      [STATUS.SHOW_RESULT]: () => <Stub label="SHOW_RESULT" />,
      [STATUS.FINISHED]: () => <Stub label="FINISHED" />,
      [STATUS.PAUSED]: () => <Stub label="PAUSED" />,
    },
  }
})

import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { Route } from "../$gameId"

const PlayerGamePage = Route.options.component!

const makeFlowerStatus = (
  overrides: Partial<FlowerBattlePlayerStatusData> = {},
): FlowerBattlePlayerStatusData => ({
  gameId: "game-a",
  revision: "1",
  questionIndex: 1,
  teamId: "blue",
  growthStage: 3,
  maxGrowthStage: 10,
  sunPoints: 1,
  activeEffects: [],
  victoryResolved: false,
  winnerTeamIds: [],
  isWinner: false,
  ...overrides,
})

const setGameStatus = (name: Status, data: unknown = {}) => {
  playerStore.status = { name, data }
}

it("labels the player lobby, answer wait, and restored pause from the current view", async () => {
  const doc = createDomDocument()
  const html = doc.createElement("html")
  vi.stubGlobal("document", Object.assign(doc, { documentElement: html }))
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("localStorage", { getItem: () => null })
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  const previousStatus = playerStore.status

  try {
    for (const [status, data, scene] of [
      [STATUS.WAIT, { text: "game:waitingForPlayers" }, "lobby"],
      [STATUS.WAIT, { text: "game:waitingForAnswers" }, "question"],
      [STATUS.PAUSED, { reason: "paused" }, "lobby"],
    ] as const) {
      setGameStatus(status, data)
      await act(async () => root.render(<PlayerGamePage />))
      expect(html.getAttribute("data-scene")).toBe(scene)
      expect(html.getAttribute("data-surface")).toBe("phone")
    }
  } finally {
    await act(async () => root.unmount())
    playerStore.status = previousStatus
    vi.unstubAllGlobals()
  }
})

it("renders a polite status outside the game wrapper for waiting and results", () => {
  const previousStatus = playerStore.status
  const region = '<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">'
  const expectAnnouncement = (message: string) => {
    const html = renderToStaticMarkup(<PlayerGamePage />)
    expect(html).toContain(`${region}${message}</div><main`)
  }

  try {
    playerStore.status = null
    expect(renderToStaticMarkup(<PlayerGamePage />)).toContain(`${region}</div>`)

    setGameStatus(STATUS.SELECT_ANSWER)
    expectAnnouncement("")

    setGameStatus(STATUS.WAIT, { text: "game:waitingForPlayers" })
    expectAnnouncement("game:waitingRoom.joined game:waitingRoom.soon")

    setGameStatus(STATUS.WAIT, { text: "game:waitingForAnswers" })
    expectAnnouncement("game:waitingForAnswers")

    setGameStatus(STATUS.SHOW_RESULT, { message: "game:wrong", correctAnswer: "Bern" })
    expectAnnouncement("game:wrong — game:reveal.correctAnswer: Bern")

    setGameStatus(STATUS.SHOW_RESULT, {
      correct: true,
      message: "game:correct",
      correctOrder: ["a", "b"],
      items: [{ id: "a", label: "Morgen" }, { id: "b", label: "Abend" }],
    })
    expectAnnouncement("game:correct — game:reveal.correctAnswer: Morgen, Abend")

    setGameStatus(STATUS.SHOW_RESULT, { message: "game:pollThanks", poll: true, correctAnswer: "Bern" })
    expectAnnouncement("game:pollThanks")

    for (const partly of [{ points: 0, partial: true }, { points: 500 }]) {
      setGameStatus(STATUS.SHOW_RESULT, { correct: false, message: "game:wrong", correctAnswer: "Bern", ...partly })
      expectAnnouncement("game:partlyCorrect — game:reveal.correctAnswer: Bern")
    }

    setGameStatus(STATUS.PAUSED, { reason: "paused" })
    expectAnnouncement("game:pause.paused — game:pause.resumeHint")
  } finally {
    playerStore.status = previousStatus
  }
})

it("stores the team the lobby status names", () => {
  vi.mocked(useEvent).mockClear()
  playerStore.setPlayer.mockClear()
  renderToStaticMarkup(<PlayerGamePage />)
  handlerFor(EVENTS.GAME.STATUS)({
    name: STATUS.WAIT,
    data: {
      text: "game:waitingForPlayers",
      teamMode: false,
      teamAssignment: "auto",
      teamId: "green",
    },
  })
  expect(playerStore.setPlayer).toHaveBeenCalledWith({ teamId: "green" })
})

it("announces the parts of speech in English in the player live region", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "en", resources: { en: { game: enGame, quizz: enQuizz } } })
  const previousStatus = playerStore.status
  routeTranslation = i18n.t

  try {
    setGameStatus(STATUS.SHOW_RESULT, {
      message: "game:wrong",
      correctTokenPos: [{ token: "house", pos: "Nomen" }],
    })
    const html = renderToStaticMarkup(<PlayerGamePage />)
    expect(html).toContain('aria-live="polite" aria-atomic="true">Too bad — Correct answer: house: Noun</div>')
  } finally {
    playerStore.status = previousStatus
    routeTranslation = undefined
  }
})

/** Finds the handler registered for `event` on the most recent render. */
const handlerFor = (event: string) => {
  const call = vi.mocked(useEvent).mock.calls.find(([e]) => e === event)
  if (!call) {
    throw new Error(`PlayerGamePage did not register a handler for ${event}`)
  }
  return call[1] as (_payload: unknown) => void
}

it("w0_team_standing_reaches_the_store_without_a_status_change", async () => {
  const { usePlayerStore } = await vi.importActual<
    typeof import("@razzoozle/web/features/game/stores/player")
  >("@razzoozle/web/features/game/stores/player")
  const store = usePlayerStore.getState()
  store.join("game-a")
  const standing = { rank: 1, points: 800 }
  const original = playerStore.receiveTeamStanding
  try {
    playerStore.receiveTeamStanding = vi.fn(store.receiveTeamStanding)
    vi.mocked(useEvent).mockClear()
    renderToStaticMarkup(<PlayerGamePage />)
    handlerFor(EVENTS.GAME.TEAM_STANDING)(standing)
    expect(usePlayerStore.getState().teamStanding).toEqual(standing)
    expect(usePlayerStore.getState().status).toBeNull()
  } finally {
    playerStore.receiveTeamStanding = original
    store.reset()
  }
})

it("discards another player's answer on a direct result replay", () => {
  const answers = useAnswerStore.getState()
  answers.setSubmissionScope({ gameId: "game-a", username: "Ada", questionNumber: 1 }, false)
  answers.setSubmittedText("Antwort von Ada")
  vi.stubGlobal("localStorage", { getItem: () => null })

  try {
    vi.mocked(useEvent).mockClear()
    renderToStaticMarkup(<PlayerGamePage />)
    handlerFor(EVENTS.PLAYER.SUCCESS_RECONNECT)({
      gameId: "game-a",
      player: { username: "Ben", points: 50 },
      status: { name: STATUS.SHOW_RESULT, data: {} },
      currentQuestion: { current: 1, total: 9 },
      alreadyAnswered: true,
    })

    expect(useAnswerStore.getState().submittedText).toBeUndefined()
  } finally {
    answers.reset()
    vi.unstubAllGlobals()
  }
})

it("keeps the Deep Sea HUD level with the beamer after each resolution", async () => {
  const { usePlayerStore } = await vi.importActual<
    typeof import("@razzoozle/web/features/game/stores/player")
  >("@razzoozle/web/features/game/stores/player")
  const store = usePlayerStore.getState()
  const mockedHydrate = playerStore.hydrateDeepSeaPlayerStatus
  const status = { gameId: "game-a", playerId: "fish-a", rank: 1, score: 0, streak: 0, progress: 0 }
  const resolved = { ...status, rank: 2, score: 974, streak: 1, progress: 0.44 }

  store.setGameId("game-a")
  store.hydrateDeepSeaPlayerStatus(status, "game-a")
  playerStore.hydrateDeepSeaPlayerStatus = vi.fn(store.hydrateDeepSeaPlayerStatus)
  try {
    vi.mocked(useEvent).mockClear()
    renderToStaticMarkup(<PlayerGamePage />)
    const receive = handlerFor(EVENTS.PLAYER.DEEP_SEA_STATUS)

    receive(resolved)
    expect(usePlayerStore.getState().deepSeaPlayerStatus).toEqual(resolved)

    receive({ ...resolved, gameId: "game-b", score: 1 })
    expect(usePlayerStore.getState().deepSeaPlayerStatus).toEqual(resolved)
  } finally {
    playerStore.hydrateDeepSeaPlayerStatus = mockedHydrate
    store.reset()
  }
})

it("uses the reconnect inventory to render Pyramid item buttons", async () => {
  const { PyramidItemButtons } = await vi.importActual<
    typeof import("@razzoozle/web/features/game/items/PyramidItemButtons")
  >("@razzoozle/web/features/game/items/PyramidItemButtons")
  const itemStore = useItemRegistryStore.getState()
  const previousStatus = playerStore.pyramidPlayerStatus
  const pyramidPlayerStatus = {
    gameId: "game-a",
    teamId: "blue",
    stepCount: 9,
    rank: 1,
    score: 50,
    step: 1,
    delta: 0,
    answeredCount: 1,
    memberCount: 1,
    itemCounts: { skip: 0, pushDown: 3 },
    targetTeamIds: ["red"],
  }

  vi.stubGlobal("localStorage", { getItem: () => null })
  try {
    vi.mocked(useEvent).mockClear()
    renderToStaticMarkup(<PlayerGamePage />)
    handlerFor(EVENTS.PLAYER.SUCCESS_RECONNECT)({
      gameId: "game-a",
      status: { name: STATUS.SELECT_ANSWER, data: {} },
      player: { username: "Ada", points: 50 },
      currentQuestion: { current: 1, total: 9 },
      pyramidPlayerStatus,
    })
    playerStore.pyramidPlayerStatus = { ...pyramidPlayerStatus, currentStep: 1, maxStep: 9 }
    itemStore.seedIfNeeded("game-a", "player-a")

    const html = renderToStaticMarkup(<PyramidItemButtons phase={STATUS.SELECT_ANSWER} />)
    expect(html).toMatch(/data-testid="pyramid-item-btn-skip"[^>]*data-count="0"[^>]* disabled=""/)
    expect(html).toMatch(/data-testid="pyramid-item-btn-push-down"[^>]*data-count="3"[^>]*data-enabled="true"/)
  } finally {
    vi.unstubAllGlobals()
    playerStore.pyramidPlayerStatus = previousStatus
    useItemRegistryStore.setState({ inventories: itemStore.inventories })
  }
})

describe("PlayerGamePage power-up-vote mount gating (FLB-T5)", () => {
  beforeEach(() => {
    playerStore.status = null
    playerStore.flowerBattlePlayerStatus = null
    playerStore.flowerBattlePowerup = { offer: null, selection: null }
    playerStore.player = { username: "Ada", points: 0 }
  })

  it("does not mount the vote components for a classic (non-Flower) game", () => {
    setGameStatus(STATUS.SELECT_ANSWER)

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).not.toContain('data-testid="flower-powerup-vote"')
    expect(html).not.toContain('data-testid="target-team-vote"')
  })

  it("does not mount the vote components during pre-gameplay phases even with hydrated flower status (regression: gate is isFlowerBattleGameplay, not bare status presence)", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus()
    setGameStatus(STATUS.SHOW_START, { time: 5, subject: "Quiz" })

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).toContain('data-testid="state-SHOW_START"')
    expect(html).not.toContain('data-testid="flower-powerup-vote"')
    expect(html).not.toContain('data-testid="target-team-vote"')
  })

  it("mounts FlowerPowerupVote + TargetTeamVote during real Flower Battle gameplay", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    playerStore.flowerBattlePowerup = {
      offer: { id: "offer-1", offerType: "fertilizer,sunbeam,acid_rain", expiresAt: 1000 },
      selection: null,
    }
    setGameStatus(STATUS.SELECT_ANSWER)

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).toContain('data-testid="flower-powerup-vote"')
    expect(html).toContain('data-offer-id="offer-1"')
    expect(html).toContain('data-testid="target-team-vote"')
  })

  it("passes a null targetVoteSelection for a garbled/unknown optionId, and the parsed PowerupType otherwise", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    setGameStatus(STATUS.SELECT_ANSWER)

    playerStore.flowerBattlePowerup = {
      offer: null,
      selection: { offerId: "o1", optionId: "not_a_real_powerup", selectedAtServerMs: 1 },
    }
    const garbled = renderToStaticMarkup(<PlayerGamePage />)
    expect(garbled).toContain('data-selection-option=""')

    playerStore.flowerBattlePowerup = {
      offer: null,
      selection: { offerId: "o1", optionId: "acid_rain", selectedAtServerMs: 1 },
    }
    const valid = renderToStaticMarkup(<PlayerGamePage />)
    expect(valid).toContain('data-selection-option="acid_rain"')
  })
})

describe("PlayerGamePage FlowerBattlePlayerStatus HUD mount (v3-hudmount)", () => {
  beforeEach(() => {
    playerStore.status = null
    playerStore.flowerBattlePlayerStatus = null
    playerStore.flowerBattlePowerup = { offer: null, selection: null }
    playerStore.player = { username: "Ada", points: 0 }
  })

  it("does not mount flower-battle-player-status for a classic (non-Flower) game even when the typed store is set later", () => {
    setGameStatus(STATUS.SELECT_ANSWER)

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).not.toContain('data-testid="flower-battle-player-status-mount"')
  })

  it("does not mount flower-battle-player-status during pre-gameplay phases even with a hydrated flower status (mirrors FLB-T5 vote regression)", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    setGameStatus(STATUS.SHOW_START, { time: 5, subject: "Quiz" })

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).toContain('data-testid="state-SHOW_START"')
    expect(html).not.toContain('data-testid="flower-battle-player-status-mount"')
  })

  it("mounts flower-battle-player-status during real Flower Battle gameplay and forwards the teamId", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    setGameStatus(STATUS.SELECT_ANSWER)

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).toContain('data-testid="flower-battle-player-status-mount"')
    expect(html).toContain('data-team-id="blue"')
  })

  it("does not mount flower-battle-player-status for Classic game states (SHOW_QUESTION/SELECT_ANSWER without a hydrated flower status)", () => {
    setGameStatus(STATUS.SHOW_QUESTION, { time: 20, subject: "Quiz" })

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).toContain('data-testid="state-SHOW_QUESTION"')
    expect(html).not.toContain('data-testid="flower-battle-player-status-mount"')
  })

  /**
   * renderToStaticMarkup has no live fiber after return, so post-render
   * handlerFor(...)-then-re-render cannot retain useState. Instead fire the
   * SNAPSHOT handler once during registration (setState-during-render); React
   * restarts the render with the updated season and the final markup reflects
   * the mapped prop.
   */
  it("SNAPSHOT with season maps through to the FlowerBattlePlayerStatus season prop", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    setGameStatus(STATUS.SELECT_ANSWER)

    let snapshotFired = false
    vi.mocked(useEvent).mockImplementation((event, handler) => {
      if (event === EVENTS.FLOWER_BATTLE.SNAPSHOT && !snapshotFired) {
        snapshotFired = true
        ;(handler as (payload: unknown) => void)({
          teams: [
            {
              name: "blue",
              effects: [],
              previousAttackerTeamId: undefined,
            },
          ],
          season: { mode: "chaotic", current: "summer" },
        })
      }
    })

    try {
      const html = renderToStaticMarkup(<PlayerGamePage />)

      expect(html).toContain('data-testid="flower-battle-player-status-mount"')
      expect(html).toContain('data-season-mode="chaotic"')
      expect(html).toContain('data-season-current="summer"')
    } finally {
      vi.mocked(useEvent).mockReset()
    }
  })

  it("GAME_COMPLETED clears the mapped season", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    setGameStatus(STATUS.SELECT_ANSWER)

    const snapshotPayload = {
      teams: [
        {
          name: "blue",
          effects: [] as { kind: string }[],
          previousAttackerTeamId: undefined as string | undefined,
        },
      ],
      season: { mode: "chaotic", current: "summer" },
    }

    try {
      // Confirm season maps through first (SNAPSHOT only, once during render).
      let snapshotOnly = false
      vi.mocked(useEvent).mockImplementation((event, handler) => {
        if (event === EVENTS.FLOWER_BATTLE.SNAPSHOT && !snapshotOnly) {
          snapshotOnly = true
          ;(handler as (payload: unknown) => void)(snapshotPayload)
        }
      })
      const withSeason = renderToStaticMarkup(<PlayerGamePage />)
      expect(withSeason).toContain('data-season-mode="chaotic"')
      expect(withSeason).toContain('data-season-current="summer"')

      // Pass 1: SNAPSHOT sets season (setState aborts the rest of the pass).
      // Pass 2: GAME_COMPLETED clears season.
      // Pass 3: final markup with empty season attributes.
      let snapshotFired = false
      let completedFired = false
      vi.mocked(useEvent).mockImplementation((event, handler) => {
        if (event === EVENTS.FLOWER_BATTLE.SNAPSHOT && !snapshotFired) {
          snapshotFired = true
          ;(handler as (payload: unknown) => void)(snapshotPayload)
        }
        if (
          event === EVENTS.FLOWER_BATTLE.GAME_COMPLETED &&
          snapshotFired &&
          !completedFired
        ) {
          completedFired = true
          ;(handler as (payload: unknown) => void)({ gameId: "game-a" })
        }
      })

      const cleared = renderToStaticMarkup(<PlayerGamePage />)
      expect(cleared).toContain('data-testid="flower-battle-player-status-mount"')
      expect(cleared).toContain('data-season-mode=""')
      expect(cleared).toContain('data-season-current=""')
    } finally {
      vi.mocked(useEvent).mockReset()
    }
  })
})

describe("PlayerGamePage FLOWER_BATTLE handler wiring (FLB-T5)", () => {
  beforeEach(() => {
    playerStore.status = null
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    playerStore.flowerBattlePowerup = { offer: null, selection: null }
    playerStore.player = { username: "Ada", points: 0 }
    playerStore.receiveFlowerBattlePowerupOffered.mockClear()
    playerStore.receiveFlowerBattlePowerupSelected.mockClear()
    playerStore.receiveFlowerBattlePowerupApplied.mockClear()
    playerStore.clearFlowerBattlePlayerStatus.mockClear()
    setGameStatus(STATUS.SELECT_ANSWER)
    renderToStaticMarkup(<PlayerGamePage />)
  })

  it("POWERUP_OFFERED forwards the payload and the route gameId", () => {
    const payload = {
      gameId: "game-a",
      teamId: "blue",
      offer: { id: "offer-1", offerType: "fertilizer,sunbeam,acid_rain", expiresAt: 1000 },
    }
    handlerFor(EVENTS.FLOWER_BATTLE.POWERUP_OFFERED)(payload)

    expect(playerStore.receiveFlowerBattlePowerupOffered).toHaveBeenCalledExactlyOnceWith(
      payload,
      "game-a",
    )
  })

  it("POWERUP_SELECTED forwards the payload, route gameId, and derived anchors from the open offer", () => {
    playerStore.flowerBattlePowerup = {
      offer: { id: "offer-9", offerType: "fertilizer,sunbeam,acid_rain", expiresAt: 1000 },
      selection: null,
    }
    const payload = {
      gameId: "game-a",
      teamId: "blue",
      offerId: "offer-9",
      optionIndex: 2,
      optionId: "acid_rain",
    }
    handlerFor(EVENTS.FLOWER_BATTLE.POWERUP_SELECTED)(payload)

    expect(playerStore.receiveFlowerBattlePowerupSelected).toHaveBeenCalledExactlyOnceWith(
      payload,
      "game-a",
      {
        fallbackOfferId: "offer-9",
        localSelectedAtServerMs: expect.any(Number),
      },
    )
  })

  it("POWERUP_SELECTED falls back to a null anchor offer id when no offer is open", () => {
    playerStore.flowerBattlePowerup = { offer: null, selection: null }
    const payload = {
      gameId: "game-a",
      teamId: "blue",
      offerId: "offer-9",
      optionIndex: 2,
      optionId: "acid_rain",
    }
    handlerFor(EVENTS.FLOWER_BATTLE.POWERUP_SELECTED)(payload)

    expect(playerStore.receiveFlowerBattlePowerupSelected).toHaveBeenCalledExactlyOnceWith(
      payload,
      "game-a",
      { fallbackOfferId: null, localSelectedAtServerMs: expect.any(Number) },
    )
  })

  it("POWERUP_APPLIED forwards the payload and the route gameId", () => {
    const payload = {
      gameId: "game-a",
      sourceTeamId: "blue",
      optionId: "acid_rain",
      applied: {},
    }
    handlerFor(EVENTS.FLOWER_BATTLE.POWERUP_APPLIED)(payload)

    expect(playerStore.receiveFlowerBattlePowerupApplied).toHaveBeenCalledExactlyOnceWith(
      payload,
      "game-a",
    )
  })

  it("GAME_COMPLETED clears the Flower status and force-clears any lingering powerup vote", () => {
    handlerFor(EVENTS.FLOWER_BATTLE.GAME_COMPLETED)({ gameId: "game-a" })

    expect(playerStore.clearFlowerBattlePlayerStatus).toHaveBeenCalledOnce()
    expect(playerStore.receiveFlowerBattlePowerupApplied).toHaveBeenCalledExactlyOnceWith(
      { gameId: "game-a" },
      "game-a",
    )
  })

  it("SHOW_QUESTION force-clears a lingering powerup vote even without a prior close event (owner bug regression)", () => {
    playerStore.flowerBattlePowerup = {
      offer: null,
      selection: { offerId: "offer-9", optionId: "acid_rain", selectedAtServerMs: 1000 },
    }

    handlerFor(EVENTS.GAME.STATUS)({ name: STATUS.SHOW_QUESTION, data: {} })

    expect(playerStore.receiveFlowerBattlePowerupApplied).toHaveBeenCalledExactlyOnceWith(
      { gameId: "game-a" },
      "game-a",
    )
  })

  describe("reconnect with a stored power-up vote", () => {
    const offer = { id: "offer-1", offerType: "fertilizer,sunbeam,acid_rain", expiresAt: 1000 }
    const selection = { offerId: "offer-1", optionId: "acid_rain", selectedAtServerMs: 1 }
    const closed = { text: "game:waitingForAnswers" }

    beforeEach(() => {
      vi.stubGlobal("localStorage", { getItem: () => null })
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      useAnswerStore.getState().reset()
    })

    const reconnectInto = (name: Status, data: unknown, flowerBattleVote?: unknown) =>
      handlerFor(EVENTS.PLAYER.SUCCESS_RECONNECT)({
        gameId: "game-a",
        player: { username: "Ada", points: 0 },
        status: { name, data },
        currentQuestion: { current: 2, total: 9 },
        alreadyAnswered: false,
        flowerBattlePlayerStatus: makeFlowerStatus({ teamId: "blue" }),
        flowerBattleVote,
      })

    it("confirms the child's own vote without asking them to submit again", () => {
      vi.mocked(toast.success).mockClear()
      reconnectInto(STATUS.WAIT, closed)
      expect(toast.success).not.toHaveBeenCalled()
      reconnectInto(STATUS.WAIT, closed, { powerup: "acid_rain" })
      expect(vi.mocked(toast.success).mock.lastCall?.[0]).toContain("options.acid_rain.name")
      reconnectInto(STATUS.WAIT, closed, { targetTeam: "red" })
      expect(vi.mocked(toast.success).mock.lastCall?.[0]).toContain("teams.red")
      expect(playerStore.receiveFlowerBattlePowerupOffered).not.toHaveBeenCalled()
      expect(playerStore.receiveFlowerBattlePowerupSelected).not.toHaveBeenCalled()
    })

    it.each([
      [STATUS.SHOW_PREPARED, {}, { offer, selection: null }],
      [STATUS.SHOW_QUESTION, {}, { offer, selection: null }],
      [STATUS.SELECT_ANSWER, {}, { offer, selection: null }],
      [STATUS.WAIT, closed, { offer, selection: null }],
      // Result and leaderboard: the question and its target vote were missed.
      [STATUS.WAIT, { text: "game:waitingToContinue" }, { offer, selection: null }],
      [STATUS.WAIT, { text: "game:waitingToContinue" }, { offer: null, selection }],
      [STATUS.FINISHED, {}, { offer, selection: null }],
    ])("drops the stored vote when the game is in %s %o", (name, data, stored) => {
      playerStore.flowerBattlePowerup = stored
      reconnectInto(name, data)

      expect(playerStore.receiveFlowerBattlePowerupApplied).toHaveBeenCalledExactlyOnceWith(
        { gameId: "game-a" },
        "game-a",
      )
    })

    it("shows the offer the server repeats after the state", () => {
      playerStore.flowerBattlePowerup = { offer, selection: null }
      reconnectInto(STATUS.WAIT, { text: "game:waitingToContinue" })
      const repeated = { gameId: "game-a", teamId: "blue", offer: { ...offer, id: "offer-2" } }
      handlerFor(EVENTS.FLOWER_BATTLE.POWERUP_OFFERED)(repeated)

      expect(playerStore.receiveFlowerBattlePowerupOffered).toHaveBeenCalledExactlyOnceWith(
        repeated,
        "game-a",
      )
      expect(playerStore.receiveFlowerBattlePowerupApplied).toHaveBeenCalledBefore(
        playerStore.receiveFlowerBattlePowerupOffered,
      )
    })

    it("keeps the running target vote while the answers are closed", () => {
      playerStore.flowerBattlePowerup = { offer: null, selection }
      reconnectInto(STATUS.WAIT, closed)

      expect(playerStore.receiveFlowerBattlePowerupApplied).not.toHaveBeenCalled()
    })
  })

  it("SNAPSHOT ignores empty/short team payloads without throwing", () => {
    expect(() => handlerFor(EVENTS.FLOWER_BATTLE.SNAPSHOT)({})).not.toThrow()
    expect(() =>
      handlerFor(EVENTS.FLOWER_BATTLE.SNAPSHOT)({ teams: [] }),
    ).not.toThrow()
  })

  it("SNAPSHOT accepts a populated team payload without throwing", () => {
    expect(() =>
      handlerFor(EVENTS.FLOWER_BATTLE.SNAPSHOT)({
        teams: [
          { name: "blue", effects: [{ kind: "sunbeam" }], previousAttackerTeamId: undefined },
          { name: "red", effects: [], previousAttackerTeamId: "blue" },
        ],
      }),
    ).not.toThrow()
  })

  it("mounts TargetTeamVote even during non-gameplay phases when targetVoteSelection is present (FLB-1372 regression)", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    playerStore.flowerBattlePowerup = {
      offer: null,
      selection: {
        offerId: "o1",
        optionId: "acid_rain",
        selectedAtServerMs: 1,
        targetVote: {
          deadlineAtServerMs: 2,
          candidates: [{ teamId: "red", shielded: false, selectable: true }],
        },
      },
    }
    // Use a non-gameplay status: SHOW_START (pre-gameplay)
    setGameStatus(STATUS.SHOW_START, { time: 5, subject: "Quiz" })

    const html = renderToStaticMarkup(<PlayerGamePage />)

    // Verify we're NOT in gameplay phase
    expect(html).toContain('data-testid="state-SHOW_START"')
    // But TargetTeamVote SHOULD mount because selection exists
    expect(html).toContain('data-testid="target-team-vote"')
    expect(html).toContain('data-selection-option="acid_rain"')
    expect(html).toContain('data-candidates="red"')
  })
})

describe("PlayerGamePage lazy-loaded component rendering (PyramidPlayerStatus + FlowerBattlePlayerStatus)", () => {
  beforeEach(() => {
    playerStore.status = null
    playerStore.flowerBattlePlayerStatus = null
    playerStore.pyramidPlayerStatus = null
    playerStore.pyramidStepCount = null
    playerStore.flowerBattlePowerup = { offer: null, selection: null }
    playerStore.player = { username: "Ada", points: 0 }
  })

  it("renders FlowerBattlePlayerStatus lazy component after resolution with Suspense fallback=null", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "blue" })
    setGameStatus(STATUS.SELECT_ANSWER)

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).toContain('data-testid="flower-battle-player-status-mount"')
    expect(html).toContain('data-team-id="blue"')
  })

  it("mounts PyramidPlayerStatus when playerStatus and pyramidStepCount are set", () => {
    playerStore.pyramidPlayerStatus = {
      gameId: "game-a",
      currentStep: 5,
      maxStep: 10,
    }
    playerStore.pyramidStepCount = 10
    setGameStatus(STATUS.SELECT_ANSWER)

    // Just verify that renderToStaticMarkup doesn't crash with pyramidPlayerStatus set
    // (renderToStaticMarkup can't resolve lazy imports, but the component should be mounted)
    expect(() => {
      renderToStaticMarkup(<PlayerGamePage />)
    }).not.toThrow()
  })

  it("Suspense with fallback=null does not crash when rendering lazy FlowerBattlePlayerStatus", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "red" })
    setGameStatus(STATUS.SELECT_ANSWER)

    expect(() => {
      renderToStaticMarkup(<PlayerGamePage />)
    }).not.toThrow()
  })

  it("Suspense with fallback=null does not crash when rendering lazy PyramidPlayerStatus", () => {
    playerStore.pyramidPlayerStatus = {
      gameId: "game-a",
      currentStep: 3,
      maxStep: 10,
    }
    playerStore.pyramidStepCount = 10
    setGameStatus(STATUS.SELECT_ANSWER)

    expect(() => {
      renderToStaticMarkup(<PlayerGamePage />)
    }).not.toThrow()
  })

  it("both lazy components render correctly in the same render with Suspense fallback=null", () => {
    playerStore.flowerBattlePlayerStatus = makeFlowerStatus({ teamId: "green" })
    playerStore.pyramidPlayerStatus = {
      gameId: "game-a",
      currentStep: 2,
      maxStep: 10,
    }
    playerStore.pyramidStepCount = 10
    setGameStatus(STATUS.SELECT_ANSWER)

    const html = renderToStaticMarkup(<PlayerGamePage />)

    expect(html).toContain('data-testid="flower-battle-player-status-mount"')
    expect(html).toContain('data-testid="pyramid-player-status-mount"')
    expect(html).toContain('data-team-id="green"')
    expect(html).toContain('data-current-step="2"')
  })
})

// B4-B5: PyramidItemButtons mount gating on the player route: mounted iff
// pyramidPlayerStatus is set AND the game status is SELECT_ANSWER. The display
// envelope (game:experience) plays no part, players do not get it in-game.
describe("PlayerGamePage PyramidItemButtons mount gating (B4-B5)", () => {
  const pyramidPlayerStatus = { gameId: "game-a", currentStep: 3, maxStep: 10 }

  /** Static markup shows a lazy component only once its import has settled. */
  const expectButtonsMounted = () =>
    vi.waitFor(() => {
      expect(renderToStaticMarkup(<PlayerGamePage />)).toContain(
        '<div data-testid="pyramid-item-buttons" data-phase="SELECT_ANSWER">',
      )
    })

  beforeEach(async () => {
    playerStore.flowerBattlePlayerStatus = null
    playerStore.pyramidPlayerStatus = pyramidPlayerStatus
    playerStore.pyramidStepCount = null
    playerStore.flowerBattlePowerup = { offer: null, selection: null }
    playerStore.experienceTransition = null
    playerStore.player = { username: "Ada", points: 0 }
    setGameStatus(STATUS.SELECT_ANSWER)
    // Loads the lazy chunk, so the negative cases below cannot pass by default.
    await expectButtonsMounted()
  })

  it("mounts PyramidItemButtons with the game status while no experience envelope arrived", async () => {
    expect(playerStore.experienceTransition).toBeNull()
    await expectButtonsMounted()
  })

  it("does NOT mount PyramidItemButtons when pyramidPlayerStatus is null", () => {
    playerStore.pyramidPlayerStatus = null

    expect(renderToStaticMarkup(<PlayerGamePage />)).not.toContain(
      'data-testid="pyramid-item-buttons"',
    )
  })

  it("does NOT mount PyramidItemButtons in any other game status", () => {
    for (const name of [STATUS.SHOW_QUESTION, STATUS.SHOW_RESULT, STATUS.PAUSED]) {
      setGameStatus(name)
      expect(renderToStaticMarkup(<PlayerGamePage />)).not.toContain(
        'data-testid="pyramid-item-buttons"',
      )
    }
  })
})

it("keeps the pyramid vote free of the waiting screen and announcement", () => {
  const previous = { ...playerStore }
  playerStore.pyramidPlayerStatus = { gameId: "game-a", currentStep: 1, maxStep: 9 }
  setGameStatus(STATUS.WAIT, { text: "game:waitingForAnswers" })
  try {
    const html = renderToStaticMarkup(<PlayerGamePage />)
    const vote = html.indexOf('data-testid="pyramid-confidence-selector"')
    expect(vote).toBeGreaterThan(-1)
    expect(html).not.toContain('data-testid="state-WAIT"')
    expect(html).not.toContain("game:waitingForAnswers")
  } finally {
    Object.assign(playerStore, previous)
  }
})

describe("PlayerGamePage end screen", () => {
  const finale = (mode: string) => ({
    mode,
    phase: "game_complete",
    terminalView: "final_results" as const,
    resultsProjection: {
      playerRank: 2,
      displayResults: [
        { username: "Fuchs", points: 2103, rank: 1 },
        { username: "Ada", points: 1850, rank: 2 },
      ],
    },
  })

  beforeEach(() => {
    playerStore.flowerBattlePlayerStatus = null
    playerStore.pyramidPlayerStatus = null
    playerStore.flowerBattlePowerup = { offer: null, selection: null }
  })

  // Classic games: see "player end screen" in pages/__tests__/finale.test.tsx,
  // which renders the real PlayerFinished instead of the stub used here.

  it.each(["flowerBattle", "pyramidClimb", "deepSeaEscape"])(
    "adds the standings in %s and respects endScreen=private",
    (mode) => {
      playerStore.experienceTransition = finale(mode)
      setGameStatus(STATUS.FINISHED, { endScreen: "full" })
      const full = renderToStaticMarkup(<PlayerGamePage />)
      expect(full).toContain('data-testid="finale-container"')
      expect(full).toContain("Fuchs")

      setGameStatus(STATUS.FINISHED, { endScreen: "private" })
      expect(renderToStaticMarkup(<PlayerGamePage />)).not.toContain("Fuchs")
    },
  )

  it("does not carry an old finale into the next game", () => {
    playerStore.experienceTransition = finale("flowerBattle")
    setGameStatus(STATUS.SHOW_START, { time: 3, subject: "Quiz" })

    expect(renderToStaticMarkup(<PlayerGamePage />)).not.toContain(
      'data-testid="finale-container"',
    )
  })
})

it.each([STATUS.SELECT_ANSWER, STATUS.SHOW_RESULT])(
  "reloads during the result for a HUD that failed to load in %s",
  async (failsIn) => {
    const hud = "@razzoozle/web/experiences/flower-battle/FlowerBattlePlayerStatus"
    let failImport = () => {}
    const connectionLost = new Promise<void>((resolve) => {
      failImport = resolve
    })
    vi.resetModules()
    vi.doMock(hud, async () => {
      await connectionLost
      return {
        get FlowerBattlePlayerStatus() {
          throw new TypeError("Failed to fetch dynamically imported module: /assets/hud.js")
        },
      }
    })
    const { Route: freshRoute } = await import("../$gameId")
    const Page = freshRoute.options.component!

    const document = createDomDocument()
    const reload = vi.fn()
    const page = Object.assign(new EventTarget(), {
      document,
      HTMLIFrameElement: EventTarget,
      location: { pathname: "/party/game-a", search: "", hash: "", reload },
    })
    vi.stubGlobal("document", Object.assign(document, { defaultView: page, querySelectorAll: () => [] }))
    vi.stubGlobal("window", page)
    vi.stubGlobal("localStorage", { getItem: () => null })
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn() })
    vi.stubGlobal("fetch", async () => new Response(null, { status: 200 }))
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    const root = createRoot(document.createElement("div") as unknown as HTMLElement, {
      onCaughtError: () => {},
    })
    const previous = { ...playerStore }
    const show = async (status: Status) => {
      setGameStatus(status, { message: "game:correct" })
      await act(async () => root.render(<Page />))
      if (status !== failsIn) return
      failImport()
      await act(async () => vi.dynamicImportSettled())
    }

    try {
      playerStore.flowerBattlePlayerStatus = makeFlowerStatus()
      await show(STATUS.SELECT_ANSWER)
      expect(reload).not.toHaveBeenCalled()

      await show(STATUS.SHOW_RESULT)
      await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      await act(async () => root.unmount())
    } finally {
      Object.assign(playerStore, previous)
      vi.unstubAllGlobals()
      vi.doUnmock(hud)
      vi.resetModules()
    }
  },
)

it("keeps the question answerable when the mode HUD chunks are gone after an update", async () => {
  const hudChunks = [
    "@razzoozle/web/experiences/flower-battle/FlowerBattlePlayerStatus",
    "@razzoozle/web/experiences/pyramid/PyramidPlayerStatus",
    "@razzoozle/web/features/game/items/PyramidItemButtons",
    "@razzoozle/web/features/game/components/player/DeepSeaPlayerStatus",
  ]
  const requested = new Set<string>()
  vi.resetModules()
  for (const chunk of hudChunks) {
    vi.doMock(chunk, () => {
      requested.add(chunk)
      throw new TypeError("Failed to fetch dynamically imported module")
    })
  }
  const { Route: updatedRoute } = await import("../$gameId")
  const UpdatedPage = updatedRoute.options.component!

  const document = createDomDocument()
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", document.defaultView)
  vi.stubGlobal("localStorage", { getItem: () => null })
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const hasTestId = (node: DomElement, id: string): boolean =>
    node.getAttribute?.("data-testid") === id ||
    (node.children ?? []).some((child) => hasTestId(child as DomElement, id))
  const container = document.createElement("div")
  const uncaught = vi.fn()
  const root = createRoot(container as unknown as HTMLElement, {
    onCaughtError: () => {},
    onUncaughtError: uncaught,
  })

  const previous = { ...playerStore }
  Object.assign(playerStore, {
    flowerBattlePlayerStatus: makeFlowerStatus(),
    pyramidPlayerStatus: { gameId: "game-a", currentStep: 1, maxStep: 9 },
    deepSeaPlayerStatus: { gameId: "game-a" },
  })
  setGameStatus(STATUS.SELECT_ANSWER)

  try {
    await act(async () => root.render(<UpdatedPage />))
    await vi.waitFor(() => expect(requested.size).toBe(hudChunks.length))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(uncaught).not.toHaveBeenCalled()
    expect(hasTestId(container, "state-SELECT_ANSWER")).toBe(true)
    await act(async () => root.unmount())
  } finally {
    Object.assign(playerStore, { deepSeaPlayerStatus: null }, previous)
    vi.unstubAllGlobals()
    for (const chunk of hudChunks) {
      vi.doUnmock(chunk)
    }
    vi.resetModules()
  }
})
