import type { QuizzMeta } from "@razzoozle/common/types/game"
import commonDe from "@razzoozle/web/locales/de/common.json"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { createInstance } from "i18next"
import type { ComponentProps, ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

import QuizzDialogs from "./QuizzDialogs"
import QuizzList from "./QuizzList"

vi.mock("motion/react", async () => {
  const { createElement } = await import("react")
  const passthrough = ({ children, ...props }: { children?: ReactNode }) => {
    const rest = { ...props } as Record<string, unknown>
    delete rest.initial
    delete rest.animate
    delete rest.transition
    return createElement("div", rest, children)
  }
  return { motion: { div: passthrough }, useReducedMotion: () => true }
})

vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({
    open,
    title,
    description,
  }: {
    open?: boolean
    title?: string
    description?: ReactNode
  }) =>
    open ? (
      <div role="alertdialog">
        <h2>{title}</h2>
        <p>{description}</p>
        <div>
          <button type="button">Abbrechen</button>
          <button type="button">Loeschen</button>
        </div>
      </div>
    ) : null,
}))

vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() } }),
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ klassenEnabled: false }),
}))

const subjects = [
  "Nordlicht",
  "Ostwind",
  "Suedstern",
  "Westbach",
  "Mittelweg",
  "Inselhafen",
  "Bergwacht",
]

const german = async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager", "common"],
    resources: { de: { manager: managerDe, common: commonDe } },
    interpolation: { escapeValue: false },
  })
  return i18n
}

const renderDialog = async (selectedSubjects: readonly string[]) => {
  const i18n = await german()
  const props: ComponentProps<typeof QuizzDialogs> = {
    pendingDelete: null,
    setPendingDelete: () => undefined,
    handleDelete: () => undefined,
    bulkDeleteOpen: true,
    busy: false,
    setBulkDeleteOpen: () => undefined,
    selectionCount: selectedSubjects.length,
    selectedSubjects,
    handleBulkDelete: () => undefined,
    pendingDuplicate: null,
    setPendingDuplicate: () => undefined,
    handleDuplicate: () => undefined,
    importOpen: false,
    importError: null,
    chooseFile: vi.fn(),
    importPreview: null,
    setImportTitle: vi.fn(),
    importPreviewId: "quizz-csv-preview",
    confirmImport: () => undefined,
    dismissImportPreview: () => undefined,
  }

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <QuizzDialogs {...props} />
    </I18nextProvider>,
  )
}

describe("QuizzDialogs bulk delete", () => {
  it("names the first five of seven quizzes and says und 2 weitere", async () => {
    const html = await renderDialog(subjects)
    const named = subjects.slice(0, 5)
    const omitted = subjects.slice(5)

    for (const title of named) {
      expect(html).toContain(title)
    }
    expect(html).toContain("und 2 weitere")
    for (const title of omitted) {
      expect(html).not.toContain(title)
    }
  })

  it("caps and wraps a preview of five long titles", async () => {
    const longTitles = Array.from(
      { length: 5 },
      (_, index) => `${"Nordlichter".repeat(20)}${index}`,
    )
    const html = await renderDialog(longTitles)

    expect(html).toContain(
      "console-scroll block max-h-40 overflow-y-auto break-words",
    )
    expect(html).toContain('tabindex="0"')
    expect(html).toContain('data-bulk-preview="true"')
    const firstTitle = longTitles[0]
    if (!firstTitle) throw new Error("missing title")
    expect(html).toContain(firstTitle)
    expect(html.indexOf("max-h-40")).toBeLessThan(html.indexOf("dauerhaft"))
    expect(html).not.toContain("weitere")
  })
})

type HostNode = DomElement & {
  focus: () => void
  parentElement: HostNode | null
  closest: (selector: string) => HostNode | null
  querySelector: (selector: string) => HostNode | null
  querySelectorAll: (selector: string) => HostNode[]
  contains: (node: unknown) => boolean
  insertBefore: (child: unknown, before: unknown) => unknown
  classList: {
    add: (...names: string[]) => void
    remove: (...names: string[]) => void
  }
}

