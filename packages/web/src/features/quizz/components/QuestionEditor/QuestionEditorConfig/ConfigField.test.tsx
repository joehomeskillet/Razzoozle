import commonDe from "@razzoozle/web/locales/de/common.json"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"
import { createInstance } from "i18next"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import ConfigField from "./ConfigField"
import ConfigNumberInput from "./ConfigNumberInput"
import ConfigSection from "./ConfigSection"

type ListenerEntry = { fn: (ev: any) => void; capture: boolean }

function createMinimalDom() {
  const docListeners = new Map<string, ListenerEntry[]>()

  const inputProto = {
    get value() {
      return (this as any)._val ?? ""
    },
    set value(v: string) {
      ;(this as any)._val = String(v)
    },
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
      className: "",
      textContent: "",
      oninput: null,
      onchange: null,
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
        if (name === "value") node.value = str
        if (name === "type") node.type = str
      },
      getAttribute(name: string) {
        return attrs.get(name) ?? null
      },
      removeAttribute(name: string) {
        attrs.delete(name)
      },
      hasAttribute(name: string) {
        return attrs.has(name)
      },
      addEventListener(type: string, fn: (ev: any) => void, opts?: any) {
        const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
        const list = listeners.get(type) ?? []
        list.push({ fn, capture })
        listeners.set(type, list)
      },
      attachEvent() {},
      detachEvent() {},
      focus() {
        doc.activeElement = node
        node.dispatchEvent({ type: "focusin", bubbles: true })
      },
      removeEventListener(type: string, fn: (ev: any) => void, opts?: any) {
        const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
        listeners.set(
          type,
          (listeners.get(type) ?? []).filter((l) => !(l.fn === fn && l.capture === capture)),
        )
      },
      querySelectorAll(selector: string) {
        const results: any[] = []
        const visit = (cur: any) => {
          for (const c of cur.children ?? []) {
            if (
              c.nodeType === 1 &&
              (c.tagName === selector.toUpperCase() ||
                (selector === '[role="alert"]' && c.getAttribute("role") === "alert"))
            ) {
              results.push(c)
            }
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
          target: node,
          currentTarget: node,
          preventDefault() {
            ev.defaultPrevented = true
          },
          stopPropagation() {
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
            if (entry.capture === cap && !ev.propagationStopped) {
              ev.currentTarget = targetObj
              entry.fn(ev)
            }
          }
        }
        invoke(docListeners.get(ev.type), doc, true)
        for (let i = path.length - 1; i >= 0 && !ev.propagationStopped; i--) {
          invoke(path[i].listenersMap?.get(ev.type), path[i], true)
        }
        for (let i = 0; i < path.length && !ev.propagationStopped; i++) {
          invoke(path[i].listenersMap?.get(ev.type), path[i], false)
        }
        if (ev.bubbles && !ev.propagationStopped) {
          invoke(docListeners.get(ev.type), doc, false)
        }
        return !ev.defaultPrevented
      },
      listenersMap: listeners,
    }
    if (tag.toUpperCase() === "INPUT") {
      Object.setPrototypeOf(node, inputProto)
    }
    return node
  }

  const win: any = {
    document: null as any,
    HTMLIFrameElement: class HTMLIFrameElement {
      readonly tagName = "IFRAME"
    },
    getSelection: () => ({ anchorNode: null }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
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

const createI18n = async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: "de",
    ns: ["quizz", "common"],
    resources: { de: { quizz: quizzDe, common: commonDe } },
  })
  return i18n
}

let root: Root
let container: any

