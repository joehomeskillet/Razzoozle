import { findAll, find, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { SoloQuestion } from "@razzoozle/common/types/game"
import { createInstance } from "i18next"
import { act, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { vi } from "vitest"
import common from "../../../../../locales/de/common.json"
import errors from "../../../../../locales/de/errors.json"
import game from "../../../../../locales/de/game.json"
import quizz from "../../../../../locales/de/quizz.json"
import { PhoneSoloFrame } from "../PhoneSoloFrame"
import { useSoloStore } from "../../../stores/solo"

const i18n = createInstance()
void i18n.init({
  lng: "de", initAsync: false, interpolation: { escapeValue: false },
  resources: { de: { common, errors, game, quizz } },
})

type Node = {
  nodeType: number; nodeValue?: string; textContent?: string; children?: Node[]
  getAttribute?(name: string): string | null
}
let screen: Node

const textIn = (node: Node): string =>
  node.nodeType === 3 ? node.nodeValue ?? "" : node.children?.length ? node.children.map(textIn).join(" ") : node.textContent ?? ""
/** What is on screen, in reading order. */
export const text = () => textIn(screen).replace(/\s+/g, " ")

export const byId = (id: string) => find(props => props["data-testid"] === id)
export const allById = (id: string | RegExp) =>
  findAll(({ "data-testid": own }) => typeof own === "string" && (typeof id === "string" ? own === id : id.test(own)))

const words = (node: ReactNode): string =>
  Array.isArray(node) ? node.map(words).join("")
    : typeof node === "string" || typeof node === "number" ? String(node)
    : node && typeof node === "object" && "props" in node ? words((node.props as { children?: ReactNode }).children) : ""
/** Buttons and links with exactly this label. */
export const labelled = (label: string) => findAll(p => Boolean(p.onClick || p.href) && words(p.children) === label)

export const show = (ui: ReactNode) => render(
  <I18nextProvider i18n={i18n}>
    <div ref={node => { if (node) screen = node as unknown as Node }}>{ui}</div>
  </I18nextProvider>,
)

export const showQuestion = (ui: ReactNode) => show(ui && <PhoneSoloFrame current={1} total={2}>{ui}</PhoneSoloFrame>)

/** Lets replies arrive. */
export const settle = (run: () => unknown = () => {}) => act(async () => {
  await run()
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
})

/** Taps like a person: well after the lock against double taps. */
export function tap(target: string | ReturnType<typeof find>) {
  vi.advanceTimersByTime(400)
  const { disabled, onClick } = typeof target === "string" ? byId(target) : target
  return settle(() => { if (!disabled) onClick({ timeStamp: performance.now() }) })
}

export const visibility: (() => void)[] = []

export function setupSolo() {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date", "performance"] })
  setupDom()
  visibility.length = 0
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  Object.assign(window, { innerHeight: 844 })
  Object.assign(document, {
    fonts: { ready: new Promise(() => {}) },
    addEventListener: (type: string, run: () => void) => { if (type === "visibilitychange") visibility.push(run) },
    removeEventListener: (type: string, run: () => void) => {
      if (type === "visibilitychange") visibility.splice(visibility.indexOf(run), 1)
    },
  })
}

export const ask = (type: SoloQuestion["type"], fields: Partial<SoloQuestion> = {}): SoloQuestion =>
  ({ question: "Wie heisst die Bundesstadt?", type, time: 20, cooldown: 0, ...fields })

export const cities = ask("choice", { answers: ["Zürich", "Bern", "Genf", "Basel"] })

type State = ReturnType<typeof useSoloStore.getState>
/** An open question of a run, as the page has it after the reading time. */
export function open(question: SoloQuestion, state: Partial<State> = {}) {
  useSoloStore.setState({
    quizzId: "quiz", submissionId: "run-1", mode: "ranked", phase: "answering", currentIndex: 0,
    questions: [question, cities], answers: [], lastResult: null, answerEndsAt: undefined, assignment: null, error: null, ...state,
  })
}

/** What the server says to the next answers. A number is an HTTP error. */
export function replies(...list: (number | object)[]) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => {
    const reply = list.shift() ?? {}
    return {
      ok: typeof reply !== "number", status: typeof reply === "number" ? reply : 200,
      json: async () => reply, text: async () => "",
    }
  })
  vi.stubGlobal("fetch", fetch)
  return () => fetch.mock.calls.map(([, init]) => JSON.parse(init?.body as string))
}
