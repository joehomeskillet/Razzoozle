// The host's "Satellit" button: what it opens on this device and how it learns
// that a screen paired itself. Real component and store; the socket is stubbed.
import { EVENTS } from "@razzoozle/common/constants"
import {
  createDomDocument,
  flushAct,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { type ButtonHTMLAttributes, Children } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  handlers: new Map<string, (data: unknown) => void>(),
  buttons: new Map<string, () => void>(),
  variants: new Map<string, string | undefined>(),
  socket: { emit: vi.fn() },
  qr: vi.fn(),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: h.socket, isConnected: true }),
  useEvent: (event: string, callback: (data: unknown) => void) => {
    h.handlers.set(event, callback)
  },
}))
vi.mock("@razzoozle/web/hooks/useOnClickOutside", () => ({
  useOnClickOutside: () => {},
}))
// The DOM shim cannot create SVG elements.
vi.mock("lucide-react", () => ({
  ExternalLink: () => null,
  MonitorCheck: () => null,
  ScreenShare: () => null,
}))
vi.mock("@razzoozle/web/components/Input", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/QRCode", () => ({
  default: ({ value }: { value: string }) => {
    h.qr(value)
    return null
  },
}))
// Record each rendered button under its label, so the test can press it.
vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({
    children,
    title,
    onClick,
    disabled,
    variant,
  }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => {
    const text = Children.toArray(children).find((c) => typeof c === "string")
    const key = title ?? String(text)
    h.variants.set(key, variant)
    // A disabled button swallows the click, as in the browser.
    h.buttons.set(
      key,
      (disabled ? () => {} : onClick) as unknown as () => void,
    )

    return <div>{children}</div>
  },
}))

import DisplayControl from "../DisplayControl"
import { placeHostPopover } from "../hostPopover"

type Node = {
  className?: string
  getAttribute?: (name: string) => string | null
  children?: Node[]
  textContent?: string
}

const textOf = (node: Node): string =>
  [node.textContent ?? "", ...(node.children ?? []).map(textOf)].join(" ")

const findById = (node: Node, id: string): Node | undefined => {
  if (node.getAttribute?.("id") === id) return node
  for (const child of node.children ?? []) {
    const found = findById(child, id)
    if (found) return found
  }
  return undefined
}

