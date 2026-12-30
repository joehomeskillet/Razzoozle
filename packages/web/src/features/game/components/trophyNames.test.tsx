// A changed threshold must give the same trophy name on every screen.
import {
  cleanup,
  findAll,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import ConfigAchievements from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/ConfigAchievements"
import { act, createElement, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import RewardStack from "./RewardStack"
import Leaderboard from "./states/Leaderboard"
import PlayerFinished from "./states/PlayerFinished"

const served = vi.hoisted(() => [
  { id: "streak_3", tier: "silver", enabled: true, name: null, description: null, threshold: 4, bonus: 0 },
])

vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
)
vi.mock("motion/react", async (original) => {
  const { createElement: h } = await import("react")
  const element = (tag: string) => ({
    animate: _a, exit: _e, initial: _i, layout: _l, transition: _t, variants: _v,
    whileHover: _wh, whileTap: _wt, ...props
  }: Record<string, unknown>) =>
    // A motion value as a child only means something to the real library.
    h(tag, { ...props, children: typeof props.children === "object" && props.children && "current" in props.children ? null : props.children as ReactNode })
  const tags = new Map<string, ReturnType<typeof element>>()
  const motion = new Proxy({}, {
    get: (_target, tag: string) => tags.get(tag) ?? tags.set(tag, element(tag)).get(tag),
  })

  return {
    ...(await original<object>()),
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
    motion,
    useReducedMotion: () => true,
  }
})
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn() } }),
  useEvent: () => undefined,
}))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ achievements: served }),
}))
vi.mock("@razzoozle/web/features/manager/components/configurations/ConfigAchievements/BadgeRow", () => ({
  default: ({ defaultName }: { defaultName: string }) => createElement("p", { "data-name": defaultName }),
}))
vi.mock("@razzoozle/web/components/ui", async (original) => ({
  ...(await original<object>()),
  ActionFooterCompact: () => null,
}))

const NAME = "game:achievements.streak_3.nameCustom 4"

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ achievements: served }))))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const settle = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000)
  })
}

// Every rendered attribute or text that carries a trophy name.
const shown = () =>
  findAll(() => true).flatMap((p) =>
    [p["aria-label"], p["data-name"], p.title, p.children].flat().filter((v) => typeof v === "string"),
  ).join("\n")

const player = { id: "a", clientId: "a", username: "Ada", connected: true, points: 100, streak: 4, achievements: ["streak_3"] }
const finished = {
  subject: "Quiz",
  rank: 1,
  top: [],
  recap: { myRecap: { accuracyPct: 100, achievements: ["streak_3"], correct: 4, fastestMs: null, peakStreak: 4, rank: 1, wrong: 0 } },
} as unknown as CommonStatusDataMap["FINISHED"]

it.each([
  ["reward row", createElement(RewardStack, { achievementIds: ["streak_3"], visible: true })],
  ["leaderboard", createElement(Leaderboard, { data: { oldLeaderboard: [player], leaderboard: [player] } })],
  ["final summary", createElement(PlayerFinished, { data: finished })],
  ["manager", createElement(ConfigAchievements)],
])("%s names the trophy after the set threshold", async (_screen, ui) => {
  render(ui)
  await settle()

  expect(shown()).toContain(NAME)
})
