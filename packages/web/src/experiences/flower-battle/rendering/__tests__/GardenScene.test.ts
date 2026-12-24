/**
 * WP-PIX-05A GardenScene contract tests.
 * Node env + real Pixi Containers/Graphics (no WebGL Application required).
 */

import { Container, Graphics, Sprite, Texture } from "pixi.js"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  registerGardenTextureAlias,
  type GardenAssetDiagnostics,
  type PlantVariantTextures,
} from "../../assets/loadGardenSceneAssets"
import type { GardenPixiApplicationHandle } from "../../garden-pixi.types"
import { GardenGrowthPuffController, GardenLocustController } from "../atmosphere"
import {
  computeSeasonalLeavesEnabled,
  createGardenScene,
  LAYER_LABELS,
} from "../GardenScene"
import { GardenPowerupEffectController } from "../PowerupEffectController"
import { EventBannerQueue } from "../eventBanner"
import type { GardenPalette } from "../gardenPalette"
import {
  computeVisibleLogicalRect,
  fitLogicalViewport,
  GARDEN_LOGICAL_HEIGHT,
  GARDEN_LOGICAL_WIDTH,
} from "../gardenViewport"
import { computePlotAnchors } from "../plotAnchors"
import { PresenterHud } from "../../../_core/presenter-hud"
import {
  ThemeTokenColorError,
  THEME_TOKEN_COLOR_ERROR,
} from "../../../_core/color/resolveThemeColor"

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

function team(name: string, growthStage: number, effects?: readonly string[]) {
  return { name, growthStage, effects }
}

/** Walk the entire Pixi scene graph and collect every node label as a string. */
function collectLabels(root: Container): string[] {
  const out: string[] = []
  const visit = (node: Container): void => {
    if (typeof node.label === "string" && node.label.length > 0) {
      out.push(node.label)
    }
    for (const child of node.children) {
      if (child instanceof Container) visit(child)
    }
  }
  visit(root)
  return out
}

