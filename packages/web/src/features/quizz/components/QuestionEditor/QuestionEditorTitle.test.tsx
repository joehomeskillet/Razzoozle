import type { Question } from "@razzoozle/common/types/game"
import { QuizzEditorProvider, useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"
import { createInstance } from "i18next"
import { act, type ReactElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuestionEditorAcceptedAnswers from "./QuestionEditorAcceptedAnswers"
import QuestionEditorTitle, { fitTitleField } from "./QuestionEditorTitle"

const LONG_TITLE =
  "Welcher Planet ist der Sonne am naechsten und warum ist das fuer die Klasse heute so wichtig?"

type ListenerEntry = { fn: (ev: Record<string, unknown>) => void; capture: boolean }

function createMinimalDom(): { doc: any; win: any } {
  const docListeners = new Map<string, ListenerEntry[]>()
  const inputProto = {
    get value() {
      return (this as { _val?: string })._val ?? ""
    },
    set value(v: string) {
      ;(this as { _val?: string })._val = String(v)
    },
  }

  const makeNode = (nodeType: number, tag: string): any => {
    const children: any[] = []
    const attrs = new Map<string, string>()
    const listeners = new Map<string, ListenerEntry[]>()
    const node: any = {
      nodeType,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      parentNode: null,
      ownerDocument: null,
      children,
      childNodes: children,
      className: "",
      textContent: "",
      hidden: false,
      value: "",
      style: { setProperty: () => {}, getPropertyValue: () => "" },
      get firstChild() {
        return children[0] ?? null
      },
      get firstElementChild() {
        return children.find((child) => child.nodeType === 1) ?? null
      },
      get childElementCount() {
        return children.filter((child) => child.nodeType === 1).length
      },
      appendChild(child: ReturnType<typeof makeNode>) {
        if (child.parentNode) child.parentNode.removeChild(child)
        child.parentNode = node
        children.push(child)
        return child
      },
      insertBefore(child: ReturnType<typeof makeNode>, ref: ReturnType<typeof makeNode>) {
        if (child.parentNode) child.parentNode.removeChild(child)
        child.parentNode = node
        const idx = ref ? children.indexOf(ref) : -1
        if (idx >= 0) children.splice(idx, 0, child)
        else children.push(child)
        return child
      },
      removeChild(child: ReturnType<typeof makeNode>) {
        const idx = children.indexOf(child)
        if (idx >= 0) {
          children.splice(idx, 1)
          child.parentNode = null
        }
        return child
      },
      setAttribute(name: string, val: string) {
        attrs.set(name, String(val))
        if (name === "value") node.value = String(val)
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
      addEventListener(type: string, fn: ListenerEntry["fn"], opts?: boolean | { capture?: boolean }) {
        const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
        const list = listeners.get(type) ?? []
        list.push({ fn, capture })
        listeners.set(type, list)
      },
      removeEventListener(type: string, fn: ListenerEntry["fn"], opts?: boolean | { capture?: boolean }) {
        const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
        listeners.set(
          type,
          (listeners.get(type) ?? []).filter((entry) => !(entry.fn === fn && entry.capture === capture)),
        )
      },
      focus() {},
      querySelectorAll(selector: string) {
        const results: Array<ReturnType<typeof makeNode>> = []
        const visit = (cur: { children?: Array<ReturnType<typeof makeNode>> }) => {
          for (const child of cur.children ?? []) {
            if (child.nodeType === 1 && child.tagName === selector.toUpperCase()) results.push(child)
            visit(child)
          }
        }
        visit(node)
        return results
      },
      listenersMap: listeners,
    }
    if (tag === "input" || tag === "textarea") Object.setPrototypeOf(node, inputProto)
    return node
  }

  const win: any = {
    document: null,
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
    body: null,
    createElement(tag: string) {
      const el = makeNode(1, tag)
      el.ownerDocument = doc
      return el
    },
    createElementNS(_ns: string, tag: string) {
      return doc.createElement(tag)
    },
    createTextNode(text: string) {
      const tn = makeNode(3, "#text")
      tn.textContent = text
      tn.ownerDocument = doc
      return tn
    },
    createComment(text: string) {
      const cm = makeNode(8, "#comment")
      cm.textContent = text
      cm.ownerDocument = doc
      return cm
    },
    addEventListener(type: string, fn: ListenerEntry["fn"], opts?: boolean | { capture?: boolean }) {
      const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture)
      const list = docListeners.get(type) ?? []
      list.push({ fn, capture })
      docListeners.set(type, list)
    },
    removeEventListener() {},
  }
  win.document = doc as unknown as ReturnType<typeof makeNode>
  doc.body = makeNode(1, "body")
  doc.body.ownerDocument = doc
  return { doc, win }
}

const createI18n = async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: "de",
    ns: ["quizz"],
    resources: { de: { quizz: quizzDe } },
  })
  return i18n
}

