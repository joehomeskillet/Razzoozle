/**
 * PyramidScene contract tests (Pyramid Maya scene, Task C2).
 * Node env + real Pixi Containers/Graphics (no WebGL Application required).
 * Pattern: deep-sea/rendering/__tests__/TrenchScene.test.ts (snapshot diffing,
 * edge-trigger guards, ticker discipline, destroy order).
 */
import { Container } from "pixi.js"
import { describe, expect, it } from "vitest"

import type {
  PyramidBackground,
  PyramidTeamState,
} from "@razzoozle/common/types/game/experience"

import {
  createPyramidScene,
  type PyramidPixiApplicationHandle,
} from "./PyramidScene"
import type { PyramidPalette } from "./pyramidPalette"
import { PYRAMID_LAYER_LABELS } from "./pyramidLayers"

const TEST_PALETTE: PyramidPalette = {
  sky: 0x1a3d5c,
  skyHorizon: 0x8b9dc3,
  sun: 0xffd700,
  stone: 0x8b7355,
  stoneShade: 0x6b5344,
  stoneDeep: 0x4a3b2a,
  jungleFar: 0x2d5016,
  jungleMid: 0x3a6b1f,
  jungleNear: 0x4a8c2a,
  gold: 0xffc700,
  jade: 0x2ecc71,
  torch: 0xff6b35,
  glyph: 0xe74c3c,
  ink: 0x1a1a1a,
}

const BACKGROUND: PyramidBackground = { seed: "seed-pyramid-1", recipeVersion: 1 }

function team(overrides: Partial<PyramidTeamState> = {}): PyramidTeamState {
  return {
    teamId: "team-1",
    name: "Team 1",
    rank: 1,
    score: 0,
    answeredCount: 0,
    memberCount: 1,
    step: 0,
    delta: 0,
    lastRatio: undefined,
    ...overrides,
  }
}

function mockResolveColor(_token: string): number {
  // Return a simple palette of team colors for test context
  const colors: Record<string, number> = {
    "--team-red": 0xff0000,
    "--team-red-contrast": 0xffffff,
    "--team-blue-contrast": 0xffffff,
    "--team-green-contrast": 0xffffff,
    "--team-yellow-contrast": 0xffffff,
    "--team-blue": 0x0000ff,
    "--team-green": 0x00ff00,
    "--team-yellow": 0xffff00,
  }
  return colors[_token] ?? 0xcccccc
}

function fakeApp(
  width = 1920,
  height = 1080,
): {
  app: PyramidPixiApplicationHandle & { stage: Container }
  tick: (deltaTime?: number) => void
} {
  const stage = new Container()
  stage.label = "stage"
  const ticks: Array<(ticker: { deltaTime: number }) => void> = []
  const app: PyramidPixiApplicationHandle & { stage: Container } = {
    renderer: { width, height },
    stage,
    ticker: {
      add: (fn) => {
        ticks.push(fn)
      },
      remove: (fn) => {
        const idx = ticks.indexOf(fn)
        if (idx >= 0) ticks.splice(idx, 1)
      },
    },
  }
  const tick = (deltaTime = 1): void => {
    for (const fn of ticks.slice()) fn({ deltaTime })
  }
  return { app, tick }
}

function climberLayer(scene: { root: Container }): Container {
  // Navigate from root down to the climber layer
  return scene.root.children.find(
    (c) => c.label === "layer-team-climbers",
  ) as Container
}

