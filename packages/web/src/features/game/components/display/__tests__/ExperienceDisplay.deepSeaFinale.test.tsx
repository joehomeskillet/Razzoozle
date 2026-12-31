// @vitest-environment node
/**
 * The server sends `game_complete` and the results in one envelope. The beamer
 * has to show the end of the game before it replaces the scene with the results:
 * the winner celebration only starts when the mounted scene sees that phase.
 * Real ExperienceDisplay, mode displays and Pixi scenes; only WebGL is replaced.
 */
import { Container, Ticker, UPDATE_PRIORITY } from "pixi.js"
import { act, StrictMode, useState } from "react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { DeepSeaPalette } from "@razzoozle/web/experiences/deep-sea/rendering/deepSeaPalette"
import {
  createTrenchScene,
  type TrenchScene,
} from "@razzoozle/web/experiences/deep-sea/rendering/TrenchScene"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import type { PyramidPalette } from "@razzoozle/web/experiences/pyramid/rendering/pyramidPalette"
import { createPyramidScene } from "@razzoozle/web/experiences/pyramid/rendering/PyramidScene"
import type { GardenPalette } from "@razzoozle/web/experiences/flower-battle/rendering/gardenPalette"
import { createGardenScene } from "@razzoozle/web/experiences/flower-battle/rendering/GardenScene"
import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import {
  mount,
  resetHarness,
} from "@razzoozle/web/features/manager/components/configurations/testHarness"

const attached = vi.hoisted(() => ({
  scene: null as unknown,
  ticker: null as unknown,
  /** Pixi and the assets are loaded once this resolves. */
  loaded: Promise.resolve(),
  render: vi.fn(),
  dispose: vi.fn(),
  fanfare: vi.fn(),
}))

vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).i18n,
)
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).socketContext,
)
vi.mock("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService", () => ({
  fireFeedback: vi.fn(),
}))
vi.mock("../../../utils/finaleFanfareSound", () => ({
  playFinaleFanfareSound: attached.fanfare,
  preloadFinaleFanfareSound: vi.fn(),
}))

function createApp() {
  // The test drives the frames. Like Application, render at low priority.
  const ticker = new Ticker()
  ticker.add(attached.render, undefined, UPDATE_PRIORITY.LOW)
  attached.ticker = ticker
  return {
    renderer: { width: 1920, height: 1080, resize: vi.fn() },
    stage: new Container(),
    ticker,
    render: attached.render,
    canvas: {} as HTMLCanvasElement,
    destroy: vi.fn(),
  }
}

vi.mock("@razzoozle/web/experiences/pyramid/attachPyramidPixiApplication", async (original) => ({
  ...await original<object>(),
  attachPyramidPixiApplication: async () => {
    const app = createApp()
    const scene = Object.assign(createPyramidScene(app, {
      palette: new Proxy({} as PyramidPalette, { get: () => 0x808080 }),
      resolveColor: () => 0x808080,
    }), { updateLayout: vi.fn() })
    return { app, scene, dispose: () => scene.destroy() }
  },
}))
vi.mock("@razzoozle/web/experiences/flower-battle/attachGardenPixiApplication", async (original) => ({
  ...await original<object>(),
  attachGardenPixiApplication: async (
    _canvas: unknown,
    options: { onReady?: (_handle: never, _scene: never) => void },
  ) => {
    const app = createApp()
    const scene = createGardenScene(app, {
      palette: new Proxy({} as GardenPalette, { get: () => 0x808080 }),
      resolveColor: () => 0x808080,
    })
    options.onReady?.(app as never, scene as never)
    return { app, scene, dispose: () => scene.destroy() }
  },
}))
vi.mock("@razzoozle/web/experiences/deep-sea/attachTrenchPixiApplication", async (original) => ({
  ...(await original<object>()),
  attachTrenchPixiApplication: async (
    _canvas: unknown,
    options: { onReady?: (_handle: never, _scene: never) => void },
  ) => {
    await attached.loaded
    const app = createApp()
    // There are no theme tokens here: every palette color is the same.
    const palette = new Proxy({}, { get: () => 0x808080 }) as DeepSeaPalette
    const scene = Object.assign(createTrenchScene(app, { palette }), {
      updateLayout: vi.fn(),
    })
    attached.scene = scene
    options.onReady?.(app as never, scene as never)
    return { app, scene, prefersReducedMotion: false, dispose: attached.dispose }
  },
}))

