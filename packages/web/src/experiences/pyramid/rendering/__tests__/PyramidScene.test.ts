import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { Container, Texture, TextureSource } from "pixi.js"

import type {
  PyramidTeamState,
  PyramidBackground,
} from "@razzoozle/common/types/game/experience"
import type { ThemeColorResolver } from "../../../_core/color/resolveThemeColor"

import {
  createPyramidScene,
  type PyramidScene,
  type PyramidPixiApplicationHandle,
  type CreatePyramidSceneOptions,
  type PyramidSceneSnapshot,
} from "../PyramidScene"
import type { PyramidPalette } from "../pyramidPalette"
import type { PyramidSceneLoadedAssets } from "../../assets/loadPyramidSceneAssets"
import {
  backdropTerraceYForStep,
  backdropLaneXForStep,
  terraceYForStep,
} from "../stepMath"
import { ClimberReactionController } from "../climberReaction"
import { POSE_CONFIG } from "../ClimberView"

// Lightweight fake app handle for tests
it("preserves a repeated climb and defers cheering until landing", () => {
  const reaction = new ClimberReactionController(false, 0, 0)
  reaction.climbTo(0, 100)
  reaction.update(100)
  reaction.climbTo(0, 100)
  reaction.cheer()
  expect(reaction.currentPose()).toBe("climb")
  reaction.update(300)
  expect(reaction.consumeLanded()).toBe(true)
  expect(reaction.currentPose()).toBe("cheer")
  reaction.update(500)
  expect(reaction.currentPose()).toBe("idle")
})

class FakePixiApp implements PyramidPixiApplicationHandle {
  readonly renderer = { width: 1920, height: 1080 }
  readonly stage = new Container()
  private readonly tickHandlers = new Set<
    (ticker: { deltaTime: number }) => void
  >()
  readonly ticker = {
    add: (handler: (ticker: { deltaTime: number }) => void) => {
      this.tickHandlers.add(handler)
    },
    remove: (handler: (ticker: { deltaTime: number }) => void) => {
      this.tickHandlers.delete(handler)
    },
  }

  tick(frames = 1): void {
    for (let frame = 0; frame < frames; frame += 1) {
      for (const handler of this.tickHandlers) handler({ deltaTime: 1 })
    }
  }

  tickDelta(deltaTime: number): void {
    for (const handler of this.tickHandlers) handler({ deltaTime })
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
    "--team-red-contrast": 0xffffff,
    "--team-blue-contrast": 0xffffff,
    "--team-green-contrast": 0xffffff,
    "--team-yellow-contrast": 0xffffff,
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

// WP pybg-2: minimal loaded-assets shape with only the scene backdrop set,
// enough to flip PyramidScene's useBackdropStepMath branch on.
function fakeAssetsWithBackdrop(): PyramidSceneLoadedAssets {
  return {
    layers: { sceneBackdrop: Texture.WHITE },
    figures: {},
    jungle: {},
    stone: {},
    clouds: {},
    fauna: {},
    texturesByAlias: {},
    diagnostics: {
      requiredAliases: [],
      loadedAliases: [],
      missingAliases: [],
      failedUrls: [],
    },
    complete: true,
  }
}

// Reduced motion stops the ticker, so nothing else would show a late picture.
it.each([
  { reducedMotion: true, redraws: 1 },
  { reducedMotion: false, redraws: 0 },
])("redraws for a loaded item picture (reduced motion: $reducedMotion)", async ({ reducedMotion, redraws }) => {
  vi.resetModules()
  const { createPyramidScene: createWithEmptyCache } = await import("../PyramidScene")
  const texture = new Texture({ source: new TextureSource({ width: 64, height: 64 }) })
  const from = vi.spyOn(Texture, "from").mockReturnValue(texture)
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) })
  vi.stubGlobal("Image", class {
    naturalWidth = 64
    naturalHeight = 64
    onload?: () => void
    set src(_url: string) { queueMicrotask(() => this.onload?.()) }
  })
  const app = Object.assign(new FakePixiApp(), { render: vi.fn() })
  const scene = createWithEmptyCache(app, { palette: MOCK_PALETTE, resolveColor: fakeResolver, reducedMotion })
  try {
    scene.updateSnapshot({
      teamSteps: [
        { teamId: "red", name: "Red", rank: 1, score: 0, step: 0, delta: 0, answeredCount: 0, memberCount: 1 },
      ],
      itemSpawns: [{ itemId: "skip", step: 2, slotIndex: 0, spawnSeq: 0 }],
      stepCount: 10,
      background: { seed: "seed-1", recipeVersion: 1 },
    })
    expect(app.render).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(from).toHaveBeenCalledOnce())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(app.render).toHaveBeenCalledTimes(redraws)
  } finally {
    scene.destroy()
    from.mockRestore()
    vi.unstubAllGlobals()
    texture.destroy(true)
  }
})