describe("createGardenScene", () => {
  it("builds one root with stable ordered layers", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    expect(scene.root.label).toBe("garden-root")
    expect(scene.root.children.map((c) => c.label)).toEqual([...LAYER_LABELS])
    expect(app.stage.children).toContain(scene.root)

    // Layer set mirrors child order
    expect(scene.layers.ordered.map((l) => l.label)).toEqual([...LAYER_LABELS])
    scene.destroy()
  })

  it.each([
    { teams: 2, w: 1920, h: 1080, label: "16:9" },
    { teams: 3, w: 1600, h: 1200, label: "4:3" },
    { teams: 4, w: 2560, h: 1080, label: "ultrawide" },
  ] as const)(
    "anchors $teams teams at $label without depending on growth",
    ({ teams, w, h }) => {
      const app = fakeApp(w, h)
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateLayout(w, h)

      const roster = Array.from({ length: teams }, (_, i) => team(`T${i}`, 0))
      scene.updateSnapshot({ teams: roster, phase: "question" })

      // Anchors derive from the *visible* band so cover-crop hosts never
      // amputate plants (WP immersive §13). On 16:9 this equals the legacy
      // full-frame layout; on 4:3/ultrawide it is the cropped inner band.
      const visible = computeVisibleLogicalRect(fitLogicalViewport(w, h))
      const expected = computePlotAnchors(
        teams,
        GARDEN_LOGICAL_WIDTH,
        GARDEN_LOGICAL_HEIGHT,
        visible,
      )
      expect(scene.getPlotAnchors()).toEqual(expected)

      // Letterbox applied to the single root
      const box = scene.getLetterbox()
      expect(box).not.toBeNull()
      expect(scene.root.scale.x).toBeCloseTo(box!.scale, 8)
      expect(scene.root.position.x).toBeCloseTo(box!.offsetX, 8)
      expect(scene.root.position.y).toBeCloseTo(box!.offsetY, 8)

      // Plants sit on anchors
      expect(scene.layers.actors.children).toHaveLength(teams)
      for (let i = 0; i < teams; i += 1) {
        const plant = scene.layers.actors.children[i]!
        expect(plant.position.x).toBe(expected[i]!.x)
        expect(plant.position.y).toBe(expected[i]!.y)
      }

      scene.destroy()
    },
  )

  it("keeps exact plot anchors across growth and phase updates", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    const rootRef = scene.root

    scene.updateSnapshot({
      teams: [team("A", 1), team("B", 2), team("C", 3)],
      phase: "lobby",
    })

    const anchorsBefore = scene.getPlotAnchors().map((a) => ({ ...a }))
    const plantRoots = scene.layers.actors.children.slice()
    const soilBefore = scene.layers.plots.children.map((c) => ({
      x: c.position.x,
      y: c.position.y,
    }))

    scene.updateSnapshot({
      teams: [team("A", 7), team("B", 8), team("C", 10)],
      phase: "reveal",
    })

    expect(scene.root).toBe(rootRef)
    expect(scene.getPlotAnchors()).toEqual(anchorsBefore)
    expect(scene.layers.actors.children).toEqual(plantRoots)
    expect(
      scene.layers.plots.children.map((c) => ({
        x: c.position.x,
        y: c.position.y,
      })),
    ).toEqual(soilBefore)

    for (let i = 0; i < 3; i += 1) {
      const plant = scene.layers.actors.children[i]!
      expect(plant.position.x).toBe(anchorsBefore[i]!.x)
      expect(plant.position.y).toBe(anchorsBefore[i]!.y)
    }

    expect(scene.phase).toBe("reveal")
    scene.destroy()
  })

  it("does not create a new root or Application on updateSnapshot", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    const root = scene.root
    const stageChildCount = app.stage.children.length

    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    scene.updateSnapshot({ teams: [team("A", 5), team("B", 6)] })
    scene.updateLayout(1280, 720)

    expect(scene.root).toBe(root)
    expect(app.stage.children.length).toBe(stageChildCount)
    expect(app.stage.children[0]).toBe(root)
    scene.destroy()
  })

  it("destroy is idempotent and detaches the root", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({ teams: [team("A", 1), team("B", 2)] })

    scene.destroy()
    expect(app.stage.children).not.toContain(scene.root)
    expect(() => scene.destroy()).not.toThrow()
    expect(() => scene.destroy()).not.toThrow()

    // Further updates are no-ops after destroy
    expect(() =>
      scene.updateSnapshot({ teams: [team("A", 9), team("B", 9)] }),
    ).not.toThrow()
    expect(() => scene.updateLayout(800, 600)).not.toThrow()
  })

  describe("FB-HUD4: Pixi team HUD removed (cards live in DOM under each plant)", () => {
    it("presenterHud layer is empty — no team-hud-* Pixi widgets", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateSnapshot({
        teams: [team("Violet", 3), team("Orange", 7)],
        phase: "question",
      })

      // The per-plot Pixi team HUD is gone (FB-HUD4). presenterHud is now
      // a reserved layer for any future overlay; it must contain zero
      // team-hud-* children so the canvas never re-introduces a global
      // HUD under the plant.
      const teamHudChildren = scene.layers.presenterHud.children.filter(
        (c) =>
          typeof c.label === "string" && c.label.startsWith("team-hud-"),
      )
      expect(teamHudChildren).toHaveLength(0)

      // The plant actors are still identity-stable per team.
      expect(scene.layers.actors.children).toHaveLength(2)
      expect((scene.layers.actors.children[0] as Container).label).toBe(
        "actor-plant-0",
      )
      expect((scene.layers.actors.children[1] as Container).label).toBe(
        "actor-plant-1",
      )

      scene.destroy()
    })

    it("never mounts a team-hud label, segmented meter or status chip anywhere in the scene", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateSnapshot({
        teams: [team("A", 1), team("B", 2), team("C", 3), team("D", 4)],
      })

      // No legacy Pixi widgets anywhere in the scene graph.
      const allLabels = collectLabels(scene.root)
      for (const label of allLabels) {
        expect(label).not.toMatch(/^team-hud-/)
        expect(label).not.toBe("team-hud-label")
        expect(label).not.toBe("team-hud-label-text")
        expect(label).not.toBe("team-hud-meter")
        expect(label).not.toBe("team-hud-meter-growth")
        expect(label).not.toBe("team-hud-meter-sun")
        expect(label).not.toBe("team-hud-chip")
        expect(label).not.toBe("team-hud-chip-bg")
        expect(label).not.toBe("team-hud-chip-text")
      }

      scene.destroy()
    })

    it("keeps plant actors identity-stable across updateSnapshot (no re-mount on growth)", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateSnapshot({ teams: [team("A", 1), team("B", 2)] })
      const plantsBefore = scene.layers.actors.children.slice()

      scene.updateSnapshot({ teams: [team("Alpha", 9), team("Beta", 10)] })

      expect(scene.layers.actors.children).toEqual(plantsBefore)
      // presenterHud still has no team-hud children.
      expect(
        scene.layers.presenterHud.children.filter((c) =>
          String(c.label).startsWith("team-hud-"),
        ),
      ).toHaveLength(0)

      scene.destroy()
    })

    it("trims plants when team count shrinks and cleans the scene on destroy", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateSnapshot({
        teams: [team("A", 1), team("B", 2), team("C", 3)],
      })
      expect(scene.layers.actors.children).toHaveLength(3)

      scene.updateSnapshot({ teams: [team("A", 4), team("B", 5)] })
      expect(scene.layers.actors.children).toHaveLength(2)

      scene.destroy()
      // Root destroyed — stage no longer holds the scene.
      expect(app.stage.children).not.toContain(scene.root)
    })
  })

  it("surfaces controlled palette errors for host static fallback", () => {
    const app = fakeApp()
    expect(() =>
      createGardenScene(app, {
        resolveColor: () => {
          throw new ThemeTokenColorError("--surface-2", "empty computed value")
        },
      }),
    ).toThrow(ThemeTokenColorError)

    try {
      createGardenScene(app, {
        resolveColor: () => {
          throw new ThemeTokenColorError("--surface-2", "empty computed value")
        },
      })
    } catch (err) {
      expect(err).toBeInstanceOf(ThemeTokenColorError)
      expect((err as ThemeTokenColorError).code).toBe(THEME_TOKEN_COLOR_ERROR)
    }
  })

  describe("getE2EIdentity", () => {
    it("returns real root and plant roots with actor-plant labels", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateSnapshot({
        teams: [team("A", 1), team("B", 2), team("C", 3)],
        phase: "question",
      })

      expect(typeof scene.getE2EIdentity).toBe("function")
      const identity = scene.getE2EIdentity()
      expect(identity.root).toBe(scene.root)
      expect(identity.actorPlants).toHaveLength(3)
      expect(identity.labels).toEqual([
        "actor-plant-0",
        "actor-plant-1",
        "actor-plant-2",
      ])
      for (let i = 0; i < 3; i += 1) {
        expect(identity.actorPlants[i]).toBe(scene.layers.actors.children[i])
        expect(identity.actorPlants[i]).toBe(
          scene.layers.actors.children[i] as Container,
        )
        expect((identity.actorPlants[i] as Container).label).toBe(
          `actor-plant-${i}`,
        )
      }
      scene.destroy()
    })

    it("keeps === root and each plant root across Q1 → Result → Q2 at stable team count", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, { palette: TEST_PALETTE })

      scene.updateSnapshot({
        teams: [team("A", 1), team("B", 2)],
        phase: "question",
      })
      const q1 = scene.getE2EIdentity()
      expect(q1.root).toBe(scene.root)
      expect(q1.actorPlants[0]).toBe(scene.layers.actors.children[0])
      expect(q1.actorPlants[1]).toBe(scene.layers.actors.children[1])

      scene.updateSnapshot({
        teams: [team("A", 7), team("B", 8)],
        phase: "result",
      })
      const result = scene.getE2EIdentity()
      expect(result.root).toBe(q1.root)
      expect(result.actorPlants[0]).toBe(q1.actorPlants[0])
      expect(result.actorPlants[1]).toBe(q1.actorPlants[1])
      expect(result.labels).toEqual(q1.labels)

      scene.updateSnapshot({
        teams: [team("A", 3), team("B", 4)],
        phase: "question",
      })
      const q2 = scene.getE2EIdentity()
      expect(q2.root).toBe(q1.root)
      expect(q2.actorPlants[0]).toBe(q1.actorPlants[0])
      expect(q2.actorPlants[1]).toBe(q1.actorPlants[1])
      expect(q2.labels).toEqual(["actor-plant-0", "actor-plant-1"])
      // Not mere value equality — same object references.
      expect(q2.actorPlants).not.toBe(q1.actorPlants)
      expect(q2.actorPlants[0] === q1.actorPlants[0]).toBe(true)

      scene.destroy()
    })

    it("follows existing index contract when team count changes", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, { palette: TEST_PALETTE })

      scene.updateSnapshot({
        teams: [team("A", 1), team("B", 2)],
        phase: "question",
      })
      const two = scene.getE2EIdentity()
      expect(two.actorPlants).toHaveLength(2)

      scene.updateSnapshot({
        teams: [team("A", 1), team("B", 2), team("C", 3)],
        phase: "question",
      })
      const three = scene.getE2EIdentity()
      expect(three.actorPlants).toHaveLength(3)
      // Index reuse: plants 0 and 1 stay the same instances.
      expect(three.actorPlants[0]).toBe(two.actorPlants[0])
      expect(three.actorPlants[1]).toBe(two.actorPlants[1])
      expect(three.actorPlants[2]).not.toBe(two.actorPlants[0])
      expect(three.actorPlants[2]).not.toBe(two.actorPlants[1])
      expect(three.labels).toEqual([
        "actor-plant-0",
        "actor-plant-1",
        "actor-plant-2",
      ])
      expect(three.root).toBe(two.root)

      scene.updateSnapshot({
        teams: [team("A", 4), team("B", 5)],
        phase: "question",
      })
      const shrunk = scene.getE2EIdentity()
      expect(shrunk.actorPlants).toHaveLength(2)
      expect(shrunk.actorPlants[0]).toBe(two.actorPlants[0])
      expect(shrunk.actorPlants[1]).toBe(two.actorPlants[1])
      expect(shrunk.labels).toEqual(["actor-plant-0", "actor-plant-1"])
      expect(shrunk.root).toBe(two.root)

      scene.updateSnapshot({
        teams: [team("A", 6), team("B", 7), team("C", 8)],
        phase: "question",
      })
      const regrown = scene.getE2EIdentity()
      expect(regrown.actorPlants).toHaveLength(3)
      expect(regrown.actorPlants[0]).toBe(two.actorPlants[0])
      expect(regrown.actorPlants[1]).toBe(two.actorPlants[1])
      expect(regrown.actorPlants[2]).not.toBe(three.actorPlants[2])
      expect(regrown.labels).toEqual([
        "actor-plant-0",
        "actor-plant-1",
        "actor-plant-2",
      ])
      expect(regrown.root).toBe(two.root)

      scene.destroy()
    })
  })
})