import { ExperienceDisplay } from "../ExperienceDisplay"

const race = (phase: string): ExperienceTransition => ({
  mode: "deepSeaEscape",
  phase,
  answered: 2,
  total: 2,
  payload: {
    mode: "deepSea",
    data: {
      background: { seed: "1", recipeVersion: 1 },
      players: [
        { playerId: "p1", name: "Nemo", rank: 1, score: 200, streak: 0, answered: true, progress: 0.8 },
        { playerId: "p2", name: "Dory", rank: 2, score: 100, streak: 0, answered: true, progress: 0.4 },
      ],
    },
  },
})
const finale = (
  terminalView: NonNullable<ExperienceTransition["terminalView"]>,
): ExperienceTransition => ({
  ...race("game_complete"),
  terminalView,
  resultsProjection: {
    displayResults: [
      { username: "Nemo", points: 200, rank: 1 },
      { username: "Dory", points: 100, rank: 2 },
    ],
  },
})

let screen: DomElement
let receive: (_data: ExperienceTransition) => Promise<void>

const open = async (first: ExperienceTransition, strict = false) => {
  const Screen = () => {
    const [data, setData] = useState(first)
    receive = (next) => act(async () => setData(next))
    return <ExperienceDisplay data={data} />
  }
  screen = await mount(strict ? <StrictMode><Screen /></StrictMode> : <Screen />)
  // From here on the test moves the clock.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
}

const shows = (testId: string, node: DomElement = screen): boolean =>
  node.getAttribute?.("data-testid") === testId ||
  (node.children ?? []).some((child) => shows(testId, child as DomElement))

const sparkles = () =>
  (attached.scene as TrenchScene).root
    .getChildByLabel("layer-particles", true)!
    .children.filter(
      ({ label, visible }) =>
        visible && label.startsWith("deepsea-celebration-sparkle-"),
    )

const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms))

const setVisibility = (visibility: DocumentVisibilityState) =>
  act(async () => {
    const doc = screen.ownerDocument
    doc.visibilityState = visibility
    for (const [event, listener] of vi.mocked(doc.addEventListener).mock.calls) {
      if (event === "visibilitychange") listener()
    }
  })

const renderFrame = () =>
  act(async () => {
    const ticker = attached.ticker as Ticker
    ticker.update(ticker.lastTime + 16)
  })

beforeAll(async () => {
  await Promise.all([
    import("@razzoozle/web/experiences/deep-sea/DeepSeaDisplay"),
    import("@razzoozle/web/experiences/pyramid/PyramidDisplay"),
    import("@razzoozle/web/experiences/flower-battle/FlowerBattleDisplay"),
  ])
})
beforeEach(() => {
  attached.scene = null
  attached.loaded = Promise.resolve()
  vi.stubGlobal("ResizeObserver", class {
    observe(element: HTMLElement) {
      if (element.tagName === "IMG") {
        Object.assign(element, { complete: true, naturalWidth: 800, offsetWidth: 800, offsetHeight: 450 })
      }
    }
    disconnect() {}
  })
})
afterEach(resetHarness)

const climb: ExperienceTransition = {
  mode: "pyramidClimb", phase: "resolution",
  payload: { mode: "pyramid", data: {
    teamSteps: [{ teamId: "red", name: "Rot", rank: 1, score: 200, step: 10,
      delta: 0, answeredCount: 2, memberCount: 1 }],
    stepCount: 10, background: { seed: "1", recipeVersion: 1 },
  } },
}
const garden: ExperienceTransition = {
  mode: "flowerBattle", phase: "resolution",
  payload: { mode: "flowerBattle", data: { state: {
    phase: "results", powerups: [], background: { seed: "1", recipeVersion: 1 },
    teams: [{ name: "red", members: [], hp: 1, shield: 0, effects: [],
      growthStage: 10, sunPoints: 0 }],
  } } },
}

