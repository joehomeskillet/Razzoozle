/**
 * Mounts editor components with the real QuizzEditorProvider on the shared DOM
 * shim. Tests read the rendered elements' React props, so they click the same
 * handlers a user would, and answer through a fake socket.
 */
import type { Question } from "@razzoozle/common/types/game"
import {
  createDomDocument,
  typedProps,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import {
  QuizzEditorProvider,
  useQuizzEditor,
} from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { act, useEffect, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { vi } from "vitest"

type Handler = (..._args: unknown[]) => void
// oxlint-disable-next-line typescript/no-explicit-any
type Props = Record<string, any>

// ---- fake socket ----------------------------------------------------------
const handlers = new Map<string, Set<Handler>>()
const anyHandlers = new Set<Handler>()
export const emit = vi.fn()
export const connection = { isConnected: true }
const socket = {
  emit,
  sendBuffer: [],
  timeout: () => ({ emit }),
  get connected() { return connection.isConnected },
  on: (event: string, handler: Handler) => {
    handlers.set(event, (handlers.get(event) ?? new Set()).add(handler))
  },
  off: (event: string, handler: Handler) => {
    handlers.get(event)?.delete(handler)
  },
  onAny: (handler: Handler) => anyHandlers.add(handler),
}
const deliver = (event: string, ...args: unknown[]) => {
  for (const handler of anyHandlers) handler(event, ...args)
  for (const handler of [...(handlers.get(event) ?? [])]) handler(...args)
}
const reconnect = () => {
  deliver("disconnect")
  queueMicrotask(() => deliver("connect"))
}

export const socketContextMock = {
  useSocket: () => ({ socket, isConnected: connection.isConnected, reconnect }),
  useEvent: (event: string, handler: Handler) => {
    useEffect(() => {
      const set = handlers.get(event) ?? new Set()
      handlers.set(event, set.add(handler))

      return () => {
        set.delete(handler)
      }
    }, [event, handler])
  },
}

/** Drop or restore the connection; the re-render makes hooks notice. */
export const setConnected = (isConnected: boolean, rerender: () => void) => {
  connection.isConnected = isConnected
  act(() => {
    deliver(isConnected ? "connect" : "disconnect")
    rerender()
  })
}

/** Deliver a server event. */
export const fire = (event: string, ...args: unknown[]) => act(() => deliver(event, ...args))

export const emitted = (event: string) =>
  emit.mock.calls.filter(([name]) => name === event).map(([, data]) => data)

// ---- translations ---------------------------------------------------------
const t = (key: string, opts?: { index?: number; count?: number; value?: number; solution?: string }) =>
  [key, opts?.index ?? opts?.count ?? opts?.value ?? opts?.solution].filter((v) => v !== undefined).join(" ")
const translation = { t, i18n: { resolvedLanguage: "fr", language: "fr-CH" } }
export const i18nMock = { useTranslation: () => translation }

// ---- mounting -------------------------------------------------------------
let root: Root | undefined
let container: DomElement
export const focused: string[] = []

const childrenOf = (el: DomElement) => el.children as DomElement[]

const walk = (el: DomElement): DomElement[] => [
  el,
  ...(childrenOf(el) ?? []).flatMap(walk),
]

const propsOf = (el: DomElement): Props => {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"))

  return key ? typedProps(el, (el as unknown as Props)[key]) : {}
}

/** React props of every rendered element matching the predicate. */
export const findAll = (match: (_props: Props) => boolean): Props[] =>
  walk(container).map(propsOf).filter(match)

export const find = (match: (_props: Props) => boolean): Props => {
  const [first] = findAll(match)

  if (!first) {
    throw new Error("No rendered element matches")
  }

  return first
}

export const byLabel = (label: string) => find((p) => p["aria-label"] === label)

const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") {
    return String(node)
  }

  if (Array.isArray(node)) {
    return node.map(textOf).join("")
  }

  const child = (node as { props?: { children?: ReactNode } } | null)?.props

  return child ? textOf(child.children) : ""
}

/** The innermost clickable element whose content is exactly `text`. */
export const button = (text: string) =>
  find((p) => !!p.onClick && textOf(p.children) === text)

export const hasText = (text: string) =>
  findAll((p) => textOf(p.children).includes(text)).length > 0 ||
  walk(container).some((node) => String(Reflect.get(node, "nodeValue") ?? Reflect.get(node, "textContent") ?? "").includes(text))