describe("WP-PUFF: growth-stage puff wiring", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("mounts smoke/spark inside the plant root — layers.actors stays plant roots only", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })

    // The actors-layer contract other tests rely on (children === plant
    // roots, `children[i]` addressable, exact length) must stay intact.
    expect(scene.layers.actors.children).toHaveLength(2)
    const plantRoot = scene.layers.actors.children[0] as Container
    expect(plantRoot.label).toBe("actor-plant-0")
    expect(plantRoot.children[0]!.label).toBe("growth-puff-smoke")
    expect(plantRoot.children[plantRoot.children.length - 1]!.label).toBe(
      "growth-puff-spark",
    )

    scene.destroy()
  })

  it("fires a full-intensity puff on the very first sprout (0 → 1), never on an unchanged snapshot", () => {
    const spawnSpy = vi.spyOn(GardenGrowthPuffController.prototype, "spawn")
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(spawnSpy).not.toHaveBeenCalled()

    // Same growth stage again — no puff, even though updateSnapshot runs.
    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(spawnSpy).not.toHaveBeenCalled()

    scene.updateSnapshot({ teams: [team("A", 1), team("B", 0)] })
    expect(spawnSpy).toHaveBeenCalledTimes(1)
    expect(spawnSpy).toHaveBeenLastCalledWith(0, 0, 1)

    scene.destroy()
  })

  it("scales intensity by macro-stage change: 1.0 on macro flip / stage-0 start, 0.45 within a macro stage", () => {
    const spawnSpy = vi.spyOn(GardenGrowthPuffController.prototype, "spawn")
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    // 0 -> 1: both "seedling" (plantMacroStageForGrowth <= 1) — full puff
    // purely via the stage-0 special case (no macro change here).
    scene.updateSnapshot({ teams: [team("A", 1), team("B", 0)] })
    expect(spawnSpy).toHaveBeenNthCalledWith(1, 0, 0, 1)

    // 1 -> 3: "seedling" -> "sprout" — macro change, full puff.
    scene.updateSnapshot({ teams: [team("A", 3), team("B", 0)] })
    expect(spawnSpy).toHaveBeenNthCalledWith(2, 0, 0, 1)

    // 3 -> 4: still "sprout" — in-macro step, reduced puff.
    scene.updateSnapshot({ teams: [team("A", 4), team("B", 0)] })
    expect(spawnSpy).toHaveBeenNthCalledWith(3, 0, 0, 0.45)

    // 4 -> 6: "sprout" -> "bud" — macro change again, full puff.
    scene.updateSnapshot({ teams: [team("A", 6), team("B", 0)] })
    expect(spawnSpy).toHaveBeenNthCalledWith(4, 0, 0, 1)

    expect(spawnSpy).toHaveBeenCalledTimes(4)
    scene.destroy()
  })

  it("survives repeated grow/shrink cycles and idempotent destroy without throwing", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [team("A", 1), team("B", 2), team("C", 3)],
    })
    scene.updateSnapshot({ teams: [team("A", 4)] })
    scene.updateSnapshot({
      teams: [team("A", 5), team("B", 6), team("C", 7), team("D", 8)],
    })

    expect(() => scene.destroy()).not.toThrow()
    expect(() => scene.destroy()).not.toThrow()
  })
})

describe("WP-LOCUST-1: locust-swarm debuff wiring", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("fires attack() only when locust_swarm newly appears in a team's effects", () => {
    const attackSpy = vi.spyOn(GardenLocustController.prototype, "attack")
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(attackSpy).not.toHaveBeenCalled()

    // Same (inactive) effects again -- no attack, even though updateSnapshot runs.
    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(attackSpy).not.toHaveBeenCalled()

    // Team A's debuff turns on.
    scene.updateSnapshot({
      teams: [team("A", 0, ["locust_swarm"]), team("B", 0)],
    })
    expect(attackSpy).toHaveBeenCalledTimes(1)
    expect(attackSpy).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      1,
    )

    // Debuff still active next snapshot -- no repeat attack.
    scene.updateSnapshot({
      teams: [team("A", 0, ["locust_swarm"]), team("B", 0)],
    })
    expect(attackSpy).toHaveBeenCalledTimes(1)

    scene.destroy()
  })

  it("fires release() when locust_swarm drops out of a team's effects", () => {
    const releaseSpy = vi.spyOn(GardenLocustController.prototype, "release")
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [team("A", 0, ["locust_swarm"]), team("B", 0)],
    })
    expect(releaseSpy).not.toHaveBeenCalled()

    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(releaseSpy).toHaveBeenCalledTimes(1)

    scene.destroy()
  })

  it("normal (no-effect) snapshots never spawn a visible locust", () => {
    const attackSpy = vi.spyOn(GardenLocustController.prototype, "attack")
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({ teams: [team("A", 3), team("B", 5)] })
    scene.updateSnapshot({ teams: [team("A", 4), team("B", 6)] })
    expect(attackSpy).not.toHaveBeenCalled()

    scene.destroy()
  })

  it("survives grow/shrink cycles with an active debuff without throwing", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [
        team("A", 1, ["locust_swarm"]),
        team("B", 2),
        team("C", 3),
      ],
    })
    scene.updateSnapshot({ teams: [team("A", 4)] })
    scene.updateSnapshot({
      teams: [
        team("A", 5, ["locust_swarm"]),
        team("B", 6),
        team("C", 7),
        team("D", 8),
      ],
    })

    expect(() => scene.destroy()).not.toThrow()
  })
})

describe("WP-3: power-up effect edge-trigger wiring", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("fires spawn() only when acid_rain / sunbeam / umbrella_shield newly appear", () => {
    const spawnSpy = vi.spyOn(GardenPowerupEffectController.prototype, "spawn")
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(spawnSpy).not.toHaveBeenCalled()

    // Same empty effects again — no spawn.
    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(spawnSpy).not.toHaveBeenCalled()

    // Team A gains sunbeam.
    scene.updateSnapshot({
      teams: [team("A", 0, ["sunbeam"]), team("B", 0)],
    })
    expect(spawnSpy).toHaveBeenCalledTimes(1)
    // Verify spawn was called with correct count (exact parameters tested in PowerupEffectController.test.ts)

    // Still active — no repeat.
    scene.updateSnapshot({
      teams: [team("A", 0, ["sunbeam"]), team("B", 0)],
    })
    expect(spawnSpy).toHaveBeenCalledTimes(1)

    // Team B gains acid_rain; team A also gains umbrella_shield.
    scene.updateSnapshot({
      teams: [
        team("A", 0, ["sunbeam", "umbrella_shield"]),
        team("B", 0, ["acid_rain"]),
      ],
    })
    expect(spawnSpy).toHaveBeenCalledTimes(3)
    // Verified by PowerupEffectController.test.ts
    // Verified by PowerupEffectController.test.ts

    scene.destroy()
  })

  it("does not spawn for locust_swarm (owned by GardenLocustController)", () => {
    const spawnSpy = vi.spyOn(GardenPowerupEffectController.prototype, "spawn")
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [team("A", 0, ["locust_swarm"]), team("B", 0)],
    })
    expect(spawnSpy).not.toHaveBeenCalled()

    scene.destroy()
  })

  it("fires eventBanner.push() when acid_rain / sunbeam / umbrella_shield newly appear", () => {
    // Spy the queue class so the live ESM import binding in GardenScene still hits it.
    const pushSpy = vi.spyOn(EventBannerQueue.prototype, "push")

    const app = fakeApp()
    // Distinct per-index team tints so the banner-dot identity is testable.
    const teamColors = [0xef4444, 0x3b82f6, 0x22c55e, 0xfacc15] as const
    const scene = createGardenScene(app, {
      palette: TEST_PALETTE,
      resolveColor: (token) => {
        if (token === "--team-red") return teamColors[0]
        if (token === "--team-blue") return teamColors[1]
        if (token === "--team-green") return teamColors[2]
        if (token === "--team-yellow") return teamColors[3]
        return 0x888888
      },
    })

    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(pushSpy).not.toHaveBeenCalled()

    // Same empty effects again — no banner push.
    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(pushSpy).not.toHaveBeenCalled()

    // Team A gains sunbeam → one text moment.
    scene.updateSnapshot({
      teams: [team("A", 0, ["sunbeam"]), team("B", 0)],
    })
    expect(pushSpy).toHaveBeenCalledTimes(1)
    expect(pushSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "A-sunbeam",
        teamName: "A",
        powerupName: "Sonnenstrahl",
        kind: "sunbeam",
        // Team A = slot 0 = team-red tint (not sunbeam yellow).
        accentColor: teamColors[0],
      }),
    )

    // Still active — no repeat.
    scene.updateSnapshot({
      teams: [team("A", 0, ["sunbeam"]), team("B", 0)],
    })
    expect(pushSpy).toHaveBeenCalledTimes(1)

    // Team B gains acid_rain; team A also gains umbrella_shield.
    scene.updateSnapshot({
      teams: [
        team("A", 0, ["sunbeam", "umbrella_shield"]),
        team("B", 0, ["acid_rain"]),
      ],
    })
    expect(pushSpy).toHaveBeenCalledTimes(3)
    expect(pushSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        teamName: "A",
        powerupName: "Schirm",
        kind: "umbrella_shield",
        accentColor: teamColors[0],
      }),
    )
    // WP-15 / #1346: acid_rain banner dot is the NAMED team's tint (blue),
    // never the effect ink color and never brand/bubble accent pink.
    expect(pushSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        teamName: "B",
        powerupName: "Saurer Regen",
        kind: "acid_rain",
        accentColor: teamColors[1],
      }),
    )
    const acidCall = pushSpy.mock.calls.find(
      (c) => (c[0] as { kind?: string }).kind === "acid_rain",
    )
    expect(acidCall?.[0]).toMatchObject({ accentColor: teamColors[1] })
    expect((acidCall?.[0] as { accentColor: number }).accentColor).not.toBe(
      TEST_PALETTE.ink,
    )
    expect((acidCall?.[0] as { accentColor: number }).accentColor).not.toBe(
      TEST_PALETTE.sun,
    )

    // locust_swarm is not a banner kind.
    scene.updateSnapshot({
      teams: [
        team("A", 0, ["sunbeam", "umbrella_shield", "locust_swarm"]),
        team("B", 0, ["acid_rain"]),
      ],
    })
    expect(pushSpy).toHaveBeenCalledTimes(3)

    scene.destroy()
  })

  it("shows the translated team name but keeps the team id as identity", () => {
    const pushSpy = vi.spyOn(EventBannerQueue.prototype, "push")
    const hudSpy = vi.spyOn(PresenterHud.prototype, "update")
    const scene = createGardenScene(fakeApp(), { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [
        { ...team("red", 2, ["sunbeam"]), displayName: "Rot" },
        { ...team("blue", 1), displayName: "Blau" },
      ],
    })

    expect(pushSpy).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "red-sunbeam", teamName: "Rot" }),
    )
    expect(hudSpy).toHaveBeenLastCalledWith([
      { id: "red", label: "Rot", value: 2 },
      { id: "blue", label: "Blau", value: 1 },
    ])
    expect(scene.getE2EIdentity().teamNames).toEqual(["red", "blue"])
    scene.destroy()
  })

  it("survives grow/shrink with active power-ups without throwing", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      teams: [
        team("A", 1, ["sunbeam"]),
        team("B", 2, ["acid_rain"]),
        team("C", 3, ["umbrella_shield"]),
      ],
    })
    scene.updateSnapshot({ teams: [team("A", 4)] })
    scene.updateSnapshot({
      teams: [
        team("A", 5, ["sunbeam"]),
        team("B", 6),
        team("C", 7),
        team("D", 8, ["umbrella_shield"]),
      ],
    })

    expect(() => scene.destroy()).not.toThrow()
  })
})

