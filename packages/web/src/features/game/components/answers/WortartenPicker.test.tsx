import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import WortartenPicker from "./WortartenPicker"

const dialog = vi.hoisted(() => ({ fadingOut: false }))

// The sheet is the real Radix dialog. This node DOM cannot host its scroll
// lock and focus guards, so the test mounts the same Content props directly.
vi.mock("@radix-ui/react-dialog", async () => {
  const React = await import("react")
  function Content({
    children,
    onOpenAutoFocus,
    onCloseAutoFocus,
    ...rest
  }: {
    children?: React.ReactNode
    onOpenAutoFocus?: (event: { preventDefault: () => void }) => void
    onCloseAutoFocus?: (event: { preventDefault: () => void }) => void
  }) {
    React.useEffect(() => {
      onOpenAutoFocus?.({ preventDefault() {} })
      return () => {
        onCloseAutoFocus?.({ preventDefault() {} })
      }
    }, [onOpenAutoFocus, onCloseAutoFocus])
    return React.createElement("div", rest, children)
  }
  return {
    Root: ({ open, children }: { open?: boolean; children?: React.ReactNode }) =>
      open || dialog.fadingOut ? React.createElement(React.Fragment, null, children) : null,
    Portal: ({ children }: { children?: React.ReactNode }) => children,
    Overlay: () => null,
    Content,
    Title: ({ children, ...rest }: { children?: React.ReactNode }) =>
      React.createElement("h2", rest, children),
    Close: ({ children }: { children?: React.ReactNode }) => children,
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@razzoozle/web/components/Markdown", () => ({
  default: ({ children }: { children?: string }) => children,
}))

type Listener = (event: { key?: string; preventDefault: () => void; target: unknown }) => void

type Node = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: Node | null
  ownerDocument: Doc | null
  children: Node[]
  className: string
  style: { visibility?: string; setProperty: () => void; getPropertyValue: () => string }
  focus: () => void
  appendChild: (child: Node) => Node
  removeChild: (child: Node) => Node
  insertBefore: (child: Node, before: Node | null) => Node
  setAttribute: (name: string, value: string) => void
  getAttribute: (name: string) => string | null
  removeAttribute: (name: string) => void
  hasAttribute: (name: string) => boolean
  addEventListener: () => void
  removeEventListener: () => void
  contains: (target: Node) => boolean
  remove: () => void
  getBoundingClientRect: () => { width: number; height: number; top: number; bottom: number; left: number; right: number; x: number; y: number }
  textContent: string
}

type Doc = {
  nodeType: number
  visibilityState: string
  activeElement: Node | null
  body: Node
  documentElement: Node
  head: Node
  defaultView: WindowStub
  createElement: (tag: string) => Node
  createElementNS: (ns: string, tag: string) => Node
  createTextNode: (text: string) => Node
  createComment: (text: string) => Node
  addEventListener: (type: string, listener: Listener) => void
  removeEventListener: (type: string, listener: Listener) => void
  dispatchKey: (key: string) => void
}

type WindowStub = {
  document: Doc
  innerWidth: number
  innerHeight: number
  HTMLElement: new () => object
  Element: new () => object
  Node: new () => object
  HTMLIFrameElement: new () => object
  getComputedStyle: () => { getPropertyValue: () => string }
  requestAnimationFrame: (cb: (time: number) => void) => number
  cancelAnimationFrame: (id: number) => void
  matchMedia: (query: string) => {
    matches: boolean
    media: string
    addEventListener: () => void
    removeEventListener: () => void
    addListener: () => void
    removeListener: () => void
  }
  addEventListener: () => void
  removeEventListener: () => void
}

let root: Root
let doc: Doc

function query(node: Node, testId: string): Node | undefined {
  if (node.getAttribute("data-testid") === testId) return node
  for (const child of node.children) {
    const found = query(child, testId)
    if (found) return found
  }
  return undefined
}

