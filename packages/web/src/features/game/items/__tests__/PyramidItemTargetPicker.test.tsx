// Opens, cancels and uses the push-down picker through the real item buttons,
// stores, Radix dialog and TargetTeamChips. This package has no jsdom, so the
// file brings the few DOM parts React and Radix touch.

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { PyramidItemButtons } from "@razzoozle/web/features/game/items/PyramidItemButtons"
import { useItemRegistryStore } from "@razzoozle/web/features/game/items/itemRegistryStore"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"

const { emit } = vi.hoisted(() => {
  // Radix picks its layout effect at import, by whether a document exists.
  vi.stubGlobal("document", {})

  return { emit: vi.fn() }
})

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => {
  const socket = { emit, on: vi.fn(), off: vi.fn() }

  return { useSocket: () => ({ clientId: "client-1", socket }) }
})

vi.mock("react-i18next", () => {
  const t = (key: string) => key

  return { useTranslation: () => ({ t }) }
})

type Listener = (_event: Event) => void

class FakeElement {
  nodeType = 1
  nodeValue = ""
  namespaceURI = "http://www.w3.org/1999/xhtml"
  parentNode: FakeElement | null = null
  children: FakeElement[] = []
  attributes = new Map<string, string>()
  listeners = new Map<string, Set<Listener>>()
  style = { setProperty: () => {}, removeProperty: () => {} }
  readonly nodeName: string
  readonly ownerDocument: FakeDocument

  constructor(tag: string, ownerDocument: FakeDocument) {
    this.nodeName = tag.toUpperCase()
    this.ownerDocument = ownerDocument
  }

  get tagName() {
    return this.nodeName
  }
  get childNodes() {
    return this.children
  }
  get firstChild(): FakeElement | null {
    return this.children[0] ?? null
  }
  get lastChild(): FakeElement | null {
    return this.children.at(-1) ?? null
  }
  get textContent(): string {
    return this.nodeValue + this.children.map((c) => c.textContent).join("")
  }
  set textContent(text: string) {
    this.children = []
    this.nodeValue = text
  }

  insertBefore(child: FakeElement, before: FakeElement | null) {
    child.remove()
    const index = before ? this.children.indexOf(before) : this.children.length
    this.children.splice(index, 0, child)
    child.parentNode = this

    return child
  }
  appendChild(child: FakeElement) {
    return this.insertBefore(child, null)
  }
  insertAdjacentElement(_where: string, child: FakeElement) {
    return this.appendChild(child)
  }
  removeChild(child: FakeElement) {
    this.children = this.children.filter((c) => c !== child)
    child.parentNode = null

    return child
  }
  remove() {
    this.parentNode?.removeChild(this)
  }
  contains(node: FakeElement | null): boolean {
    return node === this || this.children.some((c) => c.contains(node))
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value))
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null
  }
  hasAttribute(name: string) {
    return this.attributes.has(name)
  }
  removeAttribute(name: string) {
    this.attributes.delete(name)
  }

  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener))
  }
  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener)
  }
  dispatchEvent(event: Event) {
    for (const listener of this.listeners.get(event.type) ?? []) {
      listener(event)
    }

    return !event.defaultPrevented
  }
  focus() {
    this.ownerDocument.activeElement = this
  }

  all(): FakeElement[] {
    return this.children.flatMap((c) => [c, ...c.all()])
  }
  querySelectorAll() {
    return [] as FakeElement[]
  }
}

const FakeDocument = class FakeDocument extends FakeElement {
  documentElement: FakeElement
  head: FakeElement
  body: FakeElement
  activeElement: FakeElement
  defaultView = globalThis

  constructor() {
    super("#document", null as unknown as FakeDocument)
    this.nodeType = 9
    this.documentElement = this.appendChild(this.createElement("html"))
    this.head = this.documentElement.appendChild(this.createElement("head"))
    this.body = this.documentElement.appendChild(this.createElement("body"))
    this.activeElement = this.body
  }

  createElement(tag: string) {
    return new FakeElement(tag, this)
  }
  createElementNS(_namespace: string, tag: string) {
    return new FakeElement(tag, this)
  }
  createTextNode(text: string) {
    const node = new FakeElement("#text", this)
    node.nodeType = 3
    node.nodeValue = text

    return node
  }
  getElementById(id: string | null) {
    return this.all().find((e) => e.getAttribute("id") === id) ?? null
  }
}
type FakeDocument = InstanceType<typeof FakeDocument>

