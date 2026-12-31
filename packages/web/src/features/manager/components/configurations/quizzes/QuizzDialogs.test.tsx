import { EVENTS } from "@razzoozle/common/constants"
import type { QuizzMeta } from "@razzoozle/common/types/game"
import commonDe from "@razzoozle/web/locales/de/common.json"
import errorsDe from "@razzoozle/web/locales/de/errors.json"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"
import managerEn from "@razzoozle/web/locales/en/manager.json"
import managerEs from "@razzoozle/web/locales/es/manager.json"
import managerFr from "@razzoozle/web/locales/fr/manager.json"
import managerIt from "@razzoozle/web/locales/it/manager.json"
import managerZh from "@razzoozle/web/locales/zh/manager.json"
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

import { prepareCsvImport, prepareJsonImport } from "./importQuizzFile"
import QuizzDialogs, { IMPORT_FIX_LIMIT } from "./QuizzDialogs"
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

vi.mock("@radix-ui/react-alert-dialog", () => ({
  Root: ({ open, children }: { open: boolean; children: ReactNode }) => open ? children : null,
  Portal: ({ children }: { children: ReactNode }) => children,
  Overlay: () => null,
  Content: ({ children, className }: { children: ReactNode; className: string }) => (
    <div role="alertdialog" className={className}>{children}</div>
  ),
  Title: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  Description: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Cancel: ({ children }: { children: ReactNode }) => children,
  Action: ({ children }: { children: ReactNode }) => children,
}))

let lastDialogOnOpenChange: ((open: boolean) => void) | undefined

vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({
    open,
    onOpenChange,
    title,
    contentId,
    children,
    footer,
  }: {
    open: boolean
    onOpenChange?: (open: boolean) => void
    title: ReactNode
    contentId?: string
    children: ReactNode
    footer?: ReactNode
  }) => {
    lastDialogOnOpenChange = onOpenChange
    return open ? <div role="dialog" id={contentId}><h2>{title}</h2>{children}{footer}</div> : null
  },
}))

const emit = vi.fn()
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit }, isConnected: true }),
  useEvent: () => undefined,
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

const dialogI18n = async (language = "de", manager: Record<string, unknown> = managerDe) => {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    fallbackLng: false,
    ns: ["manager", "common", "quizz", "errors"],
    resources: { [language]: { manager, common: commonDe, quizz: quizzDe, errors: errorsDe } },
    interpolation: { escapeValue: false },
  })
  return i18n
}

const renderDialog = async (
  selectedSubjects: readonly string[],
  overrides?: Partial<ComponentProps<typeof QuizzDialogs>>,
  i18nPromise = dialogI18n(),
) => {
  const i18n = await i18nPromise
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
      <QuizzDialogs {...props} {...overrides} />
    </I18nextProvider>,
  )
}

it("asks a question before deleting one quiz or several quizzes", async () => {
  const html = await renderDialog(subjects, { pendingDelete: quiz("one", "Nordlicht") })
  expect(html).toContain("<h2>Quiz löschen?</h2>")
  expect(html).toContain("<h2>Ausgewählte Quiz löschen?</h2>")
})

it.each([
  ["de", managerDe, "Quiz duplizieren?"],
  ["en", managerEn, "Duplicate quiz?"],
  ["es", managerEs, "¿Duplicar quiz?"],
  ["fr", managerFr, "Dupliquer le quiz ?"],
  ["it", managerIt, "Duplicare il quiz?"],
  ["zh", managerZh, "复制测验？"],
] as const)("asks a question before duplicating a quiz in %s", async (language, manager, title) => {
  const html = await renderDialog([], {
    bulkDeleteOpen: false,
    pendingDuplicate: quiz("one", "Nordlicht"),
  }, dialogI18n(language, manager))
  expect(html).toContain(`<h2>${title}</h2>`)
})

