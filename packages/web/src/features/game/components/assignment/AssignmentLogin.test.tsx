import examples from "@razzoozle/common/contracts/assignment-examples.json"
import type { AssignmentPublic } from "@razzoozle/common/validators/assignment"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { AssignmentApiError } from "@razzoozle/web/features/game/api/assignment"
import errors from "@razzoozle/web/locales/de/errors.json"
import game from "@razzoozle/web/locales/de/game.json"
import { createInstance } from "i18next"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import AssignmentLogin from "./AssignmentLogin"

const text = game.assignments
const i18n = createInstance()
const pinInput = vi.hoisted(() => vi.fn<(props: { onChange: (pin: string[]) => void; focusRequest: number }) => null>())
const onLogin = vi.fn<(studentId: number, pin: string) => Promise<void>>()
const assignment = {
  ...examples.get.success[0].body,
  // The server does not promise an order.
  roster: [
    { studentId: 3, displayName: "Zoe" }, { studentId: 1, displayName: "Änna" }, { studentId: 2, displayName: "Ben" },
  ],
} as AssignmentPublic
let container: DomElement
let root: Root

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: i18n.t, i18n }) }))
// The emoji picker has its own tests and runs in soloPagesBounds.spec.ts.
vi.mock("@razzoozle/web/features/game/components/join/EmojiPinInput", () => ({ default: pinInput }))

function all(element: DomElement, matches: (element: DomElement) => boolean): DomElement[] {
  const nested = element.children.flatMap((child) =>
    child && typeof child === "object" && "tagName" in child ? all(child as DomElement, matches) : [])
  return matches(element) ? [element, ...nested] : nested
}
const props = (element: DomElement) => {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))!
  return Reflect.get(element, key) as Record<string, unknown> & { onClick: () => void; children: unknown }
}
const read = (element: DomElement): string => element.children
  ? [(element as DomElement & { textContent?: string }).textContent ?? "", ...element.children.map((child) => read(child as DomElement))].join("")
  : (element as unknown as { nodeValue?: string }).nodeValue ?? ""
const names = () => all(container, (el) => el.getAttribute("role") === "option")
const alerts = () => all(container, (el) => el.getAttribute("role") === "alert")
const submitButton = () => all(container, (el) => el.tagName === "BUTTON" && read(el).includes(text.login))[0]

beforeAll(() => i18n.init({
  lng: "de", resources: { de: { game, errors } }, interpolation: { escapeValue: false },
}))

beforeEach(async () => {
  onLogin.mockReset()
  pinInput.mockReset().mockReturnValue(null)
  const document = createDomDocument()
  const withInsert = (element: DomElement) => Object.assign(element, {
    getBoundingClientRect: () => ({ bottom: 844 }),
    insertBefore(this: DomElement, node: DomElement, before: DomElement) {
      node.parentNode = this
      const index = this.children.indexOf(before)
      this.children.splice(index < 0 ? this.children.length : index, 0, node)
      return node
    },
  })
  const createElement = document.createElement.bind(document)
  document.createElement = (tag: string) => withInsert(createElement(tag))
  Object.assign(document, {
    documentElement: document.createElement("html"),
    createElementNS: (_namespace: string, tag: string) => document.createElement(tag),
  })
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", Object.assign(document.defaultView, { innerWidth: 390, innerHeight: 844, scrollY: 0 }))
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = document.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
  await flushAct(() => root.render(<AssignmentLogin assignment={assignment} notice={null} onLogin={onLogin} />))
})

