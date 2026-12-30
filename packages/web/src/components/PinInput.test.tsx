import { EVENTS } from "@razzoozle/common/constants"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { createRoot, type Root } from "react-dom/client"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import PinInput from "./PinInput"
import Room from "@razzoozle/web/features/game/components/join/Room"

const { socketEmit, socketHandlers, toastError } = vi.hoisted(() => ({
  socketEmit: vi.fn(),
  socketHandlers: new Map<string, (_payload: unknown) => void>(),
  toastError: vi.fn(),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@tanstack/react-router", () => ({
  useSearch: () => ({ pin: undefined }),
}))

vi.mock("react-hot-toast", () => ({
  default: { error: toastError },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: { emit: socketEmit },
    isConnected: true,
  }),
  useEvent: (event: string, handler: (_payload: unknown) => void) => {
    socketHandlers.set(event, handler)
  },
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => ({ join: vi.fn() }),
}))

type TestDomElement = DomElement & {
  value: string
  selectionStart: number | null
  selectionEnd: number | null
  selectCalls: number
  focus: () => void
  select: () => void
}

function reactProps(element: DomElement): Record<string, unknown> | undefined {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))
  return key ? (Reflect.get(element, key) as Record<string, unknown>) : undefined
}

function findElement(
  element: DomElement,
  matches: (el: DomElement) => boolean,
): TestDomElement | undefined {
  if (matches(element)) return element as TestDomElement
  for (const child of element.children) {
    if (!child || typeof child !== "object" || !("tagName" in child)) continue
    const found = findElement(child as DomElement, matches)
    if (found) return found
  }
  return undefined
}

function byTestId(rootEl: DomElement, testId: string): TestDomElement {
  const el = findElement(rootEl, (node) => node.getAttribute("data-testid") === testId)
  expect(el, testId).toBeDefined()
  return el!
}

let container: DomElement
let root: Root
let doc: ReturnType<typeof createDomDocument>

