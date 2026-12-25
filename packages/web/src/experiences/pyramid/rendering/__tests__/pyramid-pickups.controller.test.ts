import { describe, it, expect, beforeEach, vi } from "vitest"
import { Container, Texture, TextureSource } from "pixi.js"

import { createPickupsController } from "../pyramid-pickups.controller"
import {
  laneXForTeamSlot,
  terraceYForStep,
  backdropLaneXForStep,
  backdropTerraceYForStep,
} from "../stepMath"
import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"
import type { SeededRandom } from "../../../_core/random"
import type { PyramidPalette } from "../pyramidPalette"

const createMockRandom = (): SeededRandom => ({
  next: vi.fn(() => 0.5),
  range: vi.fn((min: number, max: number) => (min + max) / 2),
  rangeInt: vi.fn((min: number, max: number) => Math.floor((min + max) / 2)),
  signed: vi.fn(() => 1),
  state: 1,
})

const createMockPalette = (): PyramidPalette => ({
  sky: 0x1b2a4a,
  skyHorizon: 0x3d5a80,
  sun: 0xffd166,
  stone: 0xc9a227,
  stoneShade: 0x8d6e2f,
  stoneDeep: 0x5a5a5a,
  jungleFar: 0x0d1a0d,
  jungleMid: 0x1a3a1a,
  jungleNear: 0x1b5e20,
  gold: 0xd4af37,
  jade: 0x2a7a5f,
  torch: 0xff7b3d,
  glyph: 0x7fd1ae,
  ink: 0x000000,
})

const itemSpawns = [
  { itemId: "skip", step: 2, slotIndex: 0, spawnSeq: 4 },
  { itemId: "push-down", step: 5, slotIndex: 1, spawnSeq: 0 },
  { itemId: "skip", step: 8, slotIndex: 2, spawnSeq: 0 },
] as const
const nextSpawns = [{ ...itemSpawns[0], step: 6, spawnSeq: 5 }, itemSpawns[1], itemSpawns[2]]

const PICKUP_LABELS = [
  "pickup-icon-skip-0",
  "pickup-icon-push-down-1",
  "pickup-icon-skip-2",
] as const

function team(
  teamId: string,
  step: number,
  rank: number,
): PyramidTeamState {
  return {
    teamId,
    name: teamId,
    rank,
    score: 0,
    step,
    delta: 0,
    answeredCount: 0,
    memberCount: 1,
  }
}

function pickupSprites(container: Container) {
  return container.children.filter(
    (child) =>
      typeof child.label === "string" && child.label.startsWith("pickup-icon-"),
  )
}

function requirePickup(container: Container, label: string) {
  const sprite = container.children.find((child) => child.label === label)
  expect(sprite, `missing ${label}`).toBeTruthy()
  return sprite!
}

