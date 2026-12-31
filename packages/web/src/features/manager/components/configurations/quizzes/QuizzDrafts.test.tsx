import type { QuizzMeta } from "@razzoozle/common/types/game"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { draftKey, storeDraft } from "@razzoozle/web/features/quizz/drafts"
import commonDe from "@razzoozle/web/locales/de/common.json"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"
import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  toastError: vi.fn(),
  quizz: [] as QuizzMeta[],
  navigate: vi.fn(),
  alertChange: ((_open: boolean) => {}) as (_open: boolean) => void,
}))

vi.mock("react-hot-toast", () => ({
  default: { error: mocks.toastError, success: vi.fn() },
}))

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useRouter: () => ({ subscribe: vi.fn() }),
  useSearch: () => ({}),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn() }, isConnected: true }),
  useEvent: () => undefined,
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ quizz: mocks.quizz, klassenEnabled: false }),
}))

vi.mock("@razzoozle/web/features/manager/components/configurations/labels/useLabelManager", () => ({
  useLabelManager: () => ({ labels: [] }),
}))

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

vi.mock("@radix-ui/react-alert-dialog", async () => {
  const { cloneElement, isValidElement } = await import("react")
  return {
    Root: ({ open, onOpenChange, children }: { open: boolean; onOpenChange?: (open: boolean) => void; children: ReactNode }) => {
      mocks.alertChange = onOpenChange ?? (() => undefined)
      return open ? children : null
    },
    Portal: ({ children }: { children: ReactNode }) => children,
    Overlay: () => null,
    Content: ({ children, className }: { children: ReactNode; className?: string }) => (
      <div role="alertdialog" className={className}>{children}</div>
    ),
    Title: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
    Description: ({ children }: { children: ReactNode }) => <p>{children}</p>,
    Cancel: ({ children }: { children: ReactNode }) =>
      isValidElement<{ onClick?: () => void }>(children)
        ? cloneElement(children, { onClick: () => mocks.alertChange(false) })
        : children,
    Action: ({ children }: { children: ReactNode }) => children,
  }
})

vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/manager/components/templates/TemplatePickerDialog", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/manager/components/templates/TemplateMetaDialog", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/components/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/components/ui")>()),
  ActionFooterCompact: () => null,
}))

// The node DOM has no layout, focus traversal or portal host. managerBounds exercises these in Chromium.
vi.mock("../../console/workspace/WorkspaceSplit", () => ({
  WorkspaceSplit: ({ children, detail }: { children: () => ReactNode; detail: ReactNode }) => <>{children()}{detail}</>,
}))
vi.mock("../../console/workspace/WorkspaceList", () => ({
  WorkspaceList: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("../play/OptionsDialog", () => ({ OptionsDialog: () => null }))
vi.mock("../play/StartSheet", () => ({ StartSheet: () => null }))
import ConfigSelectQuizz from "../ConfigSelectQuizz"
import { formatDraftDate } from "./QuizzDrafts"

type HostNode = DomElement & {
  focus: () => void
  parentElement: HostNode | null
  closest: (selector: string) => HostNode | null
  contains: (node: unknown) => boolean
  querySelectorAll: (selector: string) => HostNode[]
  isConnected: boolean
}

const selectorMatches = (element: DomElement, selector: string) => {
  if (selector.includes("menuitem")) {
    return element.getAttribute("role") === "menuitem" && !element.hasAttribute("disabled")
  }
  const attr = /^\[([^=\]]+)=([^\]]+)\]$/.exec(selector)
  if (attr) return element.getAttribute(attr[1]) === attr[2]
  return element.tagName === selector.toUpperCase()
}

const walk = (node: unknown, visit: (el: HostNode) => void) => {
  if (!node || typeof node !== "object" || !("tagName" in node)) return
  const el = node as HostNode
  visit(el)
  for (const child of el.children) walk(child, visit)
}

const propsOf = (el: HostNode) => {
  const key = Object.keys(el).find((name) => name.startsWith("__reactProps$"))
  return key ? (Reflect.get(el, key) as Record<string, unknown>) : undefined
}

const textOf = (node: unknown): string => {
  if (!node || typeof node !== "object") return ""
  const el = node as { nodeType?: number; nodeValue?: string; textContent?: unknown; children?: unknown[] }
  if (el.nodeType === 3) return el.nodeValue ?? ""
  const nested = (el.children ?? []).map(textOf).join("")
  if (nested) return nested
  return typeof el.textContent === "string" ? el.textContent : ""
}

const installStorage = () => {
  const items = new Map<string, string>()
  const storage = {
    get length() { return items.size },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value) },
    removeItem: (key: string) => { items.delete(key) },
  }
  vi.stubGlobal("localStorage", storage)
  return items
}

