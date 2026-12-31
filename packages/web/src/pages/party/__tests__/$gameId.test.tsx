// FLB-T5 — player party route: power-up-vote mount gating (gated by the
// isFlowerBattleGameplay predicate, NOT bare flowerBattlePlayerStatus
// presence — that was the pre-revert bug) + FLOWER_BATTLE.POWERUP_*/
// GAME_COMPLETED handler wiring to the player store. PhoneFrame, the boards and
// the vote components are mocked to stub markup so this stays a route-wiring
// test. The page with its real boards is in answerSync.test.tsx.
//
// renderToStaticMarkup + store/socket/router mocks (vitest node env), mirrors
// the established pattern in satellite/__tests__/$gameId.test.tsx. No jsdom.

import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import toast from "react-hot-toast"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import type { FlowerBattlePlayerStatus as FlowerBattlePlayerStatusData } from "@razzoozle/common/types/game/socket"
import type { Status } from "@razzoozle/common/types/game/status"
import { STATUS } from "@razzoozle/common/types/game/status"
import { usePhoneGame } from "@razzoozle/web/features/game/phone/phoneGame"
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"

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
}

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: Object.assign((select?: (_state: PlayerStoreSlice) => unknown) =>
    select ? select(playerStore) : playerStore, {
    getState: () => playerStore,
    setState: vi.fn(),
  }),
}))

// --- Other mocks -----------------------------------------------------------

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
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
  useRouterState: ({ select }: { select: (_state: object) => unknown }) => select({ location: { pathname: "/party/game-a" } }),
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

vi.mock("@razzoozle/web/features/game/stores/question", () => {
  const store = { questionStates: null, setQuestionStates: vi.fn() }
  return { useQuestionStore: Object.assign(() => store, { getState: () => store }) }
})

vi.mock("@razzoozle/web/features/game/phone/PhoneFrame", () => ({
  PhoneFrame: ({ children, statusName, announcement }: { children?: ReactNode; statusName?: string; announcement: string }) => (
    <main data-status-name={statusName ?? ""}>
      <p role="status">{announcement}</p>
      {children}
    </main>
  ),
}))

vi.mock("@razzoozle/web/features/game/components/PluginRenderSlot", () => ({
  default: () => null,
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


vi.mock("@razzoozle/web/features/game/components/player/PyramidConfidenceSelector", () => ({
  default: () => <div data-testid="pyramid-confidence-selector" />,
}))

vi.mock("@razzoozle/web/features/game/phone/phoneStates", () => {
  const stub = (label: string) => ({ withItems }: { withItems?: (question: (items: ReactNode) => ReactNode) => ReactNode }) => (
    <div data-testid={`state-${label}`}>{withItems?.((items) => items)}</div>
  )
  return {
    PHONE_STATE_COMPONENTS: Object.fromEntries(
      ["WAIT", "SELECT_ANSWER", "SHOW_QUESTION", "SHOW_START", "SHOW_RESULT", "FINISHED", "PAUSED"]
        .map((name) => [name, stub(name)]),
    ),
  }
})

import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { Route } from "../$gameId"

const PlayerGamePage = Route.options.component!

// Static markup shows a lazy component only once its import has settled.
beforeAll(async () => {
  playerStore.flowerBattlePlayerStatus = makeFlowerStatus()
  playerStore.pyramidPlayerStatus = { gameId: "game-a", currentStep: 1, maxStep: 9 }
  setGameStatus(STATUS.WAIT, { text: "game:waitingForAnswers" })
  playerStore.flowerBattlePowerup = { offer: { id: "o", offerType: "", expiresAt: 1 }, selection: { offerId: "o", optionId: "acid_rain", selectedAtServerMs: 1 } }
  renderToStaticMarkup(<PlayerGamePage />)
  await vi.dynamicImportSettled()
  playerStore.flowerBattlePlayerStatus = null
  playerStore.pyramidPlayerStatus = null
  playerStore.flowerBattlePowerup = { offer: null, selection: null }
  playerStore.status = null
})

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

it("reads out the waiting views and leaves the others to their boards", () => {
  const previousStatus = playerStore.status
  const expectAnnouncement = (message: string) =>
    expect(renderToStaticMarkup(<PlayerGamePage />)).toContain(`<p role="status">${message}</p>`)

  try {
    playerStore.status = null
    expectAnnouncement("")

    setGameStatus(STATUS.SELECT_ANSWER)
    expectAnnouncement("")

    setGameStatus(STATUS.WAIT, { text: "game:waitingForPlayers" })
    expectAnnouncement("game:phone.lobby.joinedLead game:phone.lobby.joinedWord game:phone.lobby.soon")

    setGameStatus(STATUS.WAIT, { text: "game:waitingForAnswers" })
    expectAnnouncement("game:phone.lobby.look")

    // PhoneResult and PhoneNotice speak for themselves.
    setGameStatus(STATUS.SHOW_RESULT, { message: "game:wrong", correctAnswer: "Bern" })
    expectAnnouncement("")
    setGameStatus(STATUS.PAUSED, { reason: "paused" })
    expectAnnouncement("")

    setGameStatus(STATUS.SHOW_RESULT, { message: "game:pollThanks", poll: true })
    expectAnnouncement("game:pollThanks")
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

it("keeps the Deep Sea status level with the beamer after each resolution", async () => {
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
      usePhoneGame.getState().reset()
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
      expect(usePhoneGame.getState().feedback?.text).toContain("options.acid_rain.name")
      reconnectInto(STATUS.WAIT, closed, { targetTeam: "red" })
      expect(usePhoneGame.getState().feedback?.text).toContain("teams.red")
      expect(toast.success).not.toHaveBeenCalled()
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

// B4-B5: PyramidItemButtons mount gating on the player route: mounted iff
// pyramidPlayerStatus is set AND the game status is SELECT_ANSWER. The display
// envelope (game:experience) plays no part, players do not get it in-game.
describe("PlayerGamePage PyramidItemButtons mount gating (B4-B5)", () => {
  const pyramidPlayerStatus = { gameId: "game-a", currentStep: 3, maxStep: 10 }

  /** Static markup shows a lazy component only once its import has settled. The buttons must be there immediately. */
  const expectButtonsMounted = () =>
    expect(renderToStaticMarkup(<PlayerGamePage />)).toContain(
      '<div data-testid="pyramid-item-buttons" data-phase="SELECT_ANSWER">',
    )

  beforeEach(() => {
    playerStore.flowerBattlePlayerStatus = null
    playerStore.pyramidPlayerStatus = pyramidPlayerStatus
    playerStore.pyramidStepCount = null
    playerStore.flowerBattlePowerup = { offer: null, selection: null }
    playerStore.player = { username: "Ada", points: 0 }
    setGameStatus(STATUS.SELECT_ANSWER)
    // Check the positive case first, so the negative cases below cannot pass by default.
    expectButtonsMounted()
  })

  it("mounts PyramidItemButtons with the game status while no experience envelope arrived", () => {
    expectButtonsMounted()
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
    // The frame shows the question's scene, and the vote covers the waiting board (peer-not-empty).
    expect(html).toContain('data-status-name="SELECT_ANSWER"')
    expect(html).toContain('data-testid="pyramid-confidence-selector"')
    expect(html).toContain('<p role="status"></p>')
  } finally {
    Object.assign(playerStore, previous)
  }
})