describe("QuizzDialogs bulk delete", () => {
  it("names all seven quizzes, including filtered selections", async () => {
    const html = await renderDialog(subjects, { hiddenCount: 2 })
    for (const title of subjects) expect(html).toContain(title)
    expect(html).toContain("2 ausgeblendet")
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
  const doc = createDomDocument() as HostDoc & { compatMode?: string }
  doc.compatMode = "CSS1Compat"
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
  const i18n = await dialogI18n()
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
  quizzes: [...subjects.map((subject, index) => quiz(`q${index}`, subject)),
    { ...quiz("arch", "ArchiviertesQuizOhneLeerzeichen"), archived: true }],
  selected: null,
  onSelect: vi.fn(),
  onEdit: vi.fn(),
  capture: vi.fn(),
  busy: false,
  handleExport: () => undefined,
  handleArchived: () => undefined,
  setPendingDelete: () => undefined,
  setPendingDuplicate: () => undefined,
  labels: [],
})

const rowsOf = (doc: HostDoc) => {
  const rows: HostNode[] = []
  walkElements(doc.body, (element) => {
    if (
      element.className.includes("workspace-row")
    ) {
      rows.push(element)
    }
  })
  return rows
}

const buttonsOf = (element: DomElement) => {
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
      expect(view.doc.querySelector("[data-bulk-preview]")).toBeNull()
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

  it("selects by ID and keeps the edit shortcut and menu separate from play", async () => {
    const props = listProps(["Alpen"])
    const view = await mount(<QuizzList {...props} />)
    try {
      const buttons = buttonsOf(rowsOf(view.doc)[0])
      await click(buttons.find((button) => button.getAttribute("aria-label") === "«Alpen» bearbeiten")!)
      expect(props.onEdit).toHaveBeenCalledExactlyOnceWith("q0")
      expect(props.onSelect).not.toHaveBeenCalled()
      await click(buttons.find(b => b.getAttribute("data-testid") === "quizz-row-q0")!)
      await view.becomeNarrow()
      await click(shownControls(rowsOf(view.doc)[0]).find(b => b.getAttribute("aria-haspopup") === "menu")!)
      await click(menuItems(view.doc).find(item => item.getAttribute("data-testid") === "edit")!)
      expect(props.onEdit).toHaveBeenCalledTimes(2)
      expect(props.onSelect).toHaveBeenCalledExactlyOnceWith("q0")
      expect(emit.mock.calls.map(([event]) => event)).not.toContain(EVENTS.GAME.CREATE)
    } finally {
      await view.unmount()
    }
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
      expect(menuItems(view.doc)).toHaveLength(5)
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
        "edit",
        "duplicate",
        "export",
        "archive",
        "delete",
      ])
      expect(textOf(items[0])).toBe("Bearbeiten")
      const duplicate = items[1]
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
      expect(view.doc.activeElement).toBe(duplicate)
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
        "restore",
        "edit",
        "export",
        "delete",
      ])
      const exported = archivedItems[2]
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
          (button.getAttribute("aria-label") ?? "").includes("bearbeiten"),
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
      await click(buttonsOf(archived).find(b => b.getAttribute("aria-haspopup") === "menu")!)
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

  it("keeps edit inline and restore inline while the list is wide", async () => {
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
        "edit",
        "duplicate",
        "export",
        "archive",
        "delete",
      ])
      expect(
        buttonsOf(active).some(
          (button) =>
            button.className.includes("max-sm:hidden") &&
            (button.getAttribute("aria-label") ?? "").includes("bearbeiten"),
        ),
      ).toBe(true)

      const archivedMenu = buttonsOf(archived).find(
        (button) => button.getAttribute("aria-haspopup") === "menu",
      )
      if (!archivedMenu) throw new Error("missing archived menu")
      await click(archivedMenu)
      const archivedItems = menuItems(view.doc).filter((item) => archived.contains(item))
      expect(archivedItems.map((item) => item.getAttribute("data-testid"))).toEqual([
        "restore",
        "edit",
        "export",
        "delete",
      ])
      const inline = buttonsOf(archived).filter(
        (button) => button.getAttribute("role") !== "menuitem",
      )
      expect(inline.some((button) => (button.getAttribute("aria-label") ?? "").includes("exportieren"))).toBe(false)
      expect(inline.some((button) => button.getAttribute("aria-label")?.startsWith("Wiederherstellen"))).toBe(true)
    } finally {
      await view.unmount()
    }
  })
})

