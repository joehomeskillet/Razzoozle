import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import Button from "@razzoozle/web/components/Button"
import { act, createElement, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const emit = vi.hoisted(() => vi.fn())
const socket = vi.hoisted(() => ({
  emit,
  connected: true,
  sendBuffer: [],
  timeout: (): unknown => socket,
}))

const labels: Record<string, string> = {
  "common:cancel": "Abbrechen",
  "game:rejoin": "Wieder rein",
  "game:pause.pauseGame": "Spiel pausieren",
  "game:pause.resumeGame": "Spiel fortsetzen",
  "game:pause.resumeHint": "Du machst weiter, sobald der Host fortsetzt",
}

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => labels[key] ?? key,
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket, isConnected: true }),
}))

vi.mock("@razzoozle/web/components/QRCode", () => ({
  default: ({ value }: { value: string }) => (
    <div data-testid="rejoin-qr" data-value={value} />
  ),
}))

vi.mock("@radix-ui/react-alert-dialog", () => ({
  Root: ({ children, onOpenChange }: { children?: ReactNode; onOpenChange: (_open: boolean) => void }) => (
    <div>
      <Button onClick={() => onOpenChange(true)}>Open dialog</Button>
      {children}
    </div>
  ),
  Trigger: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Cancel: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Portal: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Overlay: () => null,
  Content: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Title: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
}))

import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import RejoinQrDialog from "./RejoinQrDialog"

type DomElement = {
  nodeType: number
  nodeValue?: string
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: DomElement[]
  textContent: string
  style: { setProperty: () => void; getPropertyValue: () => string }
  addEventListener: (_event: string, _listener: (_e: unknown) => void) => void
  removeEventListener: (
    _event: string,
    _listener: (_e: unknown) => void,
  ) => void
  appendChild: (_child: unknown) => unknown
  insertBefore: (_child: unknown, _before: unknown) => unknown
  removeChild: (_child: unknown) => unknown
  setAttribute: (_name: string, _value: string) => void
  removeAttribute: (_name: string) => void
  getAttribute: (_name: string) => string | null
  remove: () => void
}

type DomDocument = {
  body: DomElement
  documentElement: DomElement | null
  defaultView: object
  getElementById: (_id: string) => DomElement | null
  createElement: (_tag: string) => DomElement
  createElementNS: (_ns: string, _tag: string) => DomElement
  createTextNode: (_text: string) => DomElement
  addEventListener: (_event: string, _listener: (_e: unknown) => void) => void
  removeEventListener: (
    _event: string,
    _listener: (_e: unknown) => void,
  ) => void
}

function createDomElement(
  tag: string,
  ownerDocument: DomDocument,
  text = "",
): DomElement {
  const children: DomElement[] = []
  const attributes = new Map<string, string>()
  let textValue = text
  const element: DomElement = {
    nodeType: tag === "#text" ? 3 : 1,
    nodeName: tag === "#text" ? "#text" : tag.toUpperCase(),
    tagName: tag === "#text" ? "#text" : tag.toUpperCase(),
    parentNode: null,
    ownerDocument,
    children,
    get nodeValue() {
      return textValue
    },
    set nodeValue(value: string) {
      textValue = value
    },
    get textContent() {
      if (this.nodeType === 3) return textValue
      if (children.length === 0) return textValue
      return children.map((child) => child.textContent).join("")
    },
    set textContent(value: string) {
      textValue = value
      if (this.nodeType !== 3) {
        children.length = 0
      }
    },
    style: { setProperty: () => {}, getPropertyValue: () => "" },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    appendChild(child) {
      const node = child as DomElement
      node.parentNode = element
      children.push(node)
      return child
    },
    insertBefore(child, before) {
      const node = child as DomElement
      node.parentNode = element
      const idx = before ? children.indexOf(before as DomElement) : -1
      if (idx < 0) children.push(node)
      else children.splice(idx, 0, node)
      return child
    },
    removeChild(child) {
      const idx = children.indexOf(child as DomElement)
      if (idx >= 0) children.splice(idx, 1)
      return child
    },
    setAttribute(name, value) {
      attributes.set(name, value)
    },
    removeAttribute(name) {
      attributes.delete(name)
    },
    getAttribute(name) {
      return attributes.get(name) ?? null
    },
    remove() {
      element.parentNode?.removeChild(element)
    },
  }
  return element
}

function installDom() {
  const doc = {
    nodeType: 9,
    body: null as unknown as DomElement,
    documentElement: null,
    defaultView: {},
    getElementById: () => null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    createElement: (tag: string) => createDomElement(tag, doc),
    createElementNS: (_ns: string, tag: string) => createDomElement(tag, doc),
    createTextNode: (text: string) => createDomElement("#text", doc, text),
  } as DomDocument
  doc.body = createDomElement("body", doc)
  const win = {
    document: doc,
    location: { origin: "https://quiz.example" },
    HTMLIFrameElement: class HTMLIFrameElement {
      readonly tagName = "IFRAME"
    },
  }
  doc.defaultView = win
  vi.stubGlobal("window", win)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  return doc
}

function walk(node: DomElement, acc: DomElement[] = []): DomElement[] {
  acc.push(node)
  for (const child of node.children) walk(child, acc)
  return acc
}

function readText(node: DomElement): string {
  return node.textContent
}

function click(el: DomElement, detail = 1, timeStamp = 0) {
  const propsKey = Object.keys(el).find(
    (key) => key.startsWith("__reactProps$") || key === "__reactProps",
  )
  const props = propsKey
    ? (el as unknown as Record<string, { onClick?: (_e: unknown) => void }>)[
        propsKey
      ]
    : undefined
  if (!props?.onClick) {
    throw new Error(`no onClick on ${el.tagName}`)
  }
  act(() => {
    props.onClick?.({ type: "click", target: el, detail, timeStamp })
  })
}

