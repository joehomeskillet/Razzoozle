import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { mountHook, resetHarness, unmount } from "../manager/components/configurations/testHarness"
import { useThemeStore } from "./store"
import { usePlayTheme } from "./usePlayTheme"

const { fetchWithAuth } = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock("@razzoozle/web/lib/api", () => ({ fetchWithAuth }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("../manager/components/configurations/testHarness")).socketContext)
vi.mock("@tanstack/react-router", () => ({ useRouterState: () => undefined }))
vi.mock("./apply", async (importOriginal) => ({
  ...await importOriginal<typeof import("./apply")>(),
  applyTheme: vi.fn(),
}))

afterEach(async () => {
  await resetHarness()
  vi.useRealTimers()
  fetchWithAuth.mockReset()
})

it("applies an old template with missing top-level and nested fields", async () => {
  fetchWithAuth.mockResolvedValue({
    ok: true,
    json: async () => ({
      colorPrimary: DEFAULT_THEME.colorPrimary,
      colorSecondary: DEFAULT_THEME.colorSecondary,
      appTitle: "Legacy template",
      backgrounds: { auth: "/media/backgrounds/legacy.png" },
    }),
  })
  await mountHook(() => usePlayTheme("/quizz/old/solo"))
  await vi.waitFor(() => {
    expect(useThemeStore.getState().theme).toMatchObject({
      appTitle: "Legacy template",
      answerColors: DEFAULT_THEME.answerColors,
      backgrounds: { ...DEFAULT_THEME.backgrounds, auth: "/media/backgrounds/legacy.png" },
    })
  })
})

it("aborts a stalled solo request after five seconds and retries once a second later", async () => {
  vi.useFakeTimers()
  fetchWithAuth.mockImplementation((_path, { signal }: { signal: AbortSignal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true })
    }))
  await mountHook(() => usePlayTheme("/quizz/old/practice"))
  const first = fetchWithAuth.mock.calls[0][1].signal as AbortSignal
  await act(() => vi.advanceTimersByTimeAsync(4999))
  expect(first.aborted).toBe(false)
  await act(() => vi.advanceTimersByTimeAsync(1))
  expect(first.aborted).toBe(true)
  expect(fetchWithAuth).toHaveBeenCalledTimes(1)
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(fetchWithAuth).toHaveBeenCalledTimes(2)

  const second = fetchWithAuth.mock.calls[1][1].signal as AbortSignal
  await unmount()
  expect(second.aborted).toBe(true)
  await act(() => vi.advanceTimersByTimeAsync(6000))
  expect(fetchWithAuth).toHaveBeenCalledTimes(2)
})

it("cancels the pending retry when leaving after a 503", async () => {
  vi.useFakeTimers()
  let respond!: (response: { status: number }) => void
  fetchWithAuth.mockImplementation(() => new Promise((resolve) => { respond = resolve }))
  await mountHook(() => usePlayTheme("/quizz/old/solo"))
  await act(async () => respond({ status: 503 }))
  await act(() => vi.advanceTimersByTimeAsync(999))
  expect(vi.getTimerCount()).toBe(1)
  expect(fetchWithAuth).toHaveBeenCalledTimes(1)
  await unmount()
  expect(vi.getTimerCount()).toBe(0)
  await act(() => vi.advanceTimersByTimeAsync(6000))
  expect(fetchWithAuth).toHaveBeenCalledTimes(1)
})
