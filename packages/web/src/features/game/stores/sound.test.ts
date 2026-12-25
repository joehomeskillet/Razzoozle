// The mute switch is shared by all windows of a browser.
import { afterEach, expect, it, vi } from "vitest"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it("follows the switch of another window in the same browser", async () => {
  const stored = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
  const windowA = new EventTarget()
  const windowB = new EventTarget()

  vi.stubGlobal("window", windowA)
  const { useSoundStore: host } = await import("./sound")
  vi.resetModules()
  vi.stubGlobal("window", windowB)
  const { useSoundStore: beamer } = await import("./sound")

  host.getState().toggle()
  const [key] = stored.keys()
  expect(beamer.getState().muted).toBe(false)

  // The browser tells every window except the one that wrote.
  windowB.dispatchEvent(Object.assign(new Event("storage"), { key }))
  expect(beamer.getState().muted).toBe(true)

  windowB.dispatchEvent(Object.assign(new Event("storage"), { key: "other" }))
  expect(beamer.getState().muted).toBe(true)

  // localStorage.clear() reports no key.
  stored.clear()
  windowB.dispatchEvent(Object.assign(new Event("storage"), { key: null }))
  expect(beamer.getState().muted).toBe(false)
})

it("keeps the display game's sound when another window changes local sound", async () => {
  const browser = new EventTarget()
  const stored = new Map([["rahoot_muted", "true"]])
  vi.stubGlobal("window", browser)
  vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null })
  const { useSoundStore } = await import("./sound")

  useSoundStore.getState().setDisplayMuted(true)
  stored.set("rahoot_muted", "false")
  browser.dispatchEvent(Object.assign(new Event("storage"), { key: "rahoot_muted" }))
  expect(useSoundStore.getState().muted).toBe(true)

  useSoundStore.getState().setDisplayMuted(null)
  expect(useSoundStore.getState().muted).toBe(false)
})
