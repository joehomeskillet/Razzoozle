import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import {
  createDomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import QRCode from "./QRCode"

const VALUE = "https://quiz.example/?pin=123456"
const append = vi.fn()
const rendererOptions = vi.fn()
class Renderer {
  constructor(options: unknown) {
    rendererOptions(options)
  }

  append = append
  update = vi.fn()
}

type Script = { onload: (() => void) | null }
const scripts: Script[] = []
const downloads: { url: string; signal: AbortSignal; resolve: (response: Response) => void }[] = []

const text = (node: unknown): string => {
  const { nodeValue, textContent, children = [] } = node as {
    nodeValue?: string
    textContent?: string
    children?: unknown[]
  }
  return nodeValue ?? ((textContent ?? "") + children.map(text).join(""))
}

let root: Root | undefined

const close = async () => {
  await act(async () => root?.unmount())
  root = undefined
}

/** Mounts the code on a document that records the scripts it requests. */
const show = async () => {
  const doc = createDomDocument()
  Object.assign(doc, { head: { append: (script: Script) => scripts.push(script) } })
  const page = Object.assign(new EventTarget(), {
    document: doc,
    HTMLIFrameElement: EventTarget,
  })
  vi.stubGlobal("document", Object.assign(doc, { defaultView: page }))
  vi.stubGlobal("window", page)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root?.render(<QRCode value={VALUE} size={240} />))
  const frame = container.children[0] as DomElement
  Object.assign(frame.children[0] as DomElement, { replaceChildren: vi.fn() })
  return frame
}

const fail = () => act(async () => downloads.at(-1)?.resolve(new Response(null, { status: 503 })))
const load = async () => {
  await act(async () => downloads.at(-1)?.resolve(new Response("renderer")))
  await act(async () => {
    Object.assign(window, { QRCodeStyling: Renderer })
    scripts.at(-1)?.onload?.()
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  scripts.length = 0
  downloads.length = 0
  vi.stubGlobal("fetch", (url: string, { signal }: { signal: AbortSignal }) =>
    new Promise<Response>((resolve, reject) => {
      downloads.push({ url, signal, resolve })
      signal.addEventListener("abort", () => reject(signal.reason as DOMException), { once: true })
    }),
  )
})
afterEach(async () => {
  await close()
  useThemeStore.setState(useThemeStore.getInitialState(), true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it("reserves the QR space and loads the renderer only on mount", async () => {
  const html = renderToStaticMarkup(<QRCode value={VALUE} size={240} />)
  expect(html).toContain("width:15rem")
  expect(html).toContain("aspect-ratio:1")
  expect(html).toContain(VALUE)
  expect(downloads).toHaveLength(0)

  const frame = await show()
  expect(downloads).toHaveLength(1)
  expect(downloads[0].url).toContain("qr-code-styling")
  expect(text(frame)).toContain(VALUE)
  await load()
  expect(scripts).toHaveLength(1)
  expect(append).toHaveBeenCalledWith(frame.children[0])
  expect(text(frame)).not.toContain(VALUE)
})

it("renews a request that hangs and draws the code once", async () => {
  const frame = await show()
  await act(async () => vi.advanceTimersByTimeAsync(9_999))
  expect(downloads).toHaveLength(1)
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(downloads).toHaveLength(2)
  // The same address would join the request that hangs.
  expect(downloads[1].url).not.toBe(downloads[0].url)
  expect(text(frame)).toContain(VALUE)

  await load()
  expect(scripts).toHaveLength(1)
  expect(append).toHaveBeenCalledTimes(1)
  expect(text(frame)).not.toContain(VALUE)
})

it("gives the renderer a fixed white background for scanning", async () => {
  await show()
  await load()
  expect(rendererOptions).toHaveBeenCalledWith(expect.objectContaining({
    backgroundOptions: { color: "white" },
  }))
})

it("keeps dark-purple dots and corners even when the theme sets light colors", async () => {
  useThemeStore.setState({
    theme: {
      ...DEFAULT_THEME,
      colorPrimary: "#fef08a",
      colorSecondary: "#ffff99",
    },
  })
  await show()
  await load()
  expect(rendererOptions).toHaveBeenCalledWith(
    expect.objectContaining({
      backgroundOptions: { color: "white" },
      dotsOptions: expect.objectContaining({
        color: DEFAULT_THEME.colorSecondary,
      }),
      cornersSquareOptions: expect.objectContaining({
        color: DEFAULT_THEME.colorSecondary,
      }),
      cornersDotOptions: expect.objectContaining({
        color: DEFAULT_THEME.colorSecondary,
      }),
    }),
  )
})

it("aborts each hanging download before retrying or closing the QR", async () => {
  await show()
  expect(downloads).toHaveLength(1)
  await act(async () => window.dispatchEvent(new Event("online")))
  expect(downloads).toHaveLength(1)

  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(downloads.map(({ signal }) => signal.aborted)).toEqual([true, false])

  await close()
  expect(downloads.every(({ signal }) => signal.aborted)).toBe(true)
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(downloads).toHaveLength(2)
})

it("shows the address and requests the renderer again after a failure", async () => {
  const frame = await show()
  await fail()
  expect(text(frame)).toContain(VALUE)

  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  expect(downloads).toHaveLength(2)
  await fail()

  await act(async () => window.dispatchEvent(new Event("online")))
  expect(downloads).toHaveLength(3)
  await load()
  expect(append).toHaveBeenCalledTimes(1)
  expect(text(frame)).not.toContain(VALUE)

  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(downloads).toHaveLength(3)
})
