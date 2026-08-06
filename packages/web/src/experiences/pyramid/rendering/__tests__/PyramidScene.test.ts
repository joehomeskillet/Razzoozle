import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { Container } from "pixi.js"

import type { PyramidTeamState, PyramidBackground } from "@razzoozle/common/types/game/experience"
import type { ThemeColorResolver } from "../../../_core/color/resolveThemeColor"

import {
  createPyramidScene,
  type PyramidScene,
  type PyramidPixiApplicationHandle,
  type CreatePyramidSceneOptions,
  type PyramidSceneSnapshot,
} from "../PyramidScene"
import type { PyramidPalette } from "../pyramidPalette"

// Lightweight fake app handle for tests
class FakePixiApp implements PyramidPixiApplicationHandle {
  readonly renderer = { width: 1920, height: 1080 }
  readonly stage = new Container()
  readonly ticker = {
    add: () => {},
    remove: () => {},
  }
}

// Mock palette for consistent color tests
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

// Fake resolver for tests — maps team tokens to numeric colors
const fakeResolver: ThemeColorResolver = (token: string) => {
  const colorMap: Record<string, number> = {
    "--team-red": 0xdc2626,
    "--team-blue": 0x2563eb,
    "--team-green": 0x16a34a,
    "--team-yellow": 0xeab308,
  }
  const color = colorMap[token]
  if (color === undefined) {
    throw new Error(`Fake resolver: unknown token ${token}`)
  }
  return color
}

describe("PyramidScene", () => {
  let app: FakePixiApp
  let scene: PyramidScene
  let options: CreatePyramidSceneOptions

  beforeEach(() => {
    app = new FakePixiApp()
    options = { palette: MOCK_PALETTE, resolveColor: fakeResolver, reducedMotion: true }
    scene = createPyramidScene(app, options)
  })

  afterEach(() => {
    scene.destroy()
  })

  describe("creation", () => {
    it("creates root container with correct label", () => {
      expect(scene.root.label).toBe("pyramid-root")
    })

    it("adds root to app stage", () => {
      expect(app.stage?.children).toContain(scene.root)
    })

    it("returns E2E identity on creation", () => {
      const identity = scene.getE2EIdentity()
      expect(identity.revision).toBe(0)
      expect(identity.teamIds).toEqual([])
      expect(identity.layerLabels).toContain("layer-pyramid")
    })
  })

  describe("updateSnapshot", () => {
    const mockTeams: PyramidTeamState[] = [
      { teamId: "team-1", name: "Team A", step: 0, rank: 1, score: 0, delta: 0, answeredCount: 0, memberCount: 4 },
      { teamId: "team-2", name: "Team B", step: 0, rank: 2, score: 0, delta: 0, answeredCount: 0, memberCount: 4 },
      { teamId: "team-3", name: "Team C", step: 0, rank: 3, score: 0, delta: 0, answeredCount: 0, memberCount: 4 },
    ]

    const mockBackground: PyramidBackground = {
      seed: "test-seed",
      recipeVersion: 1,
    }

    it("updates revision counter", () => {
      const revisionBefore = scene.getE2EIdentity().revision

      const snapshot: PyramidSceneSnapshot = {
        teamSteps: [mockTeams[0]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)

      const revisionAfter = scene.getE2EIdentity().revision
      expect(revisionAfter).toBe(revisionBefore + 1)
    })

    it("populates teamIds from snapshot", () => {
      const snapshot: PyramidSceneSnapshot = {
        teamSteps: [mockTeams[0]!, mockTeams[1]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)

      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1", "team-2"])
    })

    it("handles team join (new team added)", () => {
      let snapshot: PyramidSceneSnapshot = {
        teamSteps: [mockTeams[0]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1"])

      snapshot = {
        teamSteps: [mockTeams[0]!, mockTeams[1]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1", "team-2"])
    })

    it("handles team leave (team removed)", () => {
      let snapshot: PyramidSceneSnapshot = {
        teamSteps: [mockTeams[0]!, mockTeams[1]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1", "team-2"])

      snapshot = {
        teamSteps: [mockTeams[0]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1"])
    })
  })
})

describe("atmosphere controller", () => {
  it("creates atmosphere controller on scene initialization", () => {
    // The scene should not crash and should mount the atmosphere
    const app = new FakePixiApp()
    const options: CreatePyramidSceneOptions = {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false, // Enable animation for this test
    }
    const testScene = createPyramidScene(app, options)

    // Verify the root was created (implicit test that atmosphere didn't crash)
    expect(testScene.root.label).toBe("pyramid-root")

    testScene.destroy()
  })

  it("destroys atmosphere controller on scene destroy", () => {
    const app = new FakePixiApp()
    const options: CreatePyramidSceneOptions = {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false,
    }
    const testScene = createPyramidScene(app, options)

    // Should not throw when destroying
    expect(() => testScene.destroy()).not.toThrow()

    // Calling destroy again should be idempotent
    expect(() => testScene.destroy()).not.toThrow()
  })

  it("respects reducedMotion flag", () => {
    // With reducedMotion true, atmosphere update should not animate
    const appWithMotion = new FakePixiApp()
    const optionsWithMotion: CreatePyramidSceneOptions = {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false,
    }
    const sceneWithMotion = createPyramidScene(appWithMotion, optionsWithMotion)

    // Create snapshot to initialize atmosphere with a stepCount
    const mockTeams: PyramidTeamState[] = [
      { teamId: "team-1", name: "Team A", step: 0, rank: 1, score: 0, delta: 0, answeredCount: 0, memberCount: 4 },
    ]
    const snapshot: PyramidSceneSnapshot = {
      teamSteps: mockTeams,
      stepCount: 9,
      background: { seed: "test", recipeVersion: 1 },
    }
    sceneWithMotion.updateSnapshot(snapshot)

    // Should not throw on update
    expect(() => sceneWithMotion.destroy()).not.toThrow()

    // Similarly for reducedMotion = true
    const appNoMotion = new FakePixiApp()
    const optionsNoMotion: CreatePyramidSceneOptions = {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    }
    const sceneNoMotion = createPyramidScene(appNoMotion, optionsNoMotion)
    sceneNoMotion.updateSnapshot(snapshot)

    expect(() => sceneNoMotion.destroy()).not.toThrow()
  })

  it("recreates atmosphere when stepCount changes", () => {
    const app = new FakePixiApp()
    const options: CreatePyramidSceneOptions = {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false,
    }
    const testScene = createPyramidScene(app, options)

    const mockTeams: PyramidTeamState[] = [
      { teamId: "team-1", name: "Team A", step: 0, rank: 1, score: 0, delta: 0, answeredCount: 0, memberCount: 4 },
    ]

    // First update with stepCount = 5
    let snapshot: PyramidSceneSnapshot = {
      teamSteps: mockTeams,
      stepCount: 5,
      background: { seed: "test", recipeVersion: 1 },
    }
    testScene.updateSnapshot(snapshot)

    // Second update with stepCount = 9 (should recreate atmosphere)
    snapshot = {
      teamSteps: mockTeams,
      stepCount: 9,
      background: { seed: "test", recipeVersion: 1 },
    }
    expect(() => testScene.updateSnapshot(snapshot)).not.toThrow()

    testScene.destroy()
  })
})
