import {
  cleanup, click, find, findAll, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import common from "../../../../locales/de/common.json"
import de from "../../../../locales/de/game.json"

// Opening, closing and focus are checked in the browser (phoneBounds.spec.ts).
vi.mock("@radix-ui/react-dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => children
  const Layer = ({ className, children }: { className?: string; children?: ReactNode }) => <div className={className}>{children}</div>
  return { Root: Pass, Trigger: Pass, Portal: Pass, Overlay: Layer, Content: Layer, Title: Pass, Close: Pass }
})

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, resources: { de: { game: de, common } } })
let stored: Map<string, string>

/** A fresh page: every module starts again and reads what the phone has stored. */
async function load() {
  vi.resetModules()
  const { SoundSheet } = await import("../SoundSheet")
  render(<I18nextProvider i18n={i18n}><SoundSheet /></I18nextProvider>)
}
const switches = () => findAll(p => p.role === "switch").map(p => [p.children[0], p["aria-checked"]])
const toggle = (name: string) => click(find(p => p.role === "switch" && p.children[0] === name))
const vibrating = (vibrate?: () => boolean) =>
  vi.stubGlobal("navigator", { userAgent: "phone", ...(vibrate && { vibrate }) })

beforeEach(() => {
  setupDom()
  stored = new Map()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
})
afterEach(cleanup)

it("sound_and_vibration_are_separate", async () => {
  vibrating(() => true)
  await load()
  expect(switches()).toEqual([["Ton", true], ["Vibration", true]])

  toggle("Ton")
  expect(switches()).toEqual([["Ton", false], ["Vibration", true]])
  await load()
  expect(switches()).toEqual([["Ton", false], ["Vibration", true]])
  expect(stored.get("rahoot_muted")).toBe("true")
  expect(stored.has("rahoot_haptics")).toBe(false)

  toggle("Vibration")
  toggle("Ton")
  await load()
  expect(switches()).toEqual([["Ton", true], ["Vibration", false]])
})

it("sheet_follows_the_motion_of_the_design", async () => {
  vibrating(() => true)
  await load()
  // The same module registry as the sheet just loaded.
  const { useThemeStore } = await import("../../../theme/store")
  const moving = () => findAll(p => /animate-|transition-transform/.test(p.className)).length
  const setMode = (motionMode: "off" | "calm" | "normal") => perform(() =>
    useThemeStore.setState(({ theme }) => ({ theme: { ...theme, motionMode } })))
  setMode("normal")
  expect(moving()).toBe(4)
  setMode("calm")
  expect(moving()).toBe(0)
  setMode("off")
  expect(moving()).toBe(0)
})

it("says_when_the_phone_cannot_vibrate", async () => {
  vibrating()
  await load()
  expect(switches()).toEqual([["Ton", true]])
  expect(findAll(p => p.children === "Vibration geht auf diesem Handy nicht.")).toHaveLength(1)
})
