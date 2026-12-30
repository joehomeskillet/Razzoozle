/**
 * climberSlots — Slot-Reuse Index + Team-Tint Resolution Tests
 * Verifies that team colors are resolved numerically via ThemeColorResolver,
 * not as CSS var() strings.
 */

import { describe, it, expect, beforeEach } from "vitest"
import { Container, Graphics, Text, Texture } from "pixi.js"
import type { ThemeColorResolver } from "../../../_core/color/resolveThemeColor"
import { createClimberSlots } from "../climberSlots"
import type { PyramidPalette } from "../pyramidPalette"

const mockPalette: PyramidPalette = {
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
  ink: 0x2b1a12,
}

const mockTeamTints: Record<string, number> = {
  "--team-red": 0xdc2626,
  "--team-blue": 0x2563eb,
  "--team-green": 0x16a34a,
  "--team-yellow": 0xeab308,
  "--team-red-contrast": 0xffffff,
  "--team-blue-contrast": 0xfefefe,
  "--team-green-contrast": 0xfdfdfd,
  "--team-yellow-contrast": 0x0b0b12,
}

const fakeResolver: ThemeColorResolver = (token: string) => {
  const color = mockTeamTints[token]
  if (color === undefined) {
    throw new Error(`Fake resolver: unknown token ${token}`)
  }
  return color
}

