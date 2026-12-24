// Focused unit tests for Flower Battle player-status store wiring (WP-946-C1)
// and PyramidClimb teamSteps LWW wiring (WP-pyr-p6-b2).
import { afterEach, describe, expect, it } from "vitest"
import type { FlowerBattlePlayerStatus } from "@razzoozle/common/types/game/socket"
import type {
  ExperienceTransition,
  PyramidTeamState,
} from "@razzoozle/common/types/game/experience"
import { usePlayerStore } from "./player"

const GAME_A = "game-a"
const GAME_B = "game-b"

function makeStatus(
  overrides: Partial<FlowerBattlePlayerStatus> = {},
): FlowerBattlePlayerStatus {
  return {
    gameId: GAME_A,
    revision: "1",
    questionIndex: 2,
    teamId: "blue",
    growthStage: 3,
    maxGrowthStage: 10,
    sunPoints: 1,
    activeEffects: [],
    victoryResolved: false,
    winnerTeamIds: [],
    isWinner: false,
    ...overrides,
  }
}

function makeTeamState(overrides: Partial<PyramidTeamState> = {}): PyramidTeamState {
  return {
    teamId: "team-red",
    name: "Rot",
    rank: 1,
    score: 300,
    step: 3,
    delta: 0,
    answeredCount: 1,
    memberCount: 2,
    ...overrides,
  }
}

function makeTransition(
  overrides: Partial<ExperienceTransition> = {},
): ExperienceTransition {
  return {
    mode: "pyramidClimb",
    phase: "question",
    phaseStartedAtServerMs: 0,
    revision: 1,
    payload: {
      mode: "pyramid",
      data: {
        teamSteps: [makeTeamState()],
        stepCount: 9,
        background: { seed: "1", recipeVersion: 1 },
      },
    },
    ...overrides,
  }
}

afterEach(() => {
  usePlayerStore.getState().reset()
})