it.each([
  { running: climb, canvas: "pyramid-pixi-canvas", cue: "game-win" },
  { running: garden, canvas: "garden-pixi-canvas", cue: "achievement" },
] as const)("shows the winner cue and two seconds of the final frame for $running.mode", async ({ running, canvas, cue }) => {
  await open(running)
  expect(shows(canvas)).toBe(true)
  expect(fireFeedback).not.toHaveBeenCalledWith(cue)
  const complete = {
    ...running, phase: "game_complete", terminalView: "final_results" as const,
    resultsProjection: { displayResults: [], winnerTeamIds: ["red"] },
  }
  await receive(complete)
  expect(shows(canvas)).toBe(true)
  expect(shows("finale-container")).toBe(false)
  expect(fireFeedback).not.toHaveBeenCalled()
  await wait(2500)
  expect(shows(canvas)).toBe(true)
  await renderFrame()
  await receive({ ...complete })
  await wait(1999)
  expect(shows(canvas)).toBe(true)
  await wait(1)
  expect(shows("finale-container")).toBe(true)
  expect(fireFeedback).toHaveBeenCalledExactlyOnceWith(cue)
})

it("plays the Flower Battle fanfare once per game across remounts of the results", async () => {
  const complete: ExperienceTransition = {
    ...garden, phase: "game_complete", terminalView: "final_results",
    resultsProjection: { displayResults: [], winnerTeamIds: ["red"] },
  }
  await open(complete, true)
  expect(shows("finale-container")).toBe(true)
  expect(attached.fanfare).not.toHaveBeenCalled()

  await receive({ ...complete, terminalView: "recap_leaderboard" })
  await receive(complete)
  expect(shows("finale-container")).toBe(true)
  expect(attached.fanfare).not.toHaveBeenCalled()

  await receive(garden)
  await receive(complete)
  await renderFrame()
  await wait(2000)
  expect(shows("finale-container")).toBe(true)
  expect(attached.fanfare).toHaveBeenCalledOnce()
})

it.each([climb, garden])("shows the results immediately when opening ended $mode", async (running) => {
  await open({
    ...running, phase: "game_complete", terminalView: "final_results",
    resultsProjection: { displayResults: [], winnerTeamIds: ["red"] },
  })
  expect(shows("finale-container")).toBe(true)
  expect(fireFeedback).not.toHaveBeenCalled()
})

it("rebuilds on a motion change and shows the static finale without waiting for a ticker", async () => {
  const change = vi.fn()
  const media = { matches: false, addEventListener: change, removeEventListener: vi.fn() }
  const matchMedia = () => media
  vi.stubGlobal("matchMedia", matchMedia)
  const Screen = () => {
    Object.assign(window, { matchMedia })
    const [data, setData] = useState(race("resolution"))
    receive = (next) => act(async () => setData(next))
    return <ExperienceDisplay data={data} />
  }
  screen = await mount(<Screen />)
  const first = attached.scene
  media.matches = true
  await act(async () => { for (const [, listener] of change.mock.calls) listener() })
  expect(attached.scene).not.toBe(first)
  expect(attached.dispose).toHaveBeenCalledOnce()
  attached.render.mockClear()
  await receive(finale("final_results"))
  expect(attached.render).toHaveBeenCalled()
  expect(fireFeedback).toHaveBeenCalledExactlyOnceWith("game-win")
})

/** The text of the screen without the panels of the scene. */
const title = (node: DomElement = screen): string | undefined =>
  node.tagName === "H2" ? (node as DomElement & { textContent: string }).textContent
    : (node.children ?? []).map((child) => title(child as DomElement)).find(Boolean)

// A screen that reconnects gets the title in the phase that is running.
it.each(["intro", "question"])("Titel statt leerer Fläche: the quiz title stands until the scene is there, from phase %s", async (phase) => {
  let load = () => {}
  attached.loaded = new Promise<void>((resolve) => { load = resolve })
  try {
    await open({ ...race(phase), subject: "Schweizer Geografie" })
    expect(title()).toBe("Schweizer Geografie")
    // A slow machine is still loading when the next phase opens, which names no quiz.
    await receive(race("resolution"))
    expect(title()).toBe("Schweizer Geografie")
    await act(async () => { load(); await attached.loaded })
    expect(title()).toBeUndefined()
  } finally {
    attached.loaded = Promise.resolve()
  }
})

