// Unit tests for DeepSeaDisplay component.

import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { EVENTS } from "@razzoozle/common/constants"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import { GameAudienceContext } from "@razzoozle/web/features/game/audience"
import { socketClient } from "@razzoozle/web/features/game/contexts/socket-context"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import {
  createDomDocument,
  flushAct,
  type DomDocument,
  type DomElement,
} from "../../shared/test-utils/dom-shim"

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
                  progress: 1,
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
    expect(markup).toContain('data-progress="1"')
    expect(markup).toContain('data-rank="2"')
    expect(markup).toContain('data-progress="0.5"')
    expect(markup).toContain("Nemo")
    expect(markup).toContain("Dory")
    expect(markup).toContain(">1.</span>")
    expect(markup).toContain(">100 ")
    expect(markup).not.toContain("margin-inline-start")
    expect(markup).toContain("bottom:var(--experience-safe-bottom, 7.5rem)")
  })

  it("renders empty-players envelope without crashing", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay
        quality="static"
        data={{
          mode: "deepSea",
          phase: "racing",
          payload: { mode: "deepSea", data: { players: [], background: { seed: "0", recipeVersion: 1 } } },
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

  it("selects low render quality automatically on weak hardware", () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 2 })
    try {
      const markup = renderToStaticMarkup(
        <DeepSeaDisplay data={{ mode: "deepSea", phase: "racing" }} />,
      )
      expect(markup).toContain('data-quality="low"')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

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
    vi.useRealTimers()
    useLowLatencyStore.getState().reset()
    vi.unstubAllGlobals()
    vi.mocked(attachTrenchPixiApplication).mockReset()
  })

  it.each(["clock sync", "health timestamp"])("uses %s for the reduced-motion countdown and urgency", async (source) => {
    const serverNow = 1_700_000_000_000
    vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout"] })
    vi.setSystemTime(serverNow + 15_000)
    const fetchHealth = vi.fn(async () =>
      Response.json({ ts: new Date(serverNow).toISOString() }),
    )
    vi.stubGlobal("fetch", fetchHealth)
    if (source === "clock sync") {
      useLowLatencyStore.getState().setOffset(serverNow - performance.now(), 10)
    }
    const doc = document as unknown as DomDocument
    Object.assign(doc.defaultView, { matchMedia: () => ({ matches: true }) })
    const container = doc.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)

    try {
      const data: ExperienceTransition = {
        mode: "deepSeaEscape",
        phase: "question",
        phaseStartedAtServerMs: serverNow - 14_750,
        phaseDurationMs: 20_000,
      }
      await act(() => root.render(<DeepSeaDisplay quality="static" data={data} />))
      const number = findByTestId(container, "time-bar-seconds") as (DomElement & { textContent: string }) | undefined
      expect(number?.textContent).toBe("6 s")
      expect(number?.getAttribute("class")).not.toContain("text-timer-urgent")
      if (source === "health timestamp") {
        expect(fetchHealth).toHaveBeenCalledOnce()
        expect(fetchHealth).toHaveBeenCalledWith(
          "/api/v1/health",
          expect.objectContaining({ credentials: "omit", cache: "no-store" }),
        )
      } else {
        expect(fetchHealth).not.toHaveBeenCalled()
      }

      await act(() => { vi.advanceTimersByTime(250) })
      expect(number?.textContent).toBe("5 s")
      expect(number?.getAttribute("class")).toContain("text-timer-urgent")

      await act(() => root.render(
        <DeepSeaDisplay quality="static" data={{ ...data, phaseDurationMs: 30_000 }} />,
      ))
      expect(number?.textContent).toBe("15 s")
      expect(number?.getAttribute("class")).not.toContain("text-timer-urgent")

      await act(() => { vi.advanceTimersByTime(16_000) })
      expect(number?.textContent).toBe("0 s")
    } finally {
      await act(() => root.unmount())
    }
  })

  it("shows question progress separately from live answers and resets for the next question", async () => {
    const doc = document as unknown as DomDocument
    const container = doc.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    const data: ExperienceTransition = {
      mode: "deepSeaEscape",
      phase: "question",
      phaseStartedAtServerMs: 1000,
      answered: 0,
      total: 6,
      payload: {
        mode: "deepSea",
        data: {
          background: { seed: "0", recipeVersion: 1 },
          players: [
            { playerId: "p1", name: "Nemo", rank: 1, score: 0, streak: 0, answered: true, progress: 0 },
            { playerId: "p2", name: "Dory", rank: 2, score: 0, streak: 0, answered: false, progress: 0 },
          ],
        },
      },
    }

    // Only the paired screen counts the questions: the host has them in its toolbar.
    const shown = (next: ExperienceTransition, audience: "display" | "presenter" = "display") => (
      <GameAudienceContext.Provider value={audience}>
        <DeepSeaDisplay quality="static" data={next} />
      </GameAudienceContext.Provider>
    )

    try {
      await flushAct(() => root.render(shown(data, "presenter")))
      expect(findByTestId(container, "hud-phase-indicator")).toBeUndefined()
      expect(findByTestId(container, "hud-answer-counter")).toBeDefined()
      await flushAct(() => root.render(shown(data)))
      const phase = findByTestId(container, "hud-phase-indicator")
      const counter = findByTestId(container, "hud-answer-counter")
      expect(phase?.children[1]).toHaveProperty("textContent", "1 phaseIndicator.of 6")
      expect(counter?.children[1]).toHaveProperty("textContent", "1/2")

      await flushAct(() => {
        for (const listener of socketClient.listeners(EVENTS.GAME.PLAYER_ANSWER)) {
          listener(2)
        }
      })
      expect(counter?.children[1]).toHaveProperty("textContent", "2/2")

      await flushAct(() => root.render(shown({ ...data, phaseDurationMs: 30_000 })))
      expect(findByTestId(container, "hud-answer-counter")?.children[1]).toHaveProperty("textContent", "2/2")

      await flushAct(() => root.render(shown({ ...data, answered: 1, phaseStartedAtServerMs: 2000 })))
      expect(findByTestId(container, "hud-phase-indicator")?.children[1]).toHaveProperty("textContent", "2 phaseIndicator.of 6")
      expect(counter?.children[1]).toHaveProperty("textContent", "1/2")
    } finally {
      await flushAct(() => root.unmount())
    }
  })

  it("takes a newer answer count from the snapshot after a reconnect", async () => {
    const doc = document as unknown as DomDocument
    const container = doc.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    const envelope = (answered: number): ExperienceTransition => ({
      mode: "deepSeaEscape",
      phase: "question",
      phaseStartedAtServerMs: 1000,
      answered: 0,
      total: 6,
      payload: {
        mode: "deepSea",
        data: {
          background: { seed: "0", recipeVersion: 1 },
          players: ["Nemo", "Dory", "Marlin", "Coral"].map((name, i) => ({
            playerId: name, name, rank: i + 1, score: 0, streak: 0, answered: i < answered, progress: 0,
          })),
        },
      },
    })
    const counter = () => findByTestId(container, "hud-answer-counter")?.children[1]

    try {
      await flushAct(() => root.render(<DeepSeaDisplay quality="static" data={envelope(0)} />))
      await flushAct(() => {
        for (const listener of socketClient.listeners(EVENTS.GAME.PLAYER_ANSWER)) listener(1)
      })
      expect(counter()).toHaveProperty("textContent", "1/4")

      // Two answers arrived while the beamer was offline. The question is still the same.
      await flushAct(() => root.render(<DeepSeaDisplay quality="static" data={envelope(3)} />))
      expect(counter()).toHaveProperty("textContent", "3/4")
    } finally {
      await flushAct(() => root.unmount())
    }
  })

  it("shows no countdown while the result is up", async () => {
    const doc = document as unknown as DomDocument
    const container = doc.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    const show = (phase: string, phaseDurationMs: number) => flushAct(() => root.render(
      <DeepSeaDisplay
        quality="static"
        data={{ mode: "deepSeaEscape", phase, phaseStartedAtServerMs: Date.now(), phaseDurationMs }}
      />,
    ))

    try {
      await show("question", 20_000)
      expect(Boolean(findByTestId(container, "hud-countdown-display"))).toBe(true)
      // The server sends a duration of 0 with the result.
      await show("resolution", 0)
      expect(Boolean(findByTestId(container, "hud-countdown-display"))).toBe(false)
    } finally {
      await flushAct(() => root.unmount())
    }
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

function findByTestId(root: DomElement, id: string): DomElement | undefined {
  if (!root.getAttribute) return undefined
  if (root.getAttribute("data-testid") === id) return root
  for (const child of root.children as DomElement[]) {
    const match = findByTestId(child, id)
    if (match) return match
  }
}