beforeEach(() => {
  const dom = createMinimalDom()
  vi.stubGlobal("document", dom.doc)
  vi.stubGlobal("window", dom.win)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = dom.doc.createElement("div")
  dom.doc.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

describe("ConfigField + ConfigNumberInput + ConfigSection", () => {
  it("links <label htmlFor> to input id and wires description via aria-describedby", async () => {
    const i18n = await createI18n()
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <ConfigSection title="Zeiten">
          <ConfigField>
            <ConfigField.Label icon={null} label="Frageanzeige" />
            <ConfigNumberInput value={5} min={3} max={15} onChange={vi.fn()} />
            <ConfigField.Description>Anzeigedauer in Sekunden.</ConfigField.Description>
          </ConfigField>
          <ConfigField>
            <ConfigField.Label icon={null} label="Antwortzeit" />
            <ConfigNumberInput value={20} min={5} max={120} onChange={vi.fn()} />
            <ConfigField.Description>Antwortzeit in Sekunden.</ConfigField.Description>
          </ConfigField>
        </ConfigSection>
      </I18nextProvider>,
    )

    const forIds = [...html.matchAll(/<label[^>]+for="([^"]+)"/g)].map((m) => m[1])
    const inputIds = [...html.matchAll(/<input[^>]+id="([^"]+)"/g)].map((m) => m[1])
    const descIds = [...html.matchAll(/<p[^>]+id="([^"]+)"/g)].map((m) => m[1])
    const describedByIds = [...html.matchAll(/aria-describedby="([^"]+)"/g)].map((m) => m[1])

    expect(forIds).toHaveLength(2)
    expect(inputIds).toEqual(forIds)
    expect(new Set(inputIds).size).toBe(2)
    expect(descIds).toHaveLength(2)
    expect(describedByIds).toEqual(descIds)

    // ConfigSection uses <section aria-labelledby="..."> matching <h2 id="...">
    const sectionMatch = /<section[^>]+aria-labelledby="([^"]+)"/.exec(html)
    const h2Match = /<h2[^>]+id="([^"]+)"/.exec(html)
    expect(sectionMatch?.[1]).toBeTruthy()
    expect(h2Match?.[1]).toBe(sectionMatch?.[1])
  })

  it.each([
    ["1", "Mindestens 3\u00a0Sekunden."],
    ["5.5", quizzDe.question.config.wholeSeconds],
  ])("describes invalid input %s without committing it", async (raw, message) => {
    const i18n = await createI18n()
    const onChange = vi.fn()
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ConfigField>
            <ConfigField.Label icon={null} label="Frageanzeige" />
            <ConfigNumberInput value={5} min={3} max={15} onChange={onChange} />
            <ConfigField.Description>Hilfetext</ConfigField.Description>
          </ConfigField>
        </I18nextProvider>,
      )
    })

    const input = container.querySelectorAll("input")[0]
    const initialDescribedBy = input.getAttribute("aria-describedby")
    expect(initialDescribedBy).toBeTruthy()
    expect(input.getAttribute("aria-invalid")).toBeNull()

    // Use the prototype setter so React's value tracker detects the change.
    act(() => {
      input.focus()
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(
        input,
        raw,
      )
      input.dispatchEvent({ type: "input", bubbles: true })
      input.dispatchEvent({ type: "change", bubbles: true })
      input.dispatchEvent({ type: "keyup", bubbles: true })
    })

    expect(input.getAttribute("aria-invalid")).toBe("true")
    const alerts = container.querySelectorAll('[role="alert"]')
    expect(alerts).toHaveLength(1)
    expect(alerts[0].textContent).toBe(message)
    const alertId = alerts[0].getAttribute("id")
    const errorDescribedBy = input.getAttribute("aria-describedby").split(" ")
    expect(errorDescribedBy).toContain(initialDescribedBy)
    expect(errorDescribedBy).toContain(alertId)
    expect(onChange).not.toHaveBeenCalled()
  })

  it("renders the seconds unit from the common translation unless the caller passes one", async () => {
    const i18n = createInstance()
    await i18n.init({
      lng: "de",
      fallbackLng: "de",
      ns: ["common"],
      resources: {
        de: { common: { ...commonDe, seconds: "SEKUNDEN" } },
      },
    })
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <ConfigField>
          <ConfigField.Label icon={null} label="Frageanzeige" />
        </ConfigField>
        <ConfigField>
          <ConfigField.Label icon={null} label="Tempo" unit="min" />
        </ConfigField>
      </I18nextProvider>,
    )

    expect(html).toContain("(SEKUNDEN)")
    expect(html).toContain("(min)")
    expect(html).not.toContain("(sec)")
  })
})