it("shows no empty title when an older server sends none", async () => {
  attached.loaded = new Promise(() => {})
  try {
    await open(race("intro"))
    expect(shows("deep-sea-display")).toBe(true)
    expect(title()).toBeUndefined()
  } finally {
    attached.loaded = Promise.resolve()
  }
})

const worldImage = (node: DomElement = screen): boolean =>
  (node.getAttribute?.("src")?.includes("rz-world-deep_sea_escape.svg") ?? false) ||
  (node.children ?? []).some((child) => worldImage(child as DomElement))

it("keeps the first intro illustration after scene readiness and drops it for the question", async () => {
  await open({ ...race("intro"), answered: 0, subject: "Schweizer Geografie" })
  expect(attached.scene).not.toBeNull()
  expect(worldImage()).toBe(true)
  expect(title()).toBe("Schweizer Geografie")

  await receive({ ...race("question"), answered: 0 })
  expect(worldImage()).toBe(false)
  expect(title()).toBeUndefined()

  await receive({ ...race("intro"), answered: 1, subject: "Schweizer Geografie" })
  expect(worldImage()).toBe(false)
  expect(title()).toBeUndefined()
})

it.each([0, 1])("on reconnect with %i questions completed, only the first question can show the loading illustration", async (answered) => {
  let load = () => {}
  attached.loaded = new Promise<void>((resolve) => { load = resolve })
  try {
    await open({ ...race("question"), answered, subject: "Schweizer Geografie" })
    expect(worldImage()).toBe(answered === 0)
    await act(async () => { load(); await attached.loaded })
    expect(worldImage()).toBe(false)
  } finally {
    attached.loaded = Promise.resolve()
  }
})

it("celebrates the winner in the scene, then shows the results", async () => {
  const stop = vi.fn()
  vi.mocked(fireFeedback).mockReturnValueOnce(stop)
  await open(race("resolution"))
  expect(shows("deep-sea-display")).toBe(true)
  expect(sparkles()).toHaveLength(0)

  await receive(finale("final_results"))
  expect(shows("deep-sea-display")).toBe(true)
  expect(shows("finale-container")).toBe(false)
  expect(sparkles().length).toBeGreaterThan(0)
  expect(attached.dispose).not.toHaveBeenCalled()

  await renderFrame()
  await wait(1900)
  expect(shows("deep-sea-display")).toBe(true)
  await wait(200)
  expect(shows("deep-sea-display")).toBe(false)
  expect(shows("finale-container")).toBe(true)
  expect(stop).not.toHaveBeenCalled()
  await receive(finale("recap_leaderboard"))
  expect(stop).toHaveBeenCalledOnce()
})

it("shows the winner and the celebration if no frame ran since the first points", async () => {
  // A background tab gets no frames: the camera is still at the start.
  const withoutPoints = race("question")
  if (withoutPoints.payload?.mode !== "deepSea") throw new Error("no race")
  for (const player of withoutPoints.payload.data.players) {
    Object.assign(player, { score: 0, progress: 0 })
  }
  await open(withoutPoints)
  await receive(race("resolution"))
  await receive(finale("final_results"))
  await renderFrame()

  const winner = (attached.scene as TrenchScene).root.getChildByLabel("fish-p1", true)!
  expect(sparkles().length).toBeGreaterThan(0)
  for (const shown of [winner, ...sparkles()]) {
    const { x, y } = shown.getGlobalPosition()
    expect(x).toBeGreaterThan(0)
    expect(x).toBeLessThan(1920)
    expect(y).toBeGreaterThan(0)
    expect(y).toBeLessThan(1080)
  }
})

