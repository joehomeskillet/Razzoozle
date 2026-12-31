// Host, beamer and satellite show the same state: the pause of an experience mode
// and the card of the final awards. Real pages, session hook, store and Podium;
// socket, router, shell and scene are stubbed.
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  button, cleanup, click, emit, emitted, find, findAll, fire, hasText, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { act, type ComponentType, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { socketContextMock } = await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
  return { ...socketContextMock, useClockSync: vi.fn() }
})
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }))
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
  useParams: () => ({ gameId: "game-a" }),
  useSearch: () => ({ gameId: "game-a" }),
  useRouterState: () => "stage",
  useBlocker: () => ({ status: "idle" }),
}))
vi.mock("@razzoozle/web/features/game/components/GameWrapper", async () => {
  const { GameAudienceContext, audienceFromWrapperProps } = await import("@razzoozle/web/features/game/audience")
  return {
    default: ({ children, manager, controls }: { children?: ReactNode; manager?: boolean; controls?: boolean }) => (
      <GameAudienceContext.Provider value={audienceFromWrapperProps(manager, controls ?? true)}>
        {children}
      </GameAudienceContext.Provider>
    ),
  }
})
vi.mock("@razzoozle/web/features/game/components/display/ExperienceDisplay", () => ({
  ExperienceDisplay: () => <div data-testid="scene" />,
}))
vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({ default: () => <p>error page</p> }))
vi.mock("@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning",
  () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService", () => ({
  fireFeedback: vi.fn(),
}))
vi.mock("@razzoozle/web/experiences/shared/celebration/ConfettiAdapter", () => ({
  dispatchCelebration: vi.fn(),
}))

import { Route as BeamerRoute } from "@razzoozle/web/pages/display/play"
import { Route as HostRoute } from "@razzoozle/web/pages/party/manager/$gameId"
import { Route as SatelliteRoute } from "@razzoozle/web/pages/satellite/$gameId"

const pageOf = (route: unknown) =>
  (route as { options: { component: ComponentType } }).options.component
const DISPLAYS = [["beamer", pageOf(BeamerRoute)], ["satellite", pageOf(SatelliteRoute)]] as const
const Host = pageOf(HostRoute)

const player = (username: string, points: number) => ({
  id: username, clientId: username, connected: true, username, points, streak: 0,
})
const FINISHED = {
  name: STATUS.FINISHED,
  data: {
    subject: "Wintertiere",
    top: [player("Fuchs", 300), player("Igel", 200), player("Dachs", 100)],
    recap: {
      superlatives: [
        { key: "fastest_finger", winnerName: "Fuchs", value: 1200 },
        { key: "most_correct", winnerName: "Igel", value: 2 },
        { key: "longest_streak", winnerName: "Dachs", value: 3 },
      ],
    },
  },
}

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const recap = (step: number, paused = false, gameId = "game-a") =>
  fire(EVENTS.DISPLAY.RECAP, { gameId, step, paused })
const onPodium = () =>
  !String(find((p) => p["data-testid"] === "podium").className).split(" ").includes("hidden")
