/**
 * ClimberView — vector-drawn figure ensemble + team base marker + pose
 * transform (pyr-p5-d, redrawn pyrpol-6 — `docs/design/pyramid-polish-spec.md`
 * §5). The figure is closed team-tinted shapes (head/torso/arms/legs), not a
 * vendor sprite — `sheets` is accepted on the options type for source
 * compatibility with `climberSlots.ts` but no longer consulted.
 */

import { describe, it, expect, vi } from "vitest"
import { Container, Graphics, Sprite, Text, Texture } from "pixi.js"

import { pixiContrastRatio } from "../../../_core/color/contrast"
import { ClimberView, POSE_CONFIG } from "../ClimberView"
import {
  CLIMBER_POSE_FRAME_MAP,
  FIGURE_SHEET_FRAMES,
  createClimberPoseTexture,
  getMayaMaskAlias,
} from "../../assets/climber-figure-aliases"

const TEAM_RED = 0xdc2626
const TEAM_BLUE = 0x2563eb
const INK = 0x2b1a12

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
    expect(label.style.fontSize).toBeGreaterThanOrEqual(20)

    const teamBase = findByLabel(view.root, "climber-team-base") as Graphics
    expect(teamBase.fillStyle.color).toBe(TEAM_RED)

    const marker = findByLabel(view.root, "climber-marker")!
    expect(marker.visible).toBe(false)

    view.destroy()
  })

  it("reads from the last row and lifts what stands above a larger name", () => {
    const view = new ClimberView({ teamTint: TEAM_RED, teamName: "Fuchs", teamSymbol: "▲", ink: INK })
    const label = findByLabel(view.root, "climber-label") as Text
    const above = () => ["climber-symbol", "climber-marker"].map((name) => findByLabel(view.root, name)!.y)
    const plate = () => findByLabel(view.root, "climber-label-plate")!.getLocalBounds().height
    expect(label.style.fontSize).toBeGreaterThanOrEqual(0.0339 * 1080)
    const [symbol, marker] = above()
    const height = plate()
    view.setNameSize(50)
    expect(label.style.fontSize).toBe(50)
    expect(above()[0]).toBeLessThan(symbol!)
    expect(above()[1]).toBeLessThan(marker!)
    expect(plate()).toBeGreaterThan(height)
    view.destroy()
  })

  it("writes the name on a plate in the team colour", () => {
    const view = new ClimberView({ teamTint: TEAM_RED, teamName: "Fuchs", teamSymbol: "▲", ink: INK })
    const label = findByLabel(view.root, "climber-label") as Text
    const plate = findByLabel(view.root, "climber-label-plate") as Graphics
    const LIGHT = 0xffe577
    for (const tint of [TEAM_RED, TEAM_BLUE, LIGHT]) {
      view.setTeamTint(tint)
      expect(plate.fillStyle.color).toBe(tint)
      expect(pixiContrastRatio(label.style._fill.color, tint)).toBeGreaterThanOrEqual(4.5)
    }
    // Under the text, and it grows with the name.
    expect(view.root.getChildIndex(plate)).toBeLessThan(view.root.getChildIndex(label))
    const { width } = plate.getLocalBounds()
    view.setLabel("Murmeltier")
    expect(plate.getLocalBounds().width).toBeGreaterThan(width)
    view.destroy()
  })

  it("shows the name in Rubik once the font is there", async () => {
    const load = vi.fn(async () => [])
    vi.stubGlobal("document", { fonts: { load } })
    const view = new ClimberView({ teamTint: TEAM_RED, teamName: "Fuchs", teamSymbol: "▲", ink: INK })
    const label = findByLabel(view.root, "climber-label") as Text
    expect(label.style.fontFamily).toBe("sans-serif")
    await load.mock.results[0]?.value
    await Promise.resolve()
    expect(load).toHaveBeenCalledWith(expect.stringContaining("Rubik Variable"), "Fuchs")
    expect(label.style.fontFamily).toContain("Rubik Variable")
    view.destroy()
    vi.unstubAllGlobals()
  })

  it("draws the figure as team-tinted head + body shapes, sheets or not (pyrpol-6)", () => {
    const sheet = new Texture({ source: Texture.WHITE.source })
    const withSheets = new ClimberView({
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
    const withoutSheets = new ClimberView({
      teamTint: TEAM_BLUE,
      teamName: "Team B",
      teamSymbol: "●",
      ink: INK,
    })

    for (const view of [withSheets, withoutSheets]) {
      const figure = findByLabel(view.root, "climber-figure")!
      const body = figure.children.find(
        (c) => c.label === "climber-body",
      ) as Graphics
      const head = figure.children.find(
        (c) => c.label === "climber-head",
      ) as Graphics
      const sprite = figure.children.find((c) => c.label === "climber-sprite")

      expect(body).toBeInstanceOf(Graphics)
      expect(head).toBeInstanceOf(Graphics)
      expect(body.visible).toBe(true)
      expect(head.visible).toBe(true)
      expect(body.fillStyle.color).toBe(TEAM_BLUE)
      // No vendor sprite — the 768px vendor motif can't survive a 68px
      // figure (pyrpol-6); the figure is drawn directly instead.
      expect(sprite).toBeUndefined()
      view.destroy()
    }
  })

  it("vector-path geometry lands feet at y=0 and spans FIGURE_DISPLAY_HEIGHT (R4 baseline)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      figureMode: "vector",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const body = figure.children.find(
      (c) => c.label === "climber-body",
    ) as Graphics
    const head = figure.children.find(
      (c) => c.label === "climber-head",
    ) as Graphics

    // body holds torso + arms + legs; legs' bottom edge is the feet baseline.
    const bodyBounds = body.getLocalBounds()
    const headBounds = head.getLocalBounds()

    // Feet on y = 0 (the team base / shadow anchor); the FIGURE_STROKE_WIDTH
    // of 2 inflates getLocalBounds() by 1px on each side, so we accept ±1.
    expect(bodyBounds.y + bodyBounds.height).toBeLessThanOrEqual(1)
    expect(bodyBounds.y + bodyBounds.height).toBeGreaterThanOrEqual(-1)
    // Head reaches the top of the figure box (rounded-circle top edge);
    // 1px stroke overhang above the geometry is accepted.
    expect(headBounds.y).toBeGreaterThanOrEqual(-69)
    expect(headBounds.y).toBeLessThanOrEqual(-68)
    // Head sits above the torso (1px seam overlap + 1px stroke overhang).
    expect(headBounds.y + headBounds.height).toBeLessThanOrEqual(-49)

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

  it("setTeamTint updates both the figure fill and the team base fill (team-* channel, never palette)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
    })

    view.setTeamTint(TEAM_BLUE)
    const figure = findByLabel(view.root, "climber-figure")!
    const body = figure.children.find(
      (c) => c.label === "climber-body",
    ) as Graphics
    const teamBase = findByLabel(view.root, "climber-team-base") as Graphics
    expect(body.fillStyle.color).toBe(TEAM_BLUE)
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

  it("mask figureMode renders the team mask sprite for every teamIndex (pose-independent)", () => {
    const sheets = {
      maya_mask_red: new Texture({ source: Texture.WHITE.source }),
      maya_mask_blue: new Texture({ source: Texture.WHITE.source }),
      maya_mask_green: new Texture({ source: Texture.WHITE.source }),
      maya_mask_yellow: new Texture({ source: Texture.WHITE.source }),
    }

    for (const teamIndex of [0, 1, 2, 3]) {
      const view = new ClimberView({
        teamTint: TEAM_RED,
        teamName: `Team ${teamIndex}`,
        teamSymbol: "▲",
        ink: INK,
        sheets,
        teamIndex,
        figureMode: "mask",
      })

      const figure = findByLabel(view.root, "climber-figure")!
      const sprite = figure.children.find(
        (c) => c.label === "climber-sprite",
      ) as
        | {
            texture: Texture
            height: number
            anchor: { x: number; y: number }
            position: { x: number; y: number }
            tint: number
          }
        | undefined
      expect(sprite).toBeDefined()
      // Pose-independence: same texture across every pose.
      const baselineTexture = sprite!.texture
      view.setPose("climb")
      const afterClimb = figure.children.find(
        (c) => c.label === "climber-sprite",
      ) as { texture: Texture } | undefined
      expect(afterClimb?.texture).toBe(baselineTexture)
      view.setPose("final")
      const afterFinal = figure.children.find(
        (c) => c.label === "climber-sprite",
      ) as { texture: Texture } | undefined
      expect(afterFinal?.texture).toBe(baselineTexture)

      // Sprite layout parity: feet on y = 0, anchor (0.5, 1), no tint.
      expect(sprite!.height).toBe(68)
      expect(sprite!.anchor.x).toBeCloseTo(0.5)
      expect(sprite!.anchor.y).toBeCloseTo(1)
      expect(sprite!.position.x).toBe(0)
      expect(sprite!.position.y).toBe(0)
      expect(sprite!.tint).toBe(0xffffff)

      // Vector body/head hidden, not just cleared (R11 mutual exclusivity).
      const body = figure.children.find(
        (c) => c.label === "climber-body",
      ) as Graphics
      const head = figure.children.find(
        (c) => c.label === "climber-head",
      ) as Graphics
      expect(body.visible).toBe(false)
      expect(head.visible).toBe(false)

      view.destroy()
    }
  })

  it("mask figureMode falls back to vector when no mask sheet is loaded", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      teamIndex: 0,
      figureMode: "mask",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find((c) => c.label === "climber-sprite")
    const body = figure.children.find(
      (c) => c.label === "climber-body",
    ) as Graphics
    const head = figure.children.find(
      (c) => c.label === "climber-head",
    ) as Graphics

    expect(sprite).toBeUndefined()
    expect(body.visible).toBe(true)
    expect(head.visible).toBe(true)
    expect(body.fillStyle.color).toBe(TEAM_RED)
    view.destroy()
  })

  it("vector figureMode skips the mask lookup entirely (forces closed-shape path)", () => {
    // Even a competing masked-sprite texture must not leak into the figure —
    // figureMode="vector" hard-skips every sprite/mask/masked lookup.
    const maskRed = new Texture({ source: Texture.WHITE.source })
    const maskedIdle = new Texture({ source: Texture.WHITE.source })
    const regularIdle = new Texture({ source: Texture.WHITE.source })
    const view = new ClimberView({
      teamTint: TEAM_BLUE,
      teamName: "Team B",
      teamSymbol: "●",
      ink: INK,
      sheets: {
        maya_mask_red: maskRed,
        maya_climber_masked_idle_red: maskedIdle,
        maya_climber_idle_red: regularIdle,
      },
      teamIndex: 0,
      figureMode: "vector",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find((c) => c.label === "climber-sprite")
    const body = figure.children.find(
      (c) => c.label === "climber-body",
    ) as Graphics
    const head = figure.children.find(
      (c) => c.label === "climber-head",
    ) as Graphics

    expect(sprite).toBeUndefined()
    expect(body.visible).toBe(true)
    expect(head.visible).toBe(true)
    expect(body.fillStyle.color).toBe(TEAM_BLUE)
    expect(head.fillStyle.color).toBe(TEAM_BLUE)
    view.destroy()
  })

  it("sprite figureMode uses the whole-body team sprite, not the mask sheet", () => {
    const regularIdle = new Texture({ source: Texture.WHITE.source })
    const maskedIdle = new Texture({ source: Texture.WHITE.source })
    const maskRed = new Texture({ source: Texture.WHITE.source })
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      // All three paths present; figureMode="sprite" must pick the
      // pose+team regular sprite, not the masked variant or mask alias.
      sheets: {
        maya_climber_idle_red: regularIdle,
        maya_climber_masked_idle_red: maskedIdle,
        maya_mask_red: maskRed,
      },
      teamIndex: 0,
      figureMode: "sprite",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const spriteNode = figure.children.find(
      (c) => c.label === "climber-sprite",
    )
    if (!(spriteNode instanceof Sprite)) {
      throw new Error("Expected climber-sprite to be a Pixi Sprite")
    }
    expect(spriteNode.texture).toBe(regularIdle)
    expect(spriteNode.texture).not.toBe(maskedIdle)
    // Vector body hidden, not visible (R11 mutual exclusivity).
    const body = figure.children.find(
      (c) => c.label === "climber-body",
    ) as Graphics
    const head = figure.children.find(
      (c) => c.label === "climber-head",
    ) as Graphics
    expect(body.visible).toBe(false)
    expect(head.visible).toBe(false)
    view.destroy()
  })

  it("default figureMode (no option) renders the pose+team masked Maya sprite", () => {
    const regularIdle = new Texture({ source: Texture.WHITE.source })
    const maskedIdle = new Texture({ source: Texture.WHITE.source })
    const maskSheet = new Texture({ source: Texture.WHITE.source })

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      // All three paths present; default mode="masked" must pick the
      // masked sprite, never the regular sprite or mask alias.
      sheets: {
        maya_climber_idle_red: regularIdle,
        maya_climber_masked_idle_red: maskedIdle,
        maya_mask_red: maskSheet,
      },
      teamIndex: 0,
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const spriteNode = figure.children.find(
      (c) => c.label === "climber-sprite",
    )
    if (!(spriteNode instanceof Sprite)) {
      throw new Error("Expected climber-sprite to be a Pixi Sprite")
    }
    expect(spriteNode.texture).toBe(maskedIdle)
    expect(spriteNode.texture).not.toBe(regularIdle)

    view.destroy()
  })
})