describe("DisplayControl", () => {
  const open = vi.fn()
  const writeText = vi.fn().mockResolvedValue(undefined)
  let root: Root
  let container: Node

  const press = (label: string) => flushAct(() => h.buttons.get(label)?.())

  beforeEach(async () => {
    const doc = Object.assign(createDomDocument(), {
      createTextNode: (text: string) => ({ nodeType: 3, textContent: text }),
    })
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", Object.assign(doc.defaultView, {
      open,
      location: { origin: "https://quiz.example", pathname: "/party/manager/game-a" },
    }))
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    useManagerStore.setState({
      gameId: "game-a",
      inviteCode: "123456",
      token: "manager-token",
    })
    const element = Object.assign(doc.createElement("div"), {
      querySelector: () => null,
    })
    container = element as unknown as Node
    root = createRoot(element as unknown as HTMLElement)
    await flushAct(() => root.render(<DisplayControl />))
    await press("manager:satellite.title")
  })

  afterEach(async () => {
    await flushAct(() => root.unmount())
    h.buttons.clear()
    h.variants.clear()
    h.handlers.clear()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  it("opens a self-pairing screen that cannot inherit the manager session", async () => {
    await press("manager:satellite.openHere")

    // `noopener` keeps the browser from copying sessionStorage (the token).
    expect(open).toHaveBeenCalledExactlyOnceWith(
      "/satellite/game-a#pin=123456",
      "_blank",
      "noopener",
    )
  })

  it("shows, encodes and copies the complete pairing address", async () => {
    const url = "https://quiz.example/display"
    expect(textOf(container)).toContain("quiz.example/display")
    expect(textOf(container)).toContain("manager:satellite.codeLabel")
    expect(h.qr).toHaveBeenCalledWith(url)

    await press("common:copy")
    expect(writeText).toHaveBeenCalledExactlyOnceWith(url)
  })

  it("never opens the current game with the PIN of the previous one", async () => {
    await flushAct(() => useManagerStore.getState().setGameId("game-b"))
    await press("manager:satellite.openHere")

    expect(open).not.toHaveBeenCalled()
  })

  it("restores the PIN after a host reload, so the screen still pairs itself", async () => {
    await flushAct(() =>
      useManagerStore.setState({ gameId: null, inviteCode: null }),
    )
    h.socket.emit.mockClear()
    // The authorized reconnect names the game, but not its PIN.
    await flushAct(() => useManagerStore.setState({ gameId: "game-a" }))
    expect(h.socket.emit.mock.calls).toEqual([[EVENTS.MANAGER.LIST_GAMES]])

    // Before the answer a click must not end in the manual code pairing.
    await press("manager:satellite.openHere")
    expect(open).not.toHaveBeenCalled()

    await flushAct(() =>
      h.handlers.get(EVENTS.MANAGER.GAMES_DATA)?.([
        { gameId: "game-b", inviteCode: "999999" },
        { gameId: "game-a", inviteCode: "654321" },
      ]),
    )
    await press("manager:satellite.openHere")

    expect(open).toHaveBeenCalledExactlyOnceWith(
      "/satellite/game-a#pin=654321",
      "_blank",
      "noopener",
    )
  })

  it("shows a self-paired screen as paired until it is gone", async () => {
    expect(textOf(container)).not.toContain("manager:satellite.paired")

    await flushAct(() =>
      h.handlers.get(EVENTS.DISPLAY.STATUS)?.({ displays: [{ name: "TV" }] }),
    )
    expect(textOf(container)).toContain("manager:satellite.paired")

    await flushAct(() =>
      h.handlers.get(EVENTS.DISPLAY.STATUS)?.({ displays: [] }),
    )
    expect(textOf(container)).not.toContain("manager:satellite.paired")
  })

  it("uses the 448px popover width, bordered openHere button and kept hint", () => {
    const popover = findById(container, "display-control-popover")
    const classes = (popover?.getAttribute?.("class") ?? popover?.className ?? "").split(/\s+/)
    expect(classes).toContain("w-112")
    expect(classes).not.toContain("w-80")

    expect(h.variants.get("manager:satellite.pair")).toBe("primary")
    expect(h.variants.get("manager:satellite.openHere")).toBe("stage")

    const content = textOf(container)
    expect(content).toContain("manager:satellite.kept")
    expect(content.indexOf("manager:satellite.openHere")).toBeLessThan(
      content.indexOf("manager:satellite.kept"),
    )
    expect(content.indexOf("quiz.example/display")).toBeLessThan(
      content.indexOf("manager:satellite.codeLabel"),
    )
  })
})

describe("placeHostPopover", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // The right edge is the toolbar button. `right-0` hangs the panel to its left.
  const place = (viewport: number, rightEdge: number, naturalWidth: number) => {
    const style = { transform: "", width: "", maxWidth: "" }
    const panel = {
      style,
      getBoundingClientRect() {
        const width = style.width ? Number.parseFloat(style.width) : naturalWidth
        const shift = /translateX\(([-\d.]+)px\)/u.exec(style.transform)
        const dx = shift ? Number(shift[1]) : 0
        const right = rightEdge + dx
        return { left: right - width, right, width, top: 40, bottom: 240, height: 200 }
      },
    }
    vi.stubGlobal("document", { documentElement: {} })
    vi.stubGlobal("getComputedStyle", () => ({ fontSize: "16px" }))
    vi.stubGlobal("window", { innerWidth: viewport })
    placeHostPopover(panel as unknown as HTMLElement)
    return { style, box: panel.getBoundingClientRect() }
  }

  it("slides a 448px beamer panel back inside a 640px viewport", () => {
    const { box } = place(640, 320, 448)
    expect(box.left).toBeGreaterThanOrEqual(16)
    expect(box.right).toBeLessThanOrEqual(624)
    expect(box.width).toBe(448)
  })

  it("shrinks the panel when 448px cannot keep both side margins", () => {
    const { box } = place(400, 380, 448)
    expect(box.left).toBeGreaterThanOrEqual(16)
    expect(box.right).toBeLessThanOrEqual(384)
    expect(box.width).toBeLessThanOrEqual(368)
  })

  it("leaves a panel that already fits", () => {
    const { style, box } = place(1366, 900, 448)
    expect(style.transform).toBe("")
    expect(box.left).toBe(452)
    expect(box.right).toBe(900)
  })

  it("does nothing without a layout box", () => {
    expect(() => placeHostPopover({} as HTMLElement)).not.toThrow()
  })
})