function installDom(width: number, height: number) {
  const keyListeners = new Set<Listener>()
  const win = {
    innerWidth: width,
    innerHeight: height,
    HTMLElement: class HTMLElement { readonly tagName = "DIV" },
    Element: class Element { readonly tagName = "DIV" },
    Node: class Node { readonly nodeType = 1 },
    HTMLIFrameElement: class HTMLIFrameElement { readonly tagName = "IFRAME" },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    requestAnimationFrame: (cb: (time: number) => void) => setTimeout(() => cb(0), 0) as unknown as number,
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    matchMedia: (query: string) => {
      const widthLimit = /max-width:\s*(\d+)px/.exec(query)
      const heightLimit = /max-height:\s*(\d+)px/.exec(query)
      const widthHit = widthLimit ? win.innerWidth <= Number(widthLimit[1]) : false
      const heightHit = heightLimit ? win.innerHeight <= Number(heightLimit[1]) : false
      return {
        matches: widthHit || heightHit,
        media: query,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
      }
    },
    addEventListener() {},
    removeEventListener() {},
    document: null as unknown as Doc,
  } as WindowStub

  const make = (tag: string): Node => {
    const children: Node[] = []
    const attrs = new Map<string, string>()
    let text = ""
    const node = {
      nodeType: 1,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      parentNode: null,
      ownerDocument: null,
      children,
      className: "",
      style: { visibility: "", setProperty() {}, getPropertyValue: () => "" },
      focus() {
        let cur: Node | null = node
        while (cur) {
          if (cur.style.visibility === "hidden") return
          cur = cur.parentNode
        }
        doc.activeElement = node
      },
      appendChild(child: Node) {
        child.parentNode?.removeChild(child)
        child.parentNode = node
        children.push(child)
        return child
      },
      removeChild(child: Node) {
        const index = children.indexOf(child)
        if (index >= 0) children.splice(index, 1)
        child.parentNode = null
        return child
      },
      insertBefore(child: Node, before: Node | null) {
        child.parentNode?.removeChild(child)
        child.parentNode = node
        const index = before ? children.indexOf(before) : -1
        if (index < 0) children.push(child)
        else children.splice(index, 0, child)
        return child
      },
      setAttribute(name: string, value: string) {
        attrs.set(name, String(value))
        if (name === "class") node.className = String(value)
      },
      getAttribute(name: string) {
        if (name === "class") return node.className || null
        return attrs.get(name) ?? null
      },
      removeAttribute(name: string) {
        attrs.delete(name)
      },
      hasAttribute(name: string) {
        return attrs.has(name)
      },
      addEventListener() {},
      removeEventListener() {},
      contains(target: Node) {
        if (target === node) return true
        return children.some((child) => child.contains(target))
      },
      remove() {
        node.parentNode?.removeChild(node)
      },
      getBoundingClientRect: () => ({
        width: 40, height: 40, top: 10, bottom: 50, left: 10, right: 50, x: 10, y: 10,
      }),
      get textContent() {
        return children.length > 0 ? children.map((child) => child.textContent).join("") : text
      },
      set textContent(value: string) {
        text = value
        children.splice(0, children.length)
      },
    } as Node
    return node
  }

  doc = {
    nodeType: 9,
    visibilityState: "visible",
    activeElement: null,
    body: null as unknown as Node,
    documentElement: null as unknown as Node,
    head: null as unknown as Node,
    defaultView: win,
    createElement: (tag: string) => {
      const node = make(tag)
      node.ownerDocument = doc
      return node
    },
    createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
    createTextNode: (value: string) => {
      const node = make("#text")
      node.nodeType = 3
      node.textContent = value
      node.ownerDocument = doc
      return node
    },
    createComment: (value: string) => {
      const node = make("#comment")
      node.nodeType = 8
      node.textContent = value
      node.ownerDocument = doc
      return node
    },
    addEventListener(type: string, listener: Listener) {
      if (type === "keydown") keyListeners.add(listener)
    },
    removeEventListener(type: string, listener: Listener) {
      if (type === "keydown") keyListeners.delete(listener)
    },
    dispatchKey(key: string) {
      for (const listener of keyListeners) {
        listener({ key, preventDefault() {}, target: doc.body })
      }
    },
  }
  win.document = doc
  doc.documentElement = doc.createElement("html")
  doc.head = doc.createElement("head")
  doc.body = doc.createElement("body")
  doc.documentElement.appendChild(doc.head)
  doc.documentElement.appendChild(doc.body)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", win)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  const container = doc.createElement("div")
  doc.body.appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
}

const renderPicker = (openTokenIndex: number | null, onChange: () => void) =>
  flushAct(() => {
    root.render(
      <WortartenPicker
        value={{ choices: [null], openTokenIndex }}
        onChange={onChange}
        onSubmit={() => {}}
        disabled={false}
        tokens={["Heute"]}
        posSet={["Adverb", "Nomen"]}
      />,
    )
  })

async function renderOpen(width: number, height: number) {
  installDom(width, height)
  const onChange = vi.fn()
  await renderPicker(0, onChange)
  return onChange
}

const propsOf = (node: Node): { disabled?: boolean; onClick: () => void } =>
  Reflect.get(node, Object.keys(node).find((key) => key.startsWith("__reactProps$"))!)