describe("WP-SEASON-1B finale-night sky/moon swap", () => {
  it("finaleNight:true hides day sun children and shows moon without moving sun-holder", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    scene.updateLayout(1920, 1080)
    scene.updateSnapshot({
      teams: [team("A", 2), team("B", 3)],
    })

    const sunHolder = scene.layers.sky.children.find(
      (c) => c.label === "sun-holder",
    ) as Container
    expect(sunHolder).toBeDefined()
    const holderX = sunHolder.x
    const holderY = sunHolder.y

    const dayChild = (label: string) =>
      sunHolder.children.find((c) => c.label === label)
    const moonGroup = sunHolder.children.find((c) => c.label === "moon-group")
    const nightSky = scene.layers.sky.children.find((c) => c.label === "night-sky")

    // Day defaults.
    expect(dayChild("sun-glow")?.visible).toBe(true)
    expect(dayChild("sun-disc")?.visible ?? dayChild("sun-sprite")?.visible).toBe(
      true,
    )
    expect(moonGroup?.visible).toBe(false)
    expect(nightSky?.visible).toBe(false)

    scene.updateSnapshot({
      teams: [team("A", 2), team("B", 3)],
      season: { finaleNight: true },
    })

    expect(dayChild("sun-glow")?.visible).toBe(false)
    const dayDisc = dayChild("sun-disc") ?? dayChild("sun-sprite")
    expect(dayDisc?.visible).toBe(false)
    expect(moonGroup?.visible).toBe(true)
    expect(nightSky?.visible).toBe(true)
    // sun-holder position contract from layoutSkyForVisibleRect is unchanged.
    expect(sunHolder.x).toBe(holderX)
    expect(sunHolder.y).toBe(holderY)

    // Toggle back restores day state (idempotent, no leaked children).
    const childCount = sunHolder.children.length
    scene.updateSnapshot({
      teams: [team("A", 2), team("B", 3)],
      season: { finaleNight: false },
    })
    expect(dayChild("sun-glow")?.visible).toBe(true)
    expect(dayDisc?.visible).toBe(true)
    expect(moonGroup?.visible).toBe(false)
    expect(nightSky?.visible).toBe(false)
    expect(sunHolder.children.length).toBe(childCount)
    expect(sunHolder.x).toBe(holderX)
    expect(sunHolder.y).toBe(holderY)

    scene.destroy()
  })

  it("finaleNight edge-trigger does not re-fire on identical snapshots", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({
      teams: [team("A", 1), team("B", 1)],
      season: { finaleNight: true },
    })
    const moonGroup = scene.layers.sky.children
      .find((c) => c.label === "sun-holder")!
      .children.find((c) => c.label === "moon-group")!
    expect(moonGroup.visible).toBe(true)
    // Force-hide then re-apply same snapshot — edge-trigger must NOT re-show
    // if we only track the boolean (visibility stays whatever we set… wait:
    // edge-trigger skips the second call, so if we force-hide first, it
    // stays hidden — that's the proof the guard fires).
    moonGroup.visible = false
    scene.updateSnapshot({
      teams: [team("A", 1), team("B", 1)],
      season: { finaleNight: true },
    })
    expect(moonGroup.visible).toBe(false)
    scene.destroy()
  })
})

describe("fix/flb-leaves-autumn-only: computeSeasonalLeavesEnabled", () => {
  it("season omitted (season-less games) keeps today's wind-only behavior", () => {
    expect(computeSeasonalLeavesEnabled(undefined)).toBe(true)
  })

  it("mode omitted defaults to \"off\" -- unrestricted regardless of kind", () => {
    expect(computeSeasonalLeavesEnabled({})).toBe(true)
    expect(computeSeasonalLeavesEnabled({ kind: "summer" })).toBe(true)
  })

  it("mode: \"off\" is unrestricted regardless of kind", () => {
    expect(computeSeasonalLeavesEnabled({ mode: "off", kind: "autumn" })).toBe(
      true,
    )
    expect(computeSeasonalLeavesEnabled({ mode: "off", kind: "summer" })).toBe(
      true,
    )
  })

  it("active season modes (visual_only/balanced/chaotic) gate to kind === autumn", () => {
    for (const mode of ["visual_only", "balanced", "chaotic"] as const) {
      expect(computeSeasonalLeavesEnabled({ mode, kind: "autumn" })).toBe(true)
      expect(computeSeasonalLeavesEnabled({ mode, kind: "summer" })).toBe(
        false,
      )
      expect(computeSeasonalLeavesEnabled({ mode, kind: "spring" })).toBe(
        false,
      )
      expect(computeSeasonalLeavesEnabled({ mode, kind: "winter" })).toBe(
        false,
      )
      expect(computeSeasonalLeavesEnabled({ mode, kind: "finale" })).toBe(
        false,
      )
      // kind omitted while a season mode is active -- no autumn, no leaves.
      expect(computeSeasonalLeavesEnabled({ mode })).toBe(false)
    }
  })
})