it("counts from the first frame of the end when the scene loads slowly", async () => {
  let finishLoading = () => {}
  attached.loaded = new Promise((resolve) => (finishLoading = resolve))
  await open(race("resolution"))
  await receive(finale("final_results"))
  await wait(5000)
  expect(shows("finale-container")).toBe(false)

  await act(async () => finishLoading())
  expect(sparkles().length).toBeGreaterThan(0)
  // The scene is ready, but the first frame takes its time.
  await wait(3000)
  expect(shows("finale-container")).toBe(false)

  attached.render.mockClear()
  attached.render.mockImplementationOnce(() => vi.advanceTimersByTime(1000))
  await renderFrame()
  expect(attached.render).toHaveBeenCalledTimes(1)
  await wait(1900)
  expect(shows("deep-sea-display")).toBe(true)
  await wait(200)
  expect(shows("finale-container")).toBe(true)
})

it("preserves the visible part of the finale across a hidden tab", async () => {
  const stop = vi.fn()
  vi.mocked(fireFeedback).mockReturnValueOnce(stop)
  await open(race("resolution"))
  await receive(finale("final_results"))
  await renderFrame()
  await wait(750)
  await setVisibility("hidden")
  expect(stop).toHaveBeenCalledOnce()
  await wait(5000)
  await setVisibility("visible")
  await wait(1249)
  expect(shows("deep-sea-display")).toBe(true)
  await wait(1)
  expect(shows("finale-container")).toBe(true)
  expect(fireFeedback).toHaveBeenCalledOnce()
})

it("keeps a ready scene while the beamer is hidden until it can show the finale", async () => {
  await open(race("resolution"))
  await setVisibility("hidden")
  await receive(finale("final_results"))
  await wait(11_000)
  expect(shows("deep-sea-display")).toBe(true)
  expect(shows("finale-container")).toBe(false)

  await setVisibility("visible")
  await renderFrame()
  await wait(1900)
  expect(shows("deep-sea-display")).toBe(true)
  await wait(200)
  expect(shows("finale-container")).toBe(true)
})

it.each([
  ["before", 0],
  ["after", 5000],
])("shows the results after the static standings if the scene fails %s the end", async (when, delay) => {
  let fail = (_error: Error) => {}
  attached.loaded = new Promise((_resolve, reject) => (fail = reject))
  await open(race("resolution"))
  if (when === "before") await act(async () => fail(new Error("no WebGL")))
  await receive(finale("final_results"))
  await wait(delay)
  if (when === "after") await act(async () => fail(new Error("no WebGL")))

  expect(shows("deep-sea-static-fallback")).toBe(true)
  await wait(1900)
  expect(shows("finale-container")).toBe(false)
  await wait(200)
  expect(shows("finale-container")).toBe(true)
})

it("shows the results without the scene if it never gets ready", async () => {
  attached.loaded = new Promise(() => {})
  await open(race("resolution"))
  await setVisibility("hidden")
  await receive(finale("final_results"))
  await wait(9900)
  expect(shows("finale-container")).toBe(false)
  await wait(200)
  expect(shows("finale-container")).toBe(true)
})

it("shows the results at once on a screen that opens after the end", async () => {
  await open(finale("final_results"))
  expect(shows("finale-container")).toBe(true)
  expect(shows("deep-sea-display")).toBe(false)
})

it("follows the host to the standings at once and does not replay the scene", async () => {
  await open(race("resolution"))
  await receive(finale("final_results"))
  await receive(finale("recap_leaderboard"))
  expect(shows("final-standings")).toBe(true)

  await receive(finale("final_results"))
  expect(shows("finale-container")).toBe(true)
  expect(shows("deep-sea-display")).toBe(false)
})

it("celebrates again at the end of the next game", async () => {
  await open(race("resolution"))
  await receive(finale("final_results"))
  await renderFrame()
  await wait(2100)
  expect(shows("finale-container")).toBe(true)
  await receive(race("question"))
  expect(shows("deep-sea-display")).toBe(true)

  await receive(finale("final_results"))
  await wait(3000)
  expect(shows("finale-container")).toBe(false)
  expect(sparkles().length).toBeGreaterThan(0)
  await renderFrame()
  await wait(2100)
  expect(shows("finale-container")).toBe(true)
})