afterEach(async () => {
  await flushAct(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const choose = (index: number) => flushAct(() => props(names()[index]).onClick())
const enterPin = (...pin: string[]) => flushAct(() => pinInput.mock.lastCall![0].onChange(pin))
const submit = () => flushAct(() => props(submitButton()).onClick())

it("signs in only with a name and four symbols", async () => {
  expect(read(container)).toContain("Bruchrechnen 1 · Klasse 4b")
  expect(names().map((name) => all(name, (el) => el.tagName === "P").map(read).join())).toEqual(["Änna", "Ben", "Zoe"])
  expect(props(submitButton()).disabled).toBe(true)

  await choose(1)
  expect(pinInput.mock.lastCall![0].focusRequest).toBe(1)
  await enterPin("🐱", "🐶", "🐭", "")
  expect(props(submitButton()).disabled).toBe(true)

  await enterPin("🐱", "🐶", "🐭", "🐹")
  expect(props(submitButton()).disabled).toBe(false)
  onLogin.mockResolvedValue()
  await submit()
  expect(onLogin).toHaveBeenCalledExactlyOnceWith(2, "🐱🐶🐭🐹")
})

it("clears the PIN of the child before when another name is chosen", async () => {
  const value = () => (pinInput.mock.lastCall![0] as unknown as { value: string[] }).value
  // A PIN entered before the first name belongs to the child who picks it.
  await enterPin("🐱", "🐶", "🐭", "🐹")
  await choose(0)
  // The list has closed behind the name. Typing in the search opens it again.
  const search = all(container, (el) => el.tagName === "INPUT")[0]
  await flushAct(() => (props(search).onChange as (event: object) => void)({ target: { value: "" } }))
  expect(value()).toEqual(["🐱", "🐶", "🐭", "🐹"])

  await choose(1)
  expect(value()).toEqual(["", "", "", ""])
  expect(props(submitButton()).disabled).toBe(true)
})

it.each([
  ["a wrong PIN", new AssignmentApiError(403, { error: "invalid" }), errors.assignments.invalid],
  ["a server error", new AssignmentApiError(500, { error: "internal" }), errors.assignments.internal],
  ["no connection", new TypeError("Failed to fetch"), errors.assignments.answerNotSent],
])("announces %s and lets the child try again", async (_name, failure, message) => {
  await choose(0)
  await enterPin("🐱", "🐶", "🐭", "🐹")
  onLogin.mockRejectedValue(failure)
  await submit()
  expect(alerts().map(read)).toEqual([message])
  expect(props(submitButton()).disabled).toBe(false)

  await enterPin("🐱", "🐶", "🐭", "🐸")
  expect(alerts()).toEqual([])
})

it("counts the waiting time down for the eyes and reads it out once", async () => {
  await choose(0)
  await enterPin("🐱", "🐶", "🐭", "🐹")
  // flushAct waits on a real setTimeout.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
  onLogin.mockRejectedValue(new AssignmentApiError(429, { error: "locked", retryAfterSeconds: 3 }))
  await submit()
  const parts = () => ({
    heard: all(alerts()[0], (el) => el.getAttribute("class") === "sr-only").map(read),
    seen: all(alerts()[0], (el) => el.getAttribute("aria-hidden") === "true" && el.tagName === "SPAN").map(read),
  })
  expect(parts()).toEqual({
    heard: [i18n.t("errors:assignments.locked", { seconds: 3 })],
    seen: [i18n.t("errors:assignments.locked", { seconds: 3 })],
  })

  await flushAct(async () => { await vi.advanceTimersByTimeAsync(2000) })
  expect(parts()).toEqual({
    heard: [i18n.t("errors:assignments.locked", { seconds: 3 })],
    seen: [i18n.t("errors:assignments.locked", { seconds: 1, count: 1 })],
  })
  // The teacher may have unlocked the child already.
  expect(props(submitButton()).disabled).toBe(false)

  await flushAct(async () => { await vi.advanceTimersByTimeAsync(1000) })
  expect(alerts()).toEqual([])
})

it("says why the child has to sign in again", async () => {
  await flushAct(() => root.render(
    <AssignmentLogin key="again" assignment={assignment} notice="errors:assignments.login_required" onLogin={onLogin} />,
  ))
  expect(alerts().map(read)).toEqual([errors.assignments.login_required])
})
