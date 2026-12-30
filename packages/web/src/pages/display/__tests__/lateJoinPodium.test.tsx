// A display that joins by PIN during the last question starts with an empty sound
// cache. The join snapshot names the question, so the fanfare is ready when the
// podium shows the winner at once (fewer than three players).
import { EVENTS } from "@razzoozle/common/constants"
import { cleanup, fire, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act, type ComponentType } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { socketContextMock } = await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
  return { ...socketContextMock, useClockSync: vi.fn() }
})
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
}))
vi.mock("@razzoozle/web/experiences/shared/celebration/ConfettiAdapter", () => ({
  dispatchCelebration: vi.fn(),
}))

import { Route } from "../play"

const Page = (Route as unknown as { component: ComponentType }).component

const DOWNLOAD_MS = 1500
const started: { url: string; at: number }[] = []

class FakeAudioContext {
  state = "running"
  destination = {}
  suspend = async () => {}
  resume = async () => {}
  decodeAudioData = async (data: object) => data
  createGain = () => ({ gain: { value: 1 }, connect: (target: unknown) => target })
  createBufferSource = () => {
    const source = {
      buffer: null as { url: string } | null,
      connect: (node: unknown) => node,
      start: () => started.push({ url: source.buffer!.url, at: Date.now() }),
      stop: () => {},
    }
    return source
  }
}

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  const createElement = document.createElement.bind(document)
  vi.spyOn(document, "createElement").mockImplementation((tag, options) => {
    const element = createElement(tag, options)
    if (tag === "fieldset") Object.assign(element, { querySelectorAll: () => [] })
    return element
  })
  Object.assign(window, {
    sessionStorage: { getItem: (key: string) => (key === "display.pin" ? "123456" : null), setItem: () => {}, removeItem: () => {} },
    location: { search: "", pathname: "/display/play", hash: "" },
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  Object.assign(document, { documentElement: document.createElement("html") })
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  vi.stubGlobal("AudioContext", FakeAudioContext)
  vi.stubGlobal("fetch", async (url: string) => {
    await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_MS))
    return { ok: true, status: 200, arrayBuffer: async () => ({ url }) }
  })
})

afterEach(() => {
  cleanup()
  useThemeStore.setState(useThemeStore.getInitialState(), true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("plays the fanfare with the winner on a display that joined during the last question", async () => {
  // SELECT_ANSWER already preloads the default fanfare for the first correct answer.
  const fanfare = "/theme/school-winner.mp3"
  useThemeStore.setState(({ theme }) => ({ theme: { ...theme, sounds: { ...theme.sounds, podiumFirst: fanfare } } }))
  render(<Page />)
  // The order of emit_join_snapshot in rust/server/src/socket/display.rs.
  fire(EVENTS.GAME.UPDATE_QUESTION, { current: 2, total: 2 })
  fire(EVENTS.GAME.STATUS, {
    name: "SELECT_ANSWER",
    data: { question: "Welches Tier?", answers: ["Igel", "Reh"], type: "choice", time: 20, totalPlayer: 1 },
  })
  fire(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: "game-a" })
  await pass(DOWNLOAD_MS + 500)
  expect(started).toEqual([])

  const shownAt = Date.now()
  fire(EVENTS.EXPERIENCE.TRANSITION, {
    mode: "classic",
    phase: "game_complete",
    terminalView: "final_results",
    resultsProjection: { displayResults: [{ username: "Ada", points: 300, rank: 1 }] },
  })
  await pass(DOWNLOAD_MS + 500)

  expect(started.map(({ url }) => url)).toEqual([fanfare])
  expect(started[0].at - shownAt).toBeLessThan(DOWNLOAD_MS / 3)
})
