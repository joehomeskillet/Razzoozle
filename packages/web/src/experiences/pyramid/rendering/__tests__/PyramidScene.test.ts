import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { Container } from "pixi.js"

import type { PyramidTeamState, PyramidBackground } from "@razzoozle/common/types/game/experience"

import {
  createPyramidScene,
  type PyramidScene,
  type PyramidPixiApplicationHandle,
  type CreatePyramidSceneOptions,
  type PyramidSceneSnapshot,
} from "../PyramidScene"
import type { PyramidPalette } from "../pyramidPalette"

// Mock getThemeTokenCssVar to return numeric colors for tests
vi.mock("@razzoozle/common/theme-tokens", () => ({
  getThemeTokenCssVar: (token: string) => {
    const colorMap: Record<string, number> = {
      "--team-red": 0xff0000,
      "--team-blue": 0x0000ff,
      "--team-green": 0x00ff00,
      "--team-yellow": 0xffff00,
    }
    return colorMap[token] ?? 0xcccccc
  },
}))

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

describe("PyramidScene", () => {
  let app: FakePixiApp
  let scene: PyramidScene
  let options: CreatePyramidSceneOptions

  beforeEach(() => {
    app = new FakePixiApp()
    options = { palette: MOCK_PALETTE, reducedMotion: true }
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
      expect(identity.layerLabels).toHaveLength(10)
      expect(identity.layerLabels[0]).toBe("layer-sky")
    })

    it("initializes climbers as settled", () => {
      expect(scene.areClimbersSettled()).toBe(true)
    })
  })

  describe("updateSnapshot", () => {
    const mockTeams: PyramidTeamState[] = [
      {
        teamId: "team-1",
        name: "Alpha",
        rank: 1,
        score: 100,
        step: 2,
        delta: 2,
        answeredCount: 5,
        memberCount: 4,
      },
      {
        teamId: "team-2",
        name: "Beta",
        rank: 2,
        score: 80,
        step: 1,
        delta: 1,
        answeredCount: 4,
        memberCount: 4,
      },
    ]

    const mockBackground: PyramidBackground = {
      seed: "test-seed-1",
      recipeVersion: 1,
    }

    it("increments revision on each snapshot", () => {
      const snapshot: PyramidSceneSnapshot = {
        teams: mockTeams,
        stepCount: 3,
        background: mockBackground,
      }

      expect(scene.getE2EIdentity().revision).toBe(0)
      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().revision).toBe(1)
      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().revision).toBe(2)
    })

    it("updates team IDs in E2E identity", () => {
      const snapshot: PyramidSceneSnapshot = {
        teams: mockTeams,
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      const identity = scene.getE2EIdentity()
      expect(identity.teamIds).toEqual(["team-1", "team-2"])
    })

    it("handles empty team list", () => {
      const snapshot: PyramidSceneSnapshot = {
        teams: [],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      const identity = scene.getE2EIdentity()
      expect(identity.teamIds).toEqual([])
    })

    it("handles team join (new team added)", () => {
      let snapshot: PyramidSceneSnapshot = {
        teams: [mockTeams[0]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1"])

      snapshot = {
        teams: [mockTeams[0]!, mockTeams[1]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1", "team-2"])
    })

    it("handles team leave (team removed)", () => {
      let snapshot: PyramidSceneSnapshot = {
        teams: [mockTeams[0]!, mockTeams[1]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1", "team-2"])

      snapshot = {
        teams: [mockTeams[0]!],
        stepCount: 3,
        background: mockBackground,
      }

      scene.updateSnapshot(snapshot)
      expect(scene.getE2EIdentity().teamIds).toEqual(["team-1"])
    })

    it("ignores updates after destroy", () => {
      const snapshot: PyramidSceneSnapshot = {
        teams: mockTeams,
        stepCount: 3,
        background: mockBackground,
      }

      scene.destroy()
      scene.updateSnapshot(snapshot)

      // Revision should not change
      const identity = scene.getE2EIdentity()
      expect(identity.revision).toBe(0)
      expect(identity.teamIds).toEqual([])
    })
  })

  describe("destroy", () => {
    it("removes root from stage", () => {
      const snapshot: PyramidSceneSnapshot = {
        teams: [],
        stepCount: 3,
        background: { seed: "test", recipeVersion: 1 },
      }

      scene.updateSnapshot(snapshot)
      scene.destroy()

      expect(app.stage?.children).not.toContain(scene.root)
    })

    it("destroys root container", () => {
      scene.destroy()
      expect(scene.root.destroyed).toBe(true)
    })

    it("is idempotent (safe to call multiple times)", () => {
      scene.destroy()
      scene.destroy()
      expect(scene.root.destroyed).toBe(true)
    })
  })

  describe("layer stack", () => {
    it("has correct layer count (10 layers)", () => {
      const identity = scene.getE2EIdentity()
      expect(identity.layerLabels).toHaveLength(10)
    })

    it("preserves layer labels in correct order", () => {
      const identity = scene.getE2EIdentity()
      const expectedLabels = [
        "layer-sky",
        "layer-sun",
        "layer-jungle-far",
        "layer-jungle-mid",
        "layer-pyramid",
        "layer-glyph-decor",
        "layer-team-climbers",
        "layer-jungle-foreground",
        "layer-particles",
        "layer-presenter-hud",
      ]
      expect(identity.layerLabels).toEqual(expectedLabels)
    })
  })

  describe("stepCount changes", () => {
    it("rebuilds pyramid layer on stepCount increase", () => {
      const snapshot1: PyramidSceneSnapshot = {
        teams: [],
        stepCount: 3,
        background: { seed: "test", recipeVersion: 1 },
      }

      scene.updateSnapshot(snapshot1)
      const root1Children = scene.root.children.length

      const snapshot2: PyramidSceneSnapshot = {
        teams: [],
        stepCount: 5,
        background: { seed: "test", recipeVersion: 1 },
      }

      scene.updateSnapshot(snapshot2)

      // Layer stack should remain same count but pyramid internals updated
      expect(scene.root.children.length).toBe(root1Children)
    })
  })
})
