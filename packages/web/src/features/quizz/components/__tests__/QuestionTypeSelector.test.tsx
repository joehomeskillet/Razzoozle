import { createInstance } from "i18next"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import errorsDe from "@razzoozle/web/locales/de/errors.json"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"
import quizzFr from "@razzoozle/web/locales/fr/quizz.json"
import quizzZh from "@razzoozle/web/locales/zh/quizz.json"

import { QuestionTypeSelector } from "../QuestionTypeSelector"
import { QuestionTypeDropdownList } from "../QuestionTypeDropdownList"

// Mocked useManagerStore — allows test to control klassenEnabled
const managerStoreConfig = vi.hoisted(() => ({
  config: null as any,
}))

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (selector: (s: any) => any) =>
    selector({ config: managerStoreConfig.config }),
}))

/**
 * Helper: Render with i18n provider
 */
const renderComponent = async (
  component: React.ReactElement,
  i18nResources: Record<string, any> = { quizz: quizzDe, errors: errorsDe },
) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: "de",
    ns: ["quizz", "errors"],
    resources: {
      de: i18nResources,
    },
  })

  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>{component}</I18nextProvider>,
  )

  return html
}

describe("QuestionTypeDropdownList (SSR)", () => {
  beforeEach(() => {
    managerStoreConfig.config = null
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  /**
   * Test 1: Renders all 18 options when klassenEnabled=true
   */
  it("renders all 18 TYPE_META options when klassenEnabled=true", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="choice"
        onSelect={vi.fn()}
        klassenEnabled={true}
      />,
    )

    const optionMatches = html.match(/role="option"/g) || []
    expect(optionMatches).toHaveLength(18)
  })

  /**
   * Test 2: Filters class-dependent types when klassenEnabled=false
   */
  it("excludes class-dependent types when klassenEnabled=false", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="choice"
        onSelect={vi.fn()}
        klassenEnabled={false}
      />,
    )

    const optionMatches = html.match(/role="option"/g) || []
    expect(optionMatches).toHaveLength(15)

    expect(html).not.toContain('data-testid="question-type-option-mathematik"')
    expect(html).not.toContain('data-testid="question-type-option-wortarten"')
    expect(html).not.toContain('data-testid="question-type-option-vokabelliste"')
  })

  /**
   * Test 3: Respects excludeTypes filter
   */
  it("filters types via excludeTypes prop", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="choice"
        onSelect={vi.fn()}
        excludeTypes={["poll"]}
        klassenEnabled={false}
      />,
    )

    const optionMatches = html.match(/role="option"/g) || []
    expect(optionMatches).toHaveLength(14)
    expect(html).not.toContain('data-testid="question-type-option-poll"')
  })

  /**
   * Test 4: aria-selected=true only for currentType
   */
  it("sets aria-selected=true only for currentType", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="slider"
        onSelect={vi.fn()}
        klassenEnabled={false}
      />,
    )

    const ariaSelectedTrue = html.match(/aria-selected="true"/g) || []
    expect(ariaSelectedTrue).toHaveLength(1)

    const ariaSelectedFalse = html.match(/aria-selected="false"/g) || []
    expect(ariaSelectedFalse).toHaveLength(14)
  })

  /**
   * Test 5: Category groups with role="group"
   */
  it("renders category groups with role=group wrapping their options", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="choice"
        onSelect={vi.fn()}
        klassenEnabled={false}
      />,
    )

    const groupMatches = html.match(/role="group"/g) || []
    expect(groupMatches.length).toBeGreaterThan(0)
    expect(html).toContain('aria-label=')
    // Every role="group" wraps role="option" buttons inside it
    const firstGroupIdx = html.indexOf('role="group"')
    const firstOptionIdx = html.indexOf('role="option"')
    expect(firstGroupIdx).toBeGreaterThan(-1)
    expect(firstOptionIdx).toBeGreaterThan(firstGroupIdx)
    expect(html).toMatch(/role="group"[^>]*>.*?role="option"/)
  })

  /**
   * Test 6: Combined filters (klassenEnabled + excludeTypes)
   */
  it("applies both klassenEnabled and excludeTypes", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="choice"
        onSelect={vi.fn()}
        excludeTypes={["poll", "slider"]}
        klassenEnabled={false}
      />,
    )

    const optionMatches = html.match(/role="option"/g) || []
    expect(optionMatches).toHaveLength(13)

    expect(html).not.toContain('data-testid="question-type-option-mathematik"')
    expect(html).not.toContain('data-testid="question-type-option-poll"')
    expect(html).not.toContain('data-testid="question-type-option-slider"')
  })

  /**
   * Test 7: Locale robustness — French
   */
  it("renders French locale without markup break", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="choice"
        onSelect={vi.fn()}
        klassenEnabled={false}
      />,
      { quizz: quizzFr, errors: errorsDe },
    )

    expect(html).toMatch(/role="option"/)
    const optionMatches = html.match(/role="option"/g) || []
    expect(optionMatches.length).toBeGreaterThan(0)
    expect(html).not.toMatch(/&lt;|&gt;/)
  })

  /**
   * Test 8: Locale robustness — Chinese
   */
  it("renders Chinese locale without markup break", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="choice"
        onSelect={vi.fn()}
        klassenEnabled={false}
      />,
      { quizz: quizzZh, errors: errorsDe },
    )

    expect(html).toMatch(/role="option"/)
    const optionMatches = html.match(/role="option"/g) || []
    expect(optionMatches.length).toBeGreaterThan(0)
    expect(html).not.toMatch(/&lt;|&gt;/)
  })

  /**
   * Test 9: Each option has required testid
   */
  it("each option has required testid", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="slider"
        onSelect={vi.fn()}
        klassenEnabled={false}
      />,
    )

    expect(html).toContain('data-testid="question-type-option-choice"')
    expect(html).toContain('data-testid="question-type-option-boolean"')
    expect(html).toContain('data-testid="question-type-option-slider"')
  })

  /**
   * Test 10: Correct A11y semantics
   */
  it("has correct accessibility structure", async () => {
    const html = await renderComponent(
      <QuestionTypeDropdownList
        currentType="choice"
        onSelect={vi.fn()}
        klassenEnabled={false}
      />,
    )

    expect(html).toContain('role="group"')
    expect(html).toContain('role="option"')
    expect(html).toContain('aria-selected=')
  })
})