const buttons = () => findAll((p) => typeof p.onClick === "function")

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  Object.assign(window, {
    location: { search: "", pathname: "/display/play", hash: "", replace: vi.fn() },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  })
  Object.assign(document, { documentElement: document.createElement("html") })
  emit.mockClear()
  useManagerStore.getState().reset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe.each(DISPLAYS)("final awards on the %s", (_name, Page) => {
  it("skips a retired card when restored to its original position", () => {
    const [first, second] = FINISHED.data.recap.superlatives
    render(<Page />)
    recap(1, true)
    fire(EVENTS.GAME.STATUS, {
      ...FINISHED,
      data: {
        ...FINISHED.data,
        recap: { superlatives: [first, { key: "most_wrong", winnerName: "Dachs", value: 3 }, second] },
      },
    })
    expect(hasText("2 / 2")).toBe(true)
    expect(hasText("game:recap.superlative.most_correct")).toBe(true)
    expect(hasText("game:recap.superlative.most_wrong")).toBe(false)
  })

  it("follows the card, the pause and the end on the host's device without buttons", async () => {
    render(<Page />)
    fire(EVENTS.GAME.STATUS, FINISHED)
    recap(0)
    expect(hasText("1 / 3")).toBe(true)
    expect(buttons()).toEqual([])

    recap(1)
    expect(hasText("2 / 3")).toBe(true)
    recap(1, true)
    await pass(60_000)
    expect(hasText("2 / 3")).toBe(true)
    recap(2)
    expect(hasText("3 / 3")).toBe(true)
    recap(0, false, "another-game")
    expect(hasText("3 / 3")).toBe(true)

    expect(onPodium()).toBe(false)
    recap(4)
    expect(onPodium()).toBe(true)
    expect(emitted(EVENTS.DISPLAY.SET_RECAP)).toEqual([])
  })

  it("starts at the host's card, or on the podium, when it is opened late", async () => {
    render(<Page />)
    recap(2, true)
    fire(EVENTS.GAME.STATUS, FINISHED)
    expect(hasText("3 / 3")).toBe(true)
    await pass(60_000)
    expect(hasText("3 / 3")).toBe(true)

    act(() => useManagerStore.getState().resetStatus())
    recap(4)
    fire(EVENTS.GAME.STATUS, FINISHED)
    expect(onPodium()).toBe(true)
  })

  it("runs by itself to the podium without a word from the host's device", async () => {
    render(<Page />)
    fire(EVENTS.GAME.STATUS, FINISHED)
    expect(buttons()).toEqual([])
    await pass(4000)
    expect(hasText("2 / 3")).toBe(true)
    await pass(4000)
    await pass(4000)
    expect(onPodium()).toBe(false)
    await pass(2000)
    expect(onPodium()).toBe(true)
  })

  it("does not get stuck when the host's device drops out", async () => {
    render(<Page />)
    fire(EVENTS.GAME.STATUS, FINISHED)
    recap(1)
    // The host's own timer comes first, so both change cards together.
    await pass(4500)
    expect(hasText("2 / 3")).toBe(true)
    for (let card = 0; card < 4; card += 1) await pass(8000)
    expect(onPodium()).toBe(true)
  })
})

describe.each(DISPLAYS)("a state that cannot be drawn on the %s", (_name, Page) => {
  it("gives way to the next state from the server", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const ranking = (leaderboard: unknown) =>
      fire(EVENTS.GAME.STATUS, { name: STATUS.SHOW_LEADERBOARD, data: { oldLeaderboard: [], leaderboard } })
    const shows = (testId: string) => findAll((p) => p["data-testid"] === testId).length > 0
    render(<Page />)
    fire(EVENTS.GAME.UPDATE_QUESTION, { current: 1, total: 2 })

    ranking(null)
    expect(hasText("error page")).toBe(true)
    ranking(null)
    expect(hasText("error page")).toBe(true)
    // The same screen with whole data, still at the same question.
    ranking([player("Fuchs", 300)])
    expect(hasText("error page")).toBe(false)
    expect(shows("leaderboard-table")).toBe(true)

    ranking(null)
    expect(hasText("error page")).toBe(true)
    fire(EVENTS.GAME.STATUS, FINISHED)
    expect(hasText("error page")).toBe(false)
    expect(shows("podium")).toBe(true)
    errors.mockRestore()
  })
})

