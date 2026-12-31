/**
 * Game-end celebration (Design §5, WP pyrfin-1) — the scene now reads
 * `phase` and, on the edge into `game_complete`, holds the winning climber's
 * `final` pose, bursts the Pixi-native sparkle pool at its position, and
 * leaves audio playback to the first visible frame in ExperienceDisplay.
 *
 * `fireFeedback` is mocked: it reaches `Audio`/zustand stores that this
 * package's default `node` vitest environment doesn't provide (no jsdom,
 * see vitest.config.ts) — the real implementation is already covered by
 * `experienceFeedbackService.test.ts`. Kept in its own file (rather than
 * added to `PyramidScene.test.ts`) so that module-level mock stays scoped to
 * these cases only.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { Container } from "pixi.js"

import type { PyramidTeamState, PyramidBackground } from "@razzoozle/common/types/game/experience"
import type { ThemeColorResolver } from "../../../_core/color/resolveThemeColor"

vi.mock("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService", () => ({
  fireFeedback: vi.fn(),
}))

import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import {
  createPyramidScene,
  type PyramidScene,
  type PyramidPixiApplicationHandle,
  type PyramidSceneSnapshot,
} from "../PyramidScene"
import type { PyramidPalette } from "../pyramidPalette"
import { CELEBRATION_SPARKLE_COUNTS } from "../climberCelebrationEffect"

class FakePixiApp implements PyramidPixiApplicationHandle {
  readonly renderer = { width: 1920, height: 1080 }
  readonly stage = new Container()
  readonly ticker = { add: () => {}, remove: () => {} }
}

const MOCK_PALETTE: PyramidPalette = {
  sky: 0x87ceeb,
  skyHorizon: 0xffa500,
  sun: 0xffff00,
  stone: 0x8b7355,
  stoneShade: 0x654321,
  stoneDeep: 0x3d2817,
  jungleFar: 0x2d5016,
  jungleMid: 0x3d6b2c,
  jungleNear: 0x4d8b3d,
  gold: 0xffd700,
  jade: 0x00c957,
  torch: 0xff6b35,
  glyph: 0x333333,
  ink: 0x000000,
}

const fakeResolver: ThemeColorResolver = (token: string) => {
  const colorMap: Record<string, number> = {
    "--team-red": 0xdc2626,
    "--team-red-contrast": 0xffffff,
    "--team-blue-contrast": 0xffffff,
    "--team-green-contrast": 0xffffff,
    "--team-yellow-contrast": 0xffffff,
    "--team-blue": 0x2563eb,
  }
  const color = colorMap[token]
  if (color === undefined) throw new Error(`Fake resolver: unknown token ${token}`)
  return color
}

const mockBackground: PyramidBackground = { seed: "test-seed", recipeVersion: 1 }

function teams(): PyramidTeamState[] {
  return [
    { teamId: "team-1", name: "Team A", step: 6, rank: 1, score: 30, delta: 0, answeredCount: 3, memberCount: 4 },
    { teamId: "team-2", name: "Team B", step: 3, rank: 2, score: 10, delta: 0, answeredCount: 3, memberCount: 4 },
  ]
}

function findLayer(container: Container, label: string): Container | undefined {
  return container.children.find((c) => c.label === label) as Container | undefined
}

function climberPose(scene: PyramidScene, teamId: string): string | undefined {
  const teamClimbers = findLayer(scene.root, "layer-team-climbers")
  const climber = teamClimbers && findLayer(teamClimbers, `climber-${teamId}`)
  const figure = climber && findLayer(climber, "climber-figure")
  // Pose is a transform, not a stored string — rotation/scale/offsetY per
  // POSE_CONFIG (ClimberView.ts). "final" is the only pose with
  // scaleX 1.06 / scaleY 1.02 / rotation 0 / offsetY -1.
  if (!figure) throw new Error(`climber-${teamId} figure not found`)
  if (figure.rotation === 0 && figure.scale.x === 1.06 && figure.scale.y === 1.02) return "final"
  if (figure.rotation === 0 && figure.scale.x === 1 && figure.scale.y === 1) return "idle"
  return "other"
}

function sparkleMoteCount(scene: PyramidScene): number {
  const particles = findLayer(scene.root, "layer-particles")
  if (!particles) throw new Error("layer-particles not found")
  return particles.children.filter((c) => c.label.startsWith("pyramid-celebration-sparkle-")).length
}

describe("PyramidScene — game-end celebration (WP pyrfin-1)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each([false, true])("marks and celebrates all leaders at game_complete (tie: %s)", (tied) => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    })

    const [leader, other] = teams()
    const snapshot: PyramidSceneSnapshot = {
      teamSteps: [leader, tied ? { ...other, rank: 1, score: leader.score } : other],
      stepCount: 6,
      background: mockBackground,
      phase: "game_complete",
    }
    scene.updateSnapshot(snapshot)

    expect(climberPose(scene, "team-1")).toBe("final")
    expect(climberPose(scene, "team-2")).toBe(tied ? "final" : "idle")
    const climbers = findLayer(scene.root, "layer-team-climbers")!
    expect(findLayer(findLayer(climbers, "climber-team-1")!, "climber-marker")?.visible).toBe(true)
    expect(findLayer(findLayer(climbers, "climber-team-2")!, "climber-marker")?.visible).toBe(tied)

    scene.destroy()
  })

  it("does not celebrate before the game_complete phase arrives", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    })

    scene.updateSnapshot({
      teamSteps: teams(),
      stepCount: 6,
      background: mockBackground,
      phase: "resolution",
    })

    expect(climberPose(scene, "team-1")).toBe("idle")
    expect(fireFeedback).not.toHaveBeenCalled()

    scene.destroy()
  })

  it("leaves audio to the display even if game_complete repeats across snapshots", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    })

    const snapshot: PyramidSceneSnapshot = {
      teamSteps: teams(),
      stepCount: 6,
      background: mockBackground,
      phase: "game_complete",
    }
    scene.updateSnapshot(snapshot)
    scene.updateSnapshot(snapshot)
    scene.updateSnapshot(snapshot)

    expect(fireFeedback).not.toHaveBeenCalled()

    scene.destroy()
  })

  it("mounts the sparkle pool into layer-particles at the default ('high') quality count", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    })
    expect(sparkleMoteCount(scene)).toBe(CELEBRATION_SPARKLE_COUNTS.high)
    scene.destroy()
  })

  it("does not throw when reducedMotion is false (sparkle burst path exercised)", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false,
    })

    expect(() =>
      scene.updateSnapshot({
        teamSteps: teams(),
        stepCount: 6,
        background: mockBackground,
        phase: "game_complete",
      }),
    ).not.toThrow()
    expect(climberPose(scene, "team-1")).toBe("final")

    scene.destroy()
  })
})