const mountConfig = async () => {
  const doc = createDomDocument()
  const storageListeners = new Set<(event: { key?: string | null }) => void>()
  const baseCreate = doc.createElement.bind(doc)
  const enrich = (node: DomElement): HostNode => {
    const host = node as HostNode
    host.isConnected = true
    host.focus = () => { doc.activeElement = host }
    host.closest = (selector) => {
      let current: DomElement | null = host
      while (current) {
        if (selectorMatches(current, selector)) return current as HostNode
        current = current.parentNode
      }
      return null
    }
    host.contains = (target) => {
      let current = target as DomElement | null
      while (current) {
        if (current === host) return true
        current = current.parentNode
      }
      return false
    }
    host.querySelectorAll = (selector) => {
      const found: HostNode[] = []
      walk(host, (el) => {
        if (el !== host && selectorMatches(el, selector)) found.push(el)
      })
      return found
    }
    Object.defineProperty(host, "parentElement", { configurable: true, get: () => host.parentNode })
    Object.assign(host, {
      insertBefore: (child: unknown, before: unknown) => {
        if (child && typeof child === "object" && "parentNode" in child) {
          ;(child as DomElement).parentNode = host
        }
        const index = host.children.indexOf(before)
        if (index >= 0) host.children.splice(index, 0, child)
        else host.children.push(child)
        return child
      },
      getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }),
      showPopover: () => undefined,
      hidePopover: () => undefined,
    })
    return host
  }
  doc.createElement = (tag: string) => enrich(baseCreate(tag))
  enrich(doc.body)
  Object.assign(doc, {
    createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text, parentNode: null, ownerDocument: doc, children: [] }),
  })
  Object.assign(doc.defaultView, {
    addEventListener: (event: string, listener: (event: { key?: string | null }) => void) => {
      if (event === "storage") storageListeners.add(listener)
    },
    removeEventListener: (event: string, listener: (event: { key?: string | null }) => void) => {
      if (event === "storage") storageListeners.delete(listener)
    },
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("getComputedStyle", () => ({ overflowY: "visible" }))
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager", "quizz", "common"],
    resources: { de: { manager: managerDe, quizz: quizzDe, common: commonDe } },
    interpolation: { escapeValue: false },
  })

  const container = doc.createElement("div")
  doc.body.appendChild(container)
  const root: Root = createRoot(container as unknown as HTMLElement)
  const render = () => flushAct(() => root.render(
    <I18nextProvider i18n={i18n}>
      <ConfigSelectQuizz />
    </I18nextProvider>,
  ))
  await render()
  return {
    doc,
    render,
    async fireStorage(key: string | null = null) {
      await flushAct(() => {
        for (const listener of [...storageListeners]) listener({ key })
      })
    },
    async unmount() { await flushAct(() => root.unmount()) },
  }
}

const buttons = (root: HostNode) => {
  const result: HostNode[] = []
  walk(root, (el) => { if (el.tagName === "BUTTON") result.push(el) })
  return result
}

const menuItems = (root: HostNode) => {
  const result: HostNode[] = []
  walk(root, (el) => { if (el.getAttribute("role") === "menuitem") result.push(el) })
  return result
}

const findVisibleButton = (root: HostNode, label: string) =>
  buttons(root).find((btn) => textOf(btn).includes(label))

const findVisibleMenuItem = (root: HostNode, label: string) =>
  menuItems(root).find((item) => textOf(item).includes(label))

const clickButton = async (btn: HostNode | undefined) => {
  if (!btn) throw new Error("Missing button")
  const onClick = propsOf(btn)?.onClick as ((event?: unknown) => void) | undefined
  if (!onClick) throw new Error("Button has no onClick")
  await flushAct(() => onClick({ currentTarget: btn }))
}

