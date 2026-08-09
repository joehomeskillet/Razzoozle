/**
 * RED Tests for ClimberView — Figure Mode & Aura Ring Changes
 *
 * ÄNDERUNG 1: Default figureMode should be 'masked' (not 'mask').
 * ÄNDERUNG 2: Aura ring uses gold idiom (torch→gold→sun strokes), no teamTint.
 *
 * These tests are RED until the parallel implementation lane completes
 * the corresponding changes to ClimberView.ts.
 */

import { describe, it, expect, vi } from "vitest"
import { Container, Graphics, Text, Texture } from "pixi.js"

import { ClimberView, POSE_CONFIG } from "../ClimberView"
import {
  getMayaMaskedSpriteAlias,
  getMayaMaskAlias,
} from "../../assets/climber-figure-aliases"
import type { PyramidPalette } from "../pyramidPalette"

const TEAM_RED = 0xdc2626
const TEAM_BLUE = 0x2563eb
const INK = 0x2b1a12

const PALETTE: PyramidPalette = {
  sky: 0x7fd4c5,
  skyHorizon: 0xcfe8b5,
  sun: 0xffd166,
  stone: 0xd9a15b,
  stoneShade: 0xb0763a,
  stoneDeep: 0x8a5527,
  jungleFar: 0x2e6f4e,
  jungleMid: 0x3f8a5a,
  jungleNear: 0x256242,
  gold: 0xe9b949,
  jade: 0x57c4a3,
  torch: 0xff7b3d,
  glyph: 0x7a4a2b,
}

function findByLabel(root: Container, label: string): Container | undefined {
  return root.children.find((c) => c.label === label) as Container | undefined
}

describe("ClimberView RED Tests — ÄNDERUNG 1: Default figureMode='masked'", () => {
  it("without explicit figureMode, uses masked-sprite texture (not mask sprite)", () => {
    const sheets = {
      maya_climber_masked_idle_red: new Texture({ source: Texture.WHITE.source }),
      maya_mask_red: new Texture({ source: Texture.WHITE.source }),
    }

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets,
      teamIndex: 0,
      // No figureMode specified — should default to 'masked', not 'mask'
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined

    // Must be the masked sprite (maya-climber-masked-idle-red), not the mask sprite
    expect(sprite).toBeDefined()
    expect(sprite!.texture).toBe(sheets.maya_climber_masked_idle_red)

    view.destroy()
  })

  it("figureMode='mask' explicitly renders pure mask sprite (pose-independent)", () => {
    const sheets = {
      maya_climber_masked_idle_red: new Texture({ source: Texture.WHITE.source }),
      maya_mask_red: new Texture({ source: Texture.WHITE.source }),
    }

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets,
      teamIndex: 0,
      figureMode: "mask",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined

    // Must be the mask sprite (maya-mask-red), not the masked sprite
    expect(sprite).toBeDefined()
    expect(sprite!.texture).toBe(sheets.maya_mask_red)

    view.destroy()
  })

  it("figureMode='vector' forces vector rendering regardless of sheets", () => {
    const sheets = {
      maya_climber_masked_idle_red: new Texture({ source: Texture.WHITE.source }),
      maya_mask_red: new Texture({ source: Texture.WHITE.source }),
    }

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets,
      teamIndex: 0,
      figureMode: "vector",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find((c) => c.label === "climber-sprite")
    const body = figure.children.find(
      (c) => c.label === "climber-body",
    ) as Graphics

    expect(sprite).toBeUndefined()
    expect(body).toBeDefined()
    expect(body.visible).toBe(true)
    expect(body.fillStyle.color).toBe(TEAM_RED)

    view.destroy()
  })

  it("figureMode='sprite' uses pose+team whole-body sprite path", () => {
    const sheets = {
      maya_climber_idle_red: new Texture({ source: Texture.WHITE.source }),
    }

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets,
      teamIndex: 0,
      figureMode: "sprite",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined

    expect(sprite).toBeDefined()
    expect(sprite!.texture).toBe(sheets.maya_climber_idle_red)

    view.destroy()
  })

  it("masked-sprite path: tint remains 0xFFFFFF (no color multiplication)", () => {
    const sheets = {
      maya_climber_masked_idle_red: new Texture({ source: Texture.WHITE.source }),
    }

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets,
      teamIndex: 0,
      figureMode: "masked",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { tint: number } | undefined

    // R11: Pre-colored variant, no tint multiplication
    expect(sprite).toBeDefined()
    expect(sprite!.tint).toBe(0xffffff)

    view.destroy()
  })

  it("sprite and vector paths are mutually exclusive in masked mode", () => {
    const sheets = {
      maya_climber_masked_idle_red: new Texture({ source: Texture.WHITE.source }),
    }

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets,
      teamIndex: 0,
      figureMode: "masked",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find((c) => c.label === "climber-sprite")
    const body = figure.children.find(
      (c) => c.label === "climber-body",
    ) as Graphics
    const head = figure.children.find(
      (c) => c.label === "climber-head",
    ) as Graphics

    // Sprite exists, vector hidden
    expect(sprite).toBeDefined()
    expect(body.visible).toBe(false)
    expect(head.visible).toBe(false)

    view.destroy()
  })
})

