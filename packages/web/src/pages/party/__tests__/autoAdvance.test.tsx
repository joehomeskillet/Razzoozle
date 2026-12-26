// The host's "next in" pill: one CSS run for the bar, one render per second.
import { STATUS } from "@razzoozle/common/types/game/status"
import {
  cleanup,
  find,
  findAll,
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
  async () => (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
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
    default: ({ children }: { children?: ReactNode }) => (
      <AutoModeContext.Provider value={session.auto}>{children}</AutoModeContext.Provider>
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

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  Object.assign(window, { setTimeout, clearTimeout, setInterval, clearInterval })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it("runs the bar in CSS over the whole time and only counts the seconds", () => {
  session.status = { name: STATUS.SHOW_LEADERBOARD, data: { autoAdvanceMs: 4000 } }
  render(<HostPage />)
  expect(bar().style).toEqual({ animationDuration: "4000ms", transform: "scaleX(1)" })

  perform(() => void vi.advanceTimersByTime(900))
  expect(progress()["aria-valuenow"]).toBe(100)
  perform(() => void vi.advanceTimersByTime(100))
  expect(progress()["aria-valuenow"]).toBe(75)
  // Without motion the bar shows the seconds.
  expect(bar().style.transform).toBe("scaleX(0.75)")

  perform(() => void vi.advanceTimersByTime(3000))
  expect(progress()["aria-valuenow"]).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

it("leaves with the auto mode and starts over when it is switched on again", () => {
  session.status = { name: STATUS.SHOW_LEADERBOARD, data: { autoAdvanceMs: 4000 } }
  const pills = () => findAll((p) => p.role === "progressbar").length
  render(<HostPage />)
  perform(() => void vi.advanceTimersByTime(3000))
  expect(progress()["aria-valuenow"]).toBe(25)

  session.auto = false
  render(<HostPage />)
  expect(pills()).toBe(0)
  // The server waits the whole time again, too.
  session.auto = true
  render(<HostPage />)
  expect(progress()["aria-valuenow"]).toBe(100)
})

it("counts the whole wait after a pause when the auto mode is switched off and on", () => {
  // Paused with two seconds left. The server resumes those, but starts five new ones.
  session.status = { name: STATUS.SHOW_LEADERBOARD, data: { autoAdvanceMs: 2000 } }
  render(<HostPage />)
  expect(bar().style.animationDuration).toBe("2000ms")
  session.auto = false
  render(<HostPage />)
  session.auto = true
  render(<HostPage />)
  expect(bar().style.animationDuration).toBe("5000ms")

  // The next screen brings its own time again.
  session.status = { name: STATUS.PAUSED, data: {} }
  render(<HostPage />)
  session.status = { name: STATUS.SHOW_LEADERBOARD, data: { autoAdvanceMs: 3000 } }
  render(<HostPage />)
  expect(bar().style.animationDuration).toBe("3000ms")
})