describe("usePlayerStore flowerBattlePlayerStatus (WP-946-C1)", () => {
  it("accepts a matching live payload (route + store gameId)", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)

    const payload = makeStatus({ questionIndex: 1, sunPoints: 4 })
    store.receiveFlowerBattlePlayerStatus(payload, GAME_A)

    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(payload)
  })

  it("ignores a foreign gameId payload (route or store mismatch)", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(makeStatus({ questionIndex: 3 }))

    // Payload for another game while route still claims GAME_A.
    store.receiveFlowerBattlePlayerStatus(
      makeStatus({ gameId: GAME_B, questionIndex: 9, sunPoints: 99 }),
      GAME_A,
    )
    expect(usePlayerStore.getState().flowerBattlePlayerStatus?.questionIndex).toBe(
      3,
    )

    // Payload matches store but route expected id differs.
    store.receiveFlowerBattlePlayerStatus(
      makeStatus({ gameId: GAME_A, questionIndex: 9, sunPoints: 99 }),
      GAME_B,
    )
    expect(usePlayerStore.getState().flowerBattlePlayerStatus?.questionIndex).toBe(
      3,
    )
    expect(usePlayerStore.getState().flowerBattlePlayerStatus?.sunPoints).toBe(1)
  })

  it("rejects foreign live payload while store gameId is still null", () => {
    const store = usePlayerStore.getState()
    expect(usePlayerStore.getState().gameId).toBeNull()

    store.receiveFlowerBattlePlayerStatus(
      makeStatus({ gameId: GAME_B, revision: "5", sunPoints: 99 }),
      GAME_A,
    )
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()
  })

  it("ignores older and equal live revisions within the same game", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(
      makeStatus({ revision: "9", questionIndex: 5, sunPoints: 7 }),
    )

    store.receiveFlowerBattlePlayerStatus(
      makeStatus({ revision: "8", questionIndex: 6, sunPoints: 0 }),
      GAME_A,
    )
    store.receiveFlowerBattlePlayerStatus(
      makeStatus({ revision: "9", questionIndex: 6, sunPoints: 0 }),
      GAME_A,
    )

    const current = usePlayerStore.getState().flowerBattlePlayerStatus
    expect(current?.questionIndex).toBe(5)
    expect(current?.sunPoints).toBe(7)
  })

  it("accepts a higher revision at the same questionIndex to refresh activeEffects", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(
      makeStatus({
        revision: "10",
        questionIndex: 2,
        activeEffects: [],
      }),
    )

    const refreshed = makeStatus({
      revision: "11",
      questionIndex: 2,
      activeEffects: [{ kind: "sunbeam", expiresAfterQuestionId: 4 }],
      sunPoints: 3,
    })
    store.receiveFlowerBattlePlayerStatus(refreshed, GAME_A)

    const current = usePlayerStore.getState().flowerBattlePlayerStatus
    expect(current?.questionIndex).toBe(2)
    expect(current?.activeEffects).toEqual([
      { kind: "sunbeam", expiresAfterQuestionId: 4 },
    ])
    expect(current?.sunPoints).toBe(3)
  })

  it("uses revision rather than questionIndex to order matching live state", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(
      makeStatus({ revision: "9", questionIndex: 5, sunPoints: 1 }),
    )

    const newer = makeStatus({
      revision: "10",
      questionIndex: 4,
      sunPoints: 6,
    })
    store.receiveFlowerBattlePlayerStatus(newer, GAME_A)

    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(newer)
  })

  it("orders decimal revisions exactly beyond Number.MAX_SAFE_INTEGER", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(
      makeStatus({
        revision: "9007199254740992",
        questionIndex: 5,
        sunPoints: 1,
      }),
    )

    const newer = makeStatus({
      revision: "9007199254740993",
      questionIndex: 4,
      sunPoints: 6,
    })
    store.receiveFlowerBattlePlayerStatus(newer, GAME_A)

    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(newer)
  })

  it("rejects a non-canonical incoming revision without throwing", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    const current = makeStatus({ revision: "7", sunPoints: 4 })
    store.setFlowerBattlePlayerStatus(current)

    expect(() =>
      store.receiveFlowerBattlePlayerStatus(
        makeStatus({ revision: "07", sunPoints: 0 }),
        GAME_A,
      ),
    ).not.toThrow()
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(current)
  })

  it("hydrate sets the status on a full gameId match (payload ↔ expected ↔ store)", () => {
    // SUCCESS_RECONNECT carrying a Flower payload for the current game.
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)

    const payload = makeStatus({ questionIndex: 4, sunPoints: 2 })
    store.hydrateFlowerBattlePlayerStatus(payload, GAME_A)

    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(payload)
  })

  it("hydrate ignores a delayed reconnect snapshot after newer same-question live state", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)

    const staleReconnect = makeStatus({
      revision: "20",
      questionIndex: 2,
      sunPoints: 1,
      activeEffects: [],
      victoryResolved: false,
      winnerTeamIds: [],
      isWinner: false,
    })
    const newerLive = makeStatus({
      revision: "21",
      questionIndex: 2,
      sunPoints: 5,
      activeEffects: [{ kind: "sunbeam", expiresAfterQuestionId: 4 }],
      victoryResolved: true,
      winnerTeamIds: ["blue"],
      isWinner: true,
    })

    store.receiveFlowerBattlePlayerStatus(newerLive, GAME_A)
    store.hydrateFlowerBattlePlayerStatus(staleReconnect, GAME_A)

    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(
      newerLive,
    )

    store.hydrateFlowerBattlePlayerStatus(
      makeStatus({
        revision: "21",
        questionIndex: 2,
        sunPoints: 0,
        victoryResolved: false,
      }),
      GAME_A,
    )
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(
      newerLive,
    )
  })

  it("hard-reload: live N+1 before setGameId survives older SUCCESS_RECONNECT hydrate N", () => {
    // Hard reload starts at initialState (gameId=null). Server may emit live
    // PLAYER_STATUS N+1 on the new socket before SUCCESS_RECONNECT (snapshot N).
    // Route gameId is already known; store id is not. Highest revision must win.
    const store = usePlayerStore.getState()
    expect(usePlayerStore.getState().gameId).toBeNull()
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()

    const newerLive = makeStatus({
      revision: "21",
      questionIndex: 2,
      sunPoints: 5,
      activeEffects: [{ kind: "sunbeam", expiresAfterQuestionId: 4 }],
      victoryResolved: true,
      winnerTeamIds: ["blue"],
      isWinner: true,
    })
    const staleReconnect = makeStatus({
      revision: "20",
      questionIndex: 2,
      sunPoints: 1,
      activeEffects: [],
      victoryResolved: false,
      winnerTeamIds: [],
      isWinner: false,
    })

    // No setGameId before live — mirrors real hard-reload ordering.
    store.receiveFlowerBattlePlayerStatus(newerLive, GAME_A)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(newerLive)

    // SUCCESS_RECONNECT path: setGameId then hydrate older snapshot.
    store.setGameId(GAME_A)
    store.hydrateFlowerBattlePlayerStatus(staleReconnect, GAME_A)

    expect(usePlayerStore.getState().gameId).toBe(GAME_A)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(newerLive)
  })

  it("hydrate clears when the reconnect payload omits the field (Classic)", () => {
    // SUCCESS_RECONNECT without flowerBattlePlayerStatus → clear, so a prior
    // Flower session cannot leak into Classic.
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(makeStatus({ questionIndex: 4 }))
    store.receiveFlowerBattlePowerupOffered(
      {
        gameId: GAME_A,
        teamId: "blue",
        offer: {
          id: "offer-1",
          offerType: "fertilizer,umbrella_shield,acid_rain,sunbeam",
          expiresAt: 123,
        },
      },
      GAME_A,
    )
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).not.toBeNull()
    expect(usePlayerStore.getState().flowerBattlePowerup.offer).not.toBeNull()

    store.hydrateFlowerBattlePlayerStatus(undefined, GAME_A)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()
    expect(usePlayerStore.getState().flowerBattlePowerup.offer).toBeNull()
    expect(usePlayerStore.getState().flowerBattlePowerup.selection).toBeNull()
  })

  it("hydrate clears on gameId mismatch (payload vs expected or store)", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(makeStatus({ questionIndex: 4 }))

    // Payload belongs to a foreign game → cleared, not applied.
    store.hydrateFlowerBattlePlayerStatus(makeStatus({ gameId: GAME_B }), GAME_A)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()

    // Payload matches the store but not the expected (reconnect) gameId.
    store.setFlowerBattlePlayerStatus(makeStatus({ questionIndex: 4 }))
    store.hydrateFlowerBattlePlayerStatus(makeStatus(), GAME_B)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()
  })

  it("setGameId clears Flower status when the game id changes", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(makeStatus({ questionIndex: 3 }))
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).not.toBeNull()

    // Same id → status survives (reconnect keeps state until hydrate runs).
    store.setGameId(GAME_A)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).not.toBeNull()

    // Different id → cleared so the new game cannot inherit Flower state.
    store.setGameId(GAME_B)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()
  })

  it("setGameId preserves Flower status that already targets the new gameId", () => {
    const store = usePlayerStore.getState()
    const liveForA = makeStatus({ revision: "12", sunPoints: 8 })
    // Simulate live accept while store gameId was still null.
    store.setFlowerBattlePlayerStatus(liveForA)
    expect(usePlayerStore.getState().gameId).toBeNull()

    store.setGameId(GAME_A)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toEqual(liveForA)

    // Foreign flower while switching to B must not leak.
    store.setFlowerBattlePlayerStatus(makeStatus({ gameId: GAME_A, revision: "13" }))
    store.setGameId(GAME_B)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()
  })

  it("clears Flower status on join (new game) and reset", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.setFlowerBattlePlayerStatus(makeStatus({ questionIndex: 6 }))
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).not.toBeNull()

    store.join(GAME_B)
    expect(usePlayerStore.getState().gameId).toBe(GAME_B)
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()

    // Re-seed then full reset (GAME.RESET / leave teardown).
    store.setFlowerBattlePlayerStatus(makeStatus({ gameId: GAME_B }))
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).not.toBeNull()

    store.reset()
    expect(usePlayerStore.getState().flowerBattlePlayerStatus).toBeNull()
    expect(usePlayerStore.getState().gameId).toBeNull()
  })
})

