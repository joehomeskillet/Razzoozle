/**
 * The display owns bloom audio after the winner is visible.
 *
 * fireFeedback is mocked: it reaches Audio / zustand stores.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Container } from "pixi.js"

vi.mock(
  "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService",
  () => ({
    fireFeedback: vi.fn(),
  }),
)

import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import type { GardenPixiApplicationHandle } from "../../garden-pixi.types"
import { createGardenScene } from "../GardenScene"
import type { GardenPalette } from "../gardenPalette"

/** Deterministic palette — test-only injection, not production fallback. */
const TEST_PALETTE: GardenPalette = {
  sky: 0x87b5e0,
  skyNight: 0x87b5e0,
  sun: 0xffd54a,
  moon: 0xffd54a,
  cloud: 0xf5f5f5,
  hillBack: 0x4a8f4a,
  hillMid: 0x5aad5a,
  bushBack: 0x3d7a3d,
  bushMid: 0x3d7a3d,
  midground: 0x3d7a3d,
  fence: 0xfaf6e8,
  grass: 0x6bbf59,
  soil: 0xc4a574,
  soilEdge: 0x8b6914,
  foreground: 0x2f6b2f,
  ink: 0x242236,
  plantStem: 0x2d6a2d,
  plantLeaf: 0x4caf50,
  plantPetal: 0xe57373,
  hillsFar: 0x4a8f4a,
  hillsNear: 0x5aad5a,
  clouds: 0xf5f5f5,
  teamMeterFrame: 0x222222,
}

function fakeApp(
  width = 1920,
  height = 1080,
): GardenPixiApplicationHandle & { stage: Container } {
  const stage = new Container()
  stage.label = "stage"
  return {
    canvas: {} as HTMLCanvasElement,
    renderer: {
      resize: () => {},
      width,
      height,
    },
    ticker: { start: () => {}, stop: () => {} },
    destroy: () => {},
    stage,
  }
}

function team(name: string, growthStage: number) {
  return { name, growthStage }
}

describe("GardenScene — bloom moment audio (WP flbs-1)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it("does not fire feedback when winnerTeamIds is absent or empty", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [team("A", 5), team("B", 4)],
      phase: "question",
    })
    scene.updateSnapshot({
      teams: [team("A", 5), team("B", 4)],
      phase: "reveal",
      winnerTeamIds: [],
    })

    expect(fireFeedback).not.toHaveBeenCalled()
    scene.destroy()
  })

  it("leaves the cue to the visible display when winners arrive", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [team("A", 10), team("B", 8)],
      phase: "question",
    })

    const withWinners = {
      teams: [team("A", 10), team("B", 8)],
      phase: "reveal" as const,
      winnerTeamIds: ["A"] as readonly string[],
    }
    scene.updateSnapshot(withWinners)
    scene.updateSnapshot(withWinners)
    scene.updateSnapshot(withWinners)

    expect(fireFeedback).not.toHaveBeenCalled()
    scene.destroy()
  })

  it("does not play from a changed winner set before rendering", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [team("A", 10), team("B", 10)],
      phase: "reveal",
      winnerTeamIds: ["A"],
    })
    expect(fireFeedback).not.toHaveBeenCalled()

    scene.updateSnapshot({
      teams: [team("A", 10), team("B", 10)],
      phase: "reveal",
      winnerTeamIds: ["A", "B"],
    })
    expect(fireFeedback).not.toHaveBeenCalled()
    scene.destroy()
  })
})
