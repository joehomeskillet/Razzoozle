import {
  createDomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import QRCode from "./QRCode"

const VALUE = "https://quiz.example/?pin=123456"
const append = vi.fn()
class Renderer {
  append = append
  update = vi.fn()
}

type Script = { src: string; onload: () => void; onerror: () => void }
const scripts: Script[] = []

const text = (node: unknown): string => {
  const { nodeValue, textContent, children = [] } = node as {
    nodeValue?: string
    textContent?: string
    children?: unknown[]
  }
  return nodeValue ?? ((textContent ?? "") + children.map(text).join(""))
}

let root: Root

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
  await act(async () => root.render(<QRCode value={VALUE} size={240} />))
  const frame = container.children[0] as DomElement
  Object.assign(frame.children[0] as DomElement, { replaceChildren: vi.fn() })
  return frame
}

const fail = () => act(async () => scripts.at(-1)?.onerror())
const load = () =>
  act(async () => {
    Object.assign(window, { QRCodeStyling: Renderer })
    scripts.at(-1)?.onload()
  })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  scripts.length = 0
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it("reserves the QR space and loads the renderer only on mount", async () => {
  const html = renderToStaticMarkup(<QRCode value={VALUE} size={240} />)
  expect(html).toContain("width:240px")
  expect(html).toContain("aspect-ratio:1")
  expect(html).toContain(VALUE)
  expect(scripts).toHaveLength(0)

  const frame = await show()
  expect(scripts).toHaveLength(1)
  expect(scripts[0].src).toContain("qr-code-styling")
  expect(text(frame)).toContain(VALUE)
  await load()
  expect(append).toHaveBeenCalledWith(frame.children[0])
  expect(text(frame)).not.toContain(VALUE)
})

it("renews a request that hangs and draws the code once", async () => {
  const frame = await show()
  await act(async () => vi.advanceTimersByTimeAsync(9_999))
  expect(scripts).toHaveLength(1)
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(scripts).toHaveLength(2)
  // The same address would join the request that hangs.
  expect(scripts[1].src).not.toBe(scripts[0].src)
  expect(text(frame)).toContain(VALUE)

  await load()
  await act(async () => scripts[0].onload())
  expect(append).toHaveBeenCalledTimes(1)
  expect(text(frame)).not.toContain(VALUE)
})

it("shows the address and requests the renderer again after a failure", async () => {
  const frame = await show()
  await fail()
  expect(text(frame)).toContain(VALUE)

  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  expect(scripts).toHaveLength(2)
  await fail()

  await act(async () => window.dispatchEvent(new Event("online")))
  expect(scripts).toHaveLength(3)
  await load()
  expect(append).toHaveBeenCalledTimes(1)
  expect(text(frame)).not.toContain(VALUE)

  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(scripts).toHaveLength(3)
})