type HostDoc = ReturnType<typeof createDomDocument> & {
  createElementNS: (namespace: string, tag: string) => DomElement
  createTextNode: (text: string) => unknown
  querySelector: (selector: string) => HostNode | null
  addEventListener: (
    event: string,
    listener: (event: { target: EventTarget | null }) => void,
  ) => void
  removeEventListener: (
    event: string,
    listener: (event: { target: EventTarget | null }) => void,
  ) => void
  dispatchFocusIn: (event: { target: EventTarget | null }) => void
}

const selectorMatches = (element: DomElement, selector: string) => {
  if (selector.includes("menuitem")) {
    return (
      element.getAttribute("role") === "menuitem" &&
      !element.hasAttribute("disabled")
    )
  }
  if (
    selector.startsWith("[") &&
    selector.endsWith("]") &&
    !selector.includes("=")
  ) {
    return element.hasAttribute(selector.slice(1, -1))
  }
  const quoted = /^(\w+)?\[([^=]+)='([^']+)'\]$/.exec(selector)
  if (!quoted) return false
  const tag = quoted[1]
  const name = quoted[2]
  const value = quoted[3]
  if (!name || value === undefined) return false
  if (tag && element.tagName !== tag.toUpperCase()) return false
  return element.getAttribute(name) === value
}

const walkElements = (
  node: unknown,
  visit: (element: HostNode) => void,
) => {
  if (!node || typeof node !== "object" || !("tagName" in node)) return
  const element = node as HostNode
  visit(element)
  for (const child of element.children) walkElements(child, visit)
}

const enrich = (element: DomElement): HostNode => {
  const host = element as HostNode
  Object.defineProperty(host, "parentElement", {
    configurable: true,
    get: () => host.parentNode,
  })
  host.focus = () => {
    host.ownerDocument.activeElement = host
    const doc = host.ownerDocument as HostDoc
    doc.dispatchFocusIn?.({ target: host as unknown as EventTarget })
  }
  host.closest = (selector) => {
    let current: HostNode | null = host
    while (current) {
      if (selectorMatches(current, selector)) return current
      current = current.parentNode as HostNode | null
    }
    return null
  }
  host.contains = (node) => {
    let current = node as HostNode | null
    while (current) {
      if (current === host) return true
      current = current.parentNode as HostNode | null
    }
    return false
  }
  host.querySelector = (selector) => {
    let found: HostNode | null = null
    const visit = (node: unknown) => {
      if (found || !node || typeof node !== "object" || !("tagName" in node)) {
        return
      }
      const candidate = node as HostNode
      if (selectorMatches(candidate, selector)) {
        found = candidate
        return
      }
      for (const child of candidate.children) visit(child)
    }
    for (const child of host.children) visit(child)
    return found
  }
  host.querySelectorAll = (selector) => {
    const found: HostNode[] = []
    const visit = (node: unknown) => {
      if (!node || typeof node !== "object" || !("tagName" in node)) return
      const candidate = node as HostNode
      if (selectorMatches(candidate, selector)) found.push(candidate)
      for (const child of candidate.children) visit(child)
    }
    for (const child of host.children) visit(child)
    return found
  }
  host.insertBefore = (child, before) => {
    if (child && typeof child === "object" && "parentNode" in child) {
      ;(child as DomElement).parentNode = host
    }
    const index = host.children.indexOf(before)
    if (index >= 0) host.children.splice(index, 0, child)
    else host.children.push(child)
    return child
  }
  const baseSetAttribute = host.setAttribute.bind(host)
  host.setAttribute = (name: string, value: string) => {
    baseSetAttribute(name, value)
    if (name === "class") host.className = value
    if (name === "tabindex") (host as { tabIndex?: number }).tabIndex = Number(value)
  }
  const tokens = () => new Set(host.className.split(/\s+/).filter(Boolean))
  host.classList = {
    add: (...names) => {
      const current = tokens()
      for (const name of names) current.add(name)
      host.className = [...current].join(" ")
    },
    remove: (...names) => {
      const current = tokens()
      for (const name of names) current.delete(name)
      host.className = [...current].join(" ")
    },
  }
  // OverflowMenu opens in the browser's top layer.
  Object.assign(host, {
    showPopover: () => undefined,
    hidePopover: () => undefined,
    getBoundingClientRect: () => ({
      top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0,
    }),
  })
  return host
}