describe("usePlayerStore receiveFlowerBattlePowerupSelected (WP-21)", () => {
  it("accepts powerupSelected when gameId matches (first emit, hard-reload before hydration)", () => {
    // WP-21: Hard-reload scenario - POWERUP_SELECTED arrives before SUCCESS_RECONNECT
    // has hydrated flowerBattlePlayerStatus. The emit should be accepted (fail-open).
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    // Note: flowerBattlePlayerStatus is null (not yet hydrated from SUCCESS_RECONNECT)

    store.receiveFlowerBattlePowerupSelected(
      {
        gameId: GAME_A,
        teamId: "blue",
        offerId: "offer-873",
        optionIndex: 0,
        optionId: "acid_rain",
        selectedAtServerMs: 1234567890,
      },
      GAME_A,
      {
        fallbackOfferId: null,
        localSelectedAtServerMs: 1234567890,
      },
    )

    const state = usePlayerStore.getState()
    expect(state.flowerBattlePowerup.selection).not.toBeNull()
    expect(state.flowerBattlePowerup.selection?.offerId).toBe("offer-873")
    expect(state.flowerBattlePowerup.selection?.optionId).toBe("acid_rain")
    expect(state.flowerBattlePowerup.offer).toBeNull()
  })

  it("accepts powerupSelected after hydration with matching teamId", () => {
    // After SUCCESS_RECONNECT hydrates flowerBattlePlayerStatus, teamId validation works.
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.hydrateFlowerBattlePlayerStatus(makeStatus({ teamId: "blue" }), GAME_A)

    store.receiveFlowerBattlePowerupSelected(
      {
        gameId: GAME_A,
        teamId: "blue",
        offerId: "offer-999",
        optionIndex: 0,
        optionId: "sunbeam",
        selectedAtServerMs: 1234567891,
      },
      GAME_A,
      {
        fallbackOfferId: null,
        localSelectedAtServerMs: 1234567891,
      },
    )

    const state = usePlayerStore.getState()
    expect(state.flowerBattlePowerup.selection).not.toBeNull()
    expect(state.flowerBattlePowerup.selection?.offerId).toBe("offer-999")
    expect(state.flowerBattlePowerup.selection?.optionId).toBe("sunbeam")
  })

  it("rejects powerupSelected with mismatched gameId", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)

    store.receiveFlowerBattlePowerupSelected(
      {
        gameId: GAME_B,
        teamId: "blue",
        offerId: "offer-999",
        optionIndex: 0,
        optionId: "sunbeam",
        selectedAtServerMs: 1234567891,
      },
      GAME_A,
      {
        fallbackOfferId: null,
        localSelectedAtServerMs: 1234567891,
      },
    )

    const state = usePlayerStore.getState()
    expect(state.flowerBattlePowerup.selection).toBeNull()
  })

  it("rejects powerupSelected with mismatched teamId (after hydration)", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.hydrateFlowerBattlePlayerStatus(makeStatus({ teamId: "red" }), GAME_A)

    store.receiveFlowerBattlePowerupSelected(
      {
        gameId: GAME_A,
        teamId: "blue", // Wrong team
        offerId: "offer-999",
        optionIndex: 0,
        optionId: "sunbeam",
        selectedAtServerMs: 1234567891,
      },
      GAME_A,
      {
        fallbackOfferId: null,
        localSelectedAtServerMs: 1234567891,
      },
    )

    const state = usePlayerStore.getState()
    expect(state.flowerBattlePowerup.selection).toBeNull()
  })

  it("uses fallbackOfferId from anchors when payload.offerId is absent", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)

    store.receiveFlowerBattlePowerupSelected(
      {
        gameId: GAME_A,
        teamId: "blue",
        offerId: undefined,
        optionIndex: 0,
        optionId: "acid_rain",
        selectedAtServerMs: 1234567890,
      },
      GAME_A,
      {
        fallbackOfferId: "offer-fallback-id",
        localSelectedAtServerMs: 1234567890,
      },
    )

    const state = usePlayerStore.getState()
    expect(state.flowerBattlePowerup.selection?.offerId).toBe("offer-fallback-id")
  })
})

