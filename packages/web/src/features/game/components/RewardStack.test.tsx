import {
  cleanup,
  findAll,
  hasText,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const presence = vi.hoisted(() => ({ exitComplete: undefined as (() => void) | undefined }))

vi.mock("motion/react", async () => {
  const { createElement } = await import("react")
  const element = (tag: string) => ({ children, role }: { children?: ReactNode; role?: string }) =>
    createElement(tag, { role }, children)

  return {
    AnimatePresence: ({
      children,
      onExitComplete,
    }: {
      children?: ReactNode
      onExitComplete?: () => void
    }) => {
      presence.exitComplete = onExitComplete
      return children
    },
    motion: { ul: element("ul"), li: element("li"), span: element("span") },
    useReducedMotion: () => false,
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "de" },
    t: (key: string, options?: { percent?: number }) => {
      if (key === "game:streak.streakValue") return `+${options?.percent}%`
      if (key === "game:streak.firstCorrect") return gameDe.streak.firstCorrect
      return key
    },
  }),
}))

import RewardStack from "./RewardStack"
import gameDe from "@razzoozle/web/locales/de/game.json"

const BONUS = "game:streak.bonus"

beforeEach(() => {
  vi.useFakeTimers()
  setupDom()
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it.each([[2, "+4%"], [3, "+8%"], [6, "+20%"], [10, "+20%"]] as const)(
  "shows the awarded bonus for a streak of %i", (streak, expected) => {
    render(<RewardStack streak={streak} streakBonus achievementIds={[]} visible />)
    expect(hasText(expected)).toBe(true)
  },
)

// A row that leaves on its own moves the answer the player is reading.
it("keeps the rewards on the result screen", () => {
  render(<RewardStack bonus achievementIds={[]} visible />)
  perform(() => void vi.advanceTimersByTime(60_000))
  expect(hasText(BONUS)).toBe(true)
})

it("shows the server's first-correct points and leaves the amount out of legacy rewards", () => {
  render(<RewardStack firstCorrect firstCorrectBonus={95} achievementIds={[]} visible />)
  expect(hasText("+95")).toBe(true)
  expect(hasText("Schnellste")).toBe(true)

  cleanup()
  setupDom()
  render(<RewardStack firstCorrect achievementIds={[]} visible />)
  expect(hasText("Schnellste")).toBe(true)
  expect(hasText("+95")).toBe(false)
})

it("renders the accent wash with an opacity mask supported by Safari 16.0", () => {
  render(<RewardStack bonus achievementIds={[]} visible />)

  const [wash] = findAll((props) => props.style?.WebkitMaskImage)
  expect(wash?.style).toMatchObject({
    backgroundColor: "var(--answer-4)",
    opacity: 0.2,
    WebkitMaskImage: "linear-gradient(to right, black, transparent)",
  })
})

it("still times out the solo toast", () => {
  render(<RewardStack bonus achievementIds={[]} visible tone="toast" />)
  expect(hasText(BONUS)).toBe(true)
  perform(() => void vi.advanceTimersByTime(4000))
  perform(() => presence.exitComplete?.())
  expect(hasText(BONUS)).toBe(false)
})

// Without its list the last row would vanish instead of sliding out.
it("keeps the list until the last row has left", () => {
  const lists = () => findAll((p) => p.role === "list").length
  const dismiss = () =>
    perform(() => findAll((p) => p["aria-label"] === "game:reward.dismiss")[0].onClick())

  render(<RewardStack bonus firstCorrect achievementIds={[]} visible />)
  dismiss()
  perform(() => presence.exitComplete?.())
  expect(lists()).toBe(1)

  dismiss()
  expect(findAll((p) => p["aria-label"] === "game:reward.dismiss")).toHaveLength(0)
  expect(lists()).toBe(1)

  perform(() => presence.exitComplete?.())
  expect(lists()).toBe(0)
})
