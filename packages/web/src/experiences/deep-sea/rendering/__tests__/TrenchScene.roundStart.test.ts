// @vitest-environment node
/**
 * Round-start flank — `phase: "question"` after a prior phase fires the
 * round-start path. First snapshot and repeated `question` snapshots stay
 * idle. Asserted via public API only (no throw + revision increment).
 */
import { describe, it, expect } from "vitest"
import { Container } from "pixi.js"

import type { DeepSeaPlayerState, DeepSeaBackground } from "@razzoozle/common/types/game/experience"

import {
  createTrenchScene,
  type TrenchPixiApplicationHandle,
  type TrenchSceneSnapshot,
} from "../TrenchScene"

class FakeTrenchPixiApp implements TrenchPixiApplicationHandle {
  readonly renderer = { width: 1920, height: 1080 }
  readonly stage = new Container()
  readonly ticker = { add: () => {}, remove: () => {} }
}

const mockBackground: DeepSeaBackground = { seed: "test-seed", recipeVersion: 1 }

const MOCK_PALETTE = {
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
    { playerId: "p1", name: "Player 1", progress: 50, lastCorrect: true, answered: true, score: 0, streak: 3, rank: 1 },
    { playerId: "p2", name: "Player 2", progress: 30, lastCorrect: true, answered: true, score: 0, streak: 0, rank: 2 },
  ]
}

function snapshot(phase: string): TrenchSceneSnapshot {
  return { players: players(), background: mockBackground, phase }
}

function makeScene(reducedMotion: boolean) {
  return createTrenchScene(new FakeTrenchPixiApp(), {
    palette: MOCK_PALETTE,
    reducedMotion,
  })
}

describe("TrenchScene — round-start flank", () => {
  it("first question snapshot does not throw and revision stays consistent", () => {
    const scene = makeScene(false)
    expect(scene.getE2EIdentity().revision).toBe(0)
    expect(() => scene.updateSnapshot(snapshot("question"))).not.toThrow()
    expect(scene.getE2EIdentity().revision).toBe(1)
    scene.destroy()
  })

  it("resolution → question does not throw (reducedMotion false)", () => {
    const scene = makeScene(false)
    scene.updateSnapshot(snapshot("resolution"))
    const before = scene.getE2EIdentity().revision
    expect(() => scene.updateSnapshot(snapshot("question"))).not.toThrow()
    expect(scene.getE2EIdentity().revision).toBe(before + 1)
    scene.destroy()
  })

  it("repeated question snapshots stay idempotent", () => {
    const scene = makeScene(false)
    scene.updateSnapshot(snapshot("resolution"))
    scene.updateSnapshot(snapshot("question"))
    const afterEdge = scene.getE2EIdentity().revision
    expect(() => {
      scene.updateSnapshot(snapshot("question"))
      scene.updateSnapshot(snapshot("question"))
    }).not.toThrow()
    expect(scene.getE2EIdentity().revision).toBe(afterEdge + 2)
    scene.destroy()
  })

  it("reducedMotion:true does not throw on the question edge", () => {
    const scene = makeScene(true)
    scene.updateSnapshot(snapshot("resolution"))
    expect(() => scene.updateSnapshot(snapshot("question"))).not.toThrow()
    expect(scene.getE2EIdentity().revision).toBe(2)
    scene.destroy()
  })
})