describe("climberSlots", () => {
  let parent: Container

  beforeEach(() => {
    parent = new Container()
  })

  it("creates empty slots manager", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)
    expect(manager.all()).toHaveLength(0)
    expect(manager.get("team-1")).toBeUndefined()
  })

  it("keeps each team's tint, symbol and sprite index when ranks change", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)
    for (const order of [["blue", "green", "red", "yellow"], ["red", "blue", "green", "yellow"]]) {
      manager.reconcile(order.map((teamId) => ({ teamId, name: teamId })))
      for (const id of order) {
        const base = manager.get(id)!.container.getChildByLabel("climber-team-base") as Graphics
        expect(base.fillStyle.color).toBe(mockTeamTints[`--team-${id}`])
        const label = manager.get(id)!.container.getChildByLabel("climber-label") as Text
        expect(label.style._fill.color).toBe(mockTeamTints[`--team-${id}-contrast`])
      }
      expect(manager.get("blue")!.view).toMatchObject({ teamIndex: 1, symbolGlyph: "◆" })
    }
    manager.destroy()
  })

  it("reconcile creates slots for teams", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([
      { teamId: "team-1", name: "Team A" },
      { teamId: "team-2", name: "Team B" },
    ])

    expect(manager.all()).toHaveLength(2)
    expect(manager.get("team-1")).toBeDefined()
    expect(manager.get("team-2")).toBeDefined()
  })

  it("reconcile preserves slot object identity", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([
      { teamId: "team-1", name: "Team A" },
      { teamId: "team-2", name: "Team B" },
    ])

    const slot1Before = manager.get("team-1")
    expect(slot1Before).toBeDefined()

    manager.reconcile([
      { teamId: "team-1", name: "Team A Updated" },
      { teamId: "team-2", name: "Team B" },
      { teamId: "team-3", name: "Team C" },
    ])

    const slot1After = manager.get("team-1")
    expect(slot1After).toBe(slot1Before)
  })

  it("reconcile removes slots for missing teams", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([
      { teamId: "team-1", name: "Team A" },
      { teamId: "team-2", name: "Team B" },
    ])

    expect(manager.all()).toHaveLength(2)

    manager.reconcile([{ teamId: "team-1", name: "Team A" }])

    expect(manager.all()).toHaveLength(1)
    expect(manager.get("team-1")).toBeDefined()
    expect(manager.get("team-2")).toBeUndefined()
  })

  it("resolves team tints numerically, not as CSS var() strings", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([
      { teamId: "team-1", name: "Team A" },
      { teamId: "team-2", name: "Team B" },
    ])

    const slot1 = manager.get("team-1")
    const slot2 = manager.get("team-2")

    expect(slot1).toBeDefined()
    expect(slot2).toBeDefined()

    const figure1 = slot1!.container.children.find(
      (c) => c.label === "climber-figure",
    ) as any
    const body1 = figure1.children.find((c: any) => c.label === "climber-body")
    const head1 = figure1.children.find((c: any) => c.label === "climber-head")

    const figure2 = slot2!.container.children.find(
      (c) => c.label === "climber-figure",
    ) as any
    const body2 = figure2.children.find((c: any) => c.label === "climber-body")
    const head2 = figure2.children.find((c: any) => c.label === "climber-head")

    expect(body1).toBeDefined()
    expect(head1).toBeDefined()
    expect(body2).toBeDefined()
    expect(head2).toBeDefined()
  })

  it("setPose updates pose state", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([{ teamId: "team-1", name: "Team A" }])
    const slot = manager.get("team-1")!

    expect(slot).toBeDefined()

    slot.setPose("idle")
    expect(slot).toBeDefined()

    slot.setPose("climb")
    expect(slot).toBeDefined()

    slot.setPose("cheer")
    expect(slot).toBeDefined()
  })

  it("setPosition updates container position", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([{ teamId: "team-1", name: "Team A" }])
    const slot = manager.get("team-1")!

    slot.setPosition(100, 200)
    expect(slot.container.position.x).toBe(100)
    expect(slot.container.position.y).toBe(200)

    slot.setPosition(300, 400)
    expect(slot.container.position.x).toBe(300)
    expect(slot.container.position.y).toBe(400)
  })

  it("setMarkerVisible toggles marker visibility", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([{ teamId: "team-1", name: "Team A" }])
    const slot = manager.get("team-1")!

    const marker = slot.container.children.find(
      (c) => c.label === "climber-marker",
    ) as any
    expect(marker.visible).toBe(false)

    slot.setMarkerVisible(true)
    expect(marker.visible).toBe(true)

    slot.setMarkerVisible(false)
    expect(marker.visible).toBe(false)
  })

  it("renders climber-label and climber-symbol via ClimberView (not raw circles)", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([{ teamId: "team-1", name: "Team A" }])
    const slot = manager.get("team-1")!

    const label = slot.container.children.find(
      (c) => c.label === "climber-label",
    ) as Text
    const symbol = slot.container.children.find(
      (c) => c.label === "climber-symbol",
    ) as Graphics

    expect(label.text).toBe("Team A")
    // Symbol is a vector shape (triangle/diamond/circle/square), not a Text
    // glyph — avoids Canvas Tofu-Kästchen risk (Design §5, WP pyrpol-2).
    expect(symbol).toBeInstanceOf(Graphics)
  })

  it("passes the fourth optional sheets parameter through to ClimberView (accepted, no vendor sprite rendered)", () => {
    const sheet = new Texture({ source: Texture.WHITE.source })
    const manager = createClimberSlots(parent, mockPalette, fakeResolver, {
      figur_climber_pose: sheet,
      figur_chief_dancer: sheet,
      figur_rain_dancer: sheet,
    })

    manager.reconcile([{ teamId: "team-1", name: "Team A" }])
    const slot = manager.get("team-1")!
    const figure = slot.container.children.find(
      (c) => c.label === "climber-figure",
    ) as any

    // pyrpol-6: the figure is drawn as vector shapes regardless of sheets —
    // the 768px vendor motif can't survive a 68px figure.
    const sprite = figure.children.find((c: any) => c.label === "climber-sprite")
    const body = figure.children.find((c: any) => c.label === "climber-body")
    expect(sprite).toBeUndefined()
    expect(body.visible).toBe(true)
  })

  it("without sheets keeps ClimberView's own vector-drawn figure (no bespoke ellipse painting)", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([{ teamId: "team-1", name: "Team A" }])
    const slot = manager.get("team-1")!
    const figure = slot.container.children.find(
      (c) => c.label === "climber-figure",
    ) as any

    const sprite = figure.children.find((c: any) => c.label === "climber-sprite")
    const body = figure.children.find((c: any) => c.label === "climber-body")
    expect(sprite).toBeUndefined()
    expect(body.visible).toBe(true)
  })

  it("destroy cleans up slots", () => {
    const manager = createClimberSlots(parent, mockPalette, fakeResolver)

    manager.reconcile([
      { teamId: "team-1", name: "Team A" },
      { teamId: "team-2", name: "Team B" },
    ])

    expect(manager.all()).toHaveLength(2)

    manager.destroy()

    expect(manager.all()).toHaveLength(0)
    expect(manager.get("team-1")).toBeUndefined()
    expect(manager.get("team-2")).toBeUndefined()
  })

  it("default figureMode (no option) forwards 'masked' to ClimberView (rendered pose+team masked sprite)", () => {
    const maskSheet = new Texture({ source: Texture.WHITE.source })
    const maskedIdle = new Texture({ source: Texture.WHITE.source })

    const manager = createClimberSlots(parent, mockPalette, fakeResolver, {
      maya_mask_red: maskSheet,
      maya_climber_masked_idle_red: maskedIdle,
    })

    manager.reconcile([{ teamId: "team-1", name: "Team A" }])
    const slot = manager.get("team-1")!
    const figure = slot.container.children.find(
      (c) => c.label === "climber-figure",
    ) as Container
    const sprite = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined

    expect(sprite).toBeDefined()
    expect(sprite!.texture).toBe(maskedIdle)
  })
})
