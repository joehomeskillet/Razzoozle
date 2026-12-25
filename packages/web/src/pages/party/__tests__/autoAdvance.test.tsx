// The host's "next in" pill: one CSS run for the bar, one render per second.
import { STATUS } from "@razzoozle/common/types/game/status"
import {
  cleanup,
  find,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ComponentType, ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const session = vi.hoisted(() => ({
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
vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ children }: { children?: ReactNode }) => children,
}))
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