const inputsOf = (doc: HostDoc) => {
  const items: HostNode[] = []
  walkElements(doc.body, (element) => {
    if (element.tagName === "INPUT" || element.tagName === "TEXTAREA") items.push(element)
  })
  return items
}

const changeInput = async (input: HostNode, value: string) => {
  const onChange = reactProps(input)?.onChange
  if (typeof onChange !== "function") throw new Error("input has no onChange")
  await flushAct(() => {
    onChange({ target: { value } })
  })
}

const toggleCheckbox = async (checkbox: HostNode) => {
  const onChange = reactProps(checkbox)?.onChange
  if (typeof onChange !== "function") throw new Error("checkbox has no onChange")
  await flushAct(() => {
    onChange({ target: { checked: !reactProps(checkbox)?.checked } })
  })
}

const isCheckbox = (input: HostNode) =>
  (input as { type?: string }).type === "checkbox" || input.getAttribute("type") === "checkbox"

const textInputs = (doc: HostDoc) => inputsOf(doc).filter((input) => !isCheckbox(input))

const checkboxes = (doc: HostDoc) => inputsOf(doc).filter(isCheckbox)

const importDialogProps = (
  csv: string,
  overrides?: Partial<ComponentProps<typeof QuizzDialogs>>,
): ComponentProps<typeof QuizzDialogs> => ({
  ...dialogProps([]),
  bulkDeleteOpen: false,
  importOpen: true,
  importPreview: prepareCsvImport("Probe", csv),
  ...overrides,
})

