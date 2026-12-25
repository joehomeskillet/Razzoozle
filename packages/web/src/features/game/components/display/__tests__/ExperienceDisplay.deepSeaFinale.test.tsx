// @vitest-environment node
/**
 * The server sends `game_complete` and the results in one envelope. The beamer
 * has to show the end of the race before it replaces the scene with the results:
 * the winner celebration only starts when the mounted scene sees that phase.
 * Real ExperienceDisplay → DeepSeaDisplay → TrenchScene; only WebGL is replaced.
 */
import { Container } from "pixi.js"
import { act, useState } from "react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { DeepSeaPalette } from "@razzoozle/web/experiences/deep-sea/rendering/deepSeaPalette"
import {
  createTrenchScene,
  type TrenchScene,
} from "@razzoozle/web/experiences/deep-sea/rendering/TrenchScene"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import {
  mount,
  resetHarness,
} from "@razzoozle/web/features/manager/components/configurations/testHarness"

const attached = vi.hoisted(() => ({
  scene: null as unknown,
  dispose: vi.fn(),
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
vi.mock("@razzoozle/web/experiences/deep-sea/attachTrenchPixiApplication", async (original) => ({
  ...(await original<object>()),
  attachTrenchPixiApplication: async (
    _canvas: unknown,
    options: { onReady?: (_handle: never, _scene: never) => void },
  ) => {
    const app = {
      renderer: { width: 1920, height: 1080 },
      stage: new Container(),
      ticker: { add: () => {}, remove: () => {} },
    }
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

const open = async (first: ExperienceTransition) => {
  const Screen = () => {
    const [data, setData] = useState(first)
    receive = (next) => act(async () => setData(next))
    return <ExperienceDisplay data={data} />
  }
  screen = await mount(<Screen />)
  // From here on the test moves the clock.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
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

beforeAll(async () => {
  await import("@razzoozle/web/experiences/deep-sea/DeepSeaDisplay")
})
beforeEach(() => {
  attached.scene = null
})
afterEach(resetHarness)

it("celebrates the winner in the scene, then shows the results", async () => {
  await open(race("resolution"))
  expect(shows("deep-sea-display")).toBe(true)
  expect(sparkles()).toHaveLength(0)

  await receive(finale("final_results"))
  expect(shows("deep-sea-display")).toBe(true)
  expect(shows("finale-container")).toBe(false)
  expect(sparkles().length).toBeGreaterThan(0)
  expect(attached.dispose).not.toHaveBeenCalled()

  await wait(5000)
  expect(shows("deep-sea-display")).toBe(false)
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
  await wait(5000)
  await receive(race("question"))
  expect(shows("deep-sea-display")).toBe(true)

  await receive(finale("final_results"))
  expect(shows("finale-container")).toBe(false)
  expect(sparkles().length).toBeGreaterThan(0)
})