beforeEach(() => {
  mocks.quizz = []
  mocks.navigate.mockReset()
  mocks.toastError.mockReset()
  useManagerStore.setState({ username: "ada", role: "user", config: { quizz: [], results: [], submissions: [] } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("QuizzDrafts in the quiz list", () => {
  it("unsaved_quiz_is_listed", async () => {
    const items = installStorage()
    const titledAt = new Date(2026, 11, 29, 14, 26).getTime()
    const untitledAt = new Date(2026, 11, 28, 10, 15).getTime()
    const titledKey = draftKey("ada", "quiz", null, "tab-1")
    const untitledKey = draftKey("ada", "quiz", null, "tab-2")

    storeDraft(titledKey, {
      savedAt: titledAt,
      updatedAt: null,
      subject: "Geografie",
      themeId: "",
      questions: [{ question: "Hauptstadt?", answers: ["Bern", "Genf"], solutions: [0], time: 20, cooldown: 5 }],
    })
    storeDraft(untitledKey, {
      savedAt: untitledAt,
      updatedAt: null,
      subject: "   ",
      themeId: "",
      questions: [{ question: "Ohne Titel Frage", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
    })

    const savedAt = new Date(2026, 11, 29, 14, 26).getTime()
    storeDraft(draftKey("ada", "quiz", "saved-1", "tab-3"), {
      savedAt,
      updatedAt: "v1",
      subject: "Mathe",
      themeId: "",
      questions: [{ question: "2+2?", answers: ["4", "5"], solutions: [0], time: 20, cooldown: 5 }],
    })

    // First check with an otherwise empty quiz list: unsaved drafts still appear.
    const view = await mountConfig()
    try {
      const bodyText = textOf(view.doc.body)
      expect(bodyText).toContain("Geografie")
      expect(bodyText).toContain("Ohne Titel")
      expect(bodyText).toContain("Nie gespeichert · 29.12., 14:26")
      expect(findVisibleButton(view.doc.body as HostNode, "Entwurf fortsetzen")).toBeDefined()
      // No icon-only delete button without visible text before opening the overflow menu.
      expect(buttons(view.doc.body as HostNode).some((btn) => btn.getAttribute("aria-label") === "Entwurf löschen\u00a0…" && !textOf(btn).includes("Entwurf löschen"))).toBe(false)
      expect(bodyText).not.toContain("Mathe")

      // Clicking "Entwurf fortsetzen" opens the draft via aiQuizDraftKey.
      await clickButton(findVisibleButton(view.doc.body as HostNode, "Entwurf fortsetzen"))
      expect(mocks.navigate).toHaveBeenCalledWith({
        to: "/manager/quizz",
        state: { aiQuizDraftKey: titledKey },
      })

      const openFirstDeleteMenu = async () => {
        const menuTrigger = buttons(view.doc.body as HostNode).find((btn) => btn.getAttribute("aria-label") === managerDe.quizz.moreActions)
        expect(menuTrigger).toBeDefined()
        await clickButton(menuTrigger)
        const deleteItem = findVisibleMenuItem(view.doc.body as HostNode, "Entwurf löschen\u00a0…")
        expect(deleteItem).toBeDefined()
        await clickButton(deleteItem)
      }

      // Clicking delete asks for confirmation first; canceling keeps the draft.
      await openFirstDeleteMenu()
      expect(textOf(view.doc.body)).toContain("Entwurf löschen?")
      expect(textOf(view.doc.body)).toContain("Du verlierst deine Änderungen seit dem letzten Speichern.")
      await clickButton(findVisibleButton(view.doc.body as HostNode, "Abbrechen"))
      expect(items.has(titledKey)).toBe(true)

      // Confirming removes the draft from storage and from the list.
      await openFirstDeleteMenu()
      await clickButton(findVisibleButton(view.doc.body as HostNode, "Entwurf löschen"))
      expect(items.has(titledKey)).toBe(false)
      expect(textOf(view.doc.body)).not.toContain("Geografie")
      expect(textOf(view.doc.body)).toContain("Ohne Titel")

      // Deleting the last unsaved draft returns focus to the quiz list section.
      await openFirstDeleteMenu()
      await clickButton(findVisibleButton(view.doc.body as HostNode, "Entwurf löschen"))
      expect(items.has(untitledKey)).toBe(false)
      expect(textOf(view.doc.body)).not.toContain("Ohne Titel")
      expect(view.doc.activeElement?.tagName).toBe("SECTION")

      // Saved quiz shows "Neuerer Entwurf vom ..." alongside its edited date.
      mocks.quizz = [{
        id: "saved-1",
        subject: "Mathe",
        questionCount: 4,
        updatedAt: new Date(2026, 11, 28, 12, 0).toISOString(),
      }]
      await view.render()
      expect(textOf(view.doc.body)).toContain("Neuerer Entwurf vom 29.12., 14:26")
      expect(textOf(view.doc.body)).toContain("4 Fragen")

      // If another tab saved the same or a newer server version, the local draft is no longer marked newer.
      mocks.quizz = [{
        id: "saved-1",
        subject: "Mathe",
        questionCount: 4,
        updatedAt: new Date(savedAt).toISOString(),
      }]
      await view.render()
      expect(textOf(view.doc.body)).not.toContain("Neuerer Entwurf")

      mocks.quizz = [{
        id: "saved-1",
        subject: "Mathe",
        questionCount: 4,
        updatedAt: new Date(2026, 11, 30, 9, 0).toISOString(),
      }]
      await view.render()
      expect(textOf(view.doc.body)).not.toContain("Neuerer Entwurf")
    } finally {
      await view.unmount()
    }
  })

  it("refreshes both unsaved drafts and saved-quiz draft hints when another tab changes storage", async () => {
    installStorage()
    const draftTime = new Date(2026, 11, 29, 14, 26).getTime()
    const savedKey = draftKey("ada", "quiz", "saved-1", "tab-other")
    const unsavedKey = draftKey("ada", "quiz", null, "tab-other-new")
    mocks.quizz = [{
      id: "saved-1",
      subject: "Mathe",
      questionCount: 4,
      updatedAt: new Date(2026, 11, 28, 12, 0).toISOString(),
    }]

    const view = await mountConfig()
    try {
      expect(textOf(view.doc.body)).not.toContain("Neuerer Entwurf")
      expect(textOf(view.doc.body)).not.toContain("Nie gespeichert")

      storeDraft(savedKey, {
        savedAt: draftTime,
        updatedAt: "v1",
        subject: "Mathe",
        themeId: "",
        questions: [{ question: "2+2?", answers: ["4", "5"], solutions: [0], time: 20, cooldown: 5 }],
      })
      storeDraft(unsavedKey, {
        savedAt: draftTime,
        updatedAt: null,
        subject: "Fremder Tab",
        themeId: "",
        questions: [{ question: "Q?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
      })
      await view.fireStorage(savedKey)
      expect(textOf(view.doc.body)).toContain("Neuerer Entwurf vom 29.12., 14:26")
      expect(textOf(view.doc.body)).toContain("Fremder Tab")

      localStorage.removeItem(savedKey)
      await view.fireStorage(savedKey)
      expect(textOf(view.doc.body)).not.toContain("Neuerer Entwurf")
      expect(textOf(view.doc.body)).toContain("Fremder Tab")
    } finally {
      await view.unmount()
    }
  })

  it("ignores damaged drafts with finite out-of-range timestamps without throwing RangeError", async () => {
    const items = installStorage()
    expect(formatDraftDate(1e16, "de")).toBe("")
    expect(formatDraftDate(-1e16, "de")).toBe("")
    expect(formatDraftDate(Number.NaN, "de")).toBe("")

    const damagedUnsaved = draftKey("ada", "quiz", null, "broken-1")
    const damagedSaved = draftKey("ada", "quiz", "saved-1", "broken-2")
    const validKey = draftKey("ada", "quiz", null, "ok-1")
    items.set(damagedUnsaved, JSON.stringify({
      savedAt: 1e16,
      updatedAt: null,
      subject: "Kaputt",
      themeId: "",
      questions: [{ question: "Q?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
    }))
    items.set(damagedSaved, JSON.stringify({
      savedAt: 1e16,
      updatedAt: "v1",
      subject: "Mathe",
      themeId: "",
      questions: [{ question: "Q?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
    }))
    storeDraft(validKey, {
      savedAt: new Date(2026, 11, 29, 14, 26).getTime(),
      updatedAt: null,
      subject: "Heile",
      themeId: "",
      questions: [{ question: "Q?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
    })
    mocks.quizz = [{
      id: "saved-1",
      subject: "Mathe",
      questionCount: 4,
      updatedAt: new Date(2026, 11, 28, 12, 0).toISOString(),
    }]

    const view = await mountConfig()
    try {
      const bodyText = textOf(view.doc.body)
      expect(bodyText).toContain("Heile")
      expect(bodyText).not.toContain("Kaputt")
      expect(bodyText).not.toContain("Neuerer Entwurf")
    } finally {
      await view.unmount()
    }
  })

  it("other_teachers_drafts_stay_hidden", async () => {
    installStorage()
    const savedAt = new Date(2026, 11, 29, 14, 26).getTime()
    storeDraft(draftKey("bob", "quiz", null, "tab-bob-1"), {
      savedAt,
      updatedAt: null,
      subject: "Bobs geheimer Entwurf",
      themeId: "",
      questions: [{ question: "Frage?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
    })
    storeDraft(draftKey("bob", "quiz", "saved-1", "tab-bob-2"), {
      savedAt,
      updatedAt: "v1",
      subject: "Mathe",
      themeId: "",
      questions: [{ question: "Frage?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
    })

    mocks.quizz = [{ id: "saved-1", subject: "Mathe", questionCount: 4 }]
    const view = await mountConfig()
    try {
      const bodyText = textOf(view.doc.body)
      expect(bodyText).not.toContain("Bobs geheimer Entwurf")
      expect(bodyText).not.toContain("Nie gespeichert")
      expect(bodyText).not.toContain("Neuerer Entwurf")
    } finally {
      await view.unmount()
    }
  })

  const openElsewhere = new Set<string>()
  const installLocks = () => {
    openElsewhere.clear()
    vi.stubGlobal("navigator", {
      userAgent: "node",
      locks: {
        request: async (name: string, _options: unknown, run: (lock: object | null) => unknown) =>
          run(openElsewhere.has(name) ? null : {}),
      },
    })
  }
  const stored = (subject: string, savedAt: number, instance?: string) => ({
    savedAt,
    updatedAt: null,
    subject,
    themeId: "",
    questions: [{ question: "Q?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
    instance,
  })
  const askDelete = async (body: HostNode) => {
    await clickButton(buttons(body).find((btn) => btn.getAttribute("aria-label") === managerDe.quizz.moreActions))
    await clickButton(findVisibleMenuItem(body, "Entwurf löschen\u00a0…"))
  }

  it("a_draft_open_in_another_tab_is_not_deleted", async () => {
    const items = installStorage()
    installLocks()
    const key = draftKey("ada", "quiz", null, "tab-b")
    storeDraft(key, stored("Offen", 1000, "tab-b"))
    openElsewhere.add("razzoozle:editor:tab-b")
    const view = await mountConfig()
    try {
      const body = view.doc.body as HostNode
      await askDelete(body)
      await clickButton(findVisibleButton(body, "Entwurf löschen"))
      expect(items.has(key)).toBe(true)
      expect(mocks.toastError).toHaveBeenCalledWith(quizzDe.draft.removeOpen)
    } finally {
      await view.unmount()
    }
  })

  it("a_draft_changed_after_the_question_is_not_deleted", async () => {
    const items = installStorage()
    installLocks()
    const key = draftKey("ada", "quiz", null, "tab-b")
    storeDraft(key, stored("Alt", 1000))
    const view = await mountConfig()
    try {
      const body = view.doc.body as HostNode
      await askDelete(body)
      storeDraft(key, stored("Neuer", 2000))
      await clickButton(findVisibleButton(body, "Entwurf löschen"))
      expect(items.has(key)).toBe(true)
      expect(textOf(body)).toContain("Neuer")
      expect(mocks.toastError).toHaveBeenCalledWith(quizzDe.draft.removeChanged)

      // Asking again is about the version on screen.
      await askDelete(body)
      await clickButton(findVisibleButton(body, "Entwurf löschen"))
      expect(items.has(key)).toBe(false)
    } finally {
      await view.unmount()
    }
  })

  it("resume_of_a_draft_open_elsewhere_asks_before_opening_a_copy", async () => {
    installStorage()
    installLocks()
    const key = draftKey("ada", "quiz", null, "tab-b")
    storeDraft(key, stored("Offen", 1000, "tab-b"))
    openElsewhere.add("razzoozle:editor:tab-b")
    const view = await mountConfig()
    try {
      const body = view.doc.body as HostNode
      await clickButton(findVisibleButton(body, "Entwurf fortsetzen"))
      expect(mocks.navigate).not.toHaveBeenCalled()
      await clickButton(findVisibleButton(body, quizzDe.draft.openCopy))
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/manager/quizz", state: { aiQuizDraftKey: key } })
    } finally {
      await view.unmount()
    }
  })
})