/** Run anything that changes state outside of a rendered click. */
export const perform = (run: () => void) => act(run)

export const click = (props: Props, event: Props = {}) =>
  act(() => props.onClick(event))

const domHandlers = {
  pointerdown: ["onPointerDownCapture", "onPointerDown"],
  pointermove: ["onPointerMoveCapture", "onPointerMove"],
  pointerup: ["onPointerUpCapture", "onPointerUp"],
  keydown: ["onKeyDownCapture", "onKeyDown"],
} as const

/**
 * The shim never dispatches native events. Walk capture listeners from the root
 * to the target, then call the target handler, and honor stopPropagation.
 */
export const dispatchAt = (
  match: (_props: Props) => boolean,
  phase: keyof typeof domHandlers,
  extra: Props = {},
) => {
  const node = walk(container).find((el) => match(propsOf(el)))

  if (!node) {
    throw new Error("No rendered element matches")
  }

  const [capture, bubble] = domHandlers[phase]
  const path: DomElement[] = []

  for (
    let current: DomElement | null = node;
    current;
    current = current.parentNode
  ) {
    path.push(current)
  }

  let stopped = false
  const event = {
    ...extra,
    stopPropagation: () => {
      stopped = true
    },
    preventDefault: () => {},
  }

  act(() => {
    for (let index = path.length - 1; index >= 0; index -= 1) {
      const ancestor = path[index]

      if (ancestor) {
        propsOf(ancestor)[capture]?.(event)
      }

      if (stopped) {
        return
      }
    }

    propsOf(node)[bubble]?.(event)
  })
}

export const setupDom = () => {
  const doc = createDomDocument() as unknown as Props
  const create = doc.createElement as (_tag: string) => DomElement
  const createElement = (tag: string) => {
    const el = create(tag) as unknown as Props
    const append = el.appendChild
    el.insertBefore = (child: DomElement, before: DomElement) => {
      const at = el.children.indexOf(child)

      if (at !== -1) {
        el.children.splice(at, 1)
      }

      append(child)
      el.children.pop()
      el.children.splice(el.children.indexOf(before), 0, child)

      return child
    }
    el.appendChild = (child: DomElement) => {
      const at = el.children.indexOf(child)

      if (at !== -1) {
        el.children.splice(at, 1)
      }

      return append(child)
    }
    // React reads the options of a select while it mounts.
    if (tag === "select") {
      Object.defineProperty(el, "options", { get: () => el.children })
    }

    // Only the [role="..."] part of a selector is needed.
    el.closest = (selector: string) => {
      const role = /\[role="(.+?)"\]/.exec(selector)?.[1]
      let node: DomElement | null = el as unknown as DomElement

      while (node && node.getAttribute("role") !== role) {
        node = node.parentNode
      }

      return node
    }
    el.focus = () => focused.push(el.getAttribute("id") ?? "")
    el.setPointerCapture = () => {}
    el.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0,
    })

    return el
  }

  doc.createElement = createElement
  doc.documentElement = createElement("html")
  doc.createElementNS = (_ns: string, tag: string) => createElement(tag)
  doc.createTextNode = (text: string) => ({
    nodeType: 3,
    parentNode: null,
    nodeValue: text,
    children: [],
  })
  doc.getElementById = (id: string) =>
    findAll((p) => p.id === id).length > 0
      ? { focus: () => focused.push(id) }
      : null

  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("HTMLElement", vi.fn())
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = createElement("div") as unknown as DomElement
  root = createRoot(container as unknown as HTMLElement)
}

export const render = (ui: ReactNode) => act(() => root?.render(ui))

export let editor: ReturnType<typeof useQuizzEditor>

const Probe = () => {
  editor = useQuizzEditor()

  return null
}

export const mountEditor = (ui: ReactNode, questions?: Question[]) =>
  render(
    <QuizzEditorProvider
      initialData={questions && { id: "quiz-1", subject: "Tiere", questions }}
    >
      <Probe />
      {ui}
    </QuizzEditorProvider>,
  )

export const cleanup = () => {
  act(() => root?.unmount())
  deliver("disconnect")
  focused.length = 0
  connection.isConnected = true
  vi.clearAllMocks()
  vi.unstubAllGlobals()
}

export const choice = (
  question: string,
  answers = ["a", "b"],
  extra: Partial<Question> = {},
): Question => ({
  question,
  answers,
  solutions: [0],
  cooldown: 5,
  time: 20,
  ...extra,
})