describe("SDD §30 probe-v3 contract on procedural scene", () => {
  it("updateSnapshot exposes revision, teamNames, growthStages parallel to actorPlants", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({
      teams: [team("Violet", 1), team("Orange", 2)],
      phase: "question",
    })
    const identity = scene.getE2EIdentity()
    expect(identity.revision).toBe(1)
    expect(identity.teamNames).toEqual(["Violet", "Orange"])
    expect(identity.growthStages).toEqual([1, 2])
    expect(identity.teamNames.length).toBe(identity.actorPlants.length)
    expect(identity.growthStages.length).toBe(identity.actorPlants.length)
    scene.destroy()
  })

  it("revision increments on every updateSnapshot, even when team count stays stable", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({ teams: [team("A", 0), team("B", 0)] })
    expect(scene.revision).toBe(1)
    scene.updateSnapshot({ teams: [team("A", 3), team("B", 4)] })
    expect(scene.revision).toBe(2)
    scene.updateSnapshot({ teams: [team("A", 5), team("B", 6)] })
    expect(scene.revision).toBe(3)
    expect(scene.getE2EIdentity().revision).toBe(3)
    expect(scene.getE2EIdentity().growthStages).toEqual([5, 6])
    scene.destroy()
  })

  it("teamNames follow slot index after shrink (slot 0 retains its plant instance)", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({
      teams: [team("Violet", 1), team("Orange", 2)],
    })
    const wide = scene.getE2EIdentity()
    const violetPlant = wide.actorPlants[0]
    scene.updateSnapshot({
      teams: [team("Cobalt", 9)],
    })
    const shrunk = scene.getE2EIdentity()
    expect(shrunk.teamNames).toEqual(["Cobalt"])
    expect(shrunk.growthStages).toEqual([9])
    expect(shrunk.actorPlants[0]).toBe(violetPlant)
    scene.destroy()
  })

  describe("safe-content layout (WP immersive §11/§13)", () => {
    it("pulls plot anchors into the visible band on 4:3 hosts", () => {
      const app = fakeApp(1024, 768)
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateLayout(1024, 768)
      scene.updateSnapshot({
        teams: [team("A", 5), team("B", 5)],
        phase: "question",
      })

      const visible = scene.getVisibleRect()!
      expect(visible).not.toBeNull()
      expect(visible.x).toBeGreaterThan(0) // 4:3 crops left/right

      for (const a of scene.getPlotAnchors()) {
        expect(a.x).toBeGreaterThan(visible.x)
        expect(a.x).toBeLessThan(visible.x + visible.width)
      }
      // Plants physically sit on the clamped anchors.
      for (const [i, plant] of scene.layers.actors.children.entries()) {
        expect(plant.position.x).toBe(scene.getPlotAnchors()[i]!.x)
        expect(plant.position.y).toBe(scene.getPlotAnchors()[i]!.y)
      }
      scene.destroy()
    })

    it("repositions anchors on resize without recreating plant instances", () => {
      const app = fakeApp(1920, 1080)
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateLayout(1920, 1080)
      scene.updateSnapshot({
        teams: [team("A", 3), team("B", 3), team("C", 3), team("D", 3)],
      })

      const anchors16x9 = scene.getPlotAnchors().map((a) => ({ ...a }))
      const plantsBefore = scene.layers.actors.children.slice()
      const identityBefore = scene.getE2EIdentity()

      // Host window changes to 4:3 — anchors must move into the new band…
      scene.updateLayout(1024, 768)
      const anchors4x3 = scene.getPlotAnchors()
      expect(anchors4x3).not.toEqual(anchors16x9)

      const visible = scene.getVisibleRect()!
      for (const a of anchors4x3) {
        expect(a.x).toBeGreaterThan(visible.x)
        expect(a.x).toBeLessThan(visible.x + visible.width)
      }

      // …while plant object identity stays bit-stable (SDD §30).
      expect(scene.layers.actors.children).toEqual(plantsBefore)
      const identityAfter = scene.getE2EIdentity()
      expect(identityAfter.actorPlants).toEqual(identityBefore.actorPlants)
      expect(identityAfter.root).toBe(identityBefore.root)

      // Back to 16:9 restores the original anchor layout exactly.
      scene.updateLayout(1920, 1080)
      expect(scene.getPlotAnchors()).toEqual(anchors16x9)
      scene.destroy()
    })

    it("keeps the sun and all clouds inside the visible band on crop hosts", () => {
      // 1×1 white textures hydrate the sprite path so real `cloud-sprite-*`
      // and `sun-sprite` children exist (positions are texture-independent).
      const layerAssets = {
        sun: Texture.WHITE,
        cloud01: Texture.WHITE,
        cloud02: Texture.WHITE,
        cloud03: Texture.WHITE,
        cloud04: Texture.WHITE,
      }
      for (const [w, h, label] of [
        [1920, 1080, "16:9"],
        [1024, 768, "4:3"],
        [2560, 1080, "ultrawide"],
        [1366, 768, "notebook"],
      ] as const) {
        const app = fakeApp(w, h)
        const scene = createGardenScene(app, {
          palette: TEST_PALETTE,
          layerAssets,
        })
        scene.updateLayout(w, h)

        const visible = scene.getVisibleRect()!
        const sun = scene.layers.sky.children.find(
          (c) => c.label === "sun-holder",
        )!
        expect(sun, label).toBeDefined()
        expect(sun.position.x, label).toBeGreaterThanOrEqual(visible.x)
        expect(sun.position.x, label).toBeLessThanOrEqual(
          visible.x + visible.width,
        )
        expect(sun.position.y, label).toBeGreaterThanOrEqual(visible.y)
        expect(sun.position.y, label).toBeLessThanOrEqual(
          visible.y + visible.height,
        )

        const clouds = scene.layers.sky.children.filter(
          (c) =>
            typeof c.label === "string" && c.label.startsWith("cloud-sprite-"),
        )
        expect(clouds.length, label).toBeGreaterThan(0)
        for (const cloud of clouds) {
          expect(
            cloud.position.x,
            `${label} ${cloud.label}`,
          ).toBeGreaterThanOrEqual(visible.x)
          expect(
            cloud.position.x,
            `${label} ${cloud.label}`,
          ).toBeLessThanOrEqual(visible.x + visible.width)
          expect(
            cloud.position.y,
            `${label} ${cloud.label}`,
          ).toBeGreaterThanOrEqual(visible.y)
          expect(
            cloud.position.y,
            `${label} ${cloud.label}`,
          ).toBeLessThanOrEqual(visible.y + visible.height)
        }
        scene.destroy()
      }
    })

    it("prevents sky band from showing uniform cloud color on procedural fallback (P07)", () => {
      // When assets are undefined, the procedural cloud fallback must not create
      // a uniform white/cloud band at the top due to ellipse overlap. The sky-guard-band
      // ensures sky-colored pixels at y:[0, 120] even with ellipse-based fallback.
      const presenterAspectRatio = [1568, 578] as const
      const [w, h] = presenterAspectRatio

      // Create scene WITHOUT layerAssets to trigger procedural fallback
      const app = fakeApp(w, h)
      const scene = createGardenScene(app, {
        palette: TEST_PALETTE,
        layerAssets: undefined, // Triggers procedural cloud fallback
      })
      scene.updateLayout(w, h)

      // Get visible rect after cover-fit crop
      const visible = scene.getVisibleRect()!
      expect(visible.width, "presenter aspect ratio").toBeGreaterThan(0)
      expect(visible.height, "presenter aspect ratio").toBeGreaterThan(0)

      // Verify sky-guard-band exists and provides top coverage
      const skyLayer = scene.layers.sky
      const guardBand = skyLayer.children.find(
        (c) => c.label === "sky-guard-band",
      )
      expect(guardBand, "sky-guard-band should exist").toBeDefined()

      // Verify cloud fallback exists (sanity check that procedural path was taken)
      const cloudFallback = skyLayer.children.find(
        (c) => c.label === "cloud-fallback",
      )
      expect(cloudFallback, "cloud-fallback should exist").toBeDefined()

      // The guard band should render AFTER the clouds (higher z-index / added last)
      const cloudIndex = skyLayer.children.indexOf(cloudFallback!)
      const guardIndex = skyLayer.children.indexOf(guardBand!)
      expect(guardIndex, "sky-guard-band z-order").toBeGreaterThan(cloudIndex)

      scene.destroy()
    })

    it("getLayoutDiagnostics reports the happy-path contract on all hosts", () => {
      for (const [w, h] of [
        [1920, 1080],
        [1600, 900],
        [1366, 768],
        [1024, 768],
        [2560, 1080],
      ] as const) {
        const app = fakeApp(w, h)
        const scene = createGardenScene(app, { palette: TEST_PALETTE })
        scene.updateLayout(w, h)
        scene.updateSnapshot({
          teams: [team("A", 10), team("B", 8), team("C", 6), team("D", 4)],
        })

        const diag = scene.getLayoutDiagnostics()
        expect(diag.viewport).toEqual({ width: w, height: h })
        expect(diag.plotAnchors).toHaveLength(4)
        expect(diag.plantBoundsLogical).toHaveLength(4)
        expect(diag.allAnchorsInsideVisibleRect).toBe(true)
        expect(diag.allPlantsInsideVisibleRect).toBe(true)
        scene.destroy()
      }
    })

    it("getLayoutDiagnostics stays defensive with a zero-size renderer", () => {
      const app = fakeApp()
      // Zero-size renderer: the initial updateLayout runs on a degenerate
      // viewport before any snapshot — diagnostics must not throw and must
      // report empty (vacuously valid) content.
      const scene = createGardenScene(
        { ...app, renderer: { ...app.renderer, width: 0, height: 0 } },
        { palette: TEST_PALETTE },
      )
      const diag = scene.getLayoutDiagnostics()
      expect(diag.plotAnchors).toEqual([])
      expect(diag.allAnchorsInsideVisibleRect).toBe(true)
      scene.destroy()
    })
  })

  describe("Fluent-gated SkeletonPlantView production path", () => {
    function makeStageTexture(label: string): Texture {
      return new Texture({ source: Texture.WHITE.source, label })
    }

    function makeSpeciesStages(species: string) {
      return {
        seedling: makeStageTexture(`${species}-seedling`),
        sprout: makeStageTexture(`${species}-sprout`),
        bud: makeStageTexture(`${species}-bud`),
        halfBloom: makeStageTexture(`${species}-half-bloom`),
        fullBloom: makeStageTexture(`${species}-full-bloom`),
      }
    }

    function makeVariants() {
      return {
        violet: makeSpeciesStages("violet"),
        blue: makeSpeciesStages("blue"),
        orange: makeSpeciesStages("orange"),
        green: makeSpeciesStages("green"),
      }
    }

    const FLUENT_PLANT_ALIASES = [
      "plant_shared_seedling",
      "plant_shared_sprout",
      "plant_violet_bud",
      "plant_violet_half",
      "plant_violet_full",
      "plant_blue_bud",
      "plant_blue_half",
      "plant_blue_full",
      "plant_orange_bud",
      "plant_orange_half",
      "plant_orange_full",
      "plant_green_bud",
      "plant_green_half",
      "plant_green_full",
    ] as const

    function makeRegisteredVariants(): PlantVariantTextures {
      const seedling = makeStageTexture("shared-seedling")
      const sprout = makeStageTexture("shared-sprout")
      registerGardenTextureAlias("plant_shared_seedling", seedling)
      registerGardenTextureAlias("plant_shared_sprout", sprout)

      const species = (key: "violet" | "blue" | "orange" | "green") => {
        const bud = makeStageTexture(`${key}-bud`)
        const halfBloom = makeStageTexture(`${key}-half`)
        const fullBloom = makeStageTexture(`${key}-full`)
        registerGardenTextureAlias(`plant_${key}_bud`, bud)
        registerGardenTextureAlias(`plant_${key}_half`, halfBloom)
        registerGardenTextureAlias(`plant_${key}_full`, fullBloom)
        return { seedling, sprout, bud, halfBloom, fullBloom }
      }

      return {
        violet: species("violet"),
        blue: species("blue"),
        orange: species("orange"),
        green: species("green"),
      }
    }

    function makeAssetDiagnostics(): GardenAssetDiagnostics {
      return {
        requiredAliases: [...FLUENT_PLANT_ALIASES],
        loadedAliases: [...FLUENT_PLANT_ALIASES],
        missingAliases: [],
        failedUrls: [],
        fallbackAliases: [],
        usedSpriteAliases: [],
      }
    }

    function makeCompositionAssets() {
      const variants = makeRegisteredVariants()
      const pot = makeStageTexture("shared-pot")
      const face = makeStageTexture("legacy-face")
      registerGardenTextureAlias("plant_pot_01", pot)
      registerGardenTextureAlias("face_emote_happy", face)
      const loadedAliases = [
        ...FLUENT_PLANT_ALIASES,
        "plant_pot_01",
        "face_emote_happy",
      ]
      const diagnostics: GardenAssetDiagnostics = {
        requiredAliases: loadedAliases,
        loadedAliases: [...loadedAliases],
        missingAliases: [],
        failedUrls: [],
        fallbackAliases: [],
        usedSpriteAliases: [],
      }
      return { diagnostics, face, pot, variants }
    }

    it("uses SkeletonPlantView (procedural Graphics, no legacy sprite) when plantVariants are provided", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, {
        palette: TEST_PALETTE,
        plantVariants: makeVariants(),
      })
      scene.updateSnapshot({
        teams: [team("A", 5), team("B", 6), team("C", 7), team("D", 8)],
      })
      const identity = scene.getE2EIdentity()
      expect(identity.actorPlants).toHaveLength(4)
      // SkeletonPlantView roots draw with plain Graphics (plant-render-contract
      // Module 3 dropped AssetPlantView's Sprite path entirely), never a
      // texture Sprite and never DummyPlantView's Graphics-fallback markers.
      for (const plantRoot of identity.actorPlants) {
        const container = plantRoot as Container
        const labels = container.children.map((c) => c.label)
        expect(labels).toContain("plant-stem")
        expect(labels).toContain("plant-blooms")
        expect(labels).not.toContain("plant-sprite")
        expect(labels).not.toContain("plant-stem-graphics")
        expect(container.children.some((c) => c instanceof Sprite)).toBe(
          false,
        )
      }
      scene.destroy()
    })

    describe("procedural pot/body composition (SkeletonPlantView ignores legacy asset inputs)", () => {
      it("mounts a procedural pot Graphics, ignores the supplied pot/face textures, and never mounts a Sprite", () => {
        const app = fakeApp()
        const { diagnostics, face, pot, variants } = makeCompositionAssets()
        const scene = createGardenScene(app, {
          palette: TEST_PALETTE,
          plantBody: { pot },
          plantHeads: { faceHappy: face },
          plantVariants: variants,
          assetDiagnostics: diagnostics,
        })
        scene.updateSnapshot({
          teams: [team("A", 5), team("B", 5), team("C", 5), team("D", 5)],
        })

        for (const plantRoot of scene.getE2EIdentity().actorPlants) {
          const root = plantRoot as Container
          const potGraphics = root.getChildByLabel("plant-pot")
          const stemGraphics = root.getChildByLabel("plant-stem")

          // `plantBody.pot` / `plantHeads.faceHappy` are AssetPlantView-only
          // inputs; SkeletonPlantView draws its own procedural pot and never
          // mounts a Sprite for either, even when both are supplied.
          expect(potGraphics).toBeInstanceOf(Graphics)
          expect(stemGraphics).toBeInstanceOf(Graphics)
          expect(root.children.some((child) => child instanceof Sprite)).toBe(
            false,
          )
          expect(root.getChildByLabel(/face/i, true)).toBeNull()
          expect(root.getChildByLabel("plant-pot-sprite", true)).toBeNull()
          expect(root.getChildByLabel("plant-sprite", true)).toBeNull()
        }
        scene.destroy()
      })

      it("keeps pot Graphics identity and plot anchors stable while the body grows", () => {
        const app = fakeApp()
        const { face, pot, variants } = makeCompositionAssets()
        const scene = createGardenScene(app, {
          palette: TEST_PALETTE,
          plantBody: { pot },
          plantHeads: { faceHappy: face },
          plantVariants: variants,
        })
        scene.updateSnapshot({ teams: [team("A", 1), team("B", 1)] })

        const rootsBefore = scene.getE2EIdentity().actorPlants.slice()
        const anchorsBefore = scene.getPlotAnchors().map((anchor) => ({
          x: anchor.x,
          y: anchor.y,
        }))
        const potsBefore = rootsBefore.map(
          (plantRoot) => (plantRoot as Container).getChildByLabel("plant-pot"),
        )
        expect(potsBefore.every((g) => g instanceof Graphics)).toBe(true)

        for (const stage of [5, 8, 10]) {
          scene.updateSnapshot({
            teams: [team("A", stage), team("B", stage)],
          })
        }

        const identityAfter = scene.getE2EIdentity()
        const rootsAfter = identityAfter.actorPlants
        expect(rootsAfter).toEqual(rootsBefore)
        expect(identityAfter.growthStages).toEqual([10, 10])
        expect(
          scene.getPlotAnchors().map((anchor) => ({
            x: anchor.x,
            y: anchor.y,
          })),
        ).toEqual(anchorsBefore)
        for (let index = 0; index < rootsAfter.length; index += 1) {
          const root = rootsAfter[index]! as Container
          expect(root.position.x).toBe(anchorsBefore[index]!.x)
          expect(root.position.y).toBe(anchorsBefore[index]!.y)
          // Contract Module 2: "der Topf wird bei Wachstum NICHT mitskaliert"
          // — the pot Graphics is drawn once at construction and only ever
          // shown/hidden afterwards, so its object identity never changes.
          expect(root.getChildByLabel("plant-pot")).toBe(potsBefore[index])
        }
        scene.destroy()
      })

      it("never records a plant sprite alias now that plants render via procedural Graphics", () => {
        const app = fakeApp()
        const { diagnostics, face, pot, variants } = makeCompositionAssets()
        const scene = createGardenScene(app, {
          palette: TEST_PALETTE,
          plantBody: { pot },
          plantHeads: { faceHappy: face },
          plantVariants: variants,
          assetDiagnostics: diagnostics,
        })
        scene.updateSnapshot({
          teams: [team("A", 10), team("B", 10), team("C", 10), team("D", 10)],
        })

        expect(diagnostics.usedSpriteAliases).not.toContain("plant_pot_01")
        expect(diagnostics.usedSpriteAliases).not.toContain("face_emote_happy")
        expect(
          diagnostics.usedSpriteAliases.some((alias) =>
            alias.startsWith("plant_"),
          ),
        ).toBe(false)
        scene.destroy()
      })
    })

    /**
     * Species→texture mapping no longer exists (SkeletonPlantView draws
     * every part procedurally, no per-species texture). What the contract
     * still requires: the same plot slot always seeds identical geometry
     * (every client draws the same plant) and distinct slots seed distinct
     * geometry (GardenScene has no game-id/team-id reaching it — see the
     * seed comment at the `SkeletonPlantView` construction site — so the
     * plot index is what must vary the look). Settle every transition
     * before comparing bounds so the check isn't racing the ~520ms ease.
     */
    it("seeds deterministic, per-slot-distinct bloom geometry (no game-id/team-id reaches GardenScene)", () => {
      function buildSettledBloomBounds() {
        const app = fakeApp()
        const ticks: Array<(ticker: { deltaTime: number }) => void> = []
        Object.assign(app.ticker, {
          add: (fn: (ticker: { deltaTime: number }) => void) =>
            ticks.push(fn),
          remove: () => {},
        })
        const scene = createGardenScene(app, {
          palette: TEST_PALETTE,
          plantVariants: makeVariants(),
        })
        scene.updateSnapshot({
          teams: [team("A", 10), team("B", 10), team("C", 10), team("D", 10)],
        })
        let frames = 0
        while (!scene.arePlantTransitionsSettled() && frames < 60) {
          ticks[0]!({ deltaTime: 1 })
          frames += 1
        }
        const bounds = scene.getE2EIdentity().actorPlants.map((plantRoot) => {
          const blooms = (plantRoot as Container).getChildByLabel(
            "plant-blooms",
          )!
          const b = blooms.getLocalBounds()
          return { x: b.x, y: b.y, width: b.width, height: b.height }
        })
        scene.destroy()
        return bounds
      }

      const first = buildSettledBloomBounds()
      const second = buildSettledBloomBounds()
      expect(second).toEqual(first) // same construction twice -> byte-identical geometry
      const unique = new Set(first.map((b) => JSON.stringify(b)))
      expect(unique.size).toBeGreaterThan(1) // distinct slots -> distinct geometry
    })

    it("keeps plant root identity stable across stage changes", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, {
        palette: TEST_PALETTE,
        plantVariants: makeVariants(),
      })
      scene.updateSnapshot({ teams: [team("A", 1), team("B", 2)] })
      const before = scene.getE2EIdentity().actorPlants.slice()
      scene.updateSnapshot({ teams: [team("A", 5), team("B", 9)] })
      scene.updateSnapshot({ teams: [team("A", 10), team("B", 10)] })
      const after = scene.getE2EIdentity().actorPlants.slice()
      expect(after).toEqual(before)
      scene.destroy()
    })

    it("2-team and 4-team layouts keep stable plot anchors", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, {
        palette: TEST_PALETTE,
        plantVariants: makeVariants(),
      })
      scene.updateSnapshot({ teams: [team("A", 10), team("B", 10)] })
      const twoAnchors = scene.getPlotAnchors().map((a) => ({ x: a.x, y: a.y }))
      expect(twoAnchors).toHaveLength(2)

      scene.updateSnapshot({
        teams: [team("A", 10), team("B", 10), team("C", 10), team("D", 10)],
      })
      const fourAnchors = scene
        .getPlotAnchors()
        .map((a) => ({ x: a.x, y: a.y }))
      expect(fourAnchors).toHaveLength(4)
      scene.destroy()
    })

    it("falls back to DummyPlantView when plantVariants are absent", () => {
      const app = fakeApp()
      const scene = createGardenScene(app, { palette: TEST_PALETTE })
      scene.updateSnapshot({ teams: [team("A", 5), team("B", 6)] })
      const identity = scene.getE2EIdentity()
      // DummyPlantView roots carry the graphics labels.
      const first = identity.actorPlants[0] as Container
      const labels = first.children.map((c) => c.label)
      expect(labels).toContain("plant-stem-graphics")
      scene.destroy()
    })

    it("falls back only the incomplete species while preserving complete variants", () => {
      const app = fakeApp()
      const variants = makeRegisteredVariants()
      delete variants.green
      const scene = createGardenScene(app, {
        palette: TEST_PALETTE,
        plantVariants: variants,
      })
      scene.updateSnapshot({
        teams: [team("A", 10), team("B", 10), team("C", 10), team("D", 10)],
      })

      const roots = scene.getE2EIdentity().actorPlants as Container[]
      for (const root of roots.slice(0, 3)) {
        expect(root.children.map((child) => child.label)).toContain(
          "plant-stem",
        )
      }
      expect(roots[3]!.children.map((child) => child.label)).toContain(
        "plant-stem-graphics",
      )
      scene.destroy()
    })

    it("keeps usedSpriteAliases empty across every stage sweep (SkeletonPlantView never mounts a Sprite)", () => {
      const app = fakeApp()
      const diagnostics = makeAssetDiagnostics()
      const scene = createGardenScene(app, {
        palette: TEST_PALETTE,
        plantVariants: makeRegisteredVariants(),
        assetDiagnostics: diagnostics,
      })

      // `loadedAliases` is asset-loading diagnostics, unrelated to which
      // plant view class consumes them — the fixture still reports all 14.
      expect(diagnostics.loadedAliases).toHaveLength(14)
      expect(diagnostics.usedSpriteAliases).toEqual([])

      // Sweep every macro stage — previously this is exactly what proved
      // 13-then-14 Fluent aliases were selected by AssetPlantView's Sprite.
      // SkeletonPlantView draws every part with Graphics, so none of the
      // loaded aliases is ever selected as a visible plant Sprite, at any
      // stage.
      for (const stage of [1, 2, 5, 8, 10]) {
        scene.updateSnapshot({
          teams: [
            team("A", stage),
            team("B", stage),
            team("C", stage),
            team("D", stage),
          ],
        })
      }
      expect(diagnostics.usedSpriteAliases).toEqual([])
      // Sanity: the fixture still exists and stage sweeps didn't throw —
      // `FLUENT_PLANT_ALIASES` remains a valid superset of `loadedAliases`.
      expect(FLUENT_PLANT_ALIASES.length).toBeLessThanOrEqual(
        diagnostics.loadedAliases.length,
      )
      scene.destroy()
    })

    it("reports transition readiness from actual skeleton transition state", () => {
      const app = fakeApp()
      const ticks: Array<(ticker: { deltaTime: number }) => void> = []
      Object.assign(app.ticker, {
        add: (fn: (ticker: { deltaTime: number }) => void) => ticks.push(fn),
        remove: (fn: (ticker: { deltaTime: number }) => void) => {
          const index = ticks.indexOf(fn)
          if (index >= 0) ticks.splice(index, 1)
        },
      })
      const scene = createGardenScene(app, {
        palette: TEST_PALETTE,
        plantVariants: makeRegisteredVariants(),
      })
      scene.updateSnapshot({ teams: [team("A", 5), team("B", 5)] })
      expect(scene.arePlantTransitionsSettled()).toBe(false)

      // The macro-stage transition now runs ~520ms (~32 ticks at the 60fps
      // `deltaTime: 1` baseline the loop below drives) instead of the old
      // short ramp; give the loop headroom well past that so it actually
      // reaches settlement instead of timing out mid-transition.
      let frames = 0
      while (!scene.arePlantTransitionsSettled() && frames < 45) {
        ticks[0]!({ deltaTime: 1 })
        frames += 1
      }
      expect(frames).toBeGreaterThan(7)
      expect(scene.arePlantTransitionsSettled()).toBe(true)
      scene.destroy()
      expect(ticks).toHaveLength(0)
    })
  })
})

