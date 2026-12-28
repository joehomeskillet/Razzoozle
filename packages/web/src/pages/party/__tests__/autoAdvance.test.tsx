// The host's "next in" pill: one CSS run for the bar, one render per second.
import { STATUS } from "@razzoozle/common/types/game/status"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import {
  cleanup,
  find,
  findAll,
  fire,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ComponentType, ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const session = vi.hoisted(() => ({
  auto: true,
  status: { name: "", data: {} as object },
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => options,
  useParams: () => ({ gameId: "game-1" }),
  useNavigate: () => vi.fn(),
  useBlocker: () => ({ status: "idle" }),
}))
vi.mock("react-i18next", async () => (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => ({
    ...(await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
    useClockSync: vi.fn(),
  }),
)
vi.mock("@razzoozle/web/features/game/hooks/useManagerGameSession", () => ({
  useManagerGameSession: () => ({
    status: session.status,
    CurrentComponent: null,
    experienceTransition: null,
  }),
}))
vi.mock("@razzoozle/web/features/game/components/GameWrapper", async () => {
  const { AutoModeContext } = await import("@razzoozle/web/features/game/audience")
  return {
    default: ({ children, countdown }: { children?: ReactNode; countdown?: ReactNode }) => (
      <AutoModeContext.Provider value={session.auto}>{children}{countdown}</AutoModeContext.Provider>
    ),
  }
})
vi.mock("@razzoozle/web/features/game/components/display/ExperienceDisplay", () => ({
  ExperienceDisplay: () => null,
}))
vi.mock("@razzoozle/web/features/game/components/states/Podium", () => ({ default: () => null }))
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning",
  () => ({ default: () => null }),
)

import { Route } from "@razzoozle/web/pages/party/manager/$gameId"

const { component: HostPage } = Route as unknown as { component: ComponentType }
const progress = () => find((p) => p.role === "progressbar")
const bar = () => find((p) => String(p.className).includes("animate-countdown-bar"))
const pills = () => findAll((p) => p.role === "progressbar").length
const countdown = (remainingMs: number, delay = 0, gameId = "game-1") =>
  fire("manager:autoAdvance", {
    gameId, screen: session.status.name, remainingMs, deadlineAtServerMs: Date.now() + remainingMs - delay,
  })

beforeEach(() => {
  session.auto = true
  vi.useFakeTimers()
  setupDom()
  Object.assign(window, { setTimeout, clearTimeout, setInterval, clearInterval })
})

afterEach(() => {
  cleanup()
  useLowLatencyStore.getState().reset()
  vi.useRealTimers()
})

it("runs the bar in CSS over the whole time and only counts the seconds", () => {
  session.status = { name: STATUS.SHOW_LEADERBOARD, data: { autoAdvanceMs: 4000 } }
  render(<HostPage />)
  countdown(4000)
  expect(bar().style).toEqual({ animationDuration: "4000ms", transform: "scaleX(1)" })

  perform(() => void vi.advanceTimersByTime(900))
  expect(progress()["aria-valuenow"]).toBe(100)
  perform(() => void vi.advanceTimersByTime(100))
  expect(progress()["aria-valuenow"]).toBe(75)
  // Without motion the bar shows the seconds.
  expect(bar().style.transform).toBe("scaleX(0.75)")

  perform(() => void vi.advanceTimersByTime(3000))
  expect(pills()).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

it("uses the server deadline even when the new countdown or toggle acknowledgement arrives late", () => {
  session.status = { name: STATUS.SHOW_LEADERBOARD, data: { autoAdvanceMs: 4000 } }
  render(<HostPage />)
  countdown(4000)
  perform(() => void vi.advanceTimersByTime(3000))
  expect(progress()["aria-valuenow"]).toBe(25)

  countdown(0)
  expect(pills()).toBe(0)
  session.auto = false
  render(<HostPage />)
  expect(pills()).toBe(0)
  countdown(5000, 1500)
  perform(() => void vi.advanceTimersByTime(500))
  session.auto = true
  render(<HostPage />)
  expect(bar().style.animationDuration).toBe("3000ms")
})

it.each([STATUS.SHOW_RESPONSES, STATUS.SHOW_ROUND_RECAP, STATUS.SHOW_LEADERBOARD])(
  "only shows a live server wait on %s and resumes with the time left",
  (name) => {
    session.status = { name, data: {} }
    render(<HostPage />)
    countdown(6000, 0, "other-game")
    expect(pills()).toBe(0)
    countdown(6000)
    expect(bar().style.animationDuration).toBe("6000ms")
    session.status = { name: STATUS.PAUSED, data: {} }
    render(<HostPage />)
    expect(pills()).toBe(0)
    session.status = { name, data: {} }
    render(<HostPage />)
    countdown(1800)
    expect(bar().style.animationDuration).toBe("1800ms")
    session.status = { name: STATUS.SHOW_PREPARED, data: {} }
    render(<HostPage />)
    expect(pills()).toBe(0)
  },
)

it("uses the server clock when the host clock is fast, including a cold reconnect", () => {
  session.status = { name: STATUS.SHOW_LEADERBOARD, data: {} }
  render(<HostPage />)
  countdown(5000, 61000)
  perform(() => useLowLatencyStore.getState().setOffset(Date.now() - performance.now() - 60000, 10))
  expect(bar().style.animationDuration).toBe("4000ms")
})

it("ignores an expired replay and never infers a new wait from a cached status", () => {
  session.status = { name: STATUS.SHOW_LEADERBOARD, data: { autoAdvanceMs: 5000 } }
  render(<HostPage />)
  countdown(5000, 5100)
  expect(pills()).toBe(0)
})
