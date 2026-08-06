// Unit tests for DeepSeaDisplay component.

import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Full replace (not delegate-to-actual): these mounted tests only assert
// that DeepSeaDisplay forwards the mapped {players, background, phase}
// snapshot through the attach → onReady → updateSnapshot chain, so the
// real Pixi/ResizeObserver/theme-token internals never need to run.
// Pattern: GardenBattleCanvasHost.test.tsx mocks attachGardenPixiApplication
// the same way (module-level vi.mock before importing the component).
vi.mock("../attachTrenchPixiApplication", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../attachTrenchPixiApplication")>()
  return {
    ...actual,
    attachTrenchPixiApplication: vi.fn(),
  }
})

import { attachTrenchPixiApplication } from "../attachTrenchPixiApplication"
import { DeepSeaDisplay } from "../DeepSeaDisplay"

describe("DeepSeaDisplay — Content-Free Display (static fallback, SSR)", () => {
  it("renders players sorted by rank with data-progress in the static fallback", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay
        quality="static"
        data={{
          mode: "deepSea",
          phase: "racing",
          payload: {
            mode: "deepSea",
            data: {
              players: [
                {
                  playerId: "p1",
                  name: "Nemo",
                  rank: 1,
                  score: 100,
                  streak: 2,
                  answered: true,
                  progress: 0.75,
                },
                {
                  playerId: "p2",
                  name: "Dory",
                  rank: 2,
                  score: 80,
                  streak: 0,
                  answered: false,
                  progress: 0.5,
                },
              ],
              background: { seed: "abc", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="deep-sea-display"')
    expect(markup).toContain('data-testid="deep-sea-standings"')
    expect(markup).toContain('data-rank="1"')
    expect(markup).toContain('data-progress="0.75"')
    expect(markup).toContain('data-rank="2"')
    expect(markup).toContain('data-progress="0.5"')
    expect(markup).toContain("Nemo")
    expect(markup).toContain("Dory")
  })

  it("renders empty-players envelope without crashing", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay
        quality="static"
        data={{
          mode: "deepSea",
          phase: "racing",
          payload: { mode: "deepSea", data: {} },
        }}
      />,
    )

    expect(markup).toContain('data-testid="deep-sea-display"')
    expect(markup).toContain('data-testid="deep-sea-standings"')
  })

  it("renders envelope without payload without crashing", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay data={{ mode: "deepSea", phase: "racing" }} />,
    )

    expect(markup).toContain('data-testid="deep-sea-display"')
  })

  it("never renders question-like content — only player names appear", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay
        quality="static"
        data={{
          mode: "deepSea",
          phase: "racing",
          payload: {
            mode: "deepSea",
            data: {
              players: [
                {
                  playerId: "p1",
                  name: "Nemo",
                  rank: 1,
                  score: 100,
                  streak: 2,
                  answered: true,
                  progress: 0.75,
                },
              ],
              background: { seed: "abc", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain("Nemo")
    expect(markup).not.toContain('data-testid="question-text"')
    expect(markup).not.toContain("?")
  })
})

describe("DeepSeaDisplay canvas host (SSR shell)", () => {
  it("renders the canvas shell (not the fallback) on the default/live quality path", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay data={{ mode: "deepSea", phase: "racing" }} />,
    )

    expect(markup).toContain('data-testid="deep-sea-canvas-slot"')
    expect(markup).toContain('data-testid="deep-sea-pixi-canvas"')
    expect(markup).not.toContain('data-testid="deep-sea-standings"')
  })

  it("renders the static fallback instead of the canvas when quality is static", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay quality="static" data={{ mode: "deepSea", phase: "racing" }} />,
    )

    expect(markup).toContain('data-testid="deep-sea-static-fallback"')
    expect(markup).toContain('data-testid="deep-sea-standings"')
    expect(markup).not.toContain('data-testid="deep-sea-pixi-canvas"')
  })
})

// --- Minimal DOM shim for createRoot in the node env (same proven pattern as
// ExperienceCanvasErrorBoundary.test.tsx / GardenBattleCanvasHost.test.tsx —
// this project has no jsdom layered on yet, see vitest.config.ts) ----------

type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: unknown[]
  className: string
  style: { setProperty: () => void; getPropertyValue: () => string }
  appendChild: (child: unknown) => unknown
  removeChild: (child: unknown) => unknown
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
  setAttribute: (name: string, value: string) => void
  getAttribute: (name: string) => string | null
  removeAttribute: (name: string) => void
  hasAttribute: (name: string) => boolean
  remove: () => void
}