const quiz = (id: string, subject: string): QuizzMeta => ({
  id,
  subject,
  questionCount: 4,
})

const installDom = (nativePopover = true) => {
  const doc = createDomDocument() as HostDoc
  const focusIn = new Set<(event: { target: EventTarget | null }) => void>()
  const pointerDown = new Set<(event: { target: EventTarget | null }) => void>()
  const mediaListeners = new Set<() => void>()
  let narrow = false
  doc.dispatchFocusIn = (event) => {
    for (const listener of focusIn) listener(event)
  }
  const baseCreate = doc.createElement.bind(doc)
  doc.createElement = (tag: string) => {
    const node = enrich(baseCreate(tag))
    if (!nativePopover) Reflect.deleteProperty(node, "showPopover")
    return node
  }
  enrich(doc.body)
  doc.createElementNS = (_namespace, tag) => doc.createElement(tag)
  doc.createTextNode = (text: string) => ({
    nodeType: 3,
    nodeName: "#text",
    nodeValue: text,
    parentNode: null,
    ownerDocument: doc,
    children: [],
  })
  doc.querySelector = (selector) => {
    let found: HostNode | null = null
    walkElements(doc.body, (element) => {
      if (!found && selectorMatches(element, selector)) found = element
    })
    return found
  }
  doc.addEventListener = (event, listener) => {
    if (event === "focusin") focusIn.add(listener)
    if (event === "pointerdown") pointerDown.add(listener)
  }
  doc.removeEventListener = (event, listener) => {
    if (event === "focusin") focusIn.delete(listener)
    if (event === "pointerdown") pointerDown.delete(listener)
  }
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("getComputedStyle", () => ({ overflowY: "visible" }))
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return narrow
    },
    addEventListener: (_event: string, listener: () => void) => {
      mediaListeners.add(listener)
    },
    removeEventListener: (_event: string, listener: () => void) => {
      mediaListeners.delete(listener)
    },
  }))
  return {
    doc,
    pointerDown,
    async becomeNarrow() {
      narrow = true
      await flushAct(() => {
        for (const listener of mediaListeners) listener()
      })
    },
  }
}

const reactProps = (element: HostNode) => {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))
  if (!key) return undefined
  return (element as unknown as Record<string, unknown>)[key] as
    | Record<string, unknown>
    | undefined
}

const textOf = (node: unknown): string => {
  if (!node || typeof node !== "object") return ""
  const element = node as {
    nodeType?: number
    nodeValue?: string
    textContent?: unknown
    children?: unknown[]
  }
  if (element.nodeType === 3) return element.nodeValue ?? ""
  const nested = (element.children ?? []).map(textOf).join("")
  if (nested) return nested
  // React 19 writes a single string child through textContent, not a text node.
  return typeof element.textContent === "string" ? element.textContent : ""
}

const mount = async (node: ReactNode, nativePopover = true) => {
  const host = installDom(nativePopover)
  const container = host.doc.createElement("div")
  host.doc.body.appendChild(container)
  const root: Root = createRoot(container as unknown as HTMLElement)
  const i18n = await german()
  const render = (content: ReactNode) =>
    flushAct(() => root.render(<I18nextProvider i18n={i18n}>{content}</I18nextProvider>))
  await render(node)
  return {
    ...host,
    render,
    async unmount() {
      await flushAct(() => root.unmount())
    },
  }
}

