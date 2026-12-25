import {
  cleanup,
  hasText,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("motion/react", async () => {
  const { createElement } = await import("react")
  const element = (tag: string) => ({ children }: { children?: ReactNode }) =>
    createElement(tag, null, children)

  return {
    AnimatePresence: ({ children }: { children?: ReactNode }) => children,
    motion: { ul: element("ul"), li: element("li"), span: element("span") },
    useReducedMotion: () => false,
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

import RewardStack from "./RewardStack"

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

// A row that leaves on its own moves the answer the player is reading.
it("keeps the rewards on the result screen", () => {
  render(<RewardStack bonus achievementIds={[]} visible />)
  perform(() => void vi.advanceTimersByTime(60_000))
  expect(hasText(BONUS)).toBe(true)
})

it("still times out the solo toast", () => {
  render(<RewardStack bonus achievementIds={[]} visible tone="toast" />)
  expect(hasText(BONUS)).toBe(true)
  perform(() => void vi.advanceTimersByTime(4000))
  expect(hasText(BONUS)).toBe(false)
})