describe("ClimberView RED Tests — ÄNDERUNG 2: Gold-Idiom Aura Ring (No Team Tint)", () => {
  it("aura strokes MUST NOT use teamTint color (currently does, so expect RED)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
    })

    // Trigger aura rendering by setting lastRatio
    view.setLastRatio(0.5)
    view.updateTweens(0)

    const aura = findByLabel(view.root, "climber-aura") as Graphics
    expect(aura).toBeDefined()
    expect(aura.visible).toBe(true)

    // Pixi instruction structure: { action, data: { style, path } }
    // Check that the stroke colors DO contain teamTint
    // (This test reveals current broken behavior; RED until fixed)
    const teamTintStrokes = aura.context.instructions.filter(
      (instr: any) =>
        instr.action === "stroke" && instr.data?.style?.color === TEAM_RED,
    )

    // R: Expected — after fix, teamTint should NOT be found
    // CURRENT: Found (1 stroke), so test fails (RED) until implementation
    expect(teamTintStrokes.length).toBe(0)

    view.destroy()
  })

  it("aura has three concentric strokes with correct widths (9.5, 5.5, 2.6)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
    })

    view.setLastRatio(0.5)
    view.updateTweens(0)

    const aura = findByLabel(view.root, "climber-aura") as Graphics
    expect(aura).toBeDefined()

    // Count stroke instructions with expected widths
    const strokeInstructions = aura.context.instructions.filter(
      (instr: any) => instr.action === "stroke",
    )

    // RED: Expect 3 strokes (torch, gold, sun); currently only 1
    expect(strokeInstructions.length).toBeGreaterThanOrEqual(3)

    // Verify that widths roughly match 9.5, 5.5, 2.6 (allowing for minor float variance)
    const expectedWidths = [9.5, 5.5, 2.6]
    const foundWidths = strokeInstructions
      .slice(0, 3)
      .map((instr: any) => instr.data?.style?.width ?? 0)
    foundWidths.forEach((width: number, idx: number) => {
      expect(width).toBeCloseTo(expectedWidths[idx], 0)
    })

    view.destroy()
  })

  it("aura contains glint disc (palette.sun), not team-tinted circle", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
    })

    view.setLastRatio(0.5)
    view.updateTweens(0)

    const aura = findByLabel(view.root, "climber-aura") as Graphics
    expect(aura).toBeDefined()

    // Glint is a filled circle with palette.sun (no teamTint)
    const hasSunFill = aura.context.instructions.some(
      (instr: any) =>
        instr.action === "fill" && instr.data?.style?.color === PALETTE.sun,
    )

    // RED: Expect palette.sun fill for glint; currently none
    expect(hasSunFill).toBe(true)

    // Ensure teamTint does not appear in fill either
    const hasTeamTintFill = aura.context.instructions.some(
      (instr: any) =>
        instr.action === "fill" && instr.data?.style?.color === TEAM_RED,
    )
    expect(hasTeamTintFill).toBe(false)

    view.destroy()
  })

  it("marker (climber-marker) MUST NOT use teamTint stroke (currently does, so expect RED)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
    })

    view.setMarkerVisible(true)
    const marker = findByLabel(view.root, "climber-marker") as Graphics
    expect(marker).toBeDefined()
    expect(marker.visible).toBe(true)

    // R: Marker today uses teamTint stroke; after fix should use gold idiom
    // Current code (ClimberView.ts ~700): stroke({ color: this.teamTint, width: 2.5 })
    // RED: This test finds the teamTint stroke and FAILS (correct behavior)
    const teamTintStrokes = marker.context.instructions.filter(
      (instr: any) =>
        instr.action === "stroke" && instr.data?.style?.color === TEAM_RED,
    )

    // RED: Expected zero after fix; currently found (1 stroke), so fails
    expect(teamTintStrokes.length).toBe(0)

    view.destroy()
  })

  it("aura pulse disables under reducedMotion (alpha stays constant over updates)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
      reducedMotion: true,
    })

    view.setLastRatio(0.5)
    view.setPose("cheer")
    view.updateTweens(0)

    const aura = findByLabel(view.root, "climber-aura") as Graphics
    const alphaAt0 = aura.alpha

    // Update several times to simulate animation frames
    view.updateTweens(100)
    const alphaAt100 = aura.alpha

    view.updateTweens(200)
    const alphaAt200 = aura.alpha

    // Under reducedMotion, alpha should remain constant (no pulse)
    expect(alphaAt0).toBe(alphaAt100)
    expect(alphaAt100).toBe(alphaAt200)
    expect(aura.rotation).toBe(0)
    expect(aura.scale.x).toBe(1)

    view.destroy()
  })

  it("aura alpha pulses between 0.55 and 1.0 during cheer (no reducedMotion)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
      reducedMotion: false,
    })

    view.setPose("cheer")
    view.updateTweens(0)

    const aura = findByLabel(view.root, "climber-aura") as Graphics
    expect(aura.visible).toBe(true)

    // Collect alpha values over a full pulse cycle
    const alphas: number[] = []
    for (let ms = 0; ms <= 800; ms += 100) {
      view.updateTweens(ms)
      alphas.push(aura.alpha)
    }

    // Aura.alpha should range between ~0.55 and 1.0
    const minAlpha = Math.min(...alphas)
    const maxAlpha = Math.max(...alphas)
    expect(minAlpha).toBeGreaterThanOrEqual(0.5)
    expect(maxAlpha).toBeLessThanOrEqual(1.0)

    view.destroy()
  })

  it("aura hidden when lastRatio=undefined and !cheerMode", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
    })

    // Default: no lastRatio, no cheer
    const aura = findByLabel(view.root, "climber-aura") as Graphics
    expect(aura.visible).toBe(false)

    view.destroy()
  })

  it("aura visible when setLastRatio(0.5) even without cheer", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
    })

    view.setLastRatio(0.5)

    const aura = findByLabel(view.root, "climber-aura") as Graphics
    expect(aura.visible).toBe(true)

    view.destroy()
  })

  it("aura visible when cheer mode active (regardless of lastRatio)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
    })

    // No lastRatio, but cheer mode
    view.setPose("cheer")
    view.updateTweens(0)

    const aura = findByLabel(view.root, "climber-aura") as Graphics
    expect(aura.visible).toBe(true)

    view.destroy()
  })

  it("aura hidden when lastRatio transitions undefined (from 0.5)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      palette: PALETTE,
    })

    view.setLastRatio(0.5)
    expect(findByLabel(view.root, "climber-aura")!.visible).toBe(true)

    view.setLastRatio(undefined)
    expect(findByLabel(view.root, "climber-aura")!.visible).toBe(false)

    view.destroy()
  })
})