function findLayer(container: Container, label: string): Container | undefined {
  return container.children.find((c) => c.label === label) as
    Container | undefined
}

function climberPosition(
  scene: PyramidScene,
  teamId: string,
): { x: number; y: number } {
  const teamClimbers = findLayer(scene.root, "layer-team-climbers")
  const climber = teamClimbers && findLayer(teamClimbers, `climber-${teamId}`)
  if (!climber) throw new Error(`climber-${teamId} not found`)
  return { x: climber.position.x, y: climber.position.y }
}

function climberMarkerVisible(scene: PyramidScene, teamId: string): boolean {
  const teamClimbers = findLayer(scene.root, "layer-team-climbers")
  const climber = teamClimbers && findLayer(teamClimbers, `climber-${teamId}`)
  if (!climber) throw new Error(`climber-${teamId} not found`)
  const marker = findLayer(climber, "climber-marker")
  if (!marker) throw new Error(`climber-marker not found for ${teamId}`)
  return marker.visible
}

function climberFigure(scene: PyramidScene, teamId: string): Container {
  const teamClimbers = findLayer(scene.root, "layer-team-climbers")
  const climber = teamClimbers && findLayer(teamClimbers, `climber-${teamId}`)
  const figure = climber && findLayer(climber, "climber-figure")
  if (!figure) throw new Error(`climber-figure not found for ${teamId}`)
  return figure
}

// Cloud pool size in `layer-sky` — cheapest observable side-effect of the
// atmosphere's effective quality tier (CLOUD_COUNTS high=3/low=2/static=0,
// pyramid-atmosphere.constants.ts), same probe idiom as flower-battle's
// bird-count quality regression test.
function cloudCount(scene: PyramidScene): number {
  const sky = findLayer(scene.root, "layer-sky")
  if (!sky) throw new Error("layer-sky not found")
  return sky.children.filter((c) => c.label.startsWith("pyramid-cloud-")).length
}

