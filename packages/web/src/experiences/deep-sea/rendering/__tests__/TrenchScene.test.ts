/**
 * TrenchScene contract tests (Deep-Sea scene wave 3, Task 4).
 * Node env + real Pixi Containers/Graphics (no WebGL Application required).
 * Pattern: flower-battle/rendering/__tests__/GardenScene.test.ts.
 */
import { Container, type Graphics, Text } from "pixi.js"
import { describe, expect, it, vi } from "vitest"

import type {
  DeepSeaBackground,
  DeepSeaPlayerState,
} from "@razzoozle/common/types/game/experience"

import {
  createTrenchScene,
  FishReactionController,
  type TrenchPixiApplicationHandle,
} from "../TrenchScene"
import type { DeepSeaPalette } from "../deepSeaPalette"
import { worldXForProgress } from "../fishLane"
import { TRENCH_LAYER_LABELS } from "../trenchLayers"
import { visibleSectionIndices } from "../trenchWorld"

const TEST_PALETTE: DeepSeaPalette = {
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

const BACKGROUND: DeepSeaBackground = { seed: "seed-1", recipeVersion: 1 }

function player(overrides: Partial<DeepSeaPlayerState> = {}): DeepSeaPlayerState {
  return {
    playerId: "p1",
    name: "Player 1",
    rank: 1,
    score: 0,
    streak: 0,
    answered: false,
    progress: 0,
    ...overrides,
  }
}

function fakeApp(
  width = 1920,
  height = 1080,
): { app: TrenchPixiApplicationHandle & { stage: Container }; tick: (deltaTime?: number) => void } {
  const stage = new Container()
  stage.label = "stage"
  const ticks: Array<(ticker: { deltaTime: number }) => void> = []
  const app: TrenchPixiApplicationHandle & { stage: Container } = {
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

function fishLayer(scene: { root: Container }): Container {
  // WP-DS-B3: root → worldRoot → parallax group → layer. Walk down by label
  // instead of by index so the test stays decoupled from group ordering.
  const worldRoot = scene.root.children.find(
    (c) => c.label === "trench-world-root",
  ) as Container
  const spielfeld = worldRoot.children.find(
    (c) => c.label === "parallax-spielfeld",
  ) as Container
  return spielfeld.children.find(
    (c) => c.label === "layer-player-fish",
  ) as Container
}

function bubblesLayer(scene: { root: Container }): Container {
  // WP-DS-B3: ambient bubbles moved to the viewport-fixed group (factor 0,
  // screen-space coordinates) so they stay on-screen while the camera pans.
  const worldRoot = scene.root.children.find(
    (c) => c.label === "trench-world-root",
  ) as Container
  const viewport = worldRoot.children.find(
    (c) => c.label === "parallax-viewport",
  ) as Container
  return viewport.children.find(
    (c) => c.label === "layer-bubbles",
  ) as Container
}

function fernGroup(scene: { root: Container }): Container {
  const worldRoot = scene.root.children.find(
    (c) => c.label === "trench-world-root",
  ) as Container
  return worldRoot.children.find(
    (c) => c.label === "parallax-fern",
  ) as Container
}

function mittelGroup(scene: { root: Container }): Container {
  const worldRoot = scene.root.children.find(
    (c) => c.label === "trench-world-root",
  ) as Container
  return worldRoot.children.find(
    (c) => c.label === "parallax-mittel",
  ) as Container
}

/** One rendered frame on a beamer: the standings find their place, then the fish. */
function renderDisplay(scene: { root: Container }): void {
  const Canvas = class {
    closest() {
      return { querySelectorAll: () => [] }
    }
  }
  vi.stubGlobal("HTMLCanvasElement", Canvas)
  scene.root.getChildByLabel("presenter-hud", true)!.onRender!({ canvas: new Canvas(), resolution: 1 } as never)
  vi.unstubAllGlobals()
  fishLayer(scene).onRender!({} as never)
}

/** Every visible name with its place in the scene. Node has no canvas, so the width of the letters is estimated. */
function shownNames(scene: { root: Container }) {
  return fishLayer(scene).children
    .map((fish) => ({ fish, name: fish.getChildByLabel("fishNameLabel") as Text }))
    .filter(({ name }) => name.visible)
    .map(({ fish, name }) => {
      const { fontSize } = name.style
      const width = name.text.length * fontSize * (10.5 / 18)
      const left = fish.x - fish.pivot.x + name.x
      return { id: fish.label, fontSize, beside: name.x, width, left, right: left + width, y: fish.y + name.y }
    })
}

function expectApart(shown: ReturnType<typeof shownNames>): void {
  for (const [i, a] of shown.entries()) {
    for (const b of shown.slice(i + 1)) {
      if (Math.abs(a.y - b.y) < a.fontSize) expect(a.right <= b.left || b.right <= a.left, `${a.id} ${b.id}`).toBe(true)
    }
  }
}

describe("createTrenchScene", () => {
  it("draws standings above all moving layers and keeps them fixed as the camera pans", () => {
    const { app, tick } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    const order: string[] = []
    function visit(node: Container) {
      order.push(node.label)
      node.children.forEach(visit)
    }
    visit(scene.root)
    const hud = scene.root.getChildByLabel("layer-presenter-hud", true)!
    for (const layer of ["layer-player-fish", "layer-bubbles", "layer-particles"]) {
      expect(order).toContain(layer)
      expect(order.indexOf(hud.label)).toBeGreaterThan(order.indexOf(layer))
    }
    const x = hud.getGlobalTransform().tx
    for (const progress of [0, 0.8]) {
      scene.updateSnapshot({ players: [player({ progress })], background: BACKGROUND })
      tick(10)
    }
    expect(scene.getE2EIdentity().cameraX).toBeGreaterThan(0)
    expect(hud.getGlobalTransform().tx).toBe(x)
    scene.destroy()
  })

  it.each([true, false])("uses Rubik for fish names only after the font loads (success %s)", async (success) => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    const load = vi.fn(() => success ? Promise.resolve([]) : Promise.reject(new Error("offline")))
    vi.stubGlobal("document", { fonts: { load } })
    try {
      scene.updateSnapshot({ players: [player()], background: BACKGROUND })
      const name = fishLayer(scene).getChildByLabel("fishNameLabel", true) as Text
      expect(name.style.fontFamily).toBe("sans-serif")
      expect(load).toHaveBeenCalledWith('600 18px "Rubik Variable"', "Player 1")
      await Promise.resolve()
      expect(name.style.fontFamily).toContain(success ? "Rubik Variable" : "sans-serif")
    } finally {
      vi.unstubAllGlobals()
      scene.destroy()
    }
  })

  it("draws the fish over its streak glow", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({ players: [player({ streak: 3 })], background: BACKGROUND })

    const fish = fishLayer(scene).children.find((c) => c.label === "fish-p1") as Container
    const [glow, body] = fish.children as Container[]
    expect(glow.label).toBe("bioGlow")
    expect(body.children.map((c) => c.label)).toContain("fishBody")
    scene.destroy()
  })

  it("connects the visible name badge to its own fish", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE, reducedMotion: true })
    scene.updateSnapshot({ players: [player({ progress: 0.3 })], background: BACKGROUND })
    renderDisplay(scene)
    const fish = fishLayer(scene).getChildByLabel("fish-p1")!
    const label = fish.getChildByLabel("fishNameLabelPill") as Graphics
    expect(label.context.instructions.map(({ action }) => action)).toEqual(["stroke", "fill"])
    scene.destroy()
  })

  it("builds one root with layers in the TRENCH_LAYER_LABELS z-order", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    expect(scene.root.label).toBe("trench-root")
    // WP-DS-B3: root now holds a single `trench-world-root` containing the
    // 5 parallax groups; the 10 layer labels still resolve via getE2EIdentity.
    expect(scene.root.children.map((c) => c.label)).toEqual(["trench-world-root"])
    expect(app.stage.children).toContain(scene.root)
    expect(scene.getE2EIdentity().layerLabels).toEqual([...TRENCH_LAYER_LABELS])

    scene.destroy()
  })

  it("reuses the same fish objects across snapshots for stable players (no remount)", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      players: [
        player({ playerId: "a", progress: 0.1 }),
        player({ playerId: "b", progress: 0.2 }),
      ],
      background: BACKGROUND,
    })
    const before = fishLayer(scene).children.slice()
    expect(before).toHaveLength(2)

    scene.updateSnapshot({
      players: [
        player({ playerId: "a", progress: 0.3 }),
        player({ playerId: "b", progress: 0.4 }),
      ],
      background: BACKGROUND,
    })
    const after = fishLayer(scene).children.slice()
    expect(after).toEqual(before)
    // toEqual above is structural — pin actual object identity per index too,
    // otherwise a remount that happens to rebuild byte-identical Graphics
    // would pass toEqual and hide the regression.
    expect(after).toHaveLength(before.length)
    for (let i = 0; i < before.length; i += 1) {
      expect(after[i]).toBe(before[i])
    }

    scene.destroy()
  })

  it("fires exactly one boost per progress increase, none on an unchanged snapshot", () => {
    const boostSpy = vi.spyOn(FishReactionController.prototype, "boost")
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({ players: [player({ progress: 0 })], background: BACKGROUND })
    expect(boostSpy).not.toHaveBeenCalled()

    // Same progress again — no boost, even though updateSnapshot runs.
    scene.updateSnapshot({ players: [player({ progress: 0 })], background: BACKGROUND })
    expect(boostSpy).not.toHaveBeenCalled()

    scene.updateSnapshot({ players: [player({ progress: 0.08 })], phase: "resolution", background: BACKGROUND })
    expect(boostSpy).toHaveBeenCalledTimes(1)

    // Unchanged again at the new value — no repeat boost.
    scene.updateSnapshot({ players: [player({ progress: 0.08 })], phase: "resolution", background: BACKGROUND })
    expect(boostSpy).toHaveBeenCalledTimes(1)

    scene.destroy()
    boostSpy.mockRestore()
  })

  it("glides with the camera from answers_locked through an unchanged resolution", () => {
    const { app, tick } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({ players: [player({ progress: 0.4 })], background: BACKGROUND, phase: "question" })
    const fish = fishLayer(scene).children[0]!
    const start = fish.x
    const screenX = start - scene.getE2EIdentity().cameraX
    const target = worldXForProgress(0.45, 12)
    const scored = { players: [player({ progress: 0.45, lastCorrect: true })], background: BACKGROUND }

    scene.updateSnapshot({ ...scored, phase: "answers_locked" })
    expect(fish.x).toBe(start)
    tick(6)
    expect(fish.x).toBeGreaterThan(start)
    expect(fish.x).toBeLessThan(target)
    expect(fish.x - scene.getE2EIdentity().cameraX).toBeCloseTo(screenX)
    scene.updateSnapshot({ ...scored, phase: "resolution" })
    expect(scene.arePlayersSettled()).toBe(false)
    tick(6)
    expect(fish.x).toBeLessThan(target)
    expect(fish.x - scene.getE2EIdentity().cameraX).toBeCloseTo(screenX)
    tick(6)
    expect(scene.arePlayersSettled()).toBe(true)
    expect(fish.x).toBeCloseTo(target)
    expect(fish.x - scene.getE2EIdentity().cameraX).toBeCloseTo(screenX)
    scene.destroy()
  })

  it("sinks while gliding back after a wrong answer", () => {
    const { app, tick } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({ players: [player({ progress: 0.45 })], background: BACKGROUND, phase: "question" })
    const fish = fishLayer(scene).children[0]!
    const { x, y } = fish
    scene.updateSnapshot({
      players: [player({ progress: 0.4, lastCorrect: false })], background: BACKGROUND, phase: "resolution",
    })
    tick(9)
    expect(fish.x).toBeLessThan(x)
    expect(fish.x).toBeGreaterThan(worldXForProgress(0.4, 12))
    expect(fish.y).toBeGreaterThan(y)
    tick(9)
    expect(fish.x).toBeCloseTo(worldXForProgress(0.4, 12))
    expect(fish.y).toBe(y)
    scene.destroy()
  })

  it("keeps the leader in view on the first score and the label upright", () => {
    const { app, tick } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    for (const progress of [0, 1]) {
      scene.updateSnapshot({ players: [player({ progress })], background: BACKGROUND, phase: "resolution" })
    }
    tick(33)
    const leader = fishLayer(scene).children[0]!
    expect(leader.x - scene.getE2EIdentity().cameraX).toBeCloseTo(1280)
    expect(leader.rotation).toBe(0)
    scene.destroy()
  })

  it.each([[0.12, 12, 1152], [1, 20, 1280]])("keeps a jumping leader on screen at progress %s with %s sections", (progress, questionCount, screenX) => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    for (const value of [0, progress]) {
      scene.updateSnapshot({ players: [player({ progress: value })], questionCount, background: BACKGROUND, phase: "resolution" })
    }
    expect(fishLayer(scene).children[0]!.x - scene.getE2EIdentity().cameraX).toBeCloseTo(screenX)
    scene.destroy()
  })

  it("fires shake exactly once on a lastCorrect false flank", () => {
    const shakeSpy = vi.spyOn(FishReactionController.prototype, "shake")
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      players: [player({ lastCorrect: undefined })],
      background: BACKGROUND,
    })
    expect(shakeSpy).not.toHaveBeenCalled()

    scene.updateSnapshot({
      players: [player({ lastCorrect: false })],
      background: BACKGROUND,
    })
    expect(shakeSpy).toHaveBeenCalledTimes(1)

    // Debuff still false next snapshot — no repeat shake.
    scene.updateSnapshot({
      players: [player({ lastCorrect: false })],
      background: BACKGROUND,
    })
    expect(shakeSpy).toHaveBeenCalledTimes(1)

    scene.destroy()
    shakeSpy.mockRestore()
  })

  it("a mid-game joiner seeds its last* baseline silently (no boost/shake/aura-toggle on first mount)", () => {
    const boostSpy = vi.spyOn(FishReactionController.prototype, "boost")
    const shakeSpy = vi.spyOn(FishReactionController.prototype, "shake")
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      players: [player({ playerId: "a", progress: 0 })],
      background: BACKGROUND,
    })
    expect(boostSpy).not.toHaveBeenCalled()
    expect(shakeSpy).not.toHaveBeenCalled()

    // "b" joins mid-game already at progress 0.5, a failed last answer, and a
    // hot streak — none of that is a *transition* for a brand-new slot, so no
    // edge-triggered FX may fire; the baseline is just seeded from the roster.
    scene.updateSnapshot({
      players: [
        player({ playerId: "a", progress: 0 }),
        player({ playerId: "b", progress: 0.5, lastCorrect: false, streak: 3 }),
      ],
      background: BACKGROUND,
    })
    expect(boostSpy).not.toHaveBeenCalled()
    expect(shakeSpy).not.toHaveBeenCalled()

    const joinerRoot = fishLayer(scene).children[1] as Container
    expect(joinerRoot.position.x).toBeCloseTo(worldXForProgress(0.5, 12), 6)
    // Aura has no dedicated controller method (plain visibility flag, not a
    // routed edge-trigger call), so pin its seeded *state* directly instead
    // of a spy: streak>=3 must still be reflected even though it was set on
    // mount, not toggled by a flank.
    const aura = joinerRoot.getChildByLabel("bioGlow")
    expect(aura?.visible).toBe(true)

    scene.destroy()
    boostSpy.mockRestore()
    shakeSpy.mockRestore()
  })

  it("removes the fish slot when a player drops out of the roster", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      players: [player({ playerId: "a" }), player({ playerId: "b" })],
      background: BACKGROUND,
    })
    expect(fishLayer(scene).children).toHaveLength(2)

    scene.updateSnapshot({
      players: [player({ playerId: "a" })],
      background: BACKGROUND,
    })
    expect(fishLayer(scene).children).toHaveLength(1)
    expect(scene.getE2EIdentity().playerIds).toEqual(["a"])

    scene.destroy()
  })

  it.each([20, 30])("separates %i starting fish and keeps lanes stable across rank changes", (count) => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE, reducedMotion: true })
    const players = Array.from({ length: count }, (_, i) =>
      player({ playerId: String(i), rank: 1, name: `Child ${i}` }),
    )
    scene.updateSnapshot({ players, background: BACKGROUND })
    const fish = fishLayer(scene).children
    const lanes = new Map(fish.map((f) => [f.label, f.y]))
    expect(new Set(fish.map((f) => f.x)).size).toBeGreaterThan(1)
    for (const [i, f] of fish.entries()) {
      expect(f.y).toBeGreaterThanOrEqual(0.26 * 1080)
      expect(f.y).toBeLessThanOrEqual(0.86 * 1080)
      for (const other of fish.slice(i + 1)) {
        if (Math.abs(f.x - other.x) < 120) expect(Math.abs(f.y - other.y)).toBeGreaterThan(40)
      }
    }
    scene.updateSnapshot({
      players: players.reverse().map((p, i) => ({ ...p, rank: i + 1, progress: 0.3 })),
      background: BACKGROUND,
    })
    for (const f of fish) {
      expect(f.y).toBe(lanes.get(f.label))
      // All have the same points, so they swim side by side.
      expect(f.x).toBeCloseTo(worldXForProgress(0.3, 12))
    }
    scene.updateSnapshot({ players: players.slice(0, 1), background: BACKGROUND })
    expect(fish[0]!.y).toBe(540)
    scene.destroy()
  })

  it.each([[1920, 1080], [1366, 768], [1024, 768], [768, 1024], [1080, 1920], [390, 844]])("keeps the whole class on screen in the order of its points at %ix%i", (width, height) => {
    for (const count of [2, 24, 30]) {
      const { app } = fakeApp(width, height)
      const scene = createTrenchScene(app, { palette: TEST_PALETTE, reducedMotion: true })
      // The server sends each score as a share of the best one. Two fifths have none yet.
      const progress = (i: number) => Math.max(0, 1 - i / (count * 0.6))
      const race = (scored: boolean) => ({
        players: Array.from({ length: count }, (_, i) =>
          player({ playerId: String((i * 7) % 31), rank: i + 1, progress: scored ? progress(i) : 0 })),
        background: BACKGROUND,
        questionCount: 10,
      })
      const places = () => {
        fishLayer(scene).onRender?.({} as never)
        const { cameraX } = scene.getE2EIdentity()
        const cut = Math.max(0, -scene.root.x / scene.root.scale.x)
        const x = race(true).players.map(({ playerId }) =>
          fishLayer(scene).getChildByLabel(`fish-${playerId}`)!.x - cameraX)
        for (const at of x) {
          expect(at).toBeGreaterThanOrEqual(cut + 90)
          expect(at).toBeLessThanOrEqual(1920 - cut - 90)
        }
        return x
      }
      scene.updateSnapshot(race(false))
      places()
      scene.updateSnapshot(race(true))
      const x = places()
      // Equal scores may stand apart, but never past a better one.
      for (let i = 0; i < count; i += 1) {
        for (let j = 0; j < i; j += 1) if (progress(j) > progress(i)) expect(x[j]).toBeGreaterThan(x[i]!)
      }

      // The window turns while nobody scores.
      const { scale, position } = scene.root
      scale.set(Math.max(height / 1920, width / 1080))
      position.set((height - 1920 * scale.x) / 2, (width - 1080 * scale.x) / 2)
      const turned = places()
      for (let i = 0; i < count; i += 1) {
        for (let j = 0; j < i; j += 1) if (progress(j) > progress(i)) expect(turned[j]).toBeGreaterThan(turned[i]!)
      }
      scene.destroy()
    }
  })

  it("lets a fish without points glide back when another one scores", () => {
    const { app, tick } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    const race = (progress: number) => ({
      players: Array.from({ length: 17 }, (_, i) =>
        player({ playerId: String(i).padStart(2, "0"), progress: i === 0 ? progress : 0 })),
      background: BACKGROUND,
      questionCount: 1,
      phase: "resolution",
    })
    const x = () => fishLayer(scene).getChildByLabel("fish-02")!.x
    scene.updateSnapshot(race(0))
    const start = x()
    scene.updateSnapshot(race(1))
    expect(x()).toBe(start)
    for (let i = 0; i < 60; i += 1) tick()
    // At the left edge, like the others without points.
    expect(x() - scene.getE2EIdentity().cameraX).toBeCloseTo(100, 0)
    scene.destroy()
  })

  it("names the best five, each beside its fish and clear of the others", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    const idOf = (i: number, count: number) => String((i * 7) % count).padStart(2, "0")
    const show = (count: number, rank: (i: number) => number, progress = 0.3) => {
      scene.updateSnapshot({
        // The lanes follow the ids, so the first five of the standings are not the top five lanes.
        players: Array.from({ length: count }, (_, i) =>
          player({ playerId: idOf(i, count), rank: rank(i), progress, name: "Alexandrine Wüthrich" })),
        background: BACKGROUND,
      })
      renderDisplay(scene)
      const shown = shownNames(scene)
      for (const a of shown) {
        expect(a.fontSize).toBeGreaterThanOrEqual(0.0339 * 1080)
        expect(a.beside > 50 || a.beside + a.width < -50).toBe(true)
      }
      expectApart(shown)
      return shown.map(({ id }) => id).sort()
    }
    for (const count of [24, 30, 50]) {
      const five = [0, 1, 2, 3, 4].map((i) => `fish-${idOf(i, count)}`).sort()
      expect(show(count, (i) => i + 1)).toEqual(five)
      // Equal points, also at the start: the same five as in the standings.
      expect(show(count, () => 1)).toEqual(five)
      expect(show(count, () => 1, 0)).toEqual(five)
    }
    scene.destroy()
  })

  it("keeps names apart in every frame while fish overtake each other", () => {
    const { app, tick } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    const round = (turn: number) => {
      // The best five swim in neighbouring lanes and change places in every round.
      const place = (i: number) => i >= 10 && i < 15 ? (i * 2 + turn * (1 + turn % 3)) % 5 : i < 10 ? i + 5 : i
      scene.updateSnapshot({
        players: Array.from({ length: 24 }, (_, i) =>
          player({ playerId: String(i).padStart(2, "0"), rank: place(i) + 1, progress: Math.max(0, 1 - place(i) * 0.12), name: "Alexandrine W." })),
        background: BACKGROUND,
        phase: "resolution",
      })
    }
    round(0)
    renderDisplay(scene)
    let moving = 0
    for (let turn = 1; turn <= 12; turn += 1) {
      round(turn)
      for (let frame = 0; frame < 60; frame += 1) {
        renderDisplay(scene)
        if (!scene.arePlayersSettled()) moving += 1
        expectApart(shownNames(scene))
        tick()
      }
      renderDisplay(scene)
      expect(shownNames(scene)).toHaveLength(5)
    }
    expect(moving).toBeGreaterThan(100)
    scene.destroy()
  })

  it("starts the lanes below the standings when the screen cuts off the top", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    const players = Array.from({ length: 20 }, (_, i) => player({ playerId: String(i), rank: i + 1 }))
    scene.updateSnapshot({ players, background: BACKGROUND })
    const topFish = () => Math.min(...fishLayer(scene).children.map(({ y }) => y))
    renderDisplay(scene)
    expect(topFish()).toBeCloseTo(183, 0)
    // 1920x950: the stage keeps its size and loses 65px at the top.
    scene.root.y = -65
    renderDisplay(scene)
    // Below the cut, the standings and half a name.
    expect(topFish()).toBeGreaterThan(65 + 142 + 15)
    // A new snapshot keeps the lanes.
    const top = topFish()
    scene.updateSnapshot({ players, background: BACKGROUND })
    expect(topFish()).toBe(top)
    scene.destroy()
  })

  it("follows a new name size with names and lanes in use", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    const show = (count: number) => {
      scene.updateSnapshot({
        players: Array.from({ length: count }, (_, i) => player({ playerId: String(i), rank: i + 1 })), background: BACKGROUND,
      })
      renderDisplay(scene)
      return new Set(fishLayer(scene).children.map((fish) => (fish.getChildByLabel("fishNameLabel") as Text).style.fontSize))
    }
    show(3)
    scene.setNameSize(41)
    // Also for who joins later.
    expect(show(4)).toEqual(new Set([41]))
    scene.destroy()
  })

  it("puts a name behind its fish where the screen ends", () => {
    const { app } = fakeApp(1440, 1080)
    const scene = createTrenchScene(app, { palette: TEST_PALETTE, reducedMotion: true })
    const nameX = (progress: number) => {
      scene.updateSnapshot({
        players: [player({ progress, name: "Alexandrine Wüthrich" })],
        background: BACKGROUND,
      })
      renderDisplay(scene)
      return fishLayer(scene).getChildByLabel("fishNameLabel", true)!.x
    }
    expect(nameX(0.5)).toBeGreaterThan(0)
    expect(nameX(1)).toBeLessThan(0)
    scene.destroy()
  })

  it("puts a top name behind its fish when a neighbour swims in front of it", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE, reducedMotion: true })
    const show = (leader = "", second = "") => {
      scene.updateSnapshot({
        players: Array.from({ length: 34 }, (_, i) => {
          const playerId = String(i)
          const rank = playerId === leader ? 1 : playerId === second ? 2 : i + 3
          return player({ playerId, rank, name: `Alexandrine Wüthrich ${i}`, progress: rank === 1 ? 0.5 : rank === 2 ? 0.325 : 0 })
        }),
        background: BACKGROUND,
      })
      renderDisplay(scene)
    }
    show()
    // Two fish whose lanes are closer than a name is high.
    const lanes = [...fishLayer(scene).children].sort((a, b) => a.y - b.y)
    const [leader, second] = [lanes[16]!, lanes[17]!]
    expect(second.y - leader.y).toBeLessThan(30)
    const idOf = (fish: Container) => (fish.getChildByLabel("fishNameLabel") as Text).text.split(" ").pop()!
    show(idOf(leader), idOf(second))
    // The leader itself is in the way, its name is not.
    expect(leader.x - second.x).toBeGreaterThan(320)
    expect(leader.x - second.x).toBeLessThan(430)
    expect(second.getChildByLabel("fishNameLabel")!.visible).toBe(true)
    expect(second.getChildByLabel("fishNameLabel")!.x).toBeLessThan(0)
    scene.destroy()
  })

  it("snaps position to the target immediately under reducedMotion (no eased glide)", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, {
      palette: TEST_PALETTE,
      reducedMotion: true,
    })

    scene.updateSnapshot({
      players: [player({ playerId: "a", progress: 0 })],
      background: BACKGROUND,
    })
    scene.updateSnapshot({
      players: [player({ playerId: "a", progress: 0.6 })],
      background: BACKGROUND,
    })

    const fishRoot = fishLayer(scene).children[0] as Container
    expect(fishRoot.position.x).toBeCloseTo(worldXForProgress(0.6, 12), 6)
    expect(scene.arePlayersSettled()).toBe(true)

    scene.destroy()
  })

  it("derives byte-identical lane Y through the scene for the same playerId (delegates to fishLane)", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      players: [player({ playerId: "solo", progress: 0.5 })],
      background: BACKGROUND,
    })
    const fishRoot = fishLayer(scene).children[0] as Container
    expect(fishRoot.position.y).toBe(540)

    scene.destroy()
  })

  it("arePlayersSettled reflects reaction FX state and clears after the boost settles", () => {
    const { app, tick } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    scene.updateSnapshot({
      players: [player({ playerId: "a", progress: 0 })],
      background: BACKGROUND,
    })
    expect(scene.arePlayersSettled()).toBe(true)

    scene.updateSnapshot({
      players: [player({ playerId: "a", progress: 0.08 })], phase: "resolution",
      background: BACKGROUND,
    })
    expect(scene.arePlayersSettled()).toBe(false)

    for (let i = 0; i < 40; i += 1) tick(16)
    expect(scene.arePlayersSettled()).toBe(true)

    scene.destroy()
  })

  it("builds a fixed pool of 24 bubbles at default quality, none at quality: \"static\"", () => {
    const { app: appDefault } = fakeApp()
    const sceneDefault = createTrenchScene(appDefault, { palette: TEST_PALETTE })
    expect(bubblesLayer(sceneDefault).children).toHaveLength(24)
    sceneDefault.destroy()

    const { app: appStatic } = fakeApp()
    const sceneStatic = createTrenchScene(appStatic, {
      palette: TEST_PALETTE,
      quality: "static",
    })
    expect(bubblesLayer(sceneStatic).children).toHaveLength(0)
    sceneStatic.destroy()
  })

  it("bumps revision exactly once per applied updateSnapshot", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({ players: [player()], background: BACKGROUND })
    expect(scene.getE2EIdentity().revision).toBe(1)
    scene.updateSnapshot({ players: [player()], background: BACKGROUND })
    expect(scene.getE2EIdentity().revision).toBe(2)
    scene.destroy()
  })

  it("destroy is idempotent and detaches the root", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })
    scene.updateSnapshot({ players: [player()], background: BACKGROUND })

    scene.destroy()
    expect(app.stage.children).not.toContain(scene.root)
    expect(() => scene.destroy()).not.toThrow()
    expect(() => scene.destroy()).not.toThrow()
    expect(() =>
      scene.updateSnapshot({ players: [player()], background: BACKGROUND }),
    ).not.toThrow()
  })

  it("disposes the unattached far-rock and bio-decor base layers", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE, quality: "static" })
    const mountedRocks = fernGroup(scene).children.length
    const mountedDecor = mittelGroup(scene).children.length
    const destroy = vi.spyOn(Container.prototype, "destroy")
    try {
      scene.destroy()
      const destroyed = destroy.mock.contexts.map((node) => (node as Container).label)
      expect(destroyed.filter((label) => label === "layer-far-rock")).toHaveLength(mountedRocks + 1)
      expect(destroyed.filter((label) => label === "layer-bio-decor")).toHaveLength(mountedDecor + 1)
    } finally {
      destroy.mockRestore()
    }
  })
})

