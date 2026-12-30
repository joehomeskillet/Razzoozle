import live from "@razzoozle/common/fixtures/theme-live-2026-12-30.json"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { afterEach, expect, it, vi } from "vitest"

import { applyTheme, parseTheme } from "./apply"
import { receiveTheme } from "./receiveTheme"
import { useThemeStore } from "./store"

vi.mock("./apply", async (original) => {
  const actual = await original<typeof import("./apply")>()
  return { ...actual, applyTheme: vi.fn(), parseTheme: vi.fn(actual.parseTheme) }
})

afterEach(() => {
  useThemeStore.setState(useThemeStore.getInitialState(), true)
  vi.clearAllMocks()
})

const title = () => useThemeStore.getState().theme.appTitle

it("replaces the old bundled colours in an answer of the server", async () => {
  await receiveTheme({ ...live, colorPrimary: "#7c3aed" })
  expect(useThemeStore.getState().theme).toEqual(DEFAULT_THEME)
  expect(applyTheme).toHaveBeenCalledExactlyOnceWith(DEFAULT_THEME)
})

it("never lets a design replace one that arrived after it", async () => {
  const actual = vi.mocked(parseTheme).getMockImplementation()!
  let release = () => {}
  vi.mocked(parseTheme).mockImplementationOnce(async (value) => {
    await new Promise<void>((resolve) => { release = resolve })
    return actual(value)
  })
  const older = receiveTheme({ ...DEFAULT_THEME, appTitle: "Alt" })
  await receiveTheme({ ...DEFAULT_THEME, appTitle: "Neu" })
  expect(title()).toBe("Neu")
  release()
  await older
  expect(title()).toBe("Neu")
})

it("keeps the last design when an answer is invalid", async () => {
  await receiveTheme({ ...DEFAULT_THEME, appTitle: "Schule" })
  await receiveTheme({ ...DEFAULT_THEME, colorPrimary: "bad" })
  expect(title()).toBe("Schule")
})