const listProps = (
  subjects = ["ABCDEFGHIJNordlichterOhneLeerzeichen", "ABCDEFGHIJSuedlichterOhneLeerzeichen"],
): ComponentProps<typeof QuizzList> => ({
  quizz: subjects.map((subject, index) => quiz(`q${index}`, subject)),
  hasMatches: true,
  activeQuizz: subjects.map((subject, index) => quiz(`q${index}`, subject)),
  archivedQuizz: [quiz("arch", "ArchiviertesQuizOhneLeerzeichen")],
  selected: new Set(),
  showArchived: true,
  navigate: vi.fn() as ComponentProps<typeof QuizzList>["navigate"],
  toggleSelect: () => undefined,
  busy: false,
  handleExport: () => undefined,
  handleArchived: () => undefined,
  setPendingDelete: () => undefined,
  setPendingDuplicate: () => undefined,
  setShowArchived: () => undefined,
  labels: [],
})

const rowsOf = (doc: HostDoc) => {
  const rows: HostNode[] = []
  walkElements(doc.body, (element) => {
    if (
      element.className.includes("rounded-theme") &&
      element.className.includes("flex-col")
    ) {
      rows.push(element)
    }
  })
  return rows
}

const buttonsOf = (element: HostNode) => {
  const buttons: HostNode[] = []
  walkElements(element, (node) => {
    if (node.tagName === "BUTTON") buttons.push(node)
  })
  return buttons
}

const shownControls = (row: HostNode) =>
  buttonsOf(row).filter(
    (button) =>
      button.getAttribute("role") !== "menuitem" &&
      !button.className.includes("max-sm:hidden"),
  )

const menuItems = (doc: HostDoc) => {
  const items: HostNode[] = []
  walkElements(doc.body, (element) => {
    if (element.getAttribute("role") === "menuitem") items.push(element)
  })
  return items
}

const click = async (button: HostNode) => {
  const onClick = reactProps(button)?.onClick
  if (typeof onClick !== "function") throw new Error("button has no onClick")
  await flushAct(() => {
    onClick({ currentTarget: button })
  })
}

const dialogProps = (
  selectedSubjects: readonly string[],
): ComponentProps<typeof QuizzDialogs> => ({
  pendingDelete: null,
  setPendingDelete: () => undefined,
  handleDelete: () => undefined,
  bulkDeleteOpen: true,
  busy: false,
  setBulkDeleteOpen: () => undefined,
  selectionCount: selectedSubjects.length,
  selectedSubjects,
  handleBulkDelete: () => undefined,
  pendingDuplicate: null,
  setPendingDuplicate: () => undefined,
  handleDuplicate: () => undefined,
  importOpen: false,
  importError: null,
  chooseFile: vi.fn(),
  importPreview: null,
  setImportTitle: vi.fn(),
  importPreviewId: "quizz-csv-preview",
  confirmImport: () => undefined,
  dismissImportPreview: () => undefined,
})

describe("QuizzDialogs bulk delete viewport", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("limits the same open dialog while delayed names are present", async () => {
    const view = await mount(<QuizzDialogs {...dialogProps([])} />)
    try {
      const dialog = view.doc.querySelector("[role='alertdialog']")
      expect(view.doc.querySelector("[data-bulk-preview]")).toBeNull()
      await view.render(<QuizzDialogs {...dialogProps(subjects)} />)
      expect(dialog?.className).toContain("max-h-dvh")
      expect(dialog?.className).toContain("overflow-y-auto")
      await view.render(<QuizzDialogs {...dialogProps([])} />)
      expect(dialog?.className).not.toContain("max-h-dvh")
      expect(dialog?.className).not.toContain("overflow-y-auto")
    } finally {
      await view.unmount()
    }
  })

  it("caps the open dialog to the viewport", async () => {
    const view = await mount(<QuizzDialogs {...dialogProps(["Nordlicht"])} />)
    try {
      const dialog = view.doc.querySelector("[role='alertdialog']")
      expect(dialog?.className).toContain("console-scroll")
      expect(dialog?.className).toContain("max-h-dvh")
      expect(dialog?.className).toContain("overflow-y-auto")
      const preview = view.doc.querySelector("[data-bulk-preview]")
      expect(preview?.className).toContain("console-scroll")
      expect((preview as { tabIndex?: number } | null)?.tabIndex).toBe(0)
    } finally {
      await view.unmount()
    }
  })
})