describe("climber-figure-aliases (frame-map.md regions + mask flags)", () => {
  it("maps every ClimberPose to a frame-map region (no PNG re-crop)", () => {
    const poses = ["idle", "ready", "climb", "rest", "cheer", "final"] as const
    for (const pose of poses) {
      const ref = CLIMBER_POSE_FRAME_MAP[pose]
      expect(ref.alias).toMatch(/^figur_/)
      expect(ref.frame.w).toBeGreaterThan(0)
      expect(ref.frame.h).toBeGreaterThan(0)
    }
    // idle/ready/climb share the one climber_pose mask half (Design §5
    // follow-up) — the left (line-art) half is unused.
    expect(CLIMBER_POSE_FRAME_MAP.idle.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_climber_pose.right,
    )
    expect(CLIMBER_POSE_FRAME_MAP.ready.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_climber_pose.right,
    )
    expect(CLIMBER_POSE_FRAME_MAP.climb.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_climber_pose.right,
    )
    expect(CLIMBER_POSE_FRAME_MAP.rest.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_rain_dancer.main,
    )
    // cheer/final use the chief-dancer mask half (`dark`), not `light`.
    expect(CLIMBER_POSE_FRAME_MAP.cheer.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_chief_dancer.dark,
    )
    expect(CLIMBER_POSE_FRAME_MAP.final.frame).toEqual(
      FIGURE_SHEET_FRAMES.figur_chief_dancer.dark,
    )
  })

  it("flags mask frames correctly — only rest has no usable mask", () => {
    expect(CLIMBER_POSE_FRAME_MAP.idle.isMask).toBe(true)
    expect(CLIMBER_POSE_FRAME_MAP.ready.isMask).toBe(true)
    expect(CLIMBER_POSE_FRAME_MAP.climb.isMask).toBe(true)
    expect(CLIMBER_POSE_FRAME_MAP.cheer.isMask).toBe(true)
    expect(CLIMBER_POSE_FRAME_MAP.final.isMask).toBe(true)
    expect(CLIMBER_POSE_FRAME_MAP.rest.isMask).toBe(false)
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

  it("getMayaMaskAlias maps teamIndex 0-3 to red/blue/green/yellow mask aliases", () => {
    expect(getMayaMaskAlias(0)).toBe("maya_mask_red")
    expect(getMayaMaskAlias(1)).toBe("maya_mask_blue")
    expect(getMayaMaskAlias(2)).toBe("maya_mask_green")
    expect(getMayaMaskAlias(3)).toBe("maya_mask_yellow")
  })

  it("getMayaMaskAlias returns undefined for out-of-range teamIndex (no modulo wrap-around)", () => {
    // teamIndex is a 0-3 slot index from climberSlots; anything outside
    // that range is a caller bug — do not silently cycle back to red.
    expect(getMayaMaskAlias(4)).toBeUndefined()
    expect(getMayaMaskAlias(7)).toBeUndefined()
    expect(getMayaMaskAlias(-1)).toBeUndefined()
  })
})

describe("ClimberView — P2-6 animation (TweenController-backed)", () => {
  it("pose tween produces intermediate values and completes", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      reducedMotion: false,
    })

    view.setPose("ready")
    view.updateTweens(0)
    const midRotation = view.root.children.find(
      (c) => c.label === "climber-figure",
    )!.rotation
    expect(midRotation).not.toBe(POSE_CONFIG.ready.rotation)

    view.updateTweens(150)
    // Halfway through the 300ms ease-out: somewhere between idle (0) and ready.
    const figure = view.root.children.find((c) => c.label === "climber-figure")!
    expect(Math.abs(figure.rotation)).toBeGreaterThan(0)
    expect(Math.abs(figure.rotation)).toBeLessThan(
      Math.abs(POSE_CONFIG.ready.rotation),
    )

    view.updateTweens(300)
    const after = view.root.children.find((c) => c.label === "climber-figure")!
    expect(after.rotation).toBeCloseTo(POSE_CONFIG.ready.rotation, 3)

    view.destroy()
  })

  it("reduced motion snaps to end state and skips loops", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      reducedMotion: true,
    })

    view.setPose("ready")
    // No tween should be scheduled; figure is already at target.
    const figure = view.root.children.find((c) => c.label === "climber-figure")!
    expect(figure.rotation).toBeCloseTo(POSE_CONFIG.ready.rotation, 3)

    view.setPose("rest")
    view.updateTweens(0)
    view.updateTweens(2000)
    // Reduced motion disables the rest-breathing loop.
    expect(figure.scale.x).toBe(POSE_CONFIG.rest.scaleX)
    expect(figure.scale.y).toBe(POSE_CONFIG.rest.scaleY)

    view.destroy()
  })

  it("climb animation applies squash/stretch phase boundaries (WP-34)", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      reducedMotion: false,
    })

    view.setPose("climb")
    view.updateTweens(0)
    const figure = view.root.children.find((c) => c.label === "climber-figure")!
    // Takeoff start: neutral scale.
    expect(figure.scale.x).toBeCloseTo(1, 5)
    expect(figure.scale.y).toBeCloseTo(1, 5)

    // Stretch peak at end of stretch phase (60ms): Y up, X squeezed.
    view.updateTweens(60)
    expect(figure.scale.x).toBeCloseTo(0.94, 5)
    expect(figure.scale.y).toBeCloseTo(1.08, 5)

    // Mid-air settle complete at squash start (180ms): back to neutral.
    view.updateTweens(300)
    expect(figure.scale.x).toBeCloseTo(1, 5)
    expect(figure.scale.y).toBeCloseTo(1, 5)

    // Squash peak at return window start (400 - 120 = 280ms).
    view.updateTweens(340)
    expect(figure.scale.x).toBeCloseTo(1.06, 5)
    expect(figure.scale.y).toBeCloseTo(0.9, 5)

    // Elastic return mid-point (~340ms): Y overshoots above 1.0.
    view.updateTweens(370)
    expect(figure.scale.y).toBeGreaterThan(1)

    // Climb complete: pose-config climb scale (1, 1).
    view.updateTweens(400)
    expect(figure.scale.x).toBeCloseTo(1, 5)
    expect(figure.scale.y).toBeCloseTo(1, 5)

    view.destroy()
  })

  it("cheer pose activates pulsating shadow and a visible rotating halo", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      reducedMotion: false,
    })

    view.setPose("cheer")
    view.updateTweens(0)

    const shadow = findByLabel(view.root, "climber-shadow") as Graphics
    const aura = findByLabel(view.root, "climber-aura") as Graphics

    expect(shadow.alpha).toBe(1)
    expect(aura.visible).toBe(true)

    const startRotation = aura.rotation
    view.updateTweens(200)
    expect(aura.rotation).not.toBe(startRotation)
    expect(aura.y).toBe(aura.pivot.y)
    expect(shadow.alpha).toBeLessThan(1)

    view.destroy()
  })

  it("keeps the rest pose still after the transition", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      reducedMotion: false,
    })

    view.setPose("rest")
    view.updateTweens(0)
    view.updateTweens(300)
    const figure = view.root.children.find((c) => c.label === "climber-figure")!
    expect(figure.scale.x / POSE_CONFIG.rest.scaleX).toBeCloseTo(1, 5)

    view.updateTweens(1100)
    expect(figure.scale.x / POSE_CONFIG.rest.scaleX).toBeCloseTo(1, 5)

    view.updateTweens(1900)
    expect(figure.scale.x / POSE_CONFIG.rest.scaleX).toBeCloseTo(1, 5)

    view.destroy()
  })

  it("destroy cleans up tween state without throwing", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      reducedMotion: false,
    })
    view.setPose("climb")
    view.updateTweens(0)
    expect(() => view.destroy()).not.toThrow()
  })

  it("replaces an active pose tween and final remains snapped on later ticks", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      reducedMotion: false,
    })
    const figure = findByLabel(view.root, "climber-figure")!

    view.setPose("ready")
    view.updateTweens(100)
    view.setPose("rest")
    view.updateTweens(200)
    expect(figure.rotation).toBeGreaterThan(POSE_CONFIG.ready.rotation)
    expect(figure.rotation).toBeLessThan(POSE_CONFIG.rest.rotation)

    view.setPose("final")
    expect(figure.rotation).toBeCloseTo(POSE_CONFIG.final.rotation, 5)
    expect(figure.scale.x).toBeCloseTo(POSE_CONFIG.final.scaleX, 5)
    view.updateTweens(10_000)
    expect(figure.rotation).toBeCloseTo(POSE_CONFIG.final.rotation, 5)
    expect(figure.scale.x).toBeCloseTo(POSE_CONFIG.final.scaleX, 5)

    view.destroy()
  })

  it("cleans cheer FX when another pose interrupts it", () => {
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      reducedMotion: false,
    })
    const shadow = findByLabel(view.root, "climber-shadow")!
    const aura = findByLabel(view.root, "climber-aura")!

    view.setPose("cheer")
    view.updateTweens(200)
    expect(aura.rotation).not.toBe(0)

    view.setPose("idle")
    expect(shadow.alpha).toBe(1)
    expect(aura.rotation).toBe(0)
    expect(aura.scale.x).toBe(1)
    expect(aura.alpha).toBe(1)

    view.destroy()
  })

  it("reacts to reduced-motion changes, cancels active motion, and removes listener", () => {
    let listener: (() => void) | undefined
    const removeEventListener = vi.fn()
    const media = {
      matches: false,
      addEventListener: (_type: string, next: () => void) => { listener = next },
      removeEventListener,
    }
    vi.stubGlobal("matchMedia", () => media)

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
    })
    const figure = findByLabel(view.root, "climber-figure")!
    view.setPose("ready")
    view.updateTweens(100)

    media.matches = true
    listener?.()
    expect(figure.rotation).toBeCloseTo(POSE_CONFIG.ready.rotation, 5)
    view.updateTweens(10_000)
    expect(figure.rotation).toBeCloseTo(POSE_CONFIG.ready.rotation, 5)

    view.destroy()
    expect(removeEventListener).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })

  it("updates eight climbers above the 30 FPS budget", () => {
    const views = Array.from(
      { length: 8 },
      (_, index) =>
        new ClimberView({
          teamTint: TEAM_RED,
          teamName: `Team ${index}`,
          teamSymbol: "▲",
          ink: INK,
          reducedMotion: false,
        }),
    )
    for (const view of views) view.setPose("cheer")

    const frames = 120
    const startedAt = performance.now()
    for (let frame = 0; frame < frames; frame += 1) {
      for (const view of views) view.updateTweens(frame * (1000 / 60))
    }
    const elapsedMs = performance.now() - startedAt
    const achievedFps = (frames * 1000) / Math.max(elapsedMs, 0.001)
    expect(achievedFps).toBeGreaterThanOrEqual(30)

    for (const view of views) view.destroy()
  })
})