beforeEach(() => {
  socketEmit.mockReset()
  socketHandlers.clear()
  toastError.mockReset()

  doc = createDomDocument()
  const createElement = doc.createElement.bind(doc)
  doc.createElement = (tag: string) => {
    const el = createElement(tag) as TestDomElement
    let ownText = ""
    Object.defineProperty(el, "textContent", {
      configurable: true,
      get() {
        return el.children.length
          ? el.children.map((c) => Reflect.get(c as object, "textContent") ?? "").join("")
          : ownText
      },
      set(val: string) {
        ownText = String(val)
        el.children.splice(0, el.children.length)
      },
    })
    Object.assign(el, {
      value: "",
      selectionStart: null,
      selectionEnd: null,
      selectCalls: 0,
      focus() {
        doc.activeElement = el
        const onFocus = reactProps(el)?.onFocus as
          | ((event: { currentTarget: TestDomElement; target: TestDomElement }) => void)
          | undefined
        onFocus?.({ currentTarget: el, target: el })
      },
      select() {
        el.selectCalls += 1
        el.selectionStart = 0
        el.selectionEnd = el.value.length
      },
      insertBefore(child: DomElement, before: unknown) {
        child.parentNode?.removeChild?.(child)
        const idx = before == null ? -1 : el.children.indexOf(before)
        if (idx < 0) el.appendChild(child)
        else el.children.splice(idx, 0, child)
        return child
      },
    })
    return el
  }
  Object.assign(doc, {
    createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
    createTextNode: (text: string) => ({
      nodeType: 3,
      nodeName: "#text",
      textContent: text,
      data: text,
      parentNode: null,
    }),
    head: doc.createElement("head"),
    documentElement: doc.createElement("html"),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

  container = doc.createElement("div")
  doc.body.appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(async () => {
  await flushAct(() => root.unmount())
  vi.unstubAllGlobals()
})

function ControlledPin({ initial = "123456" }: { initial?: string }) {
  const [val, setVal] = useState(initial)
  return <PinInput data-testid="pin" value={val} onChange={setVal} />
}

async function typeDigitInBox(prefix: string, index: number, nextInputValue: string) {
  const input = byTestId(container, `${prefix}-digit-${index}`)
  await flushAct(() => {
    const onChange = reactProps(input)?.onChange as
      | ((event: { target: TestDomElement }) => void)
      | undefined
    input.value = nextInputValue
    onChange?.({ target: input })
  })
}

async function focusBox(prefix: string, index: number) {
  const input = byTestId(container, `${prefix}-digit-${index}`)
  await flushAct(() => {
    input.focus()
  })
}

async function clickBox(prefix: string, index: number) {
  const input = byTestId(container, `${prefix}-digit-${index}`)
  await flushAct(() => {
    const onMouseDown = reactProps(input)?.onMouseDown as (() => void) | undefined
    onMouseDown?.()
    input.focus()
    const onClick = reactProps(input)?.onClick as
      | ((event: { currentTarget: TestDomElement; target: TestDomElement }) => void)
      | undefined
    onClick?.({ currentTarget: input, target: input })
  })
}

describe("PinInput overwrite, focus select, error mark, paste, and autofill", () => {
  it("selects the existing digit on focus and drops maxLength=1 blocking", async () => {
    await flushAct(() => {
      root.render(<ControlledPin initial="123456" />)
    })

    const box0 = byTestId(container, "pin-digit-0")
    expect(box0.getAttribute("maxLength")).toBeNull()

    await focusBox("pin", 0)
    expect(box0.selectCalls).toBeGreaterThanOrEqual(1)
    expect(box0.selectionStart).toBe(0)
    expect(box0.selectionEnd).toBe(1)
  })

  it("replaces an existing digit even when typed next to it (before or after caret)", async () => {
    await flushAct(() => {
      root.render(<ControlledPin initial="123456" />)
    })

    // Caret after existing '1': browser produces '19'
    await typeDigitInBox("pin", 0, "19")
    expect(byTestId(container, "pin-digit-0").value).toBe("9")
    expect(doc.activeElement).toBe(byTestId(container, "pin-digit-1"))

    // Caret before existing '2': browser produces '82'
    await typeDigitInBox("pin", 1, "82")
    expect(byTestId(container, "pin-digit-1").value).toBe("8")
    expect(doc.activeElement).toBe(byTestId(container, "pin-digit-2"))
  })

  it("supports clipboard paste and full-code autofill over existing digits", async () => {
    await flushAct(() => {
      root.render(<ControlledPin initial="000000" />)
    })

    // Paste
    const box0 = byTestId(container, "pin-digit-0")
    await flushAct(() => {
      const onPaste = reactProps(box0)?.onPaste as
        | ((e: { preventDefault: () => void; clipboardData: { getData: () => string } }) => void)
        | undefined
      onPaste?.({
        preventDefault: () => {},
        clipboardData: { getData: () => "654-321" },
      })
    })
    expect([0, 1, 2, 3, 4, 5].map((i) => byTestId(container, `pin-digit-${i}`).value).join("")).toBe("654321")

    // OS autofill replacing box 0 with 6 digits
    await typeDigitInBox("pin", 0, "987654")
    expect([0, 1, 2, 3, 4, 5].map((i) => byTestId(container, `pin-digit-${i}`).value).join("")).toBe("987654")
  })

  it("marks all digits after Room error and lets the user overwrite with the right PIN", async () => {
    await flushAct(() => {
      root.render(<Room />)
    })

    // The sixth digit sends the PIN.
    for (const [i, d] of ["0", "0", "0", "0", "0", "0"].entries()) {
      await typeDigitInBox("pin-input", i, d)
    }
    expect(socketEmit).toHaveBeenCalledExactlyOnceWith(EVENTS.PLAYER.JOIN, "000000")

    // Server returns error
    await flushAct(() => {
      socketHandlers.get(EVENTS.GAME.ERROR_MESSAGE)?.("errors:game.notFound")
    })

    // All filled boxes are marked after error and digit 0 is focused/selected
    for (let i = 0; i < 6; i++) {
      expect(byTestId(container, `pin-input-digit-${i}`).getAttribute("data-selected-all")).toBe("true")
    }
    expect(doc.activeElement).toBe(byTestId(container, "pin-input-digit-0"))

    // Typing the first digit immediately replaces the whole marked PIN
    await typeDigitInBox("pin-input", 0, "6")
    expect(byTestId(container, "pin-input-digit-0").value).toBe("6")
    expect(byTestId(container, "pin-input-digit-1").value).toBe("")
    expect(byTestId(container, "pin-input-digit-0").getAttribute("data-selected-all")).toBeNull()

    // Finish typing the right PIN 654321.
    for (const [idx, d] of ["5", "4", "3", "2", "1"].entries()) {
      await typeDigitInBox("pin-input", idx + 1, d)
    }
    expect(socketEmit).toHaveBeenLastCalledWith(EVENTS.PLAYER.JOIN, "654321")
  })

  it("sends the same PIN again after deleting and retyping the last digit", async () => {
    await flushAct(() => root.render(<Room />))
    await typeDigitInBox("pin-input", 0, "123456")
    const last = byTestId(container, "pin-input-digit-5")
    await flushAct(() => {
      const deleteDigit = reactProps(last)?.onKeyDown as (_event: unknown) => void
      deleteDigit({ key: "Backspace", preventDefault() {} })
    })
    expect(socketEmit).toHaveBeenCalledExactlyOnceWith(EVENTS.PLAYER.JOIN, "123456")
    await typeDigitInBox("pin-input", 5, "6")
    expect(socketEmit.mock.calls).toEqual([
      [EVENTS.PLAYER.JOIN, "123456"],
      [EVENTS.PLAYER.JOIN, "123456"],
    ])
  })

  it("also overwrites when tapping the first box after an error and typing the right PIN", async () => {
    await flushAct(() => {
      root.render(<Room />)
    })

    for (const [i, d] of ["1", "2", "3", "4", "5", "6"].entries()) {
      await typeDigitInBox("pin-input", i, d)
    }
    await flushAct(() => {
      socketHandlers.get(EVENTS.GAME.ERROR_MESSAGE)?.("errors:game.notFound")
    })

    // User explicitly taps the first box, then types 9, 8 into the first two boxes
    await clickBox("pin-input", 0)
    await typeDigitInBox("pin-input", 0, "19")
    await typeDigitInBox("pin-input", 1, "8")

    expect(byTestId(container, "pin-input-digit-0").value).toBe("9")
    expect(byTestId(container, "pin-input-digit-1").value).toBe("8")
    expect(socketEmit).toHaveBeenCalledExactlyOnceWith(EVENTS.PLAYER.JOIN, "123456")
  })
})