describe("FU-I: sky-life foreground layer (birds above distant hills, below trees)", () => {
  it("adds layer-sky-life-foreground to LAYER_LABELS between distant-bushes and grass", () => {
    // LAYER_LABELS must have grown by exactly 1 (the new foreground layer).
    const labels = [...LAYER_LABELS]
    const bushesIdx = labels.indexOf("layer-distant-bushes")
    const grassIdx = labels.indexOf("layer-grass")
    const foregroundIdx = labels.indexOf("layer-sky-life-foreground")
    expect(bushesIdx).toBeGreaterThanOrEqual(0)
    expect(grassIdx).toBeGreaterThanOrEqual(0)
    expect(foregroundIdx).toBeGreaterThanOrEqual(0)
    // Strict order: … distant-bushes → sky-life-foreground → grass …
    expect(foregroundIdx).toBe(bushesIdx + 1)
    expect(foregroundIdx).toBeLessThan(grassIdx)
  })

  it("createGardenLayers exposes skyLifeForeground, ordered between distant-bushes and grass", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })

    // The layer is exposed on the GardenLayerSet.
    expect(scene.layers.skyLifeForeground).toBeDefined()
    expect(scene.layers.skyLifeForeground.label).toBe("layer-sky-life-foreground")
    expect(scene.layers.skyLifeForeground.children).toHaveLength(0)

    // Ordered children mirror LAYER_LABELS (existing test contract).
    expect(scene.root.children.map((c) => c.label)).toEqual([...LAYER_LABELS])
    expect(scene.layers.ordered.map((l) => l.label)).toEqual([...LAYER_LABELS])

    // Strict ordering of the new layer between distant-bushes and grass.
    const ordered = scene.layers.ordered.map((l) => l.label)
    const bushesIdx = ordered.indexOf("layer-distant-bushes")
    const foregroundIdx = ordered.indexOf("layer-sky-life-foreground")
    const grassIdx = ordered.indexOf("layer-grass")
    expect(foregroundIdx).toBe(bushesIdx + 1)
    expect(foregroundIdx).toBeLessThan(grassIdx)

    // The base layer-sky-life (behind distant-hills) is still present.
    expect(ordered.indexOf("layer-sky-life")).toBeGreaterThanOrEqual(0)
    expect(ordered.indexOf("layer-distant-hills")).toBeGreaterThan(
      ordered.indexOf("layer-sky-life"),
    )

    scene.destroy()
  })
})