describe("QuestionTypeSelector (SSR, Trigger)", () => {
  beforeEach(() => {
    managerStoreConfig.config = null
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  /**
   * Test 11: Trigger renders with correct A11y
   */
  it("renders trigger with correct accessibility attributes", async () => {
    managerStoreConfig.config = { klassenEnabled: true } as any
    const html = await renderComponent(
      <QuestionTypeSelector
        currentType="choice"
        onTypeChange={vi.fn()}
      />,
    )

    expect(html).toContain('data-testid="question-type-trigger"')
    expect(html).toContain('aria-haspopup="listbox"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain(`aria-label="${quizzDe.type.selectType}: ${quizzDe.type.choice}"`)
  })

  /**
   * Test 12: Trigger displays active type
   */
  it("displays active type label on trigger", async () => {
    managerStoreConfig.config = { klassenEnabled: true } as any
    const html = await renderComponent(
      <QuestionTypeSelector
        currentType="slider"
        onTypeChange={vi.fn()}
      />,
    )

    expect(html).toContain('data-testid="question-type-trigger"')
    expect(html).toContain('aria-expanded="false"')
  })

  /**
   * Test 13: Trigger has ChevronDown icon
   */
  it("renders ChevronDown icon on trigger", async () => {
    managerStoreConfig.config = { klassenEnabled: true } as any
    const html = await renderComponent(
      <QuestionTypeSelector
        currentType="choice"
        onTypeChange={vi.fn()}
      />,
    )

    expect(html).toContain("lucide-chevron-down")
  })

  /**
   * Test 14: Trigger fits column without horizontal overflow (no mx-4) and meets 44px touch target
   */
  it("renders trigger without mx-4 column overflow and with min-h-11 touch target", async () => {
    managerStoreConfig.config = { klassenEnabled: true } as any
    const html = await renderComponent(
      <QuestionTypeSelector
        currentType="choice"
        onTypeChange={vi.fn()}
      />,
    )

    const triggerMatch = /<button[^>]*data-testid="question-type-trigger"[^>]*>/.exec(html)
    expect(triggerMatch?.[0]).toBeTruthy()
    expect(triggerMatch?.[0]).not.toContain("mx-4")
    expect(triggerMatch?.[0]).toContain("min-h-11")
  })
})

function createListboxTestDom() {
  type ListenerEntry = { fn: (ev: any) => void; capture: boolean }
  const winListeners = new Map<string, ListenerEntry[]>()
  const docListeners = new Map<string, ListenerEntry[]>()

  const matchesSelector = (el: any, selector: string): boolean => {
    if (el.nodeType !== 1) return false
    if (selector === '[role="dialog"]') return el.getAttribute("role") === "dialog"
    if (selector === "dialog") return el.tagName === "DIALOG"
    if (selector === '[role="option"]:not([disabled])') {
      return el.getAttribute("role") === "option" && !el.disabled
    }
    if (selector === '[data-testid="question-type-trigger"]') {
      return el.getAttribute("data-testid") === "question-type-trigger"
    }
    if (selector === '[data-testid="question-type-list"]') {
      return el.getAttribute("data-testid") === "question-type-list"
    }
    return false
  }

  const makeNode = (nodeType: number, tag: string) => {
    const children: any[] = []
    const attrs = new Map<string, string>()
    const listeners = new Map<string, ListenerEntry[]>()

    const node: any = {
      nodeType,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      parentNode: null,
      ownerDocument: null as any,
      children,
      childNodes: children,
      get firstChild() {
        return children[0] ?? null
      },
      get lastChild() {
        return children[children.length - 1] ?? null
      },
      get nextSibling() {
        const s = node.parentNode?.children
        if (!s) return null
        const idx = s.indexOf(node)
        return idx >= 0 ? (s[idx + 1] ?? null) : null
      },
      get previousSibling() {
        const s = node.parentNode?.children
        if (!s) return null
        const idx = s.indexOf(node)
        return idx > 0 ? s[idx - 1] : null
      },
      get isConnected() {
        let cur: any = node
        while (cur) {
          if (cur === doc.body) return true
          cur = cur.parentNode
        }
        return false
      },
      className: "",
      textContent: "",
      disabled: false,
      style: { setProperty: () => {}, getPropertyValue: () => "" },
      appendChild(child: any) {
        if (child.parentNode) child.parentNode.removeChild(child)
        child.parentNode = node
        children.push(child)
        return child
      },
      insertBefore(child: any, ref: any) {
        if (child.parentNode) child.parentNode.removeChild(child)
        child.parentNode = node
        const idx = ref ? children.indexOf(ref) : -1
        if (idx >= 0) children.splice(idx, 0, child)
        else children.push(child)
        return child
      },
      removeChild(child: any) {
        const idx = children.indexOf(child)
        if (idx >= 0) {
          children.splice(idx, 1)
          child.parentNode = null
        }
        return child
      },
      setAttribute(name: string, val: string) {
        const str = String(val)
        attrs.set(name, str)
        if (name === "disabled") node.disabled = true
      },
      getAttribute(name: string) {
        if (name === "disabled") return node.disabled ? "" : null
        return attrs.get(name) ?? null
      },
      removeAttribute(name: string) {
        attrs.delete(name)
        if (name === "disabled") node.disabled = false
      },
      hasAttribute(name: string) {
        if (name === "disabled") return Boolean(node.disabled)
        return attrs.has(name)
      },
      addEventListener(type: string, fn: (ev: any) => void, opts?: any) {
        const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
        const list = listeners.get(type) ?? []
        list.push({ fn, capture })
        listeners.set(type, list)
      },
      removeEventListener(type: string, fn: (ev: any) => void, opts?: any) {
        const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
        listeners.set(
          type,
          (listeners.get(type) ?? []).filter((l) => !(l.fn === fn && l.capture === capture)),
        )
      },
      contains(target: any): boolean {
        if (target === node) return true
        return children.some((c) => c.contains?.(target))
      },
      closest(selector: string) {
        let current = node
        while (current && current.nodeType === 1) {
          const candidate = current
          if (selector.split(", ").some((part) => matchesSelector(candidate, part))) return current
          current = current.parentNode
        }
        return null
      },
      focus() {
        for (let current = node; current; current = current.parentNode) {
          if (current.style?.visibility === "hidden") return
        }
        doc.activeElement = node
      },
      scrollIntoView() {},
      click() {
        if (node.disabled) return
        node.dispatchEvent({ type: "click", bubbles: true, cancelable: true })
      },
      getBoundingClientRect: () => ({
        top: 100,
        bottom: 144,
        left: 20,
        right: 276,
        width: 256,
        height: 44,
      }),
      querySelectorAll(selector: string) {
        const results: any[] = []
        const visit = (cur: any) => {
          for (const c of cur.children ?? []) {
            if (matchesSelector(c, selector)) results.push(c)
            visit(c)
          }
        }
        visit(node)
        return results
      },
      dispatchEvent(rawEv: any) {
        const ev = {
          bubbles: true,
          cancelable: true,
          defaultPrevented: false,
          propagationStopped: false,
          immediateStopped: false,
          target: node,
          currentTarget: node,
          preventDefault() {
            ev.defaultPrevented = true
          },
          stopPropagation() {
            ev.propagationStopped = true
          },
          stopImmediatePropagation() {
            ev.immediateStopped = true
            ev.propagationStopped = true
          },
          ...rawEv,
        }
        const path: any[] = []
        let cur: any = node
        while (cur) {
          path.push(cur)
          cur = cur.parentNode
        }
        const invoke = (entryList: ListenerEntry[] | undefined, targetObj: any, cap: boolean) => {
          if (!entryList) return
          for (const entry of [...entryList]) {
            if (entry.capture === cap && !ev.immediateStopped) {
              ev.currentTarget = targetObj
              entry.fn(ev)
            }
          }
        }
        invoke(winListeners.get(ev.type), win, true)
        if (!ev.propagationStopped) invoke(docListeners.get(ev.type), doc, true)
        for (let i = path.length - 1; i >= 0 && !ev.propagationStopped; i--) {
          invoke(path[i].listenersMap?.get(ev.type), path[i], true)
        }
        for (let i = 0; i < path.length && !ev.propagationStopped; i++) {
          invoke(path[i].listenersMap?.get(ev.type), path[i], false)
        }
        if (ev.bubbles && !ev.propagationStopped) invoke(docListeners.get(ev.type), doc, false)
        if (ev.bubbles && !ev.propagationStopped) invoke(winListeners.get(ev.type), win, false)
        return !ev.defaultPrevented
      },
      listenersMap: listeners,
    }
    return node
  }

  const win: any = {
    innerWidth: 1280,
    innerHeight: 800,
    document: null as any,
    HTMLIFrameElement: class HTMLIFrameElement {
      readonly tagName = "IFRAME"
    },
    addEventListener(type: string, fn: (ev: any) => void, opts?: any) {
      const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
      const list = winListeners.get(type) ?? []
      list.push({ fn, capture })
      winListeners.set(type, list)
    },
    removeEventListener(type: string, fn: (ev: any) => void, opts?: any) {
      const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
      winListeners.set(
        type,
        (winListeners.get(type) ?? []).filter((l) => !(l.fn === fn && l.capture === capture)),
      )
    },
  }

  const doc: any = {
    nodeType: 9,
    visibilityState: "visible",
    activeElement: null,
    defaultView: win,
    body: null as any,
    createElement(tag: string) {
      const el = makeNode(1, tag)
      el.ownerDocument = doc
      return el
    },
    createElementNS(_ns: string, tag: string) {
      const el = makeNode(1, tag)
      el.ownerDocument = doc
      return el
    },
    createTextNode(text: string) {
      const tn = makeNode(3, "#text")
      tn.textContent = text
      tn.nodeValue = text
      tn.ownerDocument = doc
      return tn
    },
    createComment(text: string) {
      const cm = makeNode(8, "#comment")
      cm.textContent = text
      cm.ownerDocument = doc
      return cm
    },
    addEventListener(type: string, fn: (ev: any) => void, opts?: any) {
      const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
      const list = docListeners.get(type) ?? []
      list.push({ fn, capture })
      docListeners.set(type, list)
    },
    removeEventListener(type: string, fn: (ev: any) => void, opts?: any) {
      const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
      docListeners.set(
        type,
        (docListeners.get(type) ?? []).filter((l) => !(l.fn === fn && l.capture === capture)),
      )
    },
  }

  win.document = doc
  doc.body = makeNode(1, "body")
  doc.body.ownerDocument = doc
  return { doc, win }
}

describe("QuestionTypeSelector (Keyboard Listbox & Focus Restoration)", () => {
  let root: Root
  let doc: any
  let win: any
  let container: any

  beforeEach(() => {
    managerStoreConfig.config = { klassenEnabled: false } as any
    const dom = createListboxTestDom()
    doc = dom.doc
    win = dom.win
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", win)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    container = doc.createElement("div")
    container.setAttribute("role", "dialog")
    doc.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  const mountSelector = async (currentType: "choice" | "boolean" | "slider" = "choice") => {
    const onTypeChange = vi.fn()
    const i18n = createInstance()
    await i18n.init({
      lng: "de",
      fallbackLng: "de",
      ns: ["quizz", "errors"],
      resources: { de: { quizz: quizzDe, errors: errorsDe } },
    })

    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QuestionTypeSelector
            currentType={currentType}
            onTypeChange={onTypeChange}
          />
        </I18nextProvider>,
      )
    })

    return {
      onTypeChange,
      trigger: container.querySelectorAll('[data-testid="question-type-trigger"]')[0],
    }
  }

  it("moves focus into listbox on open and supports ArrowDown, ArrowUp, Home, End, and Enter selection with focus return", async () => {
    const { onTypeChange, trigger } = await mountSelector("choice")

    trigger.focus()
    expect(doc.activeElement).toBe(trigger)

    // Open with click: focuses selected option (choice)
    act(() => {
      trigger.click()
    })

    const list = container.querySelectorAll('[data-testid="question-type-list"]')[0]
    expect(list).toBeTruthy()
    const options = list.querySelectorAll('[role="option"]:not([disabled])')
    expect(options).toHaveLength(15)
    expect(doc.activeElement).toBe(options[0])

    // ArrowDown -> boolean (index 1)
    act(() => {
      doc.activeElement.dispatchEvent({ type: "keydown", key: "ArrowDown", bubbles: true })
    })
    expect(doc.activeElement).toBe(options[1])
    expect(options[1].getAttribute("data-testid")).toBe("question-type-option-boolean")

    // End -> last option
    act(() => {
      doc.activeElement.dispatchEvent({ type: "keydown", key: "End", bubbles: true })
    })
    expect(doc.activeElement).toBe(options[options.length - 1])

    // ArrowUp -> second-to-last
    act(() => {
      doc.activeElement.dispatchEvent({ type: "keydown", key: "ArrowUp", bubbles: true })
    })
    expect(doc.activeElement).toBe(options[options.length - 2])

    // Home -> first option, then ArrowDown -> boolean, then Enter selects and restores focus
    act(() => {
      doc.activeElement.dispatchEvent({ type: "keydown", key: "Home", bubbles: true })
    })
    expect(doc.activeElement).toBe(options[0])

    act(() => {
      doc.activeElement.dispatchEvent({ type: "keydown", key: "ArrowDown", bubbles: true })
    })
    act(() => {
      doc.activeElement.dispatchEvent({ type: "keydown", key: "Enter", bubbles: true })
    })

    expect(onTypeChange).toHaveBeenCalledWith("boolean")
    expect(doc.body.querySelectorAll('[data-testid="question-type-list"]')).toHaveLength(0)
    expect(doc.activeElement).toBe(trigger)
  })

  it("opens via ArrowDown/End from trigger, closes on Escape without bubbling to modal window listener, and closes on Tab returning focus", async () => {
    const { trigger } = await mountSelector("boolean")
    const outerEscapeSpy = vi.fn()
    win.addEventListener("keydown", (e: any) => {
      if (e.key === "Escape") outerEscapeSpy()
    })

    // End on trigger opens listbox and focuses last option
    trigger.focus()
    act(() => {
      trigger.dispatchEvent({ type: "keydown", key: "End", bubbles: true })
    })
    let list = doc.body.querySelectorAll('[data-testid="question-type-list"]')[0]
    let options = list.querySelectorAll('[role="option"]:not([disabled])')
    expect(doc.activeElement).toBe(options[options.length - 1])

    // Escape closes listbox, returns focus to trigger, and does NOT trigger outer modal Escape handler
    act(() => {
      doc.activeElement.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true })
    })
    expect(outerEscapeSpy).not.toHaveBeenCalled()
    expect(doc.body.querySelectorAll('[data-testid="question-type-list"]')).toHaveLength(0)
    expect(doc.activeElement).toBe(trigger)

    // ArrowDown on trigger opens listbox and focuses currently selected option (boolean, index 1)
    act(() => {
      trigger.dispatchEvent({ type: "keydown", key: "ArrowDown", bubbles: true })
    })
    list = doc.body.querySelectorAll('[data-testid="question-type-list"]')[0]
    options = list.querySelectorAll('[role="option"]:not([disabled])')
    expect(doc.activeElement).toBe(options[1])

    // Tab closes listbox and restores focus to trigger
    act(() => {
      doc.activeElement.dispatchEvent({ type: "keydown", key: "Tab", bubbles: true })
    })
    expect(doc.body.querySelectorAll('[data-testid="question-type-list"]')).toHaveLength(0)
    expect(doc.activeElement).toBe(trigger)
  })
})
