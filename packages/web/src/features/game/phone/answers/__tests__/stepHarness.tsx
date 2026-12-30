import { click, find, findAll, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import { useState, type JSX } from "react"
import { I18nextProvider } from "react-i18next"
import { vi } from "vitest"
import common from "../../../../../locales/de/common.json"
import game from "../../../../../locales/de/game.json"
import quizz from "../../../../../locales/de/quizz.json"
import { PhoneQuestionBoard } from "../../PhoneQuestionBoard"
import { toPayload } from "../../useAnswerDraft"
import type { DraftValue, PhoneAnswerProps, PhoneQuestion } from "../types"

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, resources: { de: { common, game, quizz } } })

type Node = {
  nodeType: number; nodeValue?: string; textContent?: string; children?: Node[]
  getAttribute?(name: string): string | null
}
let screen: Node
let focus: Node | undefined

/** What is on screen, in reading order. */
export const text = (node: Node = screen): string =>
  node.nodeType === 3 ? node.nodeValue ?? "" : node.children?.length ? node.children.map(text).join("") : node.textContent ?? ""
export const focusedText = () => focus && text(focus)

const nodes = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(nodes)]
/** What stands on one tile. */
export const textOn = (id: string) => nodes(screen).filter(node => node.getAttribute?.("data-testid") === id).map(text).join()

/** The sentences that say what to do. */
export const hints = () => findAll(props => "data-hint" in props).map(props => props.children)

export const byId = (id: string) => find(props => props["data-testid"] === id)

/** Taps like a person: well after the lock against double taps. */
export function tap(target: string | ReturnType<typeof find>) {
  vi.advanceTimersByTime(1000)
  click(typeof target === "string" ? byId(target) : target)
}

/** Shows a field with question and draft around it, as the question page does. */
export function mount(Field: (props: PhoneAnswerProps) => JSX.Element, question: PhoneQuestion, initial: DraftValue, props: Partial<PhoneAnswerProps> = {}) {
  const sent = vi.fn()
  const draft = { value: initial }
  let replace: (question: PhoneQuestion, value: DraftValue) => void = () => {}
  function View() {
    const [state, setState] = useState({ question, value: initial })
    draft.value = state.value
    replace = (next, value) => setState({ question: next, value })
    return (
      <div ref={node => { if (node) screen = node as unknown as Node }}>
        <PhoneQuestionBoard question={state.question} clock={null}>
          <Field
            question={state.question} value={state.value} locked={false} prefix=""
            onChange={value => setState({ ...state, value })}
            onSubmit={value => sent(toPayload(state.question, value))}
            {...props}
          />
        </PhoneQuestionBoard>
      </div>
    )
  }
  vi.useFakeTimers({ toFake: ["performance"] })
  setupDom()
  focus = undefined
  const create = document.createElement.bind(document)
  // The board asks here which scene is on.
  Object.assign(document, { documentElement: create("html") })
  document.createElement = (tag: string) => {
    const element = create(tag)
    element.focus = () => { focus = element as unknown as Node }
    return element
  }
  render(<I18nextProvider i18n={i18n}><View /></I18nextProvider>)
  return { sent, draft, replace: (next: PhoneQuestion, value: DraftValue) => replace(next, value) }
}
