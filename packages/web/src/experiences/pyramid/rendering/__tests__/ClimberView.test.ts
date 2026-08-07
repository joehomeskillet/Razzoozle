/**
 * ClimberView — sprite-with-fallback + team base marker + pose frame switch
 * (pyr-p5-d, revised pyrpol-2 — `docs/design/pyramid-polish-spec.md` §5).
 * Without sheet textures the Graphics placeholder stays (tests green sans assets).
 */

import { describe, it, expect } from "vitest"
import { Container, Graphics, Sprite, Text, Texture } from "pixi.js"

import { ClimberView } from "../ClimberView"
import {
  CLIMBER_POSE_FRAME_MAP,
  FIGURE_SHEET_FRAMES,
  createClimberPoseTexture,
} from "../../assets/climber-figure-aliases"

const TEAM_RED = 0xdc2626
const TEAM_BLUE = 0x2563eb
const INK = 0x2b1a12
const NO_TINT = 0xffffff

function findByLabel(root: Container, label: string): Container | undefined {
  return root.children.find((c) => c.label === label) as Container | undefined
}

describe("ClimberView", () => {
  it("builds contract children: shadow, team-base, figure, label, symbol, marker", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
    })

    expect(findByLabel(view.root, "climber-shadow")).toBeInstanceOf(Graphics)
    expect(findByLabel(view.root, "climber-team-base")).toBeInstanceOf(Graphics)
    expect(findByLabel(view.root, "climber-figure")).toBeDefined()
    expect(findByLabel(view.root, "climber-label")).toBeDefined()
    expect(findByLabel(view.root, "climber-symbol")).toBeInstanceOf(Graphics)
    expect(findByLabel(view.root, "climber-marker")).toBeDefined()

    const label = findByLabel(view.root, "climber-label") as Text
    expect(label.text).toBe("Team A")

    const teamBase = findByLabel(view.root, "climber-team-base") as Graphics
    expect(teamBase.fillStyle.color).toBe(TEAM_RED)

    const marker = findByLabel(view.root, "climber-marker")!
    expect(marker.visible).toBe(false)

    view.destroy()
  })

  it("keeps Graphics placeholder when no sheet textures are loaded", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const body = figure.children.find((c) => c.label === "climber-body")
    const head = figure.children.find((c) => c.label === "climber-head")
    const sprite = figure.children.find((c) => c.label === "climber-sprite")

    expect(body).toBeInstanceOf(Graphics)
    expect(head).toBeInstanceOf(Graphics)
    expect(body!.visible).toBe(true)
    expect(head!.visible).toBe(true)
    expect(sprite).toBeUndefined()

    view.destroy()
  })

  it("shows untinted sprite (white-keyed, team color on the base) and hides placeholder", () => {
    const sheet = new Texture({ source: Texture.WHITE.source })
    const view = new ClimberView({
      teamTint: TEAM_BLUE,
      teamName: "Team B",
      teamSymbol: "●",
      ink: INK,
      sheets: {
        figur_climber_pose: sheet,
        figur_chief_dancer: sheet,
        figur_rain_dancer: sheet,
      },
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const body = figure.children.find((c) => c.label === "climber-body")!
    const head = figure.children.find((c) => c.label === "climber-head")!
    const sprite = figure.children.find((c) => c.label === "climber-sprite") as Sprite
    const teamBase = findByLabel(view.root, "climber-team-base") as Graphics

    expect(sprite).toBeInstanceOf(Sprite)
    // Never a full-figure tint (Design §5) — team color lives on the base.
    expect(sprite.tint).toBe(NO_TINT)
    expect(sprite.visible).toBe(true)
    expect(sprite.height).toBe(44)
    expect(body.visible).toBe(false)
    expect(head.visible).toBe(false)
    expect(teamBase.fillStyle.color).toBe(TEAM_BLUE)

    view.destroy()
  })

  it("setPose switches pose without owning a state machine (caller-driven)", () => {
    const sheet = new Texture({ source: Texture.WHITE.source })
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets: {
        figur_climber_pose: sheet,
        figur_chief_dancer: sheet,
        figur_rain_dancer: sheet,
      },
    })

    expect(view.getPose()).toBe("idle")
    view.setPose("climb")
    expect(view.getPose()).toBe("climb")
    view.setPose("cheer")
    expect(view.getPose()).toBe("cheer")
    view.setPose("rest")
    expect(view.getPose()).toBe("rest")

    view.destroy()
  })

  it("setTeamTint updates the team base fill, never the sprite (team-* channel, never palette)", () => {
    const sheet = new Texture({ source: Texture.WHITE.source })
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets: {
        figur_climber_pose: sheet,
        figur_chief_dancer: sheet,
        figur_rain_dancer: sheet,
      },
    })

    view.setTeamTint(TEAM_BLUE)
    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find((c) => c.label === "climber-sprite") as Sprite
    const teamBase = findByLabel(view.root, "climber-team-base") as Graphics
    expect(sprite.tint).toBe(NO_TINT)
    expect(teamBase.fillStyle.color).toBe(TEAM_BLUE)

    view.destroy()
  })

  it("setTeamSymbol redraws the vector shape without throwing", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
    })

    const symbol = findByLabel(view.root, "climber-symbol") as Graphics
    expect(() => view.setTeamSymbol("■")).not.toThrow()
    expect(symbol.fillStyle.color).toBe(INK)

    view.destroy()
  })

  it("setMarkerVisible toggles climber-marker", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
    })
    const marker = findByLabel(view.root, "climber-marker")!
    view.setMarkerVisible(true)
    expect(marker.visible).toBe(true)
    view.setMarkerVisible(false)
    expect(marker.visible).toBe(false)
    view.destroy()
  })

  it("setLabel updates team name text (a11y beyond color)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
    })
    view.setLabel("Red Rangers")
    const label = findByLabel(view.root, "climber-label") as Text
    expect(label.text).toBe("Red Rangers")
    view.destroy()
  })
})

describe("climber-figure-aliases (frame-map.md verbatim)", () => {
  it("maps every ClimberPose to a frame-map region (no PNG re-crop)", () => {
    const poses = ["idle", "ready", "climb", "rest", "cheer", "final"] as const
    for (const pose of poses) {
      const ref = CLIMBER_POSE_FRAME_MAP[pose]
      expect(ref.alias).toMatch(/^figur_/)
      expect(ref.frame.w).toBeGreaterThan(0)
      expect(ref.frame.h).toBeGreaterThan(0)
    }
    expect(CLIMBER_POSE_FRAME_MAP.idle.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_climber_pose.left,
    )
    expect(CLIMBER_POSE_FRAME_MAP.climb.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_climber_pose.right,
    )
    expect(CLIMBER_POSE_FRAME_MAP.rest.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_rain_dancer.main,
    )
    expect(CLIMBER_POSE_FRAME_MAP.cheer.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_chief_dancer.light,
    )
  })

  it("createClimberPoseTexture builds a Pixi Rectangle frame on the sheet source", () => {
    const sheet = new Texture({ source: Texture.WHITE.source })
    const frame = FIGURE_SHEET_FRAMES.figur_climber_pose.left
    const tex = createClimberPoseTexture(sheet, frame)
    expect(tex.frame.x).toBe(frame.x)
    expect(tex.frame.y).toBe(frame.y)
    expect(tex.frame.width).toBe(frame.w)
    expect(tex.frame.height).toBe(frame.h)
    expect(tex.source).toBe(sheet.source)
  })
})