type DomDocument = {
  visibilityState: string
  activeElement: DomElement | null
  body: DomElement
  defaultView: DomWindow
  createElement: (tag: string) => DomElement
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

type DomWindow = {
  document: DomDocument
  HTMLIFrameElement: new () => object
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

function createDomDocument(): DomDocument {
  const win: DomWindow = {
    document: null as unknown as DomDocument,
    HTMLIFrameElement: class HTMLIFrameElement {
      readonly tagName = "IFRAME"
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  const doc: DomDocument = {
    visibilityState: "visible",
    activeElement: null,
    body: null as unknown as DomElement,
    defaultView: win,
    createElement: (tag: string) => createDomElement(tag, doc),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  win.document = doc
  doc.body = createDomElement("body", doc)
  return doc
}

function createDomElement(tag: string, ownerDocument: DomDocument): DomElement {
  const children: unknown[] = []
  const attributes = new Map<string, string>()
  const element: DomElement = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    parentNode: null,
    ownerDocument,
    children,
    className: "",
    style: { setProperty: () => {}, getPropertyValue: () => "" },
    appendChild(child: unknown) {
      if (
        child &&
        typeof child === "object" &&
        "parentNode" in child &&
        typeof child.parentNode !== "undefined"
      ) {
        ;(child as DomElement).parentNode = element
      }
      children.push(child)
      return child
    },
    removeChild(child: unknown) {
      const index = children.indexOf(child)
      if (index >= 0) {
        children.splice(index, 1)
        if (child && typeof child === "object" && "parentNode" in child) {
          ;(child as DomElement).parentNode = null
        }
      }
      return child
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setAttribute(name: string, value: string) {
      attributes.set(name, value)
    },
    getAttribute(name: string) {
      return attributes.get(name) ?? null
    },
    removeAttribute(name: string) {
      attributes.delete(name)
    },
    hasAttribute(name: string) {
      return attributes.has(name)
    },
    remove() {
      const parent = element.parentNode as DomElement | null
      parent?.removeChild(element)
    },
  }
  return element
}

async function flushAct(run?: () => void | Promise<void>): Promise<void> {
  await act(async () => {
    await run?.()
  })
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })
  })
}

describe("DeepSeaDisplay canvas host (mounted)", () => {
  beforeEach(() => {
    const domDocument = createDomDocument()
    vi.stubGlobal("document", domDocument)
    vi.stubGlobal("window", domDocument.defaultView)
    vi.stubGlobal(
      "HTMLElement",
      class HTMLElement {
        readonly tagName = "HTMLElement"
      },
    )
    vi.stubGlobal(
      "HTMLDivElement",
      class HTMLDivElement {
        readonly tagName = "DIV"
      },
    )
    vi.stubGlobal(
      "HTMLCanvasElement",
      class HTMLCanvasElement {
        readonly tagName = "CANVAS"
      },
    )
    vi.stubGlobal(
      "Node",
      class Node {
        readonly nodeType = 1
      },
    )
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.mocked(attachTrenchPixiApplication).mockReset()
  })

  it("mounts the canvas host and pushes the mapped {players, background, phase} snapshot into the scene", async () => {
    const updateSnapshot = vi.fn()
    const fakeScene = {
      updateLayout: vi.fn(),
      destroy: vi.fn(),
      updateSnapshot,
      getE2EIdentity: vi.fn(),
      arePlayersSettled: vi.fn(() => true),
    }
    vi.mocked(attachTrenchPixiApplication).mockImplementation(
      async (_canvas, options) => {
        options?.onReady?.({} as never, fakeScene as never)
        return {
          app: {} as never,
          scene: fakeScene as never,
          prefersReducedMotion: false,
          dispose: vi.fn(),
        }
      },
    )

    const domDocument = (globalThis as unknown as { document: DomDocument })
      .document
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    const players = [
      {
        playerId: "p1",
        name: "Nemo",
        rank: 1,
        score: 100,
        streak: 4,
        answered: true,
        lastCorrect: true,
        progress: 0.6,
      },
    ]
    const background = { seed: "abc", recipeVersion: 3 }

    await flushAct(() => {
      root.render(
        <DeepSeaDisplay
          data={{
            mode: "deepSea",
            phase: "racing",
            payload: { mode: "deepSea", data: { players, background } },
          }}
        />,
      )
    })

    expect(attachTrenchPixiApplication).toHaveBeenCalledTimes(1)
    expect(updateSnapshot).toHaveBeenCalledWith({
      players,
      background,
      phase: "racing",
    })

    await flushAct(() => {
      root.unmount()
    })
  })

  it("does not attach Pixi when quality is 'static' (host stays on the static fallback)", async () => {
    const domDocument = (globalThis as unknown as { document: DomDocument })
      .document
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    await flushAct(() => {
      root.render(
        <DeepSeaDisplay
          quality="static"
          data={{
            mode: "deepSea",
            phase: "racing",
            payload: {
              mode: "deepSea",
              data: {
                players: [
                  {
                    playerId: "p1",
                    name: "Nemo",
                    rank: 1,
                    score: 100,
                    streak: 0,
                    answered: true,
                    progress: 0.4,
                  },
                ],
                background: { seed: "abc", recipeVersion: 1 },
              },
            },
          }}
        />,
      )
    })

    expect(attachTrenchPixiApplication).not.toHaveBeenCalled()

    await flushAct(() => {
      root.unmount()
    })
  })
})