describe("usePlayerStore pyramidTeamSteps (WP-pyr-p6-b2)", () => {
  it("accepts a pyramidClimb transition and stores teamSteps + stepCount", () => {
    const store = usePlayerStore.getState()
    const transition = makeTransition()

    store.receivePyramidExperienceTransition(transition)

    const state = usePlayerStore.getState()
    expect(state.pyramidTeamSteps).toEqual([makeTeamState()])
    expect(state.pyramidStepCount).toBe(9)
    expect(state.pyramidRevision).toBe(1)
  })

  it("ignores a transition for a different mode", () => {
    const store = usePlayerStore.getState()
    store.receivePyramidExperienceTransition(
      makeTransition({ mode: "flowerBattle" }),
    )

    expect(usePlayerStore.getState().pyramidTeamSteps).toBeNull()
  })

  it("ignores older and equal revisions (LWW, revision-reordering)", () => {
    const store = usePlayerStore.getState()
    store.receivePyramidExperienceTransition(
      makeTransition({
        revision: 5,
        payload: {
          mode: "pyramid",
          data: {
            teamSteps: [makeTeamState({ step: 5 })],
            stepCount: 9,
            background: { seed: "1", recipeVersion: 1 },
          },
        },
      }),
    )

    // A delayed/reordered older revision must not overwrite the newer state.
    store.receivePyramidExperienceTransition(
      makeTransition({
        revision: 3,
        payload: {
          mode: "pyramid",
          data: {
            teamSteps: [makeTeamState({ step: 1 })],
            stepCount: 9,
            background: { seed: "1", recipeVersion: 1 },
          },
        },
      }),
    )
    // An equal (duplicate) revision must also be ignored.
    store.receivePyramidExperienceTransition(
      makeTransition({
        revision: 5,
        payload: {
          mode: "pyramid",
          data: {
            teamSteps: [makeTeamState({ step: 1 })],
            stepCount: 9,
            background: { seed: "1", recipeVersion: 1 },
          },
        },
      }),
    )

    const state = usePlayerStore.getState()
    expect(state.pyramidRevision).toBe(5)
    expect(state.pyramidTeamSteps?.[0]?.step).toBe(5)
  })

  it("accepts a strictly higher revision", () => {
    const store = usePlayerStore.getState()
    store.receivePyramidExperienceTransition(makeTransition({ revision: 5 }))
    store.receivePyramidExperienceTransition(
      makeTransition({
        revision: 6,
        payload: {
          mode: "pyramid",
          data: {
            teamSteps: [makeTeamState({ step: 4 })],
            stepCount: 9,
            background: { seed: "1", recipeVersion: 1 },
          },
        },
      }),
    )

    const state = usePlayerStore.getState()
    expect(state.pyramidRevision).toBe(6)
    expect(state.pyramidTeamSteps?.[0]?.step).toBe(4)
  })

  it("ignores a transition with a classic payload tag", () => {
    const store = usePlayerStore.getState()
    store.receivePyramidExperienceTransition(
      makeTransition({ payload: { mode: "classic" } }),
    )

    expect(usePlayerStore.getState().pyramidTeamSteps).toBeNull()
  })

  it("clears pyramidTeamSteps on setGameId change, join, and reset", () => {
    const store = usePlayerStore.getState()
    store.setGameId(GAME_A)
    store.receivePyramidExperienceTransition(makeTransition())
    expect(usePlayerStore.getState().pyramidTeamSteps).not.toBeNull()

    store.setGameId(GAME_B)
    expect(usePlayerStore.getState().pyramidTeamSteps).toBeNull()

    store.receivePyramidExperienceTransition(makeTransition())
    expect(usePlayerStore.getState().pyramidTeamSteps).not.toBeNull()
    store.join(GAME_A)
    expect(usePlayerStore.getState().pyramidTeamSteps).toBeNull()

    store.receivePyramidExperienceTransition(makeTransition())
    store.clearPyramidTeamSteps()
    expect(usePlayerStore.getState().pyramidTeamSteps).toBeNull()

    store.receivePyramidExperienceTransition(makeTransition())
    store.reset()
    expect(usePlayerStore.getState().pyramidTeamSteps).toBeNull()
    expect(usePlayerStore.getState().pyramidRevision).toBeNull()
  })
})