describe("PyramidScene", () => {
  let app: FakePixiApp
  let scene: PyramidScene
  let options: CreatePyramidSceneOptions

  beforeEach(() => {
    app = new FakePixiApp()
    options = {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    }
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
    it("destroys replaced layers and their children", () => {
      const layers = [...scene.root.children]
      const child = layers.flatMap((layer) => layer.children)[0]!
      scene.updateSnapshot({ teamSteps: [], stepCount: 6, background: { seed: "1", recipeVersion: 1 } })

      expect(layers.every((layer) => layer.destroyed)).toBe(true)
      expect(child.destroyed).toBe(true)
    })

    const mockTeams: PyramidTeamState[] = [
      {
        teamId: "team-1",
        name: "Team A",
        step: 0,
        rank: 1,
        score: 0,
        delta: 0,
        answeredCount: 0,
        memberCount: 4,
      },
      {
        teamId: "team-2",
        name: "Team B",
        step: 0,
        rank: 2,
        score: 0,
        delta: 0,
        answeredCount: 0,
        memberCount: 4,
      },
      {
        teamId: "team-3",
        name: "Team C",
        step: 0,
        rank: 3,
        score: 0,
        delta: 0,
        answeredCount: 0,
        memberCount: 4,
      },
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

    it("leaves the standings to the HTML rank row (no second strip in the canvas)", () => {
      scene.updateSnapshot({
        teamSteps: mockTeams,
        stepCount: 3,
        background: mockBackground,
      })

      expect(
        findLayer(scene.root, "layer-presenter-hud")?.children,
      ).toHaveLength(0)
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
      {
        teamId: "team-1",
        name: "Team A",
        step: 0,
        rank: 1,
        score: 0,
        delta: 0,
        answeredCount: 0,
        memberCount: 4,
      },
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
      {
        teamId: "team-1",
        name: "Team A",
        step: 0,
        rank: 1,
        score: 0,
        delta: 0,
        answeredCount: 0,
        memberCount: 4,
      },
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

// WP pybg-2: when a usable scene-backdrop texture is injected, climbers must
// snap to the backdrop's painted stair edges (stepMath.ts backdrop* pair)
// instead of the procedural pyramid's own terrace positions.
describe("PyramidScene — backdrop-aware climber positioning", () => {
  function teamsOf(count: number): PyramidTeamState[] {
    return Array.from({ length: count }, (_, i) => ({
      teamId: `team-${i + 1}`,
      name: `Team ${i + 1}`,
      step: 0,
      rank: i + 1,
      score: 0,
      delta: 0,
      answeredCount: 0,
      memberCount: 4,
    }))
  }

  it.each([2, 4])(
    "snaps all %i climbers onto the painted stair treads (base + top)",
    (teamCount) => {
      const app = new FakePixiApp()
      const scene = createPyramidScene(app, {
        palette: MOCK_PALETTE,
        resolveColor: fakeResolver,
        reducedMotion: true,
        assets: fakeAssetsWithBackdrop(),
      })

      const stepCount = 6
      const teams = teamsOf(teamCount)

      // Base (step 0)
      scene.updateSnapshot({
        teamSteps: teams,
        stepCount,
        background: { seed: "s", recipeVersion: 1 },
      })
      teams.forEach((team, slot) => {
        const pos = climberPosition(scene, team.teamId)
        expect(pos.y).toBe(backdropTerraceYForStep(0, stepCount))
        expect(pos.x).toBe(backdropLaneXForStep(0, stepCount, slot, teamCount))
      })

      // Top (step = stepCount) — every team climbs to the temple stair.
      const atTop = teams.map((t) => ({ ...t, step: stepCount }))
      scene.updateSnapshot({
        teamSteps: atTop,
        stepCount,
        background: { seed: "s", recipeVersion: 1 },
      })
      atTop.forEach((team, slot) => {
        const pos = climberPosition(scene, team.teamId)
        expect(pos.y).toBe(backdropTerraceYForStep(stepCount, stepCount))
        expect(pos.x).toBe(
          backdropLaneXForStep(stepCount, stepCount, slot, teamCount),
        )
      })

      scene.destroy()
    },
  )

  it("falls back to procedural terraceYForStep/laneXForTeamSlot without a backdrop asset", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    })

    const stepCount = 5
    const teams = teamsOf(3)
    scene.updateSnapshot({
      teamSteps: teams,
      stepCount,
      background: { seed: "s", recipeVersion: 1 },
    })

    const pos = climberPosition(scene, "team-1")
    // Procedural base Y (CLIMB_BASE_Y = 950), NOT one of the backdrop treads.
    expect(pos.y).toBe(950)

    scene.destroy()
  })
})

// pyrfix-1: `quality` was declared on CreatePyramidSceneOptions but hard-wired
// to "high" at both atmosphere construction sites — this asserts the option
// actually reaches createPyramidAtmosphere.
describe("PyramidScene — quality forwarding (pyrfix-1)", () => {
  it("defaults to quality 'high' (3 clouds) when omitted", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false,
    })
    expect(cloudCount(scene)).toBe(3)
    scene.destroy()
  })

  it("honours quality 'low' (2 clouds) on initial construction", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false,
      quality: "low",
    })
    expect(cloudCount(scene)).toBe(2)
    scene.destroy()
  })

  it("honours quality 'low' after a stepCount-triggered atmosphere rebuild", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false,
      quality: "low",
    })

    scene.updateSnapshot({
      teamSteps: [
        {
          teamId: "team-1",
          name: "Team A",
          step: 0,
          rank: 1,
          score: 0,
          delta: 0,
          answeredCount: 0,
          memberCount: 4,
        },
      ],
      stepCount: 5,
      background: { seed: "s", recipeVersion: 1 },
    })

    expect(cloudCount(scene)).toBe(2)
    scene.destroy()
  })
})

// pyrfix-1: areClimbersSettled() previously hard-returned true unconditionally,
// so an E2E gate never actually waited for climbers to exist.
describe("PyramidScene — areClimbersSettled (pyrfix-1)", () => {
  it("is false before the first snapshot has ever landed", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    })
    expect(scene.areClimbersSettled()).toBe(false)
    scene.destroy()
  })

  it("is true once a snapshot landed and every roster team resolved to a slot", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    })
    scene.updateSnapshot({
      teamSteps: [
        {
          teamId: "team-1",
          name: "Team A",
          step: 0,
          rank: 1,
          score: 0,
          delta: 0,
          answeredCount: 0,
          memberCount: 4,
        },
      ],
      stepCount: 5,
      background: { seed: "s", recipeVersion: 1 },
    })
    expect(scene.areClimbersSettled()).toBe(true)
    scene.destroy()
  })
})

