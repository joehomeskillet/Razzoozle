import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createDomDocument, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import de from "@razzoozle/web/locales/de/game.json"
import { ConnectionNotice, LostNotice } from "../ConnectionNotice"

let root: Root
let container: DomElement
const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, resources: { de: { game: de } } })

beforeEach(() => {
  vi.useFakeTimers()
  const document = createDomDocument()
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", document.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = document.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const draw = (node: ReactNode) => act(() => root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>))
const show = (connected: boolean, synced: boolean, canAnswer = false) =>
  draw(<ConnectionNotice connected={connected} synced={synced} canAnswer={canAnswer}><LostNotice /></ConnectionNotice>)
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const textOf = (node: { textContent?: string; nodeValue?: string; children?: unknown[] }): string =>
  node.nodeValue ?? (node.children?.length ? node.children.map(child => textOf(child as DomElement)).join(" ") : node.textContent ?? "")

it.each([true, false])("connection_notice_timing (canAnswer=%s)", (canAnswer) => {
  show(true, true)
  expect(container.children).toHaveLength(0)
  show(false, false)
  advance(900)
  expect(container.children).toHaveLength(0)
  advance(99)
  expect(container.children).toHaveLength(0)
  advance(1)

  const lost = "Verbindung weg Wir verbinden dich wieder. Die Frage läuft vorne weiter. Deine Punkte bleiben."
  expect(textOf(container)).toBe(lost)
  expect((container.children[0] as DomElement).getAttribute("role")).toBe("status")
  show(true, false, canAnswer)
  advance(3000)
  expect(textOf(container)).toBe(lost)
  show(true, true, canAnswer)
  const restored = canAnswer ? "Wieder da. Du kannst noch antworten." : "Wieder da."
  expect(textOf(container)).toBe(restored)
  advance(1999)
  expect(textOf(container)).toBe(restored)
  advance(1)
  expect(container.children).toHaveLength(0)
})

it("cancels a short drop and removes a pending notice when the game finishes", () => {
  show(false, false)
  advance(900)
  show(true, true)
  advance(1000)
  expect(container.children).toHaveLength(0)

  show(false, false)
  advance(1000)
  expect(textOf(container)).toContain("Verbindung weg")
  draw(null)
  advance(3000)
  expect(container.children).toHaveLength(0)
  expect(vi.getTimerCount()).toBe(0)
})

it("waits a full second for a second drop during the recovery message", () => {
  show(false, false)
  advance(1000)
  show(true, true)
  expect(textOf(container)).toBe("Wieder da.")
  show(false, false)
  advance(900)
  expect(container.children).toHaveLength(0)
  advance(100)
  expect(textOf(container)).toContain("Verbindung weg")
})

it("counts the unsynchronised reconnect as part of the same interruption", () => {
  show(true, true)
  show(false, true)
  advance(500)
  show(false, false)
  advance(400)
  show(true, false)
  advance(100)
  expect(textOf(container)).toContain("Verbindung weg")
})