describe("pyramid-pickups.controller", () => {
  let container: Container
  let palette: PyramidPalette
  let random: SeededRandom

  beforeEach(() => {
    container = new Container()
    palette = createMockPalette()
    random = createMockRandom()
  })

  it("should create a controller with valid options", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    expect(typeof controller.update).toBe("function")
    expect(typeof controller.destroy).toBe("function")
    expect(pickupSprites(container)).toHaveLength(0)
  })

  it("should initialize pickups on first update", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    const teamStates: PyramidTeamState[] = [team("team-1", 0, 0)]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount: 10,
      useBackdropStepMath: false,
    })

    const sprites = pickupSprites(container)
    expect(sprites).toHaveLength(3)
    expect(sprites.map((s) => s.label)).toEqual([...PICKUP_LABELS])
    for (const sprite of sprites) {
      expect(sprite.visible).toBe(true)
    }
  })

  it("keeps 64px textures at 32px while idle, then scales the collection pop", async () => {
    vi.resetModules()
    const { createPickupsController: createWithEmptyCache } = await import("../pyramid-pickups.controller")
    const texture = new Texture({ source: new TextureSource({ width: 64, height: 64 }) })
    const from = vi.spyOn(Texture, "from").mockReturnValue(texture)
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) })
    vi.stubGlobal("Image", class {
      naturalWidth = 64
      naturalHeight = 64
      onload?: () => void
      set src(_url: string) { queueMicrotask(() => this.onload?.()) }
    })
    const options = { itemSpawns, deltaMs: 16, teamStates: [team("team-1", 0, 0)], stepCount: 10,
      useBackdropStepMath: false }
    const controller = createWithEmptyCache({ container, palette, reducedMotion: false, random })
    try {
      controller.update(options)
      await vi.waitFor(() => expect(from).toHaveBeenCalledTimes(2))
      controller.update(options)
      const pickup = requirePickup(container, PICKUP_LABELS[0])
      expect(pickup.width).toBe(32)
      expect(pickup.height).toBe(32)

      controller.update({ ...options, itemSpawns: nextSpawns, teamStates: [team("team-1", 2, 1)] })
      expect(pickup.width).toBeGreaterThan(32)
      expect(pickup.width).toBeLessThan(45)

      const nextContainer = new Container()
      const next = createWithEmptyCache({ container: nextContainer, palette, reducedMotion: false, random })
      next.update(options)
      expect(requirePickup(nextContainer, PICKUP_LABELS[0]).width).toBe(32)
      next.destroy()
      expect(texture.destroyed).toBe(false)
    } finally {
      controller.destroy()
      from.mockRestore()
      vi.unstubAllGlobals()
      texture.destroy(true)
    }
  })

  it("should not initialize pickups when the team snapshot is empty", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates: [],
      stepCount: 10,
      useBackdropStepMath: false,
    })

    expect(pickupSprites(container)).toHaveLength(0)
  })

  it("should place pickups at deterministic terrace positions", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    const stepCount = 10
    const teamStates: PyramidTeamState[] = [team("team-1", 0, 0)]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount,
      useBackdropStepMath: false,
    })

    expect(requirePickup(container, PICKUP_LABELS[0]).y).toBeCloseTo(
      terraceYForStep(2, stepCount),
    )
    expect(requirePickup(container, PICKUP_LABELS[1]).y).toBeCloseTo(
      terraceYForStep(5, stepCount),
    )
    expect(requirePickup(container, PICKUP_LABELS[2]).y).toBeCloseTo(
      terraceYForStep(8, stepCount),
    )
  })

  it("should place pickups at distributed lane positions", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    const teamCount = 4
    const teamStates: PyramidTeamState[] = [
      team("team-1", 0, 0),
      team("team-2", 0, 1),
      team("team-3", 0, 2),
      team("team-4", 0, 3),
    ]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount: 10,
      useBackdropStepMath: false,
    })

    const x0 = requirePickup(container, PICKUP_LABELS[0]).x
    const x1 = requirePickup(container, PICKUP_LABELS[1]).x
    const x2 = requirePickup(container, PICKUP_LABELS[2]).x

    expect(x0).toBeCloseTo(laneXForTeamSlot(0, teamCount))
    expect(x1).toBeCloseTo(laneXForTeamSlot(1, teamCount))
    expect(x2).toBeCloseTo(laneXForTeamSlot(2, teamCount))
    expect(x0).toBeLessThan(x1)
    expect(x1).toBeLessThan(x2)
  })

  it("waits for the next generation and landing before playing the pop", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    const stepCount = 10
    const pickupStep = 2
    const teamStates: PyramidTeamState[] = [team("team-1", 0, 0)]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount,
      useBackdropStepMath: false,
    })

    const collected = requirePickup(container, PICKUP_LABELS[0])
    const untouched = requirePickup(container, PICKUP_LABELS[1])
    expect(collected.visible).toBe(true)
    expect(untouched.visible).toBe(true)

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates: [team("team-1", pickupStep, 0)],
      stepCount,
      useBackdropStepMath: false,
    })

    expect(collected.visible).toBe(true)
    expect(collected.alpha).toBe(1)
    const changed = { itemSpawns: nextSpawns, deltaMs: 16, teamStates, stepCount, useBackdropStepMath: false }
    controller.update({ ...changed, moving: true })
    expect(collected.alpha).toBe(1)
    controller.update(changed)
    expect(collected.alpha).toBeLessThan(1)
    expect(collected.scale.x).toBeGreaterThan(1)
    expect(untouched.visible).toBe(true)
    expect(untouched.alpha).toBe(1)

    // update() clamps deltaMs to 50ms, so 300ms pop needs several ticks.
    for (let i = 0; i < 8; i += 1) {
      controller.update({
        itemSpawns: nextSpawns,
        deltaMs: 50,
        teamStates: [team("team-1", pickupStep, 0)],
        stepCount,
        useBackdropStepMath: false,
      })
    }

    expect(collected.destroyed).toBe(true)
    expect(requirePickup(container, PICKUP_LABELS[0]).y).toBeCloseTo(terraceYForStep(6, stepCount))
    expect(untouched.visible).toBe(true)
  })

  it("does not invent grants on a reconnect", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    const stepCount = 10
    const teamStates: PyramidTeamState[] = [
      team("team-1", 2, 0),
      team("team-2", 0, 1),
      team("team-3", 8, 2),
      team("team-4", 5, 3),
    ]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount,
      useBackdropStepMath: false,
    })

    const first = requirePickup(container, PICKUP_LABELS[0])
    const second = requirePickup(container, PICKUP_LABELS[1])
    const third = requirePickup(container, PICKUP_LABELS[2])

    // Team 1 (slot 0, step 2) collects pickup 0; team 3 (slot 2, step 8) collects pickup 2.
    // Team 4 sits on step 5 in slot 3, so pickup 1 (slot 1, step 5) stays idle.
    expect(first.alpha).toBe(1)
    expect(third.alpha).toBe(1)
    expect(second.alpha).toBe(1)
    expect(second.visible).toBe(true)
  })

  it("should handle reduced motion gracefully", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: true,
      random,
    })

    const teamStates: PyramidTeamState[] = [team("team-1", 0, 0)]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount: 10,
      useBackdropStepMath: false,
    })

    const sprites = pickupSprites(container)
    expect(sprites).toHaveLength(3)
    for (const sprite of sprites) {
      expect(sprite.visible).toBe(true)
    }
  })

  it("should clean up resources on destroy", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    const teamStates: PyramidTeamState[] = [team("team-1", 0, 0)]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount: 10,
      useBackdropStepMath: false,
    })

    expect(pickupSprites(container)).toHaveLength(3)
    controller.destroy()
    expect(pickupSprites(container)).toHaveLength(0)
    expect(container.children).toHaveLength(0)
  })

  it("should support backdrop step math positioning", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    const stepCount = 10
    const teamCount = 1
    const teamStates: PyramidTeamState[] = [team("team-1", 0, 0)]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount,
      useBackdropStepMath: true,
    })

    expect(requirePickup(container, PICKUP_LABELS[0]).x).toBeCloseTo(
      backdropLaneXForStep(2, stepCount, 0, teamCount),
    )
    expect(requirePickup(container, PICKUP_LABELS[0]).y).toBeCloseTo(
      backdropTerraceYForStep(2, stepCount),
    )
    expect(requirePickup(container, PICKUP_LABELS[1]).x).toBeCloseTo(
      backdropLaneXForStep(5, stepCount, 0, teamCount),
    )
    expect(requirePickup(container, PICKUP_LABELS[1]).y).toBeCloseTo(
      backdropTerraceYForStep(5, stepCount),
    )
    expect(requirePickup(container, PICKUP_LABELS[2]).x).toBeCloseTo(
      backdropLaneXForStep(8, stepCount, 0, teamCount),
    )
    expect(requirePickup(container, PICKUP_LABELS[2]).y).toBeCloseTo(
      backdropTerraceYForStep(8, stepCount),
    )
  })

  it("should handle stepCount changes", () => {
    const controller = createPickupsController({
      container,
      palette,
      reducedMotion: false,
      random,
    })

    const teamStates: PyramidTeamState[] = [team("team-1", 0, 0)]

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount: 10,
      useBackdropStepMath: false,
    })

    const firstY = requirePickup(container, PICKUP_LABELS[0]).y
    expect(firstY).toBeCloseTo(terraceYForStep(2, 10))

    controller.update({
      itemSpawns,
      deltaMs: 16,
      teamStates,
      stepCount: 15,
      useBackdropStepMath: false,
    })

    // Slots are created once; positions stay on the first stepCount.
    expect(pickupSprites(container)).toHaveLength(3)
    expect(requirePickup(container, PICKUP_LABELS[0]).y).toBeCloseTo(terraceYForStep(2, 15))
    expect(requirePickup(container, PICKUP_LABELS[0]).visible).toBe(true)
  })
})