describe("QuizzDialogs CSV row correction", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("ambiguous_number_is_fixed_by_ticking", async () => {
    const confirmImport = vi.fn()
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("Frage;Antwort 1;Antwort 2;Richtig\n1 + 1?;2;1;1", { confirmImport })}
      />,
    )
    try {
      expect(textOf(view.doc.body)).toContain(managerDe.quizz.csv.ambiguousCorrectAnswer)
      const boxes = checkboxes(view.doc)
      expect(boxes).toHaveLength(4)
      expect(boxes.map((box) => Boolean(reactProps(box)?.checked))).toEqual([false, false, false, false])

      await toggleCheckbox(boxes[1]!)
      expect(textOf(view.doc.body)).toContain("Zeile 2 stimmt jetzt")
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      await click(confirm)
      expect(confirmImport).toHaveBeenCalledWith([
        expect.objectContaining({ type: "choice", answers: ["2", "1"], solutions: [1] }),
      ])
    } finally {
      await view.unmount()
    }
  })

  it("two_ticks_make_multiple_select", async () => {
    const confirmImport = vi.fn()
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("Frage;Antwort 1;Antwort 2;Antwort 3;Richtig\nWelche?;A;B;C;9", { confirmImport })}
      />,
    )
    try {
      const boxes = checkboxes(view.doc)
      await toggleCheckbox(boxes[0]!)
      await toggleCheckbox(boxes[1]!)
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      await click(confirm)
      expect(confirmImport).toHaveBeenCalledWith([
        expect.objectContaining({ type: "multiple-select", answers: ["A", "B", "C"], solutions: [0, 1] }),
      ])
    } finally {
      await view.unmount()
    }
  })

  it("row_type_survives_the_fix", async () => {
    const confirmImport = vi.fn()
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("Frage;Antwort 1;Antwort 2;Richtig;Zeit;type\nErde rund?;Wahr;Falsch;1;500;boolean", { confirmImport })}
      />,
    )
    try {
      expect(textOf(view.doc.body)).toContain(errorsDe.quizz.timeRange)
      const fields = textInputs(view.doc)
      const timeInput = fields.at(-1)!
      expect(reactProps(timeInput)?.value).toBe("500")
      await changeInput(timeInput, "20")
      expect(textOf(view.doc.body)).toContain("Zeile 2 stimmt jetzt")
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      await click(confirm)
      expect(confirmImport).toHaveBeenCalledWith([
        expect.objectContaining({ type: "boolean", answers: ["Wahr", "Falsch"], solutions: [0], time: 20 }),
      ])
    } finally {
      await view.unmount()
    }
  })

  it("pre-ticks the first checkbox for correctIndex 0,9 and puts the reason under the checkboxes", async () => {
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("question,answer1,answer2,correctIndex\nWelche?,A,B,\"0,9\"")}
      />,
    )
    try {
      const boxes = checkboxes(view.doc)
      expect(boxes.map((box) => Boolean(reactProps(box)?.checked))).toEqual([true, false, false, false])
      const rowSection = view.doc.querySelector("[data-testid='import-fix-line-2']")!
      const rowText = textOf(rowSection)
      expect(rowText).toContain(managerDe.quizz.csv.invalidCorrectIndex)
      const lastCheckboxText = rowText.lastIndexOf(managerDe.quizz.csv.markCorrect)
      const errorPos = rowText.indexOf(managerDe.quizz.csv.invalidCorrectIndex)
      const timeLabelPos = rowText.lastIndexOf(quizzDe.question.config.timings)
      expect(errorPos).toBeGreaterThan(lastCheckboxText)
      expect(errorPos).toBeLessThan(timeLabelPos)
    } finally {
      await view.unmount()
    }
  })

  it("only_row_becomes_valid", async () => {
    const confirmImport = vi.fn()
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("Frage;Antwort 1;Antwort 2;Richtig\nEinzige?;Ja;Nein;5", { confirmImport })}
      />,
    )
    try {
      const bodyText = textOf(view.doc.body)
      expect(bodyText).toContain("1 Zeile braucht eine Korrektur")
      expect(bodyText).toContain("1 Zeile wird nicht importiert")
      const confirm = () => buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      expect(textOf(confirm())).toBe("0 Fragen importieren")
      expect(reactProps(confirm())?.disabled).toBe(true)

      await toggleCheckbox(checkboxes(view.doc)[1]!)
      expect(textOf(view.doc.body)).toContain("Zeile 2 stimmt jetzt")
      expect(textOf(view.doc.body)).not.toContain("wird nicht importiert")
      expect(textOf(confirm())).toBe("1 Frage importieren")
      expect(reactProps(confirm())?.disabled).toBe(false)

      await click(confirm())
      expect(confirmImport).toHaveBeenCalledWith([
        expect.objectContaining({ question: "Einzige?", solutions: [1] }),
      ])
    } finally {
      await view.unmount()
    }
  })

  it("merges fixed rows by source line, keeps unfixable errors, and preserves edits across title changes", async () => {
    const confirmImport = vi.fn()
    const preview = prepareCsvImport(
      "Reihe",
      [
        "Frage;Antwort 1;Antwort 2;Richtig",
        "Erste?;A;B;1",
        "Zweite?;A;B;5",
        "Dritte?;A;B;2",
        '"Offen?;A;B;1',
      ].join("\n"),
    )
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("", { importPreview: preview, confirmImport })}
      />,
    )
    try {
      expect(textOf(view.doc.body)).toContain(managerDe.quizz.csv.unclosedQuote)
      expect(textOf(view.doc.body)).toContain("2 Zeilen werden nicht importiert")
      await toggleCheckbox(checkboxes(view.doc)[0]!)
      expect(textOf(view.doc.body)).toContain("Zeile 3 stimmt jetzt")
      expect(textOf(view.doc.body)).toContain("1 Zeile wird nicht importiert")

      await view.render(
        <QuizzDialogs
          {...importDialogProps("", {
            importPreview: { ...preview, subject: "Neuer Titel" },
            confirmImport,
          })}
        />,
      )
      expect(textOf(view.doc.body)).toContain("Zeile 3 stimmt jetzt")
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      expect(textOf(confirm)).toBe("3 Fragen importieren")
      await click(confirm)
      expect(confirmImport).toHaveBeenCalledWith([
        expect.objectContaining({ question: "Erste?" }),
        expect.objectContaining({ question: "Zweite?", solutions: [0] }),
        expect.objectContaining({ question: "Dritte?" }),
      ])
    } finally {
      await view.unmount()
    }
  })

  it("keeps raw formula markup in fix fields and renders KaTeX in the preview list below", async () => {
    const formula = String.raw`\(\frac{3}{4}\)`
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps(`Frage;Antwort 1;Antwort 2;Richtig\nBerechne ${formula};5$;${formula};1,7`)}
      />,
    )
    try {
      const fields = textInputs(view.doc)
      expect(fields.some((input) => reactProps(input)?.value === `Berechne ${formula}`)).toBe(true)
      expect(fields.some((input) => reactProps(input)?.value === formula)).toBe(true)
      await toggleCheckbox(checkboxes(view.doc)[1]!)
      await vi.dynamicImportSettled()
      const katexNodes: HostNode[] = []
      walkElements(view.doc.body, (element) => {
        if (element.className === "katex") katexNodes.push(element)
      })
      expect(katexNodes.length).toBeGreaterThanOrEqual(2)
    } finally {
      await view.unmount()
    }
  })

  it("focuses the affected field in the first row to fix and keeps focus when editing the title", async () => {
    const preview = prepareCsvImport(
      "Fokus",
      "Frage;Antwort 1;Antwort 2;Richtig\n;Ja;Nein;1\nZweite?;Ja;Nein;5",
    )
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("", { importPreview: preview })}
      />,
    )
    try {
      const fields = textInputs(view.doc)
      // fields[0] = quiz title, fields[1] = line 2 question (affected field!)
      expect(view.doc.activeElement).toBe(fields[1])

      fields[0]!.focus()
      await view.render(
        <QuizzDialogs
          {...importDialogProps("", { importPreview: { ...preview, subject: "Geändert" } })}
        />,
      )
      expect(view.doc.activeElement).toBe(fields[0])
    } finally {
      await view.unmount()
    }
  })

  it("keeps the pre-ticked answer C when filling an empty middle answer with Richtig=02 and invalid time", async () => {
    const confirmImport = vi.fn()
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("Frage;Antwort 1;Antwort 2;Antwort 3;Antwort 4;Richtig;Zeit\nLücke?;A;;C;;02;500", {
          confirmImport,
        })}
      />,
    )
    try {
      expect(checkboxes(view.doc).map((box) => Boolean(reactProps(box)?.checked))).toEqual([
        false,
        false,
        true,
        false,
      ])
      const fields = textInputs(view.doc)
      // fields: [0]=title, [1]=question, [2..5]=answers 1..4, [6]=time
      await changeInput(fields[3]!, "B")
      expect(checkboxes(view.doc).map((box) => Boolean(reactProps(box)?.checked))).toEqual([
        false,
        false,
        true,
        false,
      ])
      await changeInput(fields[6]!, "20")
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      await click(confirm)
      expect(confirmImport).toHaveBeenCalledWith([
        expect.objectContaining({
          type: "choice",
          answers: ["A", "B", "C"],
          solutions: [2],
          time: 20,
        }),
      ])
    } finally {
      await view.unmount()
    }
  })

  it("keeps a bound answer ticked across clearing and retyping its text", async () => {
    const confirmImport = vi.fn()
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("Frage;Antwort 1;Antwort 2;Antwort 3;Richtig;Zeit\nTest?;A;B;C;3;500", {
          confirmImport,
        })}
      />,
    )
    try {
      const fields = textInputs(view.doc)
      // Clear answer 3 ("C"), then type "D", then fix time
      await changeInput(fields[4]!, "")
      expect(checkboxes(view.doc).map((box) => Boolean(reactProps(box)?.checked))).toEqual([
        false,
        false,
        true,
        false,
      ])
      await changeInput(fields[4]!, "D")
      expect(checkboxes(view.doc).map((box) => Boolean(reactProps(box)?.checked))).toEqual([
        false,
        false,
        true,
        false,
      ])
      await changeInput(fields[6]!, "20")
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      await click(confirm)
      expect(confirmImport).toHaveBeenCalledWith([
        expect.objectContaining({ answers: ["A", "B", "D"], solutions: [2], time: 20 }),
      ])
    } finally {
      await view.unmount()
    }
  })

  it("uses multiline textareas for question and answers and renders flat divided rows", async () => {
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps('Frage;Antwort 1;Antwort 2;Richtig\n"Zeile 1\nZeile 2";"Antwort\nA";Nein;5')}
      />,
    )
    try {
      const fields = textInputs(view.doc)
      // question and all four answers are <textarea>, while title and time stay <input>
      expect(fields[1]!.tagName).toBe("TEXTAREA")
      expect(fields[2]!.tagName).toBe("TEXTAREA")
      expect(fields[3]!.tagName).toBe("TEXTAREA")
      expect(fields[4]!.tagName).toBe("TEXTAREA")
      expect(fields[5]!.tagName).toBe("TEXTAREA")
      const rowSection = view.doc.querySelector("[data-testid='import-fix-line-2']")!
      expect(rowSection.className).not.toContain("rounded-theme")
      expect(rowSection.className).not.toContain("bg-surface-2")
      expect(rowSection.parentElement?.className).toContain("divide-line")
    } finally {
      await view.unmount()
    }
  })

  it("shows CSV preview with skipped error, left-out count and disabled import when only unfixable rows exist", async () => {
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps('Frage;Antwort 1;Antwort 2;Richtig\n"Offen?;Ja;Nein;1')}
      />,
    )
    try {
      const bodyText = textOf(view.doc.body)
      expect(bodyText).toContain(managerDe.quizz.csv.unclosedQuote)
      expect(bodyText).toContain("1 Zeile wird nicht importiert")
      expect(view.doc.querySelector("[id='quiz-import-title']")).not.toBeNull()
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      expect(textOf(confirm)).toBe("0 Fragen importieren")
      expect(reactProps(confirm)?.disabled).toBe(true)
    } finally {
      await view.unmount()
    }
  })

  it("renders formulas with KaTeX in wrong answers as well as in question and right answers", async () => {
    const wrongFormula = String.raw`\(\frac{1}{2}\)`
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps(`Frage;Antwort 1;Antwort 2;Richtig\nWahl?;Richtig;${wrongFormula};1`)}
      />,
    )
    try {
      await vi.dynamicImportSettled()
      const katexNodes: HostNode[] = []
      walkElements(view.doc.body, (element) => {
        if (element.className === "katex") katexNodes.push(element)
      })
      expect(katexNodes).toHaveLength(1)
    } finally {
      await view.unmount()
    }
  })

  it("locks title, fix rows, checkboxes, and abort paths while saving and unlocks them on error", async () => {
    const dismissImportPreview = vi.fn()
    const baseProps = importDialogProps("Frage;Antwort 1;Antwort 2;Richtig\nTest?;A;B;5", {
      dismissImportPreview,
    })
    const view = await mount(<QuizzDialogs {...baseProps} />)
    try {
      const fields = textInputs(view.doc)
      await changeInput(fields[1]!, "Geänderte Frage?")
      await toggleCheckbox(checkboxes(view.doc)[0]!)

      await view.render(<QuizzDialogs {...baseProps} importSaving />)
      for (const field of textInputs(view.doc)) {
        expect(reactProps(field)?.disabled).toBe(true)
      }
      for (const box of checkboxes(view.doc)) {
        expect(reactProps(box)?.disabled).toBe(true)
      }
      const cancel = buttonsOf(view.doc.body).find((button) => textOf(button) === "Abbrechen")!
      const otherFile = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-other-file",
      )!
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      expect(reactProps(cancel)?.disabled).toBe(true)
      expect(reactProps(otherFile)?.disabled).toBe(true)
      expect(reactProps(confirm)?.disabled).toBe(true)

      lastDialogOnOpenChange?.(false)
      expect(dismissImportPreview).not.toHaveBeenCalled()

      await view.render(<QuizzDialogs {...baseProps} importSaving={false} />)
      for (const field of textInputs(view.doc)) {
        expect(reactProps(field)?.disabled).toBeFalsy()
      }
      for (const box of checkboxes(view.doc)) {
        expect(reactProps(box)?.disabled).toBeFalsy()
      }
      expect(reactProps(cancel)?.disabled).toBeFalsy()
      expect(reactProps(otherFile)?.disabled).toBeFalsy()
      expect(reactProps(confirm)?.disabled).toBeFalsy()
      expect(reactProps(textInputs(view.doc)[1]!)?.value).toBe("Geänderte Frage?")
      expect(Boolean(reactProps(checkboxes(view.doc)[0]!)?.checked)).toBe(true)

      await click(cancel)
      const discard = buttonsOf(view.doc.body).find((button) => textOf(button) === managerDe.editor.discard)!
      await click(discard)
      expect(dismissImportPreview).toHaveBeenCalledOnce()
    } finally {
      await view.unmount()
    }
  })

  it("asks before corrected rows or a typed title are thrown away", async () => {
    const chooseFile = vi.fn()
    const dismissImportPreview = vi.fn()
    const props = importDialogProps("Frage;Antwort 1;Antwort 2;Richtig\nTest?;A;B;5", {
      chooseFile,
      dismissImportPreview,
    })
    const view = await mount(<QuizzDialogs {...props} />)
    const named = (text: string) => buttonsOf(view.doc.body).find((button) => textOf(button) === text)!
    const question = () => view.doc.querySelector("[role='alertdialog']")
    const leaveBeside = () => flushAct(() => lastDialogOnOpenChange?.(false))
    const cancel = () => click(named("Abbrechen"))
    const otherFile = () => click(named(managerDe.quizz.csv.otherFile))
    const ways = [
      [leaveBeside, dismissImportPreview],
      [cancel, dismissImportPreview],
      [otherFile, chooseFile],
    ] as const
    try {
      for (const [leave, done] of ways) {
        done.mockClear()
        await leave()
        expect(question()).toBeNull()
        expect(done).toHaveBeenCalledOnce()
      }

      const expectQuestion = async () => {
        for (const [leave, done] of ways) {
          done.mockClear()
          await leave()
          expect(textOf(question())).toContain(managerDe.editor.leaveTitle)
          expect(done).not.toHaveBeenCalled()
          await click(named(managerDe.editor.discard))
          expect(done).toHaveBeenCalledOnce()
          expect(question()).toBeNull()
        }
      }
      const importPreview = { ...props.importPreview!, subject: "Eigener Titel" }
      await view.render(<QuizzDialogs {...props} importPreview={importPreview} />)
      await expectQuestion()

      await view.render(<QuizzDialogs {...props} />)
      await toggleCheckbox(checkboxes(view.doc)[0]!)
      await expectQuestion()

      // The next file starts without changes of its own.
      await view.render(<QuizzDialogs {...props} importPreview={prepareCsvImport("Neu", "Frage;Antwort 1;Antwort 2;Richtig\nTest?;A;B;5")} />)
      dismissImportPreview.mockClear()
      await leaveBeside()
      expect(question()).toBeNull()
      expect(dismissImportPreview).toHaveBeenCalledOnce()
    } finally {
      await view.unmount()
    }
  })

  it("disables import and file selection while reading a replacement file", async () => {
    const dismissImportPreview = vi.fn()
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps("Frage;Antwort 1;Antwort 2;Richtig\nA?;Ja;Nein;1", {
          importReading: true,
          dismissImportPreview,
        })}
      />,
    )
    try {
      const otherFile = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-other-file",
      )!
      const cancel = buttonsOf(view.doc.body).find((button) => textOf(button) === "Abbrechen")!
      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      expect(reactProps(otherFile)?.disabled).toBe(true)
      expect(reactProps(confirm)?.disabled).toBe(true)
      expect(reactProps(cancel)?.disabled).toBeFalsy()

      lastDialogOnOpenChange?.(false)
      expect(dismissImportPreview).toHaveBeenCalledOnce()
    } finally {
      await view.unmount()
    }
  })

  const fixableCsv = (count: number) => [
    "Frage;Antwort 1;Antwort 2;Richtig",
    ...Array.from({ length: count }, (_, index) => `Frage ${index + 1}?;Ja;Nein;5`),
  ].join("\n")

  const fixRowLines = (body: Parameters<typeof walkElements>[0]) => {
    const found: string[] = []
    walkElements(body, (element) => {
      const testId = element.getAttribute("data-testid")
      if (testId?.startsWith("import-fix-line-")) found.push(testId.slice("import-fix-line-".length))
    })
    return found
  }

  it("shows at most 50 rows to correct and moves the next one up", async () => {
    const confirmImport = vi.fn()
    const view = await mount(<QuizzDialogs {...importDialogProps(fixableCsv(53), { confirmImport })} />)
    try {
      expect(fixRowLines(view.doc.body)).toHaveLength(IMPORT_FIX_LIMIT)
      expect(textOf(view.doc.body)).toContain("und 3 weitere")

      await toggleCheckbox(checkboxes(view.doc)[0]!)

      // The corrected row stays in place; row 51 of the file joins the open ones.
      expect(textOf(view.doc.body)).toContain("Zeile 2 stimmt jetzt")
      expect(fixRowLines(view.doc.body)).toHaveLength(IMPORT_FIX_LIMIT + 1)
      expect(fixRowLines(view.doc.body)).toContain("52")
      expect(textOf(view.doc.body)).toContain("und 2 weitere")

      const confirm = buttonsOf(view.doc.body).find(
        (button) => button.getAttribute("data-testid") === "quizz-csv-confirm",
      )!
      await click(confirm)
      expect(confirmImport).toHaveBeenCalledWith([
        expect.objectContaining({ question: "Frage 1?", solutions: [0] }),
      ])
    } finally {
      await view.unmount()
    }
  })

  it("keeps DOM bounded when a CSV has 50000 fixable rows", async () => {
    const view = await mount(<QuizzDialogs {...importDialogProps(fixableCsv(50_000))} />)
    try {
      expect(fixRowLines(view.doc.body)).toHaveLength(IMPORT_FIX_LIMIT)
      expect(textOf(view.doc.body)).toContain("und 49950 weitere")
      expect(inputsOf(view.doc).length).toBeLessThanOrEqual(1 + IMPORT_FIX_LIMIT * 10)
    } finally {
      await view.unmount()
    }
  }, 30_000)

  it("keeps readable question texts alongside errors when JSON validation fails", async () => {
    const preview = prepareJsonImport(
      "Geo",
      JSON.stringify(
        {
          subject: "Geo",
          questions: [
            { question: "Erste lesbare Frage?", answers: ["A", "B"], solutions: [0] },
            { question: String.raw`Zweite Frage mit \(\frac{3}{4}\)?`, type: "unknown" },
          ],
        },
        null,
        2,
      ),
    )
    expect(preview.quizz).toBeNull()
    const view = await mount(
      <QuizzDialogs
        {...dialogProps([])}
        bulkDeleteOpen={false}
        importOpen
        importPreview={preview}
      />,
    )
    try {
      await vi.dynamicImportSettled()
      const bodyText = textOf(view.doc.body)
      expect(bodyText).toContain("Fehler in der Datei")
      expect(bodyText).toContain("Der Fragetyp ist ungültig")
      expect(bodyText).toContain("2 Fragen")
      expect(bodyText).toContain("Erste lesbare Frage?")
      expect(bodyText).toContain("Zweite Frage mit")
      expect(buttonsOf(view.doc.body).some((button) => textOf(button) === "Datei wählen")).toBe(true)
    } finally {
      await view.unmount()
    }
  })

  it("makes the questions preview scroll container focusable and labelled by its heading", async () => {
    const view = await mount(
      <QuizzDialogs
        {...importDialogProps(
          String.raw`Frage;Antwort 1;Antwort 2;Richtig
\(\frac{a+b+c+d+e}{f+g+h+i+j}\);Ja;Nein;1`,
        )}
      />,
    )
    try {
      const region = view.doc.querySelector("[aria-labelledby='quiz-import-questions']")
      expect(region?.getAttribute("role")).toBe("region")
      expect((region as { tabIndex?: number } | null)?.tabIndex).toBe(0)
      expect(region?.className).toContain("overflow-x-auto")
      expect(region?.className).toContain("focus-visible:-outline-offset-2")
    } finally {
      await view.unmount()
    }
  })
})
