import { EVENTS, SOUND_DEFAULTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { cleanup, find, findAll, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import { act, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import de from "../../../../../locales/de/game.json"
import { PhoneStart } from "../PhoneStart"

const socket = vi.hoisted(() => {
  const handlers = new Map<string, (_payload: unknown) => void>()
  return { id: "me", emit: vi.fn(), handlers }
})
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { useEffect } = await import("react")
  return {
    useSocket: () => ({ socket }),
    useEvent: (event: string, handler: (_payload: unknown) => void) => {
      useEffect(() => {
        socket.handlers.set(event, handler)
        return () => { socket.handlers.delete(event) }
      }, [event, handler])
    },
  }
})
vi.mock("../../SoundSheet", () => ({ SoundSheet: () => null }))
const played = vi.hoisted(() => [] as [url: string, volume: number][])
vi.mock("@razzoozle/web/features/game/utils/useSfx", async () => {
  const { useCallback } = await import("react")
  return {
    loadClip: vi.fn(),
    useSfx: (url: string, volume: number) => useCallback(() => { played.push([url, volume]) }, [url, volume]),
  }
})

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, interpolation: { escapeValue: false }, resources: { de: { game: de } } })
type Node = DomElement & { textContent?: string; nodeValue?: string; children: Node[] }
const text = (node: Node): string => node.getAttribute?.("class")?.split(" ").includes("invisible") ? "" :
  node.children.length ? node.children.map(text).filter(Boolean).join(" ") : node.nodeValue ?? node.textContent ?? ""
let container: Node | null = null
const show = (element: ReactNode) => render(
  <div ref={node => { container = node as unknown as Node }}>
    <I18nextProvider i18n={i18n}>{element}</I18nextProvider>
  </div>,
)
const screen = () => text(container!).replace(/\s+/g, " ")
const stubDom = () => {
  setupDom()
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  Object.assign(document, { fonts: { ready: Promise.resolve() }, visibilityState: "visible" })
}

beforeEach(() => {
  stubDom()
  played.length = 0
})
afterEach(async () => {
  await act(async () => { await new Promise(resolve => setTimeout(resolve)) })
  cleanup()
})

it("countdown_and_reading", () => {
  show(<PhoneStart data={{ time: 3, subject: "Schweizer Geografie", questionCount: 12 }} />)
  expect(screen()).toContain("Schweizer Geografie")
  expect(screen()).toContain("3")
  expect(screen()).toContain("12 Fragen")
  expect(screen()).toContain("Schau nach vorn.")
  perform(() => socket.handlers.get(EVENTS.GAME.COOLDOWN)!(2))
  expect(screen()).toContain("2 12 Fragen")
  expect(findAll(p => p["data-landscape"] === true)).toEqual([])
})

it("countdown_is_heard_and_felt", () => {
  const vibrate = vi.fn()
  vi.stubGlobal("navigator", { vibrate })
  show(<PhoneStart data={{ time: 5, subject: "Orte" }} />)
  expect(played).toEqual([])
  perform(() => socket.handlers.get(EVENTS.GAME.START_COOLDOWN)!(undefined))
  perform(() => socket.handlers.get(EVENTS.GAME.COOLDOWN)!(4))
  expect(vibrate).not.toHaveBeenCalled()
  perform(() => socket.handlers.get(EVENTS.GAME.COOLDOWN)!(3))
  expect(played).toEqual(Array(3).fill([SOUND_DEFAULTS.boump, 0.2]))
  expect(vibrate).toHaveBeenCalledOnce()
})

it("countdown_without_question_count", () => {
  show(<PhoneStart data={{ time: 3, subject: "Orte" }} />)
  expect(screen()).not.toContain("Frage")
  expect(find(p => p["data-testid"] === "start-subject")).toBeTruthy()
})