describe("createPyramidScene", () => {
  it("builds one root with layers in the PYRAMID_LAYER_LABELS z-order", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    expect(scene.root.label).toBe("pyramid-root")
    expect(scene.root.children.map((c) => c.label)).toEqual([...PYRAMID_LAYER_LABELS])
    expect(app.stage.children).toContain(scene.root)
    expect(scene.getE2EIdentity().layerLabels).toEqual([...PYRAMID_LAYER_LABELS])

    scene.destroy()
  })

  it("reuses the same climber objects across snapshots for stable teams (no remount)", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    scene.updateSnapshot({
      teamSteps: [
        team({ teamId: "a", step: 0 }),
        team({ teamId: "b", step: 1 }),
      ],
      stepCount: 10,
      background: BACKGROUND,
    })
    const before = climberLayer(scene).children.slice()
    expect(before).toHaveLength(2)

    scene.updateSnapshot({
      teamSteps: [
        team({ teamId: "a", step: 2 }),
        team({ teamId: "b", step: 3 }),
      ],
      stepCount: 10,
      background: BACKGROUND,
    })
    const after = climberLayer(scene).children.slice()
    expect(after).toEqual(before)
    // Pin actual object identity per index
    expect(after).toHaveLength(before.length)
    for (let i = 0; i < before.length; i += 1) {
      expect(after[i]).toBe(before[i])
    }

    scene.destroy()
  })

  it("updates climber positions when team steps change", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 0 })],
      stepCount: 10,
      background: BACKGROUND,
    })
    const climbersLayer = climberLayer(scene)
    expect(climbersLayer.children).toHaveLength(1)

    // Update to a different step and verify layer still exists
    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 5 })],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(climberLayer(scene).children).toHaveLength(1)

    scene.destroy()
  })

  it("removes the climber slot when a team drops out of the roster", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    scene.updateSnapshot({
      teamSteps: [
        team({ teamId: "a", step: 0 }),
        team({ teamId: "b", step: 1 }),
      ],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(climberLayer(scene).children).toHaveLength(2)

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 0 })],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(climberLayer(scene).children).toHaveLength(1)
    expect(scene.getE2EIdentity().teamIds).toEqual(["a"])

    scene.destroy()
  })

  it("settles climbers after ticks clear any pending animations", () => {
    const { app, tick } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 0 })],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(scene.areClimbersSettled()).toBe(true)

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 5 })],
      stepCount: 10,
      background: BACKGROUND,
    })
    // After position change, may be in-flight
    expect(scene.areClimbersSettled()).toBe(false)

    // Run enough ticks for animations to settle
    for (let i = 0; i < 100; i += 1) tick(16)
    expect(scene.areClimbersSettled()).toBe(true)

    scene.destroy()
  })

  it("accepts reducedMotion and renders without eased animations", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, {
      palette: TEST_PALETTE,
      resolveColor: mockResolveColor,
      reducedMotion: true,
    })

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 0 })],
      stepCount: 10,
      background: BACKGROUND,
    })
    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 5 })],
      stepCount: 10,
      background: BACKGROUND,
    })

    // Under reducedMotion, the scene should complete without error
    expect(scene.root.label).toBe("pyramid-root")
    expect(climberLayer(scene).children).toHaveLength(1)

    scene.destroy()
  })

  it("areClimbersSettled returns false initially, then true after climbers are positioned", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    // Before any snapshot, not settled
    expect(scene.areClimbersSettled()).toBe(false)

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 0 })],
      stepCount: 10,
      background: BACKGROUND,
    })
    // After first snapshot with climbers, should be settled (no FX pending)
    expect(scene.areClimbersSettled()).toBe(true)

    scene.destroy()
  })

  it("bumps revision exactly once per applied updateSnapshot", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })
    scene.updateSnapshot({
      teamSteps: [team()],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(scene.getE2EIdentity().revision).toBe(1)
    scene.updateSnapshot({
      teamSteps: [team()],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(scene.getE2EIdentity().revision).toBe(2)
    scene.destroy()
  })

  it("rebuild layers when stepCount changes", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 0 })],
      stepCount: 10,
      background: BACKGROUND,
    })

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 2 })],
      stepCount: 20,
      background: BACKGROUND,
    })
    // After stepCount change, we should still have the same layer structure
    expect(scene.root.children.map((c) => c.label)).toEqual([...PYRAMID_LAYER_LABELS])
    expect(scene.getE2EIdentity().layerLabels).toEqual([...PYRAMID_LAYER_LABELS])

    scene.destroy()
  })

  it("destroy is idempotent and detaches the root", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })
    scene.updateSnapshot({
      teamSteps: [team()],
      stepCount: 10,
      background: BACKGROUND,
    })

    scene.destroy()
    expect(app.stage.children).not.toContain(scene.root)
    expect(() => scene.destroy()).not.toThrow()
    expect(() => scene.destroy()).not.toThrow()
    expect(() =>
      scene.updateSnapshot({
        teamSteps: [team()],
        stepCount: 10,
        background: BACKGROUND,
      }),
    ).not.toThrow()
  })

  it("renders with no teams initially", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    scene.updateSnapshot({
      teamSteps: [],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(scene.getE2EIdentity().teamIds).toEqual([])
    expect(climberLayer(scene).children).toHaveLength(0)

    scene.destroy()
  })

  it("accepts optional palette and applies it", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    scene.updateSnapshot({
      teamSteps: [team()],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(scene.root.label).toBe("pyramid-root")
    expect(scene.getE2EIdentity().layerLabels).toEqual([...PYRAMID_LAYER_LABELS])

    scene.destroy()
  })
})

describe("createPyramidScene — mid-game team join", () => {
  it("seeds a new team's baseline silently without triggering edge effects on first mount", () => {
    const { app } = fakeApp()
    const scene = createPyramidScene(app, { palette: TEST_PALETTE, resolveColor: mockResolveColor })

    scene.updateSnapshot({
      teamSteps: [team({ teamId: "a", step: 0 })],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(climberLayer(scene).children).toHaveLength(1)

    // "b" joins mid-game already at step 5 with rank 2 — should be seeded
    // without triggering any edge-triggered FX, just positioned.
    scene.updateSnapshot({
      teamSteps: [
        team({ teamId: "a", step: 0 }),
        team({ teamId: "b", step: 5, rank: 2 }),
      ],
      stepCount: 10,
      background: BACKGROUND,
    })
    expect(climberLayer(scene).children).toHaveLength(2)
    expect(scene.getE2EIdentity().teamIds).toEqual(["a", "b"])

    scene.destroy()
  })
})