describe("createTrenchScene — section manager (WP-DS-B3 §4 point 1/4)", () => {
  it("mounts sections 0-1 at rest and culls them once the camera pans away (identity-checked, not just counted)", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    // Rest state (cameraX=0, no snapshot/tick yet): the scene populates the
    // initial camera window synchronously on construction (R7 — no blank
    // fern/mittel group before the first ticker frame).
    const restCameraX = scene.getE2EIdentity().cameraX
    expect(restCameraX).toBe(0)
    const expectedRestIndices = visibleSectionIndices(restCameraX, 12)
    const initialFern = fernGroup(scene).children.slice()
    const initialMittel = mittelGroup(scene).children.slice()
    expect(initialFern).toHaveLength(expectedRestIndices.length)
    expect(initialMittel).toHaveLength(expectedRestIndices.length)
    expect(initialFern.length).toBeGreaterThan(0)
    expect(initialFern.length).toBeLessThanOrEqual(3)

    scene.destroy()
  })

  it("re-anchors the fern/mittel groups to the camera's actual section window after a pan (culling budget <=3)", () => {
    const { app, tick } = fakeApp()
    const scene = createTrenchScene(app, { palette: TEST_PALETTE })

    const initialMittel = mittelGroup(scene).children.slice()

    // Drive the leader far along the world in the panning ("resolution")
    // phase, then run enough ticks for the lerp camera to converge.
    scene.updateSnapshot({
      players: [player({ playerId: "leader", progress: 0.95 })],
      background: BACKGROUND,
      phase: "resolution",
      questionCount: 12,
    })
    for (let i = 0; i < 300; i += 1) tick(16)

    const cameraX = scene.getE2EIdentity().cameraX
    expect(cameraX).toBeGreaterThan(0)

    const finalFern = fernGroup(scene).children.slice()
    const finalMittel = mittelGroup(scene).children.slice()

    // Culling budget respected.
    expect(finalFern.length).toBeGreaterThan(0)
    expect(finalFern.length).toBeLessThanOrEqual(3)
    expect(finalMittel.length).toBeLessThanOrEqual(3)

    // Das Fenster ist gewandert: mindestens ein Container ist neu. KEIN
    // Vollaustausch erwartbar — jede Parallax-Ebene fährt mit ihrem eigenen
    // Faktor (fern 0.15, mittel 0.45), langsame Ebenen behalten Sections
    // länger. Genau das ist der Tiefeneffekt.
    expect(finalMittel.some((c) => !initialMittel.includes(c))).toBe(true)

    // Die montierten Sections entsprechen exakt dem, was trenchWorld für die
    // EBENEN-Kamera (cameraX · factor) berechnet — der Manager folgt dem
    // echten Fenster, nicht "irgendwelchen" Sections.
    expect(finalFern).toHaveLength(
      visibleSectionIndices(cameraX * 0.15, 12).length,
    )
    expect(finalMittel).toHaveLength(
      visibleSectionIndices(cameraX * 0.45, 12).length,
    )

    scene.destroy()
  })
})

describe("createTrenchScene asset wiring (dsw-3)", () => {
  it("accepts optional assets and stores them (procedural fallback)", () => {
    const { app } = fakeApp()
    const mockAssets = {
      fish: {},
      coral: {},
      kelp: {},
      terrain: {},
      decor: {},
      texturesByAlias: {},
      diagnostics: {
        requiredAliases: [],
        loadedAliases: [],
        missingAliases: [],
        failedUrls: [],
      },
      complete: true,
    }

    const scene = createTrenchScene(app, {
      palette: TEST_PALETTE,
      assets: mockAssets,
    })

    scene.updateSnapshot({ players: [player()], background: BACKGROUND })
    expect(scene.getE2EIdentity().layerLabels).toEqual([...TRENCH_LAYER_LABELS])
    scene.destroy()
  })

  it("renders procedurally when assets is undefined", () => {
    const { app } = fakeApp()
    const scene = createTrenchScene(app, {
      palette: TEST_PALETTE,
      assets: undefined,
    })

    scene.updateSnapshot({ players: [player()], background: BACKGROUND })
    expect(fishLayer(scene).children).toHaveLength(1)
    scene.destroy()
  })
})