beforeEach(() => {
  vi.stubGlobal("MutationObserver", class {
    observe() {}
    disconnect() {}
    takeRecords() { return [] }
  })
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
    unobserve() {}
  })
})

afterEach(async () => {
  dialog.fadingOut = false
  if (root) await flushAct(() => root.unmount())
  vi.unstubAllGlobals()
})

describe("WortartenPicker", () => {
  it.each([
    [undefined, "game:sending"],
    [{ correct: false }, "game:slider.submitted"],
  ])("names the state of a locked solo answer with feedback %o", async (feedback, label) => {
    installDom(1024, 800)
    await flushAct(() => {
      root.render(
        <WortartenPicker
          value={{ choices: ["Adverb"], openTokenIndex: null }}
          onChange={() => {}}
          onSubmit={() => {}}
          disabled
          feedback={feedback}
          testIdPrefix="solo-"
          tokens={["Heute"]}
          posSet={["Adverb"]}
        />,
      )
    })
    expect(query(doc.body, "solo-wortarten-submit")?.textContent).toBe(label)
  })

  it("focuses the first option and returns focus to the trigger on Escape", async () => {
    const onChange = await renderOpen(1024, 800)
    expect(query(doc.body, "wortarten-popover")).toBeDefined()
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-pos-0-Adverb")

    doc.dispatchKey("Escape")

    expect(onChange).toHaveBeenCalledWith({ choices: [null], openTokenIndex: null })
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-token-0")
  })

  it.each([
    { width: 375, height: 667, label: "iPhone 8" },
    { width: 1024, height: 600, label: "short wide viewport" },
  ])("uses the bottom sheet on a $label", async ({ width, height }) => {
    await renderOpen(width, height)
    expect(query(doc.body, "wortarten-sheet")).toBeDefined()
    expect(query(doc.body, "wortarten-popover")).toBeUndefined()
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-pos-0-Adverb")
  })

  it("takes no choice while the sheet fades out, then focuses its word", async () => {
    const onChange = await renderOpen(375, 667)
    const option = () => propsOf(query(doc.body, "wortarten-pos-0-Adverb")!)
    expect(option().disabled).toBe(false)

    dialog.fadingOut = true
    await renderPicker(null, onChange)
    // Enter still reaches the focused button.
    expect(option().disabled).toBe(true)
    option().onClick()
    expect(onChange).not.toHaveBeenCalled()

    dialog.fadingOut = false
    await renderPicker(null, onChange)
    expect(query(doc.body, "wortarten-sheet")).toBeUndefined()
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-token-0")
  })

  it("moves focus to the new token option on switch and restores it on Escape", async () => {
    installDom(1024, 800)
    const onChange = vi.fn()
    await flushAct(() => {
      root.render(
        <WortartenPicker
          value={{ choices: [null, null], openTokenIndex: 0 }}
          onChange={onChange}
          onSubmit={() => {}}
          disabled={false}
          tokens={["Heute", "regnet"]}
          posSet={["Adverb", "Verb"]}
        />,
      )
    })
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-pos-0-Adverb")

    await flushAct(() => {
      root.render(
        <WortartenPicker
          value={{ choices: [null, null], openTokenIndex: 1 }}
          onChange={onChange}
          onSubmit={() => {}}
          disabled={false}
          tokens={["Heute", "regnet"]}
          posSet={["Adverb", "Verb"]}
        />,
      )
    })
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-pos-1-Adverb")

    doc.dispatchKey("Escape")
    expect(onChange).toHaveBeenCalledWith({ choices: [null, null], openTokenIndex: null })
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-token-1")
  })

  it("restores focus to the trigger token when MobileBottomSheet closes", async () => {
    installDom(375, 667)
    const onChange = vi.fn()
    await flushAct(() => {
      root.render(
        <WortartenPicker
          value={{ choices: [null], openTokenIndex: 0 }}
          onChange={onChange}
          onSubmit={() => {}}
          disabled={false}
          tokens={["Heute"]}
          posSet={["Adverb", "Nomen"]}
        />,
      )
    })
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-pos-0-Adverb")

    await flushAct(() => {
      root.render(
        <WortartenPicker
          value={{ choices: ["Adverb"], openTokenIndex: null }}
          onChange={onChange}
          onSubmit={() => {}}
          disabled={false}
          tokens={["Heute"]}
          posSet={["Adverb", "Nomen"]}
        />,
      )
    })
    expect(doc.activeElement?.getAttribute("data-testid")).toBe("wortarten-token-0")
  })
})
