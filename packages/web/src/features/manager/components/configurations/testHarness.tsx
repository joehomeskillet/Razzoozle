import {
  createDomDocument,
  typedProps,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, type ReactNode, useEffect, useSyncExternalStore } from "react"
import { createRoot, type Root } from "react-dom/client"
import { vi } from "vitest"

// Test support for the manager tabs: a socket whose replies and connection the
// test controls, and a root on the repository's DOM shim.

type Handler = (...args: unknown[]) => void

const handlers = new Map<string, Set<Handler>>()
const listeners = new Set<() => void>()

const listen = (event: string, callback: Handler) => {
  const callbacks = handlers.get(event) ?? new Set()
  handlers.set(event, callbacks)
  callbacks.add(callback)
  return () => {
    callbacks.delete(callback)
  }
}

export const io = {
  emit: vi.fn(),
  on: listen,
  once: (event: string, callback: Handler) => {
    const stop = listen(event, (...args) => {
      stop()
      callback(...args)
    })
  },
  connected: true,
  sendBuffer: [],
  timeout: (): unknown => io,
}
/** Drops the connection. The test brings it back with setConnected(true). */
export const reconnect = vi.fn(() => {
  io.connected = false
  for (const handler of [...(handlers.get("disconnect") ?? [])]) {
    handler("io client disconnect")
  }
})
export const toast = { success: vi.fn(), error: vi.fn() }

export const socketContext = {
  useSocket: () => ({
    socket: io,
    reconnect,
    isConnected: useSyncExternalStore(
      (notify) => {
        listeners.add(notify)
        return () => listeners.delete(notify)
      },
      () => io.connected,
      () => io.connected,
    ),
  }),
  useEvent: (event: string, callback: Handler) => {
    useEffect(() => listen(event, callback), [event, callback])
  },
}

const t = (key: string | string[], options?: { count?: number; index?: number; message?: string }) => {
  const name = Array.isArray(key) ? key[0] : key
  if (name === "quizz:editor.slideError") return `Slide ${options?.index}: ${options?.message}`
  return options?.count === undefined ? name : `${name}=${options.count}`
}
export const i18n = { useTranslation: () => ({ t }) }

export const reply = (event: string, ...args: unknown[]) =>
  act(async () => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(...args)
  })

export const setConnected = async (connected: boolean) => {
  io.connected = connected
  await reply(connected ? "connect" : "disconnect")
  await act(async () => {
    for (const notify of listeners) notify()
  })
}

/** Payloads emitted for one event, in order. */
export const sent = (event: string): unknown[] =>
  io.emit.mock.calls.filter(([name]) => name === event).map(([, data]) => data)

export const acknowledge = (event: string, data: unknown) =>
  act(async () => {
    const last = io.emit.mock.calls.filter(([name]) => name === event).at(-1)
    const callback = last?.[2]
    if (typeof callback !== "function") throw new Error(`Missing acknowledgement for ${event}`)
    callback(null, data)
  })

// The search values of the address, without a router.
let search: Record<string, unknown> = {}
const searchListeners = new Set<() => void>()
const navigate = (options: { search?: Record<string, unknown> }) => {
  search = options.search ?? {}
  for (const notify of searchListeners) notify()
}
const useSearch = () =>
  useSyncExternalStore(
    (notify) => {
      searchListeners.add(notify)
      return () => searchListeners.delete(notify)
    },
    () => search,
    () => search,
  )
export const router = {
  useNavigate: () => navigate,
  useRouter: () => ({ get latestLocation() { return { search } } }),
  useSearch,
}

let root: Root | undefined

export const mount = async (node: ReactNode) => {
  const doc = createDomDocument()
  const { createElement } = doc
  // Tests read the React props straight from the element.
  doc.createElement = (tag) => {
    const element = createElement(tag)
    return /^(?:input|textarea)$/i.test(tag)
      ? new Proxy(element, {
          get: (node, key) => {
            const value: unknown = Reflect.get(node, key)
            return typeof key === "string" && key.startsWith("__reactProps$") ? typedProps(node, value) : value
          },
        })
      : element
  }
  Object.assign(doc, {
    createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text }),
  })
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container: DomElement = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root?.render(node))
  return container
}

/** Mounts a hook and returns a getter for its latest result. */
export const mountHook = async <T,>(useHook: () => T): Promise<() => T> => {
  let latest: T | undefined
  const Probe = () => {
    latest = useHook()
    return null
  }
  await mount(<Probe />)
  return () => latest as T
}

export const unmount = async () => {
  await act(async () => root?.unmount())
  root = undefined
}

export const resetHarness = async () => {
  if (root) await unmount()
  // Ends what the shared request queues still wait for.
  await setConnected(false)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  io.connected = true
  search = {}
}

/** FileReader stand-in: Node has none. */
export class FakeFileReader {
  result: string | null = null
  onload: ((event: { target: FakeFileReader }) => void) | null = null
  onerror: (() => void) | null = null
  abort() {}
  private async load(file: Blob, prefix = "") {
    this.result = prefix + (await file.text())
    this.onload?.({ target: this })
  }
  readAsText(file: Blob) {
    void this.load(file)
  }
  readAsDataURL(file: Blob) {
    void this.load(file, `data:${file.type};base64,`)
  }
}