describe("QuizzList narrow actions", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("opens without the Popover API and dismisses only on outside presses", async () => {
    const view = await mount(<QuizzList {...listProps()} />, false)
    try {
      await view.becomeNarrow()
      const trigger = shownControls(rowsOf(view.doc)[0]).find(
        (button) => button.getAttribute("aria-haspopup") === "menu",
      )!
      await click(trigger)
      const item = menuItems(view.doc)[0]
      expect(item.parentElement?.parentElement).toBe(view.doc.body)
      expect(view.doc.activeElement).toBe(item)
      const press = (target: DomElement) => flushAct(() => {
        for (const listener of view.pointerDown) listener({ target: target as unknown as EventTarget })
      })
      await press(item)
      await press(trigger)
      expect(menuItems(view.doc)).toHaveLength(4)
      await press(view.doc.body)
      expect(menuItems(view.doc)).toHaveLength(0)
      expect(view.pointerDown.size).toBe(0)
    } finally {
      await view.unmount()
    }
  })

  it("keeps at most two rendered controls and a short overflow label", async () => {
    const longName = "ABCDEFGHIJNordlichterOhneLeerzeichen"
    const view = await mount(<QuizzList {...listProps()} />)
    try {
      await view.becomeNarrow()
      const rows = rowsOf(view.doc)
      expect(rows).toHaveLength(3)
      for (const row of rows) {
        expect(shownControls(row).length).toBeLessThanOrEqual(2)
        expect(shownControls(row).length).toBe(2)
      }

      const active = rows[0]
      if (!active) throw new Error("missing active row")
      const menuButton = shownControls(active).find(
        (button) => button.getAttribute("aria-haspopup") === "menu",
      )
      if (!menuButton) throw new Error("missing menu button")
      await click(menuButton)

      const items = menuItems(view.doc)
      expect(items.map((item) => item.getAttribute("data-testid"))).toEqual([
        "duplicate",
        "export",
        "archive",
        "delete",
      ])
      const duplicate = items[0]
      if (!duplicate) throw new Error("missing duplicate item")
      expect(textOf(duplicate).trim()).toBe("Duplizieren")
      expect(textOf(duplicate)).not.toContain(longName)
      expect(duplicate.getAttribute("title")).toContain(longName)
      const onKeyDown = reactProps(duplicate.parentElement!.parentElement!)
        ?.onKeyDown
      if (typeof onKeyDown !== "function") throw new Error("menu has no keyboard handler")
      await flushAct(() => {
        onKeyDown({ key: "ArrowDown", preventDefault() {} })
      })
      expect(view.doc.activeElement?.getAttribute("data-testid")).toBe("export")
      await flushAct(() => {
        onKeyDown({ key: "Escape", preventDefault() {}, stopPropagation() {} })
      })
      expect(menuItems(view.doc)).toHaveLength(0)
      expect(view.doc.activeElement?.getAttribute("aria-haspopup")).toBe("menu")

      const archived = rows[2]
      if (!archived) throw new Error("missing archived row")
      const archivedMenu = shownControls(archived).find(
        (button) => button.getAttribute("aria-haspopup") === "menu",
      )
      if (!archivedMenu) throw new Error("missing archived menu")
      await click(archivedMenu)
      const archivedItems = menuItems(view.doc).filter((item) =>
        archived.contains(item),
      )
      expect(archivedItems.map((item) => item.getAttribute("data-testid"))).toEqual([
        "export",
        "restore",
        "delete",
      ])
      const exported = archivedItems[0]
      if (!exported) throw new Error("missing export item")
      expect(textOf(exported).trim()).toBe("Exportieren")
      expect(textOf(exported)).not.toContain("ArchiviertesQuizOhneLeerzeichen")
      expect(exported.getAttribute("title")).toContain("ArchiviertesQuizOhneLeerzeichen")
    } finally {
      await view.unmount()
    }
  })

  it("moves focus from a hidden row action to the menu button", async () => {
    const view = await mount(<QuizzList {...listProps()} />)
    try {
      const row = rowsOf(view.doc)[0]
      if (!row) throw new Error("missing row")
      const duplicate = buttonsOf(row).find(
        (button) =>
          button.className.includes("max-sm:hidden") &&
          (button.getAttribute("aria-label") ?? "").includes("duplizieren"),
      )
      if (!duplicate) throw new Error("missing duplicate button")
      duplicate.focus()
      view.doc.activeElement = view.doc.body
      await view.becomeNarrow()
      expect(view.doc.activeElement?.getAttribute("aria-haspopup")).toBe("menu")
    } finally {
      await view.unmount()
    }
  })

  it("disables export and restore while a quiz action is running", async () => {
    const view = await mount(<QuizzList {...listProps()} busy />)
    try {
      const archived = rowsOf(view.doc)[2]
      if (!archived) throw new Error("missing archived row")
      const exportButton = buttonsOf(archived).find((button) =>
        (button.getAttribute("aria-label") ?? "").includes("exportieren"),
      )
      const restore = buttonsOf(archived).find((button) =>
        (button.getAttribute("aria-label") ?? "").includes("Wiederherstellen"),
      )
      if (!exportButton || !restore) throw new Error("missing locked actions")
      expect(reactProps(exportButton)?.disabled).toBe(true)
      expect(reactProps(restore)?.disabled).toBe(true)

      await click(buttonsOf(rowsOf(view.doc)[0]).find(
        (button) => button.getAttribute("aria-haspopup") === "menu",
      )!)
      const exportItem = menuItems(view.doc).find(
        (item) => item.getAttribute("data-testid") === "export",
      )
      expect(reactProps(exportItem!)?.disabled).toBe(true)
    } finally {
      await view.unmount()
    }
  })

  it("keeps duplicate inline and restore inline while the list is wide", async () => {
    const view = await mount(<QuizzList {...listProps()} />)
    try {
      const rows = rowsOf(view.doc)
      const active = rows[0]
      const archived = rows[2]
      if (!active || !archived) throw new Error("missing row")
      const activeMenu = buttonsOf(active).find(
        (button) => button.getAttribute("aria-haspopup") === "menu",
      )
      if (!activeMenu) throw new Error("missing menu")
      await click(activeMenu)
      expect(menuItems(view.doc).map((item) => item.getAttribute("data-testid"))).toEqual([
        "export",
        "archive",
        "delete",
      ])
      expect(
        buttonsOf(active).some(
          (button) =>
            button.className.includes("max-sm:hidden") &&
            (button.getAttribute("aria-label") ?? "").includes("duplizieren"),
        ),
      ).toBe(true)

      const archivedMenu = buttonsOf(archived).find(
        (button) => button.getAttribute("aria-haspopup") === "menu",
      )
      if (!archivedMenu) throw new Error("missing archived menu")
      await click(archivedMenu)
      const archivedItems = menuItems(view.doc).filter((item) => archived.contains(item))
      expect(archivedItems.map((item) => item.getAttribute("data-testid"))).toEqual([
        "delete",
      ])
      const inline = buttonsOf(archived).filter(
        (button) => button.getAttribute("role") !== "menuitem",
      )
      expect(inline.some((button) => (button.getAttribute("aria-label") ?? "").includes("exportieren"))).toBe(true)
      expect(inline.some((button) => button.getAttribute("aria-label") === "Wiederherstellen")).toBe(true)
    } finally {
      await view.unmount()
    }
  })
})