describe("final awards on the host's device", () => {
  const sent = () => emitted(EVENTS.DISPLAY.SET_RECAP)
  const at = (step: number, paused = false) => ({ gameId: "game-a", step, paused })
  const open = () => {
    render(<Host />)
    act(() => useManagerStore.getState().setGameId("game-a"))
  }

  it("reports card, pause and end to the displays", async () => {
    open()
    fire(EVENTS.GAME.STATUS, FINISHED)
    expect(sent()).toEqual([at(0)])
    click(button("game:recap.pause"))
    click(button("game:recap.resume"))
    click(button("game:recap.advance"))
    expect(sent()).toEqual([at(0), at(0, true), at(0), at(1)])
    await pass(4000)
    await pass(4000)
    expect(sent().at(-1)).toEqual(at(3))
    await pass(2000)
    expect(sent().at(-1)).toEqual(at(4))
    expect(onPodium()).toBe(true)
  })

  it("goes on after a reload where it was", () => {
    open()
    recap(1, true)
    fire(EVENTS.GAME.STATUS, FINISHED)
    expect(hasText("2 / 3")).toBe(true)
    expect(sent()).toEqual([at(1, true)])
  })

  it("reports the card again after a lost connection", () => {
    open()
    fire(EVENTS.GAME.STATUS, FINISHED)
    click(button("game:recap.advance"))
    emit.mockClear()
    act(() => useManagerStore.getState().setAwaitingSync(true))
    click(button("game:recap.advance"))
    expect(sent()).toEqual([])
    act(() => useManagerStore.getState().setAwaitingSync(false))
    expect(sent()).toEqual([at(2)])
  })
})

describe("pause in an experience mode", () => {
  const scene = { mode: "flowerBattle", phase: "question", revision: 1, answered: 0, total: 3 }
  const sceneShown = () => findAll((p) => p["data-testid"] === "scene").length === 1

  it("covers the host's scene with a notice that resumes the game", () => {
    render(<Host />)
    act(() => useManagerStore.getState().setGameId("game-a"))
    fire(EVENTS.EXPERIENCE.TRANSITION, scene)
    fire(EVENTS.GAME.STATUS, { name: STATUS.PAUSED, data: { reason: "paused" } })

    expect(sceneShown()).toBe(true)
    expect(hasText("game:pause.paused")).toBe(true)
    const resume = find((p) => p["data-testid"] === "resume-game")
    act(() => void resume.onClick())
    // A second tap before the answer sends nothing.
    act(() => void find((p) => p["data-testid"] === "resume-game").onClick())
    expect(emitted(EVENTS.MANAGER.RESUME_GAME)).toEqual([
      expect.objectContaining({ gameId: "game-a", screen: STATUS.PAUSED }),
    ])

    fire(EVENTS.GAME.STATUS, { name: STATUS.SHOW_QUESTION, data: { question: "?", cooldown: 3 } })
    expect(hasText("game:pause.paused")).toBe(false)
    expect(sceneShown()).toBe(true)
  })

  it("lets the host resume a classic game on the paused screen itself", () => {
    render(<Host />)
    act(() => useManagerStore.getState().setGameId("game-a"))
    fire(EVENTS.GAME.STATUS, { name: STATUS.PAUSED, data: { reason: "paused" } })

    expect(sceneShown()).toBe(false)
    expect(findAll((p) => p.children === "game:pause.paused")).toHaveLength(1)
    // That sentence is for the children.
    expect(hasText("game:pause.resumeHint")).toBe(false)
    act(() => void find((p) => p["data-testid"] === "resume-game").onClick())
    expect(emitted(EVENTS.MANAGER.RESUME_GAME)).toEqual([
      expect.objectContaining({ gameId: "game-a", screen: STATUS.PAUSED }),
    ])
  })

  it.each(DISPLAYS)("shows the notice without a button on the %s", (_name, Page) => {
    render(<Page />)
    fire(EVENTS.EXPERIENCE.TRANSITION, scene)
    expect(hasText("game:pause.paused")).toBe(false)

    fire(EVENTS.DISPLAY.PAUSED, { gameId: "game-a", paused: true })
    expect(sceneShown()).toBe(true)
    expect(hasText("game:pause.paused")).toBe(true)
    expect(buttons()).toEqual([])

    fire(EVENTS.DISPLAY.PAUSED, { gameId: "another-game", paused: false })
    expect(hasText("game:pause.paused")).toBe(true)
    fire(EVENTS.DISPLAY.PAUSED, { gameId: "game-a", paused: false })
    expect(hasText("game:pause.paused")).toBe(false)
  })
})