// pyrfix-1 nebenbefund: the leader marker was only ever set inside the
// rank-change edge trigger, so a team opening the game in rank 1 stayed
// unmarked until its rank next changed.
describe("PyramidScene — leader marker on first snapshot (pyrfix-1 nebenbefund)", () => {
  it("marks the rank-1 team's marker visible on the very first snapshot", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
    })
    scene.updateSnapshot({
      teamSteps: [
        {
          teamId: "team-1",
          name: "Team A",
          step: 0,
          rank: 1,
          score: 0,
          delta: 0,
          answeredCount: 0,
          memberCount: 4,
        },
        {
          teamId: "team-2",
          name: "Team B",
          step: 0,
          rank: 2,
          score: 0,
          delta: 0,
          answeredCount: 0,
          memberCount: 4,
        },
      ],
      stepCount: 5,
      background: { seed: "s", recipeVersion: 1 },
    })
    expect(climberMarkerVisible(scene, "team-1")).toBe(true)
    expect(climberMarkerVisible(scene, "team-2")).toBe(false)
    scene.destroy()
  })
})

describe("PyramidScene — P2-6 shared climb timing", () => {
  it("keeps root translation and climb pose active through the shared 400ms end frame", () => {
    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: false,
    })
    const initial: PyramidSceneSnapshot = {
      teamSteps: [
        {
          teamId: "team-1",
          name: "Team A",
          step: 0,
          rank: 1,
          score: 0,
          delta: 0,
          answeredCount: 0,
          memberCount: 4,
        },
      ],
      stepCount: 5,
      background: { seed: "s", recipeVersion: 1 },
    }
    scene.updateSnapshot(initial)
    const from = climberPosition(scene, "team-1")
    const targetSnapshot = {
      ...initial,
      teamSteps: [{ ...initial.teamSteps[0]!, step: 1, delta: 1 }],
    }
    scene.updateSnapshot(targetSnapshot)
    const targetY = terraceYForStep(1, 5)

    app.tick(6)
    expect(climberPosition(scene, "team-1").y).not.toBe(from.y)
    expect(climberPosition(scene, "team-1").y).not.toBe(targetY)
    expect(climberFigure(scene, "team-1").scale.x).not.toBe(1)

    app.tick(18)
    app.tickDelta(0.001)
    expect(climberPosition(scene, "team-1").y).toBeCloseTo(targetY, 5)
    expect(climberFigure(scene, "team-1").rotation).toBeCloseTo(
      POSE_CONFIG.climb.rotation,
      5,
    )

    scene.destroy()
  })
})

describe("PyramidScene — default figureMode (WP pyr-masked-default)", () => {
  it("renders the pose+team masked Maya sprite when figureMode is omitted", () => {
    const maskSheet = new Texture({ source: Texture.WHITE.source })
    const maskedIdle = new Texture({ source: Texture.WHITE.source })

    const assets: PyramidSceneLoadedAssets = {
      layers: {},
      figures: {
        mayaMaskRed: maskSheet,
        mayaClimberMaskedIdleRed: maskedIdle,
      },
      jungle: {},
      stone: {},
      clouds: {},
      fauna: {},
      texturesByAlias: {},
      diagnostics: {
        requiredAliases: [],
        loadedAliases: [],
        missingAliases: [],
        failedUrls: [],
      },
      complete: true,
    }

    const app = new FakePixiApp()
    const scene = createPyramidScene(app, {
      palette: MOCK_PALETTE,
      resolveColor: fakeResolver,
      reducedMotion: true,
      assets,
    })

    scene.updateSnapshot({
      teamSteps: [
        {
          teamId: "team-1",
          name: "Team A",
          step: 0,
          rank: 1,
          score: 0,
          delta: 0,
          answeredCount: 0,
          memberCount: 4,
        },
      ],
      stepCount: 1,
      background: { seed: "s", recipeVersion: 1 },
    })

    const figure = climberFigure(scene, "team-1")
    const sprite = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined

    expect(sprite).toBeDefined()
    expect(sprite!.texture).toBe(maskedIdle)

    scene.destroy()
  })
})

// Many rounds bring no new terrace; only a round without one correct answer is a miss.
it.each([
  { lastRatio: 1, misses: 0 },
  { lastRatio: 0.25, misses: 0 },
  { lastRatio: undefined, misses: 0 },
  { lastRatio: 0, misses: 1 },
])("slumps on a round without a new step only if nothing was correct ($lastRatio)", ({ lastRatio, misses }) => {
  const miss = vi.spyOn(ClimberReactionController.prototype, "miss")
  const scene = createPyramidScene(new FakePixiApp(), { palette: MOCK_PALETTE, resolveColor: fakeResolver })
  const send = (ratio?: number) => scene.updateSnapshot({
    teamSteps: [{ teamId: "red", name: "Red", rank: 1, score: 0, step: 3, delta: 0, answeredCount: 4, memberCount: 4, lastRatio: ratio }],
    stepCount: 9,
    background: { seed: "1", recipeVersion: 1 },
  })
  try {
    send()
    send(lastRatio)
    expect(miss).toHaveBeenCalledTimes(misses)
  } finally {
    scene.destroy()
    miss.mockRestore()
  }
})
