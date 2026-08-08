// @vitest-environment jsdom
/**
 * Game-end audio feedback (WP dsgw-1) — the scene now reads `phase` and,
 * on the edge into `game_complete`, fires the game-win audio feedback cue
 * exactly once, regardless of repeated snapshots.
 *
 * `fireFeedback` is mocked: it reaches `Audio`/zustand stores that we inject.
 * jsdom environment allows Pixi.js rendering for layer initialization.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { Container } from "pixi.js"

import type { DeepSeaPlayerState, DeepSeaBackground } from "@razzoozle/common/types/game/experience"

vi.mock("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService", () => ({
  fireFeedback: vi.fn(),
}))

import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import { createTrenchScene, type TrenchScene, type TrenchPixiApplicationHandle, type TrenchSceneSnapshot } from "../TrenchScene"
import type { DeepSeaPalette } from "../deepSeaPalette"

class FakeTrenchPixiApp implements TrenchPixiApplicationHandle {
  readonly renderer = { width: 1920, height: 1080 }
  readonly stage = new Container()
  readonly ticker = { add: () => {}, remove: () => {} }
}

const mockBackground: DeepSeaBackground = { seed: "test-seed", recipeVersion: 1 }

const MOCK_PALETTE: DeepSeaPalette = {
  waterTop: 0x001a4d,
  waterMid: 0x001133,
  waterBottom: 0x000a1a,
  sand: 0xc2b280,
  coral: 0xff6b6b,
  plant: 0x2d5016,
  predator: 0xff4444,
  fish1: 0x22dd00,
  fish2: 0x00dddd,
  fish3: 0xffdd00,
  sparkle: 0xffff88,
  ink: 0x000000,
}

function players(): DeepSeaPlayerState[] {
  return [
    { playerId: "p1", name: "Player 1", progress: 50, lastCorrect: true, answered: 3, streak: 3, rank: 1 },
    { playerId: "p2", name: "Player 2", progress: 30, lastCorrect: true, answered: 2, streak: 0, rank: 2 },
  ]
}

describe("TrenchScene — game-end audio (WP dsgw-1)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("does not fire feedback before the game_complete phase arrives", () => {
    const app = new FakeTrenchPixiApp()
    const scene = createTrenchScene(app, {
      palette: MOCK_PALETTE,
      reducedMotion: true,
    })

    scene.updateSnapshot({
      players: players(),
      background: mockBackground,
      phase: "resolution",
    })

    expect(fireFeedback).not.toHaveBeenCalled()
    scene.destroy()
  })

  it("fires the game-win feedback cue exactly once, even if game_complete repeats across snapshots", () => {
    const app = new FakeTrenchPixiApp()
    const scene = createTrenchScene(app, {
      palette: MOCK_PALETTE,
      reducedMotion: true,
    })

    const snapshot: TrenchSceneSnapshot = {
      players: players(),
      background: mockBackground,
      phase: "game_complete",
    }
    scene.updateSnapshot(snapshot)
    scene.updateSnapshot(snapshot)
    scene.updateSnapshot(snapshot)

    expect(fireFeedback).toHaveBeenCalledTimes(1)
    expect(fireFeedback).toHaveBeenCalledWith("game-win")

    scene.destroy()
  })

  it("does not throw when reducedMotion is false", () => {
    const app = new FakeTrenchPixiApp()
    const scene = createTrenchScene(app, {
      palette: MOCK_PALETTE,
      reducedMotion: false,
    })

    expect(() =>
      scene.updateSnapshot({
        players: players(),
        background: mockBackground,
        phase: "game_complete",
      }),
    ).not.toThrow()

    expect(fireFeedback).toHaveBeenCalledWith("game-win")
    scene.destroy()
  })
})