const question = (overrides: Partial<Question>): Question =>
  ({
    type: "choice",
    question: "Planeten",
    answers: ["Erde", "Mars"],
    solutions: [0],
    cooldown: 5,
    time: 20,
    ...overrides,
  }) as Question

let root: Root
let container: ReturnType<ReturnType<typeof createMinimalDom>["doc"]["createElement"]>
const seen = { question: "" }

function Probe({ ui }: { ui: ReactElement }) {
  const editor = useQuizzEditor()
  seen.question = editor.currentQuestion.question
  return ui
}

beforeEach(() => {
  const dom = createMinimalDom()
  vi.stubGlobal("document", dom.doc)
  vi.stubGlobal("window", dom.win)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = dom.doc.createElement("div")
  dom.doc.body?.appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
  seen.question = ""
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

const mount = async (current: Question, ui: ReactElement) => {
  const i18n = await createI18n()
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QuizzEditorProvider initialData={{ id: "q1", subject: "Test", questions: [current] }}>
          <Probe ui={ui} />
        </QuizzEditorProvider>
      </I18nextProvider>,
    )
  })
}

const renderSsr = async (current: Question, ui: ReactElement) => {
  const i18n = await createI18n()
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <QuizzEditorProvider initialData={{ id: "q1", subject: "Test", questions: [current] }}>
        {ui}
      </QuizzEditorProvider>
    </I18nextProvider>,
  )
}

const reactProps = (node: object) => {
  const key = Object.keys(node).find((name) => name.startsWith("__reactProps"))
  if (!key) throw new Error("rendered field has no React props")
  return Reflect.get(node, key) as {
    onKeyDown: (event: { key: string; preventDefault: () => void; nativeEvent: { isComposing: boolean } }) => void
  }
}

