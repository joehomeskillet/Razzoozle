import type { Question } from "@razzoozle/common/types/game"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import { questionValidator } from "@razzoozle/common/validators/quizz"
import { QuizzEditorProvider, useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import errorsDe from "@razzoozle/web/locales/de/errors.json"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"
import { createInstance } from "i18next"
import { act, type ReactElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuestionEditorAcceptedAnswers from "../QuestionEditorAcceptedAnswers"
import QuestionEditorAnswers from "../QuestionEditorAnswers"
import QuestionEditorTitle from "../QuestionEditorTitle"

type ListenerEntry = { fn: (ev: any) => void; capture: boolean }

function createTestDom() {
  const winListeners = new Map<string, ListenerEntry[]>()
  const docListeners = new Map<string, ListenerEntry[]>()

  const makeNode = (nodeType: number, tag: string) => {
    const children: any[] = []
    const attrs = new Map<string, string>()
    const listeners = new Map<string, ListenerEntry[]>()
    let ownText = ""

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
        const siblings = node.parentNode?.children
        if (!siblings) return null
        const idx = siblings.indexOf(node)
        return idx >= 0 ? (siblings[idx + 1] ?? null) : null
      },
      get previousSibling() {
        const siblings = node.parentNode?.children
        if (!siblings) return null
        const idx = siblings.indexOf(node)
        return idx > 0 ? siblings[idx - 1] : null
      },
      className: "",
      get textContent(): string {
        return children.length ? children.map((child) => child.textContent).join("") : ownText
      },
      set textContent(value: string) {
        ownText = value
        children.splice(0)
      },
      get firstElementChild() {
        return children.find((child) => child.nodeType === 1)
      },
      get childElementCount() {
        return children.filter((child) => child.nodeType === 1).length
      },
      value: "",
      checked: false,
      disabled: false,
      get options() {
        return children.filter((c) => c.tagName === "OPTION")
      },
      selected: false,
      style: {
        setProperty: () => {},
        getPropertyValue: () => "",
      },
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
        if (name === "value") node.value = str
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
        const list = listeners.get(type) ?? []
        listeners.set(
          type,
          list.filter((l) => !(l.fn === fn && l.capture === capture)),
        )
      },
      // This shim has no layout or animation frames, so nothing moves the cursor here.
      closest: () => null,
      contains(target: any): boolean {
        if (target === node) return true
        return children.some((c) => c.contains?.(target))
      },
      focus() {
        doc.activeElement = node
      },
      click() {
        if (node.disabled) return
        node.dispatchEvent({ type: "click", bubbles: true, cancelable: true })
      },
      getBoundingClientRect: () => ({
        top: 100,
        bottom: 144,
        left: 100,
        right: 356,
        width: 256,
        height: 44,
      }),
      querySelectorAll(selector: string) {
        const results: any[] = []
        const visit = (cur: any) => {
          for (const child of cur.children ?? []) {
            if (matchesSelector(child, selector)) results.push(child)
            visit(child)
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
        // Capture phase: window -> doc -> path top-down
        invoke(winListeners.get(ev.type), win, true)
        if (!ev.propagationStopped) invoke(docListeners.get(ev.type), doc, true)
        for (let i = path.length - 1; i >= 0 && !ev.propagationStopped; i--) {
          invoke(path[i].listenersMap?.get(ev.type), path[i], true)
        }
        // Bubble phase: path bottom-up -> doc -> window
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

  function matchesSelector(el: any, selector: string): boolean {
    if (el.nodeType !== 1) return false
    if (selector === "button") return el.tagName === "BUTTON"
    if (selector === "input") return el.tagName === "INPUT"
    if (selector === "label") return el.tagName === "LABEL"
    if (selector === "p") return el.tagName === "P"
    if (selector === "select") return el.tagName === "SELECT"
    if (selector === "span") return el.tagName === "SPAN"
    if (selector.startsWith("[") && selector.endsWith("]")) {
      const inner = selector.slice(1, -1)
      const [attr, val] = inner.split("=")
      if (val !== undefined) {
        return el.getAttribute(attr) === val.replace(/^["']|["']$/g, "")
      }
      return el.hasAttribute(attr)
    }
    return false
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

const createI18n = async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: "de",
    ns: ["quizz", "errors"],
    resources: { de: { quizz: quizzDe, errors: errorsDe } },
  })
  return i18n
}

let root: Root
let container: any
let doc: any

beforeEach(() => {
  const dom = createTestDom()
  doc = dom.doc
  vi.stubGlobal("document", dom.doc)
  vi.stubGlobal("window", dom.win)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = doc.createElement("div")
  doc.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

const mountEditor = async (question: Question, ui: ReactElement) => {
  const i18n = await createI18n()
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QuizzEditorProvider
          initialData={{
            id: "q1",
            subject: "Test",
            questions: [question],
          }}
        >
          {ui}
        </QuizzEditorProvider>
      </I18nextProvider>,
    )
  })
}

const renderSsr = async (question: Question, ui: ReactElement) => {
  const i18n = await createI18n()
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <QuizzEditorProvider
        initialData={{
          id: "q1",
          subject: "Test",
          questions: [question],
        }}
      >
        {ui}
      </QuizzEditorProvider>
    </I18nextProvider>,
  )
}

const fields = () => container.querySelectorAll("input").filter((input: HTMLElement) =>
  input.getAttribute("data-testid")?.startsWith("answer-input-"))
const marks = () => container.querySelectorAll("input").filter((input: HTMLInputElement) =>
  input.type === "radio" || input.type === "checkbox")
const checked = () => marks().map((mark: HTMLInputElement) => mark.checked)
const type = (index: number, value: string) => act(() => {
  Object.assign(fields()[index], { value, selectionStart: value.length, selectionEnd: value.length })
  fields()[index].dispatchEvent({ type: "input", inputType: "insertText" })
})

describe("QuestionEditorAnswers", () => {
  it("preserves legacy multiple solutions on choice until clicked, then enforces single solution", async () => {
    await mountEditor(
      {
        type: "choice",
        question: "Welche Farbe?",
        answers: ["Rot", "Blau", "Grün"],
        solutions: [0, 1],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )

    // Both stored marks show until one is chosen.
    expect(checked()).toEqual([true, true, false, false])
    expect(marks()[0].type).toBe("checkbox")
    act(() => marks()[1].click())
    expect(checked()).toEqual([false, true, false, false])
    expect(marks()[0].type).toBe("radio")
  })

  it("enforces single solution and fixed 2 answers for boolean", async () => {
    await mountEditor(
      {
        type: "boolean",
        question: "Erde ist rund?",
        answers: ["Wahr", "Falsch"],
        solutions: [0],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )

    expect(container.querySelectorAll("button")).toHaveLength(0)
    expect(fields()).toHaveLength(2)
    act(() => marks()[1].click())
    expect(checked()).toEqual([false, true])
  })

  it("allows multiple solutions on multiple-select and connects hint via aria-describedby", async () => {
    await mountEditor(
      {
        type: "multiple-select",
        question: "Primzahlen?",
        answers: ["2", "3", "4"],
        solutions: [0],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )

    const hint = container.querySelectorAll('[role="status"]')[0]
    expect(hint).toBeTruthy()
    expect(marks()[0].getAttribute("aria-describedby")).toBe(hint.getAttribute("id"))
    act(() => marks()[1].click())
    expect(checked()).toEqual([true, true, false, false])
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(0)
  })

  it.each([{ solutions: [2] }, { solutions: [1, 2] }])("can reselect an extra answer of a legacy boolean ($solutions)", async ({ solutions }) => {
    let current!: Question
    function Probe() {
      current = useQuizzEditor().currentQuestion
      return null
    }
    await mountEditor(
      {
        type: "boolean",
        question: "Erde ist rund?",
        answers: ["Wahr", "Falsch", "Vielleicht"],
        solutions,
        cooldown: 5,
        time: 20,
      },
      <><QuestionEditorAnswers /><Probe /></>,
    )

    act(() => marks()[0].click())
    expect(checked()).toEqual([true, false, false])
    act(() => marks()[2].click())
    expect(questionValidator.parse(current).solutions).toEqual([2])
    act(() => marks()[1].click())
    type(2, "")
    expect(dropEmptyAnswers(current)).toMatchObject({ answers: ["Wahr", "Falsch"], solutions: [1] })
  })

  it("hides solution toggles for all unscored types and uses domain-specific labels", async () => {
    for (const type of ["poll", "word-cloud", "brainstorm", "micro-lesson"] as const) {
      const html = await renderSsr(
        {
          type,
          question: "Frage",
          answers: ["Eins", "Zwei"],
          solutions: [],
          cooldown: 5,
          time: 20,
        },
        <QuestionEditorAnswers />,
      )
      expect(html).not.toMatch(/type="(radio|checkbox)"/)
    }

    const wcHtml = await renderSsr(
      {
        type: "word-cloud",
        question: "Wortwolke",
        answers: ["Baum", "Wald"],
        solutions: [],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )
    expect(wcHtml).toContain("Beispiele (freiwillig)")
    expect(wcHtml).toContain("Beispiel A (freiwillig)")

    const bsHtml = await renderSsr(
      {
        type: "brainstorm",
        question: "Brainstorm",
        answers: ["Solar", "Wind"],
        solutions: [],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )
    expect(bsHtml).toContain("Beispiele (freiwillig)")
    expect(bsHtml).toContain("Beispiel A (freiwillig)")

    const mlHtml = await renderSsr(
      {
        type: "micro-lesson",
        question: "Lektion",
        answers: ["Zeile 1", "Zeile 2"],
        solutions: [],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )
    expect(mlHtml).toContain("Zeile hinzufügen")
    expect(mlHtml).toContain("Merktext")
  })

  it("serializes a micro-lesson with exactly one non-empty answer after removal", async () => {
    const capture = vi.fn()
    function ReadSnapshot() {
      const { createSnapshot } = useQuizzEditor()
      return <button onClick={() => capture(JSON.parse(createSnapshot()).questions[0])}>Snapshot</button>
    }
    await mountEditor(
      {
        type: "micro-lesson",
        question: "Lektion",
        answers: ["Erster Absatz", "Zweiter Absatz"],
        solutions: [],
        cooldown: 5,
        time: 20,
      },
      <><QuestionEditorAnswers /><ReadSnapshot /></>,
    )

    const removals = () =>
      container.querySelectorAll(`[aria-label="${quizzDe.microLesson.removeLineCountLabel}"]`)
    expect(removals()).toHaveLength(2)

    act(() => {
      removals()[1].click()
    })

    expect(container.querySelectorAll("input")).toHaveLength(1)
    expect(removals()).toHaveLength(0)
    act(() => container.querySelectorAll("button").at(-1).click())
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({
      type: "micro-lesson",
      answers: ["Erster Absatz"],
      solutions: [],
    }))
  })

  it("shows plain rows with the formatted text and the mark in words", async () => {
    const html = await renderSsr(
      {
        type: "choice",
        question: "Test?",
        answers: ["Einfacher Text", "**Fetter Text**"],
        solutions: [0],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )
    const words = (text: string) => html.split(`>${text}</span>`).length - 1
    expect([words("Richtig"), words("Als richtig markieren")]).toEqual([1, 3])
    expect(html).toContain("<strong>Fetter Text</strong>")
    expect(html).not.toContain("bg-answer-")
    expect(html).not.toContain("<button")
  })

  it("renders unscored and micro-lesson editors even when solutions or micro-lesson answers are omitted, while confidence only explains itself", async () => {
    const pollHtml = await renderSsr(
      {
        type: "poll",
        question: "Meinung?",
        answers: ["Ja", "Nein"],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )
    expect(pollHtml).toContain("Ja")
    expect(pollHtml).not.toMatch(/type="(radio|checkbox)"/)

    const mlHtml = await renderSsr(
      {
        type: "micro-lesson",
        question: "Merksatz",
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )
    expect(mlHtml).toContain("1")
    expect(mlHtml).toContain("Merktext")

    const confidenceHtml = await renderSsr(
      {
        type: "confidence",
        question: "Wie sicher?",
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAnswers />,
    )
    expect(confidenceHtml).toContain(quizzDe.noAnswers.confidence)
    expect(confidenceHtml).not.toMatch(/<(input|button)/)
  })
})

it("two_stored_answers_show_four_fields", async () => {
  let editor!: ReturnType<typeof useQuizzEditor>
  function Probe() {
    editor = useQuizzEditor()
    return null
  }
  await mountEditor(
    { type: "choice", question: "Hauptstadt?", answers: ["Basel", "Bern"], solutions: [1], cooldown: 5, time: 20 },
    <><QuestionEditorAnswers /><Probe /></>,
  )
  expect(fields().map((field: HTMLInputElement) => field.value)).toEqual(["Basel", "Bern", "", ""])
  expect(editor.isDirty).toBe(false)

  type(2, "Genf")
  expect(editor.currentQuestion).toMatchObject({ answers: ["Basel", "Bern", "Genf"], solutions: [1] })
  expect(editor.isDirty).toBe(true)
  type(2, "")
  expect(editor.isDirty).toBe(false)

  // The gap in between stays until saving drops it, together with the shift of the solution.
  type(3, "Chur")
  act(() => marks()[3].click())
  expect(editor.currentQuestion).toMatchObject({ answers: ["Basel", "Bern", "", "Chur"], solutions: [3] })
  expect(dropEmptyAnswers(editor.currentQuestion)).toMatchObject({ answers: ["Basel", "Bern", "Chur"], solutions: [2] })
  // A marked line keeps its place while it is blank.
  type(3, "")
  type(0, "Zug")
  expect(editor.currentQuestion).toMatchObject({ answers: ["Zug", "Bern", "", ""], solutions: [3] })
})

describe("QuestionEditorTitle", () => {
  it("associates label/htmlFor with input and applies design tokens", async () => {
    const html = await renderSsr(
      {
        type: "choice",
        question: "Welche Hauptstadt?",
        answers: ["A", "B"],
        solutions: [0],
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorTitle />,
    )

    const forMatch = /for="([^"]+)"/.exec(html)
    const idMatch = /id="([^"]+)"/.exec(html)
    expect(forMatch?.[1]).toBeTruthy()
    expect(idMatch?.[1]).toBe(forMatch?.[1])
    expect(html).toContain("rounded-theme")
    expect(html).toContain("border-hairline")
    expect(html).not.toContain("text-gray-")
  })
})

describe("QuestionEditorAcceptedAnswers", () => {
  it("offers the first field right away and stays calm about blank ones", async () => {
    await mountEditor(
      {
        type: "type-answer",
        question: "Hauptstadt?",
        acceptedAnswers: [],
        matchMode: "normalized",
        cooldown: 5,
        time: 20,
      },
      <QuestionEditorAcceptedAnswers />,
    )
    const inputs = () => container.querySelectorAll("input")
    expect(inputs().map((input: HTMLInputElement) => input.getAttribute("aria-label")))
      .toEqual(["Richtige Antwort 1"])

    const add = container.querySelectorAll("button").at(-1)
    expect(add.textContent).toBe("Weitere Schreibweise")
    act(() => add.click())
    expect(inputs()).toHaveLength(2)

    act(() => {
      inputs()[1].dispatchEvent({ type: "focusout", bubbles: true })
    })
    expect(inputs()[1].getAttribute("aria-invalid")).toBeNull()
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0)
  })
})
