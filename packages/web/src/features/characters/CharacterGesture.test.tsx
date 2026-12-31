import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { createDomDocument, flushAct, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import type { ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { gestureArt } from "./art/gesture"
import { CharacterArt } from "./CharacterArt"
import { CharacterGesture } from "./CharacterGesture"

let container: DomElement
let root: Root
/** The browser starts the animation whenever the markup of a gesture is written. */
let played: string[]
let systemReduces: boolean

const render = (content: ReactNode) => flushAct(() => root.render(content))
const image = () => (container.children as DomElement[]).find(({ tagName }) => tagName === "IMG")
const propsOf = (element: object) =>
  Object.entries(element).find(([key]) => key.startsWith("__reactProps$"))![1] as { src: string; onError: () => void }

beforeEach(() => {
  played = []
  systemReduces = false
  const dom = createDomDocument()
  const createElement = dom.createElement
  dom.createElement = (tag) => Object.defineProperty(createElement(tag), "innerHTML", {
    set: (html: string) => { if (html) played.push(html) },
  })
  vi.stubGlobal("document", dom)
  vi.stubGlobal("window", dom.defaultView)
  vi.stubGlobal("matchMedia", () => ({ matches: systemReduces, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = dom.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(async () => {
  await flushAct(() => root.unmount())
  useThemeStore.setState({ theme: DEFAULT_THEME })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("CharacterGesture", () => {
  it("plays once for each event and not when it renders again", async () => {
    const { default: wave } = await gestureArt.wave.load()
    await render(<CharacterGesture name="wave" eventKey="q1" />)
    await vi.waitFor(() => expect(played).toEqual([wave]))

    await render(<CharacterGesture name="wave" eventKey="q1" className="h-24" />)
    await render(<CharacterGesture name="wave" eventKey="q1" />)
    expect(played).toHaveLength(1)

    await render(<CharacterGesture name="wave" eventKey="q2" />)
    expect(played).toEqual([wave, wave])
  })

  it("does not play the last gesture under a new name", async () => {
    await render(<CharacterGesture name="wave" eventKey="q1" />)
    await vi.waitFor(() => expect(played).toHaveLength(1))
    await render(<CharacterGesture name="jump" eventKey="q1" />)
    const { default: jump } = await gestureArt.jump.load()
    await vi.waitFor(() => expect(played).toHaveLength(2))
    expect(played[1]).toBe(jump)
  })

  it.each([
    ["the theme turns motion off", () => useThemeStore.setState({ theme: { ...DEFAULT_THEME, motionMode: "off" } })],
    ["the theme is calm", () => useThemeStore.setState({ theme: { ...DEFAULT_THEME, motionMode: "calm" } })],
    ["the system asks for less motion", () => { systemReduces = true }],
  ])("shows the still and never loads the gesture when %s", async (_, reduce) => {
    reduce()
    const load = vi.spyOn(gestureArt.wave, "load")
    await render(<CharacterGesture name="wave" eventKey="q1" />)
    await render(<CharacterGesture name="wave" eventKey="q2" />)
    expect(propsOf(image()!).src).toBe(gestureArt.wave.still)
    expect(load).not.toHaveBeenCalled()
    expect(played).toEqual([])
  })

  it("shows the still and then the fallback when neither asset can be loaded", async () => {
    vi.spyOn(gestureArt.wave, "load").mockRejectedValue(new Error("offline"))
    await render(<CharacterGesture name="wave" eventKey="q1" fallback={<i />} />)
    await vi.waitFor(() => expect(propsOf(image()!).src).toBe(gestureArt.wave.still))

    // Without a network the still can be missing too. Then no broken picture stays behind.
    await flushAct(() => propsOf(image()!).onError())
    expect((container.children as DomElement[]).map(({ tagName }) => tagName)).toEqual(["I"])
  })

  it("keeps its place while loading and stays silent for screen readers", () => {
    expect(renderToStaticMarkup(<CharacterGesture name="buzz" eventKey={1} className="h-24" />))
      .toMatch(/^<div aria-hidden="true" class="h-24" style="aspect-ratio:1\.7+8?"><\/div>$/u)
  })
})

describe("CharacterArt", () => {
  it("is decoration with a fixed shape", () => {
    const markup = renderToStaticMarkup(<CharacterArt src="/a.svg" ratio={2} className="h-24" />)
    expect(markup).toContain('<img src="/a.svg" alt="" decoding="async" class="h-24" style="aspect-ratio:2"/>')
  })

  it("gives way to the fallback when the file is missing, until there is another file", async () => {
    await render(<CharacterArt src="/gone.svg" fallback={<i />} />)
    await flushAct(() => propsOf(image()!).onError())
    expect((container.children as DomElement[]).map(({ tagName }) => tagName)).toEqual(["I"])

    await render(<CharacterArt src="/new.svg" fallback={<i />} />)
    expect(propsOf(image()!).src).toBe("/new.svg")
  })
})
