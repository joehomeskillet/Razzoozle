// Unit tests for persistAchievements (achievementsStore.ts) — the increment-merge
// localStorage writer extracted verbatim from Result.tsx.
//
// localStorage is stubbed via vi.stubGlobal with a Map-backed fake (mirrors the
// sessionStorage stub in swAutoReload.test.ts). Each test gets a fresh store and
// unstubs in afterEach so cases stay independent. To exercise the catch-all, we
// stub a localStorage whose getItem/setItem throw, or seed a corrupt-JSON value.
// Mirrors the package's vitest conventions (describe/it/expect, 2-space indent,
// no semicolons).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import TrophyGallery from "@razzoozle/web/features/game/components/TrophyGallery"
import { ACHIEVEMENT_META } from "@razzoozle/web/features/game/utils/achievements"
import { persistAchievements } from "@razzoozle/web/features/game/utils/achievementsStore"
import {
  cleanup,
  findAll,
  hasText,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { act, createElement } from "react"

const LS_KEY = "rahoot_achievements"

let store: Map<string, string>

const setupStorage = (): void => {
  store = new Map<string, string>()

  vi.stubGlobal("localStorage", {
    getItem: (k: string): string | null => store.get(k) ?? null,
    setItem: (k: string, v: string): void => {
      store.set(k, v)
    },
  })
}

const read = (): Record<string, number> =>
  JSON.parse(store.get(LS_KEY) ?? "{}") as Record<string, number>

beforeEach(() => {
  setupStorage()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
)

it("retired_trophy_is_ignored", async () => {
  const saved = JSON.stringify({ perfect_round: 3, streak_5: 1 })
  store.set(LS_KEY, saved)
  setupDom()
  vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")))
  render(createElement(TrophyGallery))

  const labels = findAll((p) => p.role === "group").map((p) => String(p["aria-label"]))

  expect(labels).toHaveLength(13)
  expect(labels.filter((label) => !label.endsWith("game:locked"))).toEqual([
    "game:achievements.streak_5.name, 1×",
  ])
  expect(labels.join()).not.toContain("perfect_round")
  expect(hasText("1 / 13")).toBe(true)
  expect(store.get(LS_KEY)).toBe(saved)
  // Let the failed fetch leave the meta cache before the next test.
  await new Promise((resolve) => setTimeout(resolve))
  cleanup()
})

it("counts only known trophies from an older server and names the set threshold", async () => {
  store.set(LS_KEY, JSON.stringify({ perfect_round: 3, streak_3: 2 }))
  setupDom()
  const ids = [...Object.keys(ACHIEVEMENT_META), "perfect_round"]
  const achievements = ids.map((id) => ({
    id, enabled: true, name: null, description: null, threshold: id === "streak_3" ? 4 : null,
  }))
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ achievements })))
  await act(async () => {
    render(createElement(TrophyGallery))
    await new Promise((resolve) => setTimeout(resolve))
  })

  expect(hasText("1 / 13")).toBe(true)
  expect(findAll((p) => p.role === "group").map((p) => p["aria-label"])).toContain(
    "game:achievements.streak_3.nameCustom 4, 2×",
  )
  cleanup()
})

describe("persistAchievements", () => {
  it("increments the count of an existing key", () => {
    store.set(LS_KEY, JSON.stringify({ first_correct: 2 }))

    persistAchievements(["first_correct"])

    expect(read()).toEqual({ first_correct: 3 })
  })

  it("initializes a new key at count 1 when storage is empty", () => {
    persistAchievements(["speed_demon"])

    expect(read()).toEqual({ speed_demon: 1 })
  })

  it("applies a multi-id batch, mixing increments and inits", () => {
    store.set(LS_KEY, JSON.stringify({ streak_3: 1 }))

    persistAchievements(["streak_3", "streak_5", "streak_3"])

    // streak_3 seen twice in the batch on top of the stored 1; streak_5 is new.
    expect(read()).toEqual({ streak_3: 3, streak_5: 1 })
  })

  it("does nothing for an empty id list", () => {
    persistAchievements([])

    expect(store.has(LS_KEY)).toBe(false)
  })

  it("does not throw when the stored value is corrupt JSON", () => {
    store.set(LS_KEY, "{not valid json")

    expect(() => persistAchievements(["lucky_guess"])).not.toThrow()
  })

  it("does not throw when localStorage.getItem throws", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("getItem blocked")
      },
      setItem: () => {},
    })

    expect(() => persistAchievements(["underdog"])).not.toThrow()
  })

  it("does not throw when localStorage.setItem throws", () => {
    vi.stubGlobal("localStorage", {
      getItem: (): string | null => null,
      setItem: () => {
        throw new Error("setItem blocked / quota exceeded")
      },
    })

    expect(() => persistAchievements(["perfect_game"])).not.toThrow()
  })
})