let doc: FakeDocument
let root: Root

const find = (testId: string) =>
  doc.all().find((e) => e.getAttribute("data-testid") === testId)

/** Calls the click handler React attached to the element. */
const click = (element: FakeElement | undefined) => {
  const key = Object.keys(element ?? {}).find((k) => k.startsWith("__reactProps$"))
  const props = (element as unknown as Record<string, { onClick: Listener }>)[key ?? ""]
  act(() => {
    props.onClick(new Event("click", { cancelable: true }))
  })
}

const pushDownCount = () =>
  useItemRegistryStore.getState().countFor("game-a", "client-1", "push-down")

beforeEach(() => {
  doc = new FakeDocument()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", globalThis)
  vi.stubGlobal("addEventListener", vi.fn())
  vi.stubGlobal("removeEventListener", vi.fn())
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }))
  vi.stubGlobal("HTMLElement", FakeElement)
  vi.stubGlobal("HTMLIFrameElement", vi.fn())
  vi.stubGlobal(
    "MutationObserver",
    class {
      observe = vi.fn()
      disconnect = vi.fn()
    },
  )
  vi.stubGlobal("localStorage", { getItem: () => "token-1" })
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

  useQuestionStore.setState({ questionStates: { current: 3, total: 5 } })
  usePlayerStore.getState().join("game-a")
  usePlayerStore.getState().hydratePyramidPlayerStatus(
    {
      gameId: "game-a",
      teamId: "blue",
      stepCount: 9,
      rank: 1,
      score: 0,
      step: 0,
      delta: 0,
      answeredCount: 0,
      memberCount: 1,
      itemCounts: { skip: 1, pushDown: 1 },
      targetTeamIds: ["red"],
    },
    "game-a",
  )

  const container = doc.body.appendChild(doc.createElement("div"))
  root = createRoot(container as unknown as HTMLElement)
  act(() => root.render(<PyramidItemButtons phase={STATUS.SELECT_ANSWER} />))
  click(find("pyramid-item-btn-push-down"))
})

afterEach(async () => {
  act(() => root.unmount())
  // Radix hands the focus back in a timer.
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  usePlayerStore.getState().reset()
  useQuestionStore.setState({ questionStates: null })
  useItemRegistryStore.setState({ inventories: new Map() })
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it("names and describes the open dialog for screen readers", () => {
  const dialog = find("pyramid-item-target-picker")

  expect(dialog?.getAttribute("role")).toBe("alertdialog")
  const label = doc.getElementById(dialog?.getAttribute("aria-labelledby") ?? null)
  const description = doc.getElementById(dialog?.getAttribute("aria-describedby") ?? null)
  expect(label?.textContent).toBe("game:flowerBattle.targetVote.title")
  expect(description?.textContent).toBe("game:pyramid.targetPicker.description")
})

it("offers the teams as plain actions, without timer or confirm step", () => {
  const dialog = find("pyramid-item-target-picker")
  const buttons = dialog?.all().filter((e) => e.nodeName === "BUTTON")

  expect(buttons?.map((e) => e.textContent)).toEqual(["game:teams.red", "common:cancel"])
  expect(find("flb-target-option-red")?.getAttribute("role")).toBeNull()
  expect(dialog?.all().map((e) => e.getAttribute("role"))).not.toContain("radiogroup")
  // Only the heading, the description and the buttons: no countdown digits.
  expect(dialog?.textContent).not.toMatch(/\d/)
})

it("closes on cancel without spending the item", () => {
  const cancel = doc
    .all()
    .find((e) => e.nodeName === "BUTTON" && e.textContent === "common:cancel")
  // An alert dialog starts on its harmless answer.
  expect(doc.activeElement).toBe(cancel)

  click(cancel)

  expect(find("pyramid-item-target-picker")).toBeUndefined()
  expect(emit).not.toHaveBeenCalled()
  expect(pushDownCount()).toBe(1)
})

it("sends the chosen team and closes", () => {
  click(find("flb-target-option-red"))

  expect(find("pyramid-item-target-picker")).toBeUndefined()
  expect(emit).toHaveBeenCalledExactlyOnceWith(EVENTS.PLAYER.ITEM_APPLY, {
    gameId: "game-a",
    questionIndex: 2,
    itemId: "push-down",
    playerToken: "token-1",
    targetTeamId: "red",
  })
  expect(pushDownCount()).toBe(0)
})
