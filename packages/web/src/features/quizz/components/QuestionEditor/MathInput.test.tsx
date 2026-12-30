import { splitMath } from "@razzoozle/common/utils/mathText"
import Markdown from "@razzoozle/web/components/Markdown"
import { createDomDocument, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, createRef, useState, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { activeField, fromField, toField } from "../../markedField"
import { MarkedInput } from "./MarkedInput"
import { MathInput } from "./MathInput"

const fraction = "\\(\\frac{3}{4}\\)"

it.each([">= 5", "> 5", ">5", "- 5", "+ 5", "1. Teil", "<x>", "Zeile 1\n\nZeile 2", "# 1", "---"])(
  "preview keeps literal answer %s", text => {
    const html = renderToStaticMarkup(<MathInput multiline text={text} onText={vi.fn()} />)
    expect(html.slice(html.indexOf('aria-hidden="true"'))).toContain(text.replace("<", "&lt;").replace(">", "&gt;"))
  },
)

/** Mounts into the DOM shim; the caller only renders. */
function mounted(run: (tools: { container: DomElement; doc: ReturnType<typeof createDomDocument>; render: (ui: ReactNode) => void }) => void) {
  const doc = createDomDocument()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  const root = createRoot(container as unknown as HTMLElement)
  try {
    run({ container: container as unknown as DomElement, doc, render: ui => act(() => root.render(ui)) })
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
}

/** The first field of the DOM shim, driven through the listeners it was given. */
function drive(container: DomElement, doc: ReturnType<typeof createDomDocument>) {
  const wrapper = container.children[0] as DomElement
  const input = (wrapper.children as DomElement[]).find(node => node.tagName === "INPUT")!
  const listener = (type: string) => vi.mocked(input.addEventListener).mock.calls
    .filter(([name]) => name === type).at(-1)![1] as (event: object) => void
  const select = (start: number, end = start) => Object.assign(input, { selectionStart: start, selectionEnd: end })
  const send = (inputType: string, value: string, caret = value.length) => act(() => {
    Object.assign(input, { value })
    select(caret)
    listener("input")({ inputType })
  })
  const focus = () => act(() => {
    doc.activeElement = input
    const key = Object.keys(input).find(name => name.startsWith("__reactProps"))!
    Reflect.get(input, key).onFocus({ currentTarget: input })
  })
  Object.assign(input, {
    focus,
    setSelectionRange: select,
    setRangeText: (text: string, start: number, end: number) => {
      const value = String(Reflect.get(input, "value") ?? "")
      Object.assign(input, { value: value.slice(0, start) + text + value.slice(end) })
      select(start + text.length)
    },
    dispatchEvent: () => true,
  })
  return { input, listener, select, send, focus }
}

it("accepts the native element ref for each field", () => {
  const multiline = createRef<HTMLTextAreaElement>()
  const single = createRef<HTMLInputElement>()
  mounted(({ render }) => {
    render(<>
      <MathInput ref={multiline} multiline text="" onText={vi.fn()} />
      <MathInput ref={single} text="" onText={vi.fn()} />
    </>)
    expect(multiline.current?.tagName).toBe("TEXTAREA")
    expect(single.current?.tagName).toBe("INPUT")
  })
})

it("an unfinished opener stays text when a formula follows it", () => {
  let saved = ""
  function Editor() {
    const [text, setText] = useState("")
    return <MathInput text={text} onText={value => { saved = value; setText(value) }} />
  }
  mounted(({ container, doc, render }) => {
    render(<Editor />)
    const { input, select, send, focus } = drive(container, doc)
    Object.assign(doc, { execCommand: () => {
      send("insertText", "a \\(b 3/4")
      return true
    } })
    focus()
    send("insertText", "a \\(b ")
    select(6)
    act(() => activeField.current!.begin().insertFormula("\\frac{3}{4}"))
    expect(input).toMatchObject({ value: "a \\(b 3/4" })
  })

  // Stored: the opener is parted by a word joiner, which shows nothing.
  expect(saved).toBe("a \\\u2060(b " + fraction)
  expect(splitMath(saved)).toEqual([
    { kind: "text", text: "a \\\u2060(b " },
    { kind: "math", tex: "\\frac{3}{4}", raw: fraction },
  ])
  // Read again: what the field showed.
  expect(toField(saved)).toEqual({
    value: "a \\(b 3/4",
    marks: [{ kind: "math", start: 6, end: 9, tex: "\\frac{3}{4}" }],
  })
  expect(fromField(toField(saved))).toBe(saved)
  // Shown on the beamer and the phone: backslash and bracket, then the formula.
  const shown = renderToStaticMarkup(<Markdown>{saved}</Markdown>)
  expect(shown).toContain("a \\\u2060(b ")
  expect(shown).toContain("<span>" + fraction + "</span>")
})

it("keeps literal code visible and targets the first actual formula in the preview", () => {
  const html = renderToStaticMarkup(<MathInput text={"`\\(x\\)` " + fraction} onText={vi.fn()} />)
  const preview = html.slice(html.indexOf('aria-hidden="true"'))
  expect(preview).toContain("<code>\\(x\\)</code>")
  expect(preview).toContain('data-formula="0"')
  expect(preview).not.toContain('data-formula="1"')
})

it("redo after deleting a gap bracket puts the caret where the deletion did", () => {
  mounted(({ container, doc, render }) => {
    const states: string[] = []
    render(<MarkedInput
      state={{ value: "[der]", marks: [{ kind: "gap", id: "a", start: 0, end: 5 }] }}
      onState={state => states.push(state.value)}
      preview={null}
    />)
    const { input, listener, select, send, focus } = drive(container, doc)
    // As the browser does: the caret ends behind the inserted text.
    Object.assign(doc, { execCommand: (_: string, __: boolean, text: string) => {
      send("insertText", text)
      return true
    } })
    Object.assign(input, { value: "[der]" })
    focus()
    select(1)
    act(() => listener("beforeinput")({ inputType: "deleteContentBackward", cancelable: true, preventDefault: vi.fn() }))
    expect(input).toMatchObject({ selectionStart: 0, selectionEnd: 0 })
    send("historyUndo", "[der]")
    send("historyRedo", "der")
    expect(states.at(-1)).toBe("der")
    expect(input).toMatchObject({ selectionStart: 0, selectionEnd: 0 })
  })
})

it("renders_plain_until_typeset_without_changing_the_saved_text", () => {
  const onText = vi.fn()
  const html = renderToStaticMarkup(
    <MathInput multiline aria-label="Frage" text={"**Ist** " + fraction} onText={onText} />,
  )
  expect(html).toContain("<textarea")
  expect(html).toContain('aria-label="Frage"')
  expect(html).toContain("**Ist** 3/4")
  expect(html).toContain("<strong>Ist</strong>")
  expect(html).not.toContain("\\(")
  expect(onText).not.toHaveBeenCalled()
})

it("undo_tells_text_from_formula", () => {
  const doc = createDomDocument()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  const root = createRoot(container as unknown as HTMLElement)
  let saved = ""
  function Editor() {
    const [text, setText] = useState("")
    return <MathInput text={text} onText={value => { saved = value; setText(value) }} />
  }
  try {
    act(() => root.render(<Editor />))
    const wrapper = container.children[0] as DomElement
    const input = (wrapper.children as DomElement[]).find(node => node.tagName === "INPUT")!
    const listener = (type: string) => vi.mocked(input.addEventListener).mock.calls
      .filter(([name]) => name === type).at(-1)![1] as (event: { inputType: string }) => void
    const select = (start: number, end = start) => Object.assign(input, { selectionStart: start, selectionEnd: end })
    const send = (inputType: string, value: string, caret = value.length) => act(() => {
      Object.assign(input, { value })
      select(caret)
      listener("input")({ inputType })
    })
    const focus = () => {
      doc.activeElement = input
      const key = Object.keys(input).find(name => name.startsWith("__reactProps"))!
      Reflect.get(input, key).onFocus({ currentTarget: input })
    }
    Object.assign(input, { focus, setSelectionRange: select })
    Object.assign(doc, { execCommand: () => {
      send("insertText", "3/4")
      return true
    } })
    act(focus)
    send("insertText", "3/4")
    select(0, 3)
    act(() => activeField.current!.begin().insertFormula("\\frac{3}{4}"))
    expect(saved).toBe(fraction)
    send("historyUndo", "3/4")
    expect(saved).toBe("3/4")
    expect(input).toMatchObject({ selectionStart: 0, selectionEnd: 3 })
    send("historyRedo", "3/4")
    expect(saved).toBe(fraction)
    send("insertText", "3/14", 3)
    expect(saved).toBe("3/14")
    send("historyUndo", "3/4")
    expect(saved).toBe(fraction)
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
  expect(activeField.current).toBeNull()
})