let doc: DomDocument
let root: Root | null = null

function mount(node: ReactNode) {
  const container = doc.createElement("div")
  doc.body.appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
  act(() => {
    root?.render(createElement("div", null, node))
  })
  return container
}

function dialogButton(host: DomElement, label: string) {
  return walk(host).find((element) => element.tagName === "BUTTON" && readText(element) === label)!
}

describe("RejoinQrDialog", () => {
  beforeEach(() => {
    emit.mockClear()
    useManagerStore.getState().reset()
    useManagerStore.setState({ gameId: "gp1-game" })
    doc = installDom()
  })

  afterEach(() => {
    act(() => {
      root?.unmount()
    })
    root = null
    vi.unstubAllGlobals()
  })

  it.each([
    STATUS.SHOW_START,
    STATUS.SHOW_PREPARED,
    STATUS.SELECT_ANSWER,
    STATUS.SHOW_RESPONSES,
    STATUS.FINISHED,
  ])("hides the pause button while in %s", (statusName) => {
    const host = mount(
      <RejoinQrDialog inviteCode="123456" statusName={statusName} />,
    )
    const buttons = walk(host).filter((node) => node.tagName === "BUTTON")
    const labelsText = buttons.map(readText)
    expect(labelsText).not.toContain("Spiel pausieren")
    expect(labelsText).not.toContain("Spiel fortsetzen")
    expect(readText(host)).toContain("123456")
    expect(readText(host)).not.toContain(
      "Du machst weiter, sobald der Host fortsetzt",
    )
  })

  it.each([
    [STATUS.SHOW_LEADERBOARD, undefined],
    [STATUS.SHOW_QUESTION, undefined],
    [STATUS.SHOW_RESPONSES, "flowerBattle"],
    [STATUS.SHOW_RESPONSES, "deepSeaEscape"],
    [STATUS.SHOW_RESPONSES, "pyramidClimb"],
  ] as const)("renders Pause on %s in %s and emits manager:pauseGame", (statusName, mode) => {
    const { setStatus } = useManagerStore.getState()
    if (mode) {
      useManagerStore.setState({
        experienceTransition: { mode, phase: "resolution", phaseStartedAtServerMs: 0 },
      })
      setStatus(statusName, { question: "Q", responses: {}, solutions: [], answers: [] })
    } else if (statusName === STATUS.SHOW_QUESTION) {
      setStatus(statusName, { question: "Q", cooldown: 15 })
    } else {
      setStatus(statusName, { oldLeaderboard: [], leaderboard: [] })
    }
    const host = mount(
      <RejoinQrDialog inviteCode="123456" statusName={statusName} />,
    )
    click(dialogButton(host, "Open dialog"))
    const pauseButton = walk(host).find(
      (node) =>
        node.tagName === "BUTTON" && readText(node).includes("Spiel pausieren"),
    )
    expect(pauseButton).toBeTruthy()

    click(pauseButton!)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith(
      EVENTS.MANAGER.PAUSE_GAME,
      expect.objectContaining({ gameId: "gp1-game", screen: statusName }),
      expect.any(Function),
    )
  })

  it("renders Resume on PAUSED and emits manager:resumeGame", () => {
    useManagerStore.getState().setStatus(STATUS.PAUSED, {})
    const host = mount(
      <RejoinQrDialog inviteCode="123456" statusName={STATUS.PAUSED} />,
    )
    click(dialogButton(host, "Open dialog"))
    const buttons = walk(host).filter((node) => node.tagName === "BUTTON")
    expect(buttons.map(readText)).not.toContain("Spiel pausieren")

    const resumeButton = buttons.find((node) =>
      readText(node).includes("Spiel fortsetzen"),
    )
    expect(resumeButton).toBeTruthy()

    click(resumeButton!)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith(
      EVENTS.MANAGER.RESUME_GAME,
      expect.objectContaining({ gameId: "gp1-game", screen: STATUS.PAUSED }),
      expect.any(Function),
    )
  })

  it.each([
    [STATUS.SHOW_QUESTION, STATUS.PAUSED, "Spiel pausieren", "Spiel fortsetzen"],
    [STATUS.PAUSED, STATUS.SHOW_QUESTION, "Spiel fortsetzen", "Spiel pausieren"],
  ] as const)("only sends one command for a double click from %s", async (screen, next, first, second) => {
    const render = (statusName: typeof screen | typeof next) => {
      useManagerStore.getState().setStatus(statusName, { question: "Q", cooldown: 15 })
      root?.render(<div><RejoinQrDialog inviteCode="123456" statusName={statusName} /></div>)
    }
    const host = mount(<RejoinQrDialog inviteCode="123456" statusName={screen} />)
    const button = (label: string) => dialogButton(host, label)
    click(button("Open dialog"))
    click(button(first))
    click(button(first), 0)
    const callsWhilePending = emit.mock.calls.length

    await act(async () => {
      render(next)
      emit.mock.calls[0][2](null, true)
    })
    click(button(second), 2, 300)
    // Double Enter, and a tap in a browser that always reports 1.
    click(button(second), 0, 300)
    click(button(second), 1, 300)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(callsWhilePending).toBe(1)

    click(button(second), 0, 700)
    expect(emit).toHaveBeenCalledTimes(2)
    await act(async () => emit.mock.calls[1][2](null, true))
  })
})
