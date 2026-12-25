import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import common from "@razzoozle/web/locales/en/common.json"
import errors from "@razzoozle/web/locales/en/errors.json"
import game from "@razzoozle/web/locales/en/game.json"
import manager from "@razzoozle/web/locales/en/manager.json"
import { createInstance } from "i18next"
import { act, type ReactNode, useState } from "react"
import toast from "react-hot-toast"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  mount,
  reply,
  resetHarness,
  sent,
  setConnected,
  unmount,
} from "../testHarness"
import PrintCredentialsDialog from "./PrintCredentialsDialog"
import PrintSheets from "./PrintSheets"
import PrintSummary from "./PrintSummary"

const { students, classroom } = vi.hoisted(() => {
  const classroom = { id: 1, name: "Class A" }
  const students = [
    { id: 1, displayName: "Ada Example", active: true, classes: [classroom] },
    { id: 2, displayName: "Lin Example", active: false, classes: [classroom] },
  ]
  return { students, classroom }
})

vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("../testHarness")).socketContext,
)
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  createPortal: (children: ReactNode) => children,
}))
vi.mock("qr-code-styling", () => ({
  default: class {
    append() {}
  },
}))
vi.mock("lucide-react", () => {
  const Icon = () => null
  return { Check: Icon, ChevronDown: Icon, Users: Icon, X: Icon }
})
vi.mock("@radix-ui/react-dialog", () => ({
  Root: ({ open, children }: { open?: boolean; children: ReactNode }) =>
    open ? <>{children}</> : null,
  Portal: ({ children }: { children: ReactNode }) => <>{children}</>,
  Overlay: () => null,
  Content: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Title: ({ children, ...props }: { children: ReactNode }) => (
    <h2 {...props}>{children}</h2>
  ),
  Close: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock("react-hot-toast", () => ({
  default: { error: vi.fn(), success: vi.fn() },
}))
const classSelect = vi.hoisted(() => ({ choose: (_id: string) => {} }))
vi.mock("@radix-ui/react-select", () => ({
  Root: ({ children, onValueChange }: { children: ReactNode; onValueChange: (id: string) => void }) => {
    classSelect.choose = onValueChange
    return <>{children}</>
  },
  Trigger: ({ children }: { children: ReactNode }) => <button>{children}</button>,
  Value: () => null,
  Portal: ({ children }: { children: ReactNode }) => <>{children}</>,
  Content: ({ children }: { children: ReactNode }) => <>{children}</>,
  Viewport: ({ children }: { children: ReactNode }) => <>{children}</>,
  Item: ({ children }: { children: ReactNode }) => <>{children}</>,
  ItemText: ({ children }: { children: ReactNode }) => <>{children}</>,
  ItemIndicator: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock(
  "@razzoozle/web/experiences/shared/test-utils/dom-shim",
  async (importOriginal) => {
    const actual = await importOriginal<
      typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")
    >()
    const patchElement = (el: DomElement): DomElement => {
      const origAppend = el.appendChild
      return Object.assign(el, {
        appendChild(child: unknown) {
          if (child && typeof child === "object" && "children" in child) {
            patchElement(child as DomElement)
          }
          return origAppend(child)
        },
        insertBefore(child: unknown, refChild: unknown) {
          if (child && typeof child === "object" && "children" in child) {
            patchElement(child as DomElement)
          }
          const idx = refChild ? el.children.indexOf(refChild) : -1
          if (idx >= 0) {
            el.children.splice(idx, 0, child)
            if (child && typeof child === "object" && "parentNode" in child) {
              ;(child as DomElement).parentNode = el
            }
            return child
          }
          return origAppend(child)
        },
        replaceChildren(...nodes: unknown[]) {
          el.children.length = 0
          for (const n of nodes) origAppend(n)
        },
      })
    }
    return {
      ...actual,
      createDomDocument: () => {
        const doc = actual.createDomDocument()
        patchElement(doc.body)
        const origCreate = doc.createElement
        doc.createElement = (tag: string) => patchElement(origCreate(tag))
        Object.assign(doc.defaultView, {
          location: { origin: "https://example.test" },
        })
        return doc
      },
    }
  },
)

const i18n = createInstance()
await i18n.init({
  lng: "en",
  resources: { en: { manager, common, errors, game } },
  interpolation: { escapeValue: false },
})
const render = (node: ReactNode) =>
  renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>)
const pins = new Map([[1, { studentId: 1, pin: "🐱🕷️✈️🐶", labels: [] }]])

const collectText = (node: unknown): string => {
  if (!node || typeof node !== "object") return ""
  const obj = node as {
    nodeType?: number
    nodeValue?: string
    textContent?: string
    children?: unknown[]
  }
  if (obj.nodeType === 3) return obj.nodeValue ?? ""
  const own = typeof obj.textContent === "string" ? obj.textContent : ""
  const childrenText = (obj.children ?? []).map(collectText).join(" ")
  return [own, childrenText].filter(Boolean).join(" ")
}

const findButtonByText = (
  node: unknown,
  label: string,
): DomElement | undefined => {
  if (!node || typeof node !== "object") return undefined
  const el = node as DomElement
  if (el.tagName === "BUTTON" && collectText(el).includes(label)) return el
  for (const child of el.children ?? []) {
    const hit = findButtonByText(child, label)
    if (hit) return hit
  }
  return undefined
}

const isButtonDisabled = (button: DomElement | undefined): boolean =>
  Boolean(button?.hasAttribute("disabled") || (button as { disabled?: boolean } | undefined)?.disabled)

const findByTestId = (node: unknown, id: string): DomElement | undefined => {
  if (!node || typeof node !== "object") return undefined
  const el = node as DomElement
  const key = Object.keys(el).find((name) => name.startsWith("__reactProps"))
  if (key && Reflect.get(el, key)["data-testid"] === id) return el
  for (const child of el.children ?? []) {
    const hit = findByTestId(child, id)
    if (hit) return hit
  }
  return undefined
}
const propsOfElement = (el: DomElement) =>
  Reflect.get(el, Object.keys(el).find((name) => name.startsWith("__reactProps"))!)

describe("printed credentials", () => {
  describe("selection and missing classes", () => {
    afterEach(resetHarness)

    const open = (selectedIds: Set<number>, list = students) =>
      mount(
        <I18nextProvider i18n={i18n}>
          <PrintCredentialsDialog
            open
            onOpenChange={vi.fn()}
            students={list}
            classes={[classroom]}
            selectedIds={selectedIds}
          />
        </I18nextProvider>,
      )

    it("prints only the selected students of the class", async () => {
      const container = await open(new Set([2, 99]))
      const radio = findByTestId(container, "print-scope-selected")!
      expect(propsOfElement(radio).disabled).toBeFalsy()
      expect(collectText(container)).toContain("Currently selected (1)")
      await act(async () => propsOfElement(radio).onChange({ target: { value: "selected" } }))
      expect(collectText(container)).toContain("Lin Example")
      expect(collectText(container)).not.toContain("Ada Example")
    })

    it("keeps the selected scope in a class without a selection", async () => {
      const other = { id: 2, name: "Class B" }
      const container = await mount(
        <I18nextProvider i18n={i18n}>
          <PrintCredentialsDialog
            open
            onOpenChange={vi.fn()}
            students={[...students, { id: 3, displayName: "Noa Example", active: true, classes: [other] }]}
            classes={[classroom, other]}
            selectedIds={new Set([2])}
          />
        </I18nextProvider>,
      )
      const checked = (scope: string) =>
        propsOfElement(findByTestId(container, `print-scope-${scope}`)!).checked
      await act(async () =>
        propsOfElement(findByTestId(container, "print-scope-selected")!).onChange({ target: { value: "selected" } }))
      await act(async () => classSelect.choose("2"))
      expect(checked("selected")).toBe(true)
      expect(collectText(container)).not.toContain("Noa Example")
      expect(collectText(container)).toContain(manager.schueler.printSelectionEmpty)
      await act(async () => classSelect.choose("1"))
      expect(checked("selected")).toBe(true)
      expect(collectText(container)).toContain("Lin Example")
      expect(collectText(container)).not.toContain(manager.schueler.printSelectionEmpty)
    })

    it("prints what was chosen at the click when the selection is cleared right after", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      let clearSelection = () => {}
      const Host = () => {
        const [selectedIds, setSelectedIds] = useState(new Set([2]))
        clearSelection = () => setSelectedIds(new Set())
        return (
          <PrintCredentialsDialog
            open
            onOpenChange={vi.fn()}
            students={students}
            classes={[classroom]}
            selectedIds={selectedIds}
          />
        )
      }
      const container = await mount(
        <I18nextProvider i18n={i18n}>
          <Host />
        </I18nextProvider>,
      )
      let printed = ""
      Object.assign(window, {
        print: () => { printed = collectText(container) },
        addEventListener: () => {},
        removeEventListener: () => {},
      })
      await reply(EVENTS.CLASS.PINS_DATA, { classId: 1, pins: [{ studentId: 2, pin: "🐱🕷️✈️🐶", active: false }] })
      await act(async () =>
        propsOfElement(findByTestId(container, "print-scope-selected")!).onChange({ target: { value: "selected" } }))
      const printButton = findButtonByText(container, "Print credentials")!
      await act(async () => propsOfElement(printButton).onClick())
      // The reply of a pending bulk action clears the selection before window.print().
      await act(async () => clearSelection())
      await act(async () => vi.advanceTimersByTime(100))
      expect(printed).toContain("Lin Example")
      expect(printed).not.toContain("Ada Example")
    })

    it("keeps the selected scope locked without a selection", async () => {
      const container = await open(new Set())
      expect(propsOfElement(findByTestId(container, "print-scope-selected")!).disabled).toBe(true)
      expect(collectText(container)).toContain("Currently selected (0)")
    })

    it("starts with the active students again when it is reopened without a selection", async () => {
      let update = (_state: { open: boolean; selected: number[] }) => {}
      const Host = () => {
        const [state, setState] = useState({ open: true, selected: [2] })
        update = setState
        return (
          <PrintCredentialsDialog
            open={state.open}
            onOpenChange={vi.fn()}
            students={students}
            classes={[classroom]}
            selectedIds={new Set(state.selected)}
          />
        )
      }
      const container = await mount(<I18nextProvider i18n={i18n}><Host /></I18nextProvider>)
      await act(async () =>
        propsOfElement(findByTestId(container, "print-scope-selected")!).onChange({ target: { value: "selected" } }))
      await act(async () => update({ open: false, selected: [] }))
      await act(async () => update({ open: true, selected: [] }))
      expect(propsOfElement(findByTestId(container, "print-scope-active")!).checked).toBe(true)
    })

    it("explains why nothing can be printed without a class", async () => {
      const container = await open(new Set(), [{ ...students[0]!, classes: [] }])
      expect(collectText(container)).toContain("Assign the students to a class first")
      expect(findByTestId(container, "print-scope-active")).toBeUndefined()
      expect(findButtonByText(container, "Print credentials")).toBeUndefined()
      expect(findButtonByText(container, "Cancel")).toBeDefined()
    })
  })

  describe("static rendering", () => {
    beforeEach(() => {
      vi.stubGlobal("document", { body: {} })
      vi.stubGlobal("window", { location: { origin: "https://example.test" } })
    })

    afterEach(() => vi.unstubAllGlobals())

    it("defaults to the first class and only prepares sheets for active students", () => {
      const html = render(
        <PrintCredentialsDialog
          open
          onOpenChange={vi.fn()}
          students={students}
          classes={[classroom]}
        />,
      )
      expect(html).toContain("Ada Example")
      expect(html).not.toContain("Lin Example")
    })

    it.each([true, false])("prints four intact emoji from a batch PIN with Segmenter available: %s", (segmenter) => {
      if (!segmenter) vi.stubGlobal("Intl", Object.create(Intl, { Segmenter: { value: undefined } }))
      const html = render(
        <PrintSheets students={students.slice(0, 1)} pins={pins} className="Print class" loginUrl="https://example.test" />,
      )
      for (const emoji of ["🐱", "🕷️", "✈️", "🐶"]) {
        expect(html).toContain(`>${emoji}</span>`)
        expect(html).toContain(`>${Reflect.get(game.emojiPin.names, emoji)}</p>`)
      }
      expect(html).toContain("Sign in with your PIN:")
      expect(html).toContain("Confidential — do not share.")
      expect(html).toContain("Login QR code: https://example.test")
      expect(html).toContain("Print class")
      expect(html).not.toContain(classroom.name)
    })

    it("prints the real status and a translated heading in the teacher summary", () => {
      const html = render(<PrintSummary students={students} pins={pins} className={classroom.name} />)
      expect(html).toContain("Student login codes")
      expect(html).toContain(">Active</td>")
      expect(html).toContain(">Deactivated</td>")
    })
  })

  describe("loading lifecycle on error and disconnect/reconnect", () => {
    afterEach(resetHarness)

    it.each(["afterprint", "print error", "unmount"])("cleans up print mode on %s", async (end) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      const print = vi.fn(() => {
        expect(document.body.hasAttribute("data-print-credentials")).toBe(true)
        expect(collectText(container)).toContain("Ada Example")
        if (end === "print error") throw new Error("Print failed")
      })
      const close = vi.fn()
      const container = await mount(
        <I18nextProvider i18n={i18n}>
          <PrintCredentialsDialog open onOpenChange={close} students={students} classes={[classroom]} />
        </I18nextProvider>,
      )
      const printEvents = new EventTarget()
      Object.assign(window, {
        print,
        addEventListener: printEvents.addEventListener.bind(printEvents),
        removeEventListener: printEvents.removeEventListener.bind(printEvents),
      })
      await reply(EVENTS.CLASS.PINS_DATA, { classId: 1, pins: [{ studentId: 1, pin: "🐱🕷️✈️🐶", active: true }] })
      const printButton = findButtonByText(container, "Print credentials")!
      const key = Object.keys(printButton).find((name) => name.startsWith("__reactProps"))!
      await act(async () => Reflect.get(printButton, key).onClick())
      await act(async () => vi.advanceTimersByTime(100))
      expect(print).toHaveBeenCalledOnce()
      expect(close).not.toHaveBeenCalled()
      if (end === "print error") {
        expect(isButtonDisabled(findButtonByText(container, "Print credentials"))).toBe(false)
        expect(toast.error).toHaveBeenCalledOnce()
      } else {
        expect(document.body.hasAttribute("data-print-credentials")).toBe(true)
        expect(collectText(container)).toContain("🐱")
      }
      if (end === "unmount") {
        await unmount()
        expect(document.body.hasAttribute("data-print-credentials")).toBe(false)
      }
      await act(async () => {
        printEvents.dispatchEvent(new Event("afterprint"))
        printEvents.dispatchEvent(new Event("afterprint"))
      })
      expect(document.body.hasAttribute("data-print-credentials")).toBe(false)
      if (end === "afterprint") expect(close).toHaveBeenCalledExactlyOnceWith(false)
      else expect(close).not.toHaveBeenCalled()
    })

    it("keeps loading on a foreign CLASS.ERROR and stops with an error after 15 seconds", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      const container = await mount(
        <I18nextProvider i18n={i18n}>
          <PrintCredentialsDialog
            open
            onOpenChange={vi.fn()}
            students={students}
            classes={[classroom]}
          />
        </I18nextProvider>,
      )

      expect(sent(EVENTS.CLASS.GET_PINS)).toEqual([{ classId: 1 }])
      expect(collectText(container)).toContain("Loading...")

      await reply(EVENTS.CLASS.ERROR, "errors:class.studentPinFailed")
      await act(async () => {
        vi.advanceTimersByTime(14_999)
      })

      expect(collectText(container)).toContain("Loading...")
      expect(toast.error).not.toHaveBeenCalled()
      expect(isButtonDisabled(findButtonByText(container, "Print credentials"))).toBe(true)

      await act(async () => {
        vi.advanceTimersByTime(1)
      })

      expect(collectText(container)).not.toContain("Loading...")
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "The server did not respond. Check the current state.",
      )
      expect(isButtonDisabled(findButtonByText(container, "Print credentials"))).toBe(true)
    })

    it("stops loading when pins arrive and does not time out afterwards", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      const container = await mount(
        <I18nextProvider i18n={i18n}>
          <PrintCredentialsDialog
            open
            onOpenChange={vi.fn()}
            students={students}
            classes={[classroom]}
          />
        </I18nextProvider>,
      )

      await reply(EVENTS.CLASS.PINS_DATA, {
        classId: 1,
        pins: [{ studentId: 1, pin: "🐱🕷️✈️🐶", active: true }],
      })
      expect(collectText(container)).not.toContain("Loading...")

      await act(async () => {
        vi.advanceTimersByTime(15_000)
      })
      expect(toast.error).not.toHaveBeenCalled()
      expect(isButtonDisabled(findButtonByText(container, "Print credentials"))).toBe(false)
    })

    it("resets the loading state on disconnect and reloads pins on reconnect", async () => {
      const container = await mount(
        <I18nextProvider i18n={i18n}>
          <PrintCredentialsDialog
            open
            onOpenChange={vi.fn()}
            students={students}
            classes={[classroom]}
          />
        </I18nextProvider>,
      )

      expect(sent(EVENTS.CLASS.GET_PINS)).toEqual([{ classId: 1 }])
      expect(collectText(container)).toContain("Loading...")

      await setConnected(false)
      expect(collectText(container)).not.toContain("Loading...")
      expect(isButtonDisabled(findButtonByText(container, "Print credentials"))).toBe(true)

      await setConnected(true)
      expect(sent(EVENTS.CLASS.GET_PINS)).toEqual([{ classId: 1 }, { classId: 1 }])
      expect(collectText(container)).toContain("Loading...")

      await reply(EVENTS.CLASS.PINS_DATA, {
        classId: 1,
        pins: [{ studentId: 1, pin: "🐱🕷️✈️🐶", active: true }],
      })
      expect(collectText(container)).not.toContain("Loading...")
      expect(isButtonDisabled(findButtonByText(container, "Print credentials"))).toBe(false)
    })
  })
})