describe("QuestionEditorTitle", () => {
  it("keeps a long title in a wrapping textarea", async () => {
    const html = await renderSsr(question({ question: LONG_TITLE }), <QuestionEditorTitle />)
    const field = /<textarea\b[^>]*>/.exec(html)?.[0] ?? ""

    expect(field).toContain("field-sizing-content")
    expect(field).toContain("break-words")
    expect(field).toContain('rows="1"')
    expect(html).toContain(LONG_TITLE)
    expect(html).not.toMatch(/<input[\s>/]/)
  })

  it("does not store a line break when Enter is pressed or text is pasted", async () => {
    await mount(question({ question: "Planeten" }), <QuestionEditorTitle />)
    const field = container.querySelectorAll("textarea")[0]
    expect(field).toBeTruthy()
    const props = reactProps(field)

    const firstField = { focus: vi.fn() }
    Object.assign(document, { querySelector: () => firstField })
    const enter = {
      key: "Enter",
      preventDefault: vi.fn(),
      nativeEvent: { isComposing: false },
    }
    props.onKeyDown(enter)
    expect(enter.preventDefault).toHaveBeenCalledOnce()
    expect(firstField.focus).toHaveBeenCalledOnce()
    expect(seen.question).toBe("Planeten")

    const composing = {
      key: "Enter",
      preventDefault: vi.fn(),
      nativeEvent: { isComposing: true },
    }
    props.onKeyDown(composing)
    expect(composing.preventDefault).not.toHaveBeenCalled()
    expect(firstField.focus).toHaveBeenCalledOnce()

    act(() => {
      const value = "Planeten\nund Monde"
      Object.assign(field, { value, selectionStart: value.length, selectionEnd: value.length })
      field.listenersMap.get("input")[0].fn({ inputType: "insertFromPaste" })
    })
    expect(seen.question).toBe("Planeten und Monde")
    expect(seen.question).not.toMatch(/[\r\n]/)
  })

  it("grows the title to the measured content height when field-sizing is ignored", () => {
    vi.stubGlobal("CSS", { supports: () => false })
    const created: Array<{ text: string; width: string }> = []
    const doc = {
      body: {
        appendChild(node: { textContent: string; style: { width: string } }) {
          created.push({ text: node.textContent, width: node.style.width })
          return node
        },
      },
      defaultView: {
        getComputedStyle: () => ({
          boxSizing: "border-box",
          paddingTop: "16px",
          paddingRight: "16px",
          paddingBottom: "16px",
          paddingLeft: "16px",
          borderTopWidth: "0px",
          borderRightWidth: "0px",
          borderBottomWidth: "0px",
          borderLeftWidth: "0px",
          fontStyle: "normal",
          fontWeight: "600",
          fontSize: "20px",
          fontFamily: "Rubik",
          lineHeight: "28px",
          letterSpacing: "normal",
          overflowWrap: "break-word",
          wordBreak: "normal",
        }),
      },
      createElement() {
        return {
          textContent: "",
          style: { width: "" },
          offsetHeight: 168,
          remove() {},
        }
      },
    }
    const field = {
      value: LONG_TITLE,
      placeholder: "",
      style: { height: "", overflowY: "" },
      ownerDocument: doc,
      getBoundingClientRect: () => ({ width: 358 }),
    }

    fitTitleField(field as unknown as HTMLTextAreaElement)

    expect(created[0]?.text).toBe(LONG_TITLE)
    expect(created[0]?.width).toBe("358px")
    expect(field.style.height).toBe("168px")
    expect(field.style.overflowY).toBe("hidden")
  })

  it("refits the title when its width changes without a window resize", async () => {
    vi.stubGlobal("CSS", { supports: () => false })
    let onBoxResize: (() => void) | undefined
    class ResizeObserverFake {
      constructor(callback: () => void) {
        onBoxResize = callback
      }
      observe() {}
      disconnect() {}
    }
    const view = window as unknown as {
      ResizeObserver: typeof ResizeObserverFake
      getComputedStyle: () => Record<string, string>
    }
    view.ResizeObserver = ResizeObserverFake
    view.getComputedStyle = () => ({
      boxSizing: "border-box",
      paddingTop: "16px",
      paddingRight: "16px",
      paddingBottom: "16px",
      paddingLeft: "16px",
      borderTopWidth: "0px",
      borderRightWidth: "0px",
      borderBottomWidth: "0px",
      borderLeftWidth: "0px",
      fontStyle: "normal",
      fontWeight: "600",
      fontSize: "20px",
      fontFamily: "Rubik",
      lineHeight: "28px",
      letterSpacing: "normal",
      overflowWrap: "break-word",
      wordBreak: "normal",
    })

    let width = 358
    let mirrorHeight = 84
    type CreatedNode = {
      parentNode: { removeChild: (child: CreatedNode) => void } | null
      remove?: () => void
      getBoundingClientRect?: () => { width: number }
      style: { height: string }
    }
    const doc = document as unknown as { createElement: (tag: string) => CreatedNode }
    const origCreate = doc.createElement.bind(document)
    doc.createElement = (tag: string) => {
      const el = origCreate(tag)
      el.remove = () => {
        el.parentNode?.removeChild(el)
      }
      if (tag === "textarea") el.getBoundingClientRect = () => ({ width })
      if (tag === "div") Object.defineProperty(el, "offsetHeight", { get: () => mirrorHeight })
      return el
    }

    await mount(question({ question: LONG_TITLE }), <QuestionEditorTitle />)
    const field = container.querySelectorAll("textarea")[0]
    if (!field) throw new Error("title field missing")
    expect(field.style.height).toBe("84px")
    expect(onBoxResize).toEqual(expect.any(Function))

    mirrorHeight = 140
    act(() => {
      onBoxResize?.()
    })
    expect(field.style.height).toBe("84px")

    width = 343
    mirrorHeight = 112
    act(() => {
      onBoxResize?.()
    })
    expect(field.style.height).toBe("112px")
  })

  it("leaves the title height to field-sizing when the browser supports it", () => {
    vi.stubGlobal("CSS", {
      supports: (prop: string, value: string) => prop === "field-sizing" && value === "content",
    })
    const field = {
      value: LONG_TITLE,
      placeholder: "",
      style: { height: "", overflowY: "" },
      ownerDocument: { createElement: () => { throw new Error("mirror is unused when field-sizing works") } },
      getBoundingClientRect: () => ({ width: 358 }),
    }

    fitTitleField(field as unknown as HTMLTextAreaElement)

    expect(field.style.height).toBe("")
  })
})

describe("QuestionEditorAcceptedAnswers", () => {
  it("reserves room for the select arrow so it does not cover the label", async () => {
    const html = await renderSsr(
      question({
        type: "type-answer",
        question: "Hauptstadt?",
        acceptedAnswers: ["Berlin"],
        matchMode: "normalized",
      }),
      <QuestionEditorAcceptedAnswers />,
    )
    const select = /<select\b[^>]*>/.exec(html)?.[0] ?? ""
    expect(select).toContain("pl-3")
    expect(select).toContain("pr-9")
    expect(select).not.toContain("px-3")
  })
})
