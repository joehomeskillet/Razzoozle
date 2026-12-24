// @vitest-environment node
/**
 * Game-end audio feedback (WP dsgw-1) — the scene now reads `phase` and,
 * on the edge into `game_complete`, fires the game-win audio feedback cue
 * exactly once, regardless of repeated snapshots.
 *
 * `fireFeedback` is mocked: it reaches `Audio`/zustand stores that we inject.
 * jsdom environment allows Pixi.js rendering for layer initialization.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { Container, Graphics } from "pixi.js"

import type { DeepSeaPlayerState, DeepSeaBackground } from "@razzoozle/common/types/game/experience"

vi.mock("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService", () => ({
  fireFeedback: vi.fn(),
}))

import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import { createTrenchScene, type TrenchPixiApplicationHandle, type TrenchSceneSnapshot } from "../TrenchScene"
import type { DeepSeaPalette } from "../deepSeaPalette"

class FakeTrenchPixiApp implements TrenchPixiApplicationHandle {
  readonly renderer = { width: 1920, height: 1080 }
  readonly stage = new Container()
  readonly ticker = { add: () => {}, remove: () => {} }
}

const mockBackground: DeepSeaBackground = { seed: "test-seed", recipeVersion: 1 }

const MOCK_PALETTE: DeepSeaPalette = {
  waterTop: 0x123456,
  waterMid: 0x234567,
  waterDeep: 0x102030,
  rock: 0x333333,
  rockFar: 0x444444,
  bioGlow: 0x22ffcc,
  accentCyan: 0x00ccff,
  accentViolet: 0x8844ff,
  fishBody: 0xff8844,
  fishBelly: 0xffe0c0,
  predator: 0x882222,
  bubble: 0xaaddff,
  lightRay: 0xffffcc,
  ink: 0x101018,
}

function players(): DeepSeaPlayerState[] {
  return [
    { playerId: "p1", name: "Player 1", progress: 0.5, lastCorrect: true, answered: true, streak: 3, rank: 1, score: 50 },
    { playerId: "p2", name: "Player 2", progress: 0.3, lastCorrect: true, answered: true, streak: 0, rank: 2, score: 30 },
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

  it("keeps round-start and celebration effects visible in medium quality", () => {
    const scene = createTrenchScene(new FakeTrenchPixiApp(), {
      palette: MOCK_PALETTE,
      quality: "medium",
    })
    try {
      const particles = scene.root.getChildByLabel("layer-particles", true)
      const effects = particles?.children.filter((child) => child instanceof Graphics)
      const sparkles = effects?.filter((child) => child.label.startsWith("deepsea-celebration-sparkle-"))
      expect(sparkles).toHaveLength(8)
      expect(sparkles?.[0]?.fillStyle.color).toBe(0x4ddbff)
      expect(effects?.filter((child) => child.label.startsWith("deepsea-roundstart-streak-"))).toHaveLength(4)
    } finally {
      scene.destroy()
    }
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