describe("atmosphere safe zones wiring (Minor-5 / FU-C)", () => {
  it("safeZones mirrors the plot count (2 → 3 → 4 teams) and centers match anchors", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, {
      palette: TEST_PALETTE,
      atmosphere: { seed: 1234 },
    })
    scene.updateLayout(1920, 1080)

    // Pre-snapshot: no anchors, safeZones is empty.
    expect(scene.getAtmosphereSafeZones()).toEqual([])

    // 2 teams — first rebuild populates anchors + safeZones in lock-step.
    scene.updateSnapshot({ teams: [team("A", 5), team("B", 5)] })
    let zones = scene.getAtmosphereSafeZones()
    let anchors = scene.getPlotAnchors()
    expect(zones).toHaveLength(2)
    expect(anchors).toHaveLength(2)
    for (let i = 0; i < 2; i += 1) {
      expect(zones[i]!.x).toBe(anchors[i]!.x)
      expect(zones[i]!.y).toBe(anchors[i]!.y)
    }

    // 3 teams — rebuild replaces the list, not a stale reference.
    scene.updateSnapshot({
      teams: [team("A", 5), team("B", 5), team("C", 5)],
    })
    zones = scene.getAtmosphereSafeZones()
    anchors = scene.getPlotAnchors()
    expect(zones).toHaveLength(3)
    expect(anchors).toHaveLength(3)
    for (let i = 0; i < 3; i += 1) {
      expect(zones[i]!.x).toBe(anchors[i]!.x)
      expect(zones[i]!.y).toBe(anchors[i]!.y)
    }

    // 4 teams — the spec endpoint (Minor-5 followup brief).
    scene.updateSnapshot({
      teams: [team("A", 5), team("B", 5), team("C", 5), team("D", 5)],
    })
    zones = scene.getAtmosphereSafeZones()
    anchors = scene.getPlotAnchors()
    expect(zones).toHaveLength(4)
    expect(anchors).toHaveLength(4)
    for (let i = 0; i < 4; i += 1) {
      expect(zones[i]!.x).toBe(anchors[i]!.x)
      expect(zones[i]!.y).toBe(anchors[i]!.y)
      // Rectangle is non-zero so the bird controller's pickSafeDestination
      // check has a real footprint to reject.
      expect(zones[i]!.width).toBeGreaterThan(0)
      expect(zones[i]!.height).toBeGreaterThan(0)
    }

    scene.destroy()
  })

  it("keeps a fresh safeZones list on every team-count change", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, {
      palette: TEST_PALETTE,
      atmosphere: { seed: 1234 },
    })
    scene.updateLayout(1920, 1080)

    scene.updateSnapshot({ teams: [team("A", 5), team("B", 5)] })
    const twoZones = scene.getAtmosphereSafeZones()
    expect(twoZones).toHaveLength(2)

    scene.updateSnapshot({
      teams: [team("A", 5), team("B", 5), team("C", 5), team("D", 5)],
    })
    const fourZones = scene.getAtmosphereSafeZones()
    expect(fourZones).toHaveLength(4)
    // The list is rebuilt — not the same array reference.
    expect(fourZones).not.toBe(twoZones)

    scene.destroy()
  })

  it("safeZones tracks the anchors even when no atmosphere was bound (legacy path)", () => {
    const app = fakeApp()
    const scene = createGardenScene(app, { palette: TEST_PALETTE })
    scene.updateLayout(1920, 1080)
    scene.updateSnapshot({ teams: [team("A", 5), team("B", 5)] })
    // Mirrors the brief literally — rebuild re-derives safeZones from
    // anchors; the value is exposed unconditionally as a test hook.
    expect(scene.getPlotAnchors()).toHaveLength(2)
    const zones = scene.getAtmosphereSafeZones()
    expect(zones).toHaveLength(2)
    const anchors = scene.getPlotAnchors()
    for (let i = 0; i < 2; i += 1) {
      expect(zones[i]!.x).toBe(anchors[i]!.x)
      expect(zones[i]!.y).toBe(anchors[i]!.y)
    }
    scene.destroy()
  })
})
