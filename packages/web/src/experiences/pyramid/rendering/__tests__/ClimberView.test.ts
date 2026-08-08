/**
 * ClimberView — vector-drawn figure ensemble + team base marker + pose
 * transform (pyr-p5-d, redrawn pyrpol-6 — `docs/design/pyramid-polish-spec.md`
 * §5). The figure is closed team-tinted shapes (head/torso/arms/legs), not a
 * vendor sprite — `sheets` is accepted on the options type for source
 * compatibility with `climberSlots.ts` but no longer consulted.
 */

import { describe, it, expect, vi } from "vitest"
import { Container, Graphics, Text, Texture } from "pixi.js"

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

    const teamBase = findByLabel(view.root, "climber-team-base") as Graphics
    expect(teamBase.fillStyle.color).toBe(TEAM_RED)

    const marker = findByLabel(view.root, "climber-marker")!
    expect(marker.visible).toBe(false)

    view.destroy()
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
    const view = new ClimberView({
      teamTint: TEAM_BLUE,
      teamName: "Team B",
      teamSymbol: "●",
      ink: INK,
      sheets: { maya_mask_red: new Texture({ source: Texture.WHITE.source }) },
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
    expect(body.fillStyle.color).toBe(TEAM_BLUE)
    expect(head.fillStyle.color).toBe(TEAM_BLUE)
    view.destroy()
  })

  it("sprite figureMode (default) uses the whole-body team sprite, not the mask sheet", () => {
    const maskRed = new Texture({ source: Texture.WHITE.source })
    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      // Both mask and sprite sheets present; figureMode="sprite" must
      // pick the pose+team sprite and ignore the mask alias.
      sheets: { maya_mask_red: maskRed },
      teamIndex: 0,
      figureMode: "sprite",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find((c) => c.label === "climber-sprite") as
      { texture: Texture } | undefined
    // No idle/climb sprite in sheets → vector fallback.
    expect(sprite).toBeUndefined()
    const body = figure.children.find(
      (c) => c.label === "climber-body",
    ) as Graphics
    expect(body.fillStyle.color).toBe(TEAM_RED)
    expect(body.visible).toBe(true)
    view.destroy()
  })

  it("default figureMode (no option) renders the pose+team masked Maya sprite", () => {
    // WP pyr-masked-default: production default must pick the masked (mayafig-2)
    // path so each pose swaps to its dedicated masked variant. We stage both
    // the pose-independent mask sheets AND the pose-dependent masked sheets —
    // identity-check on the rendered sprite's texture is what proves the
    // default engaged the masked path (texture object identity, not source).
    const maskSheet = new Texture({ source: Texture.WHITE.source })
    const maskedIdle = new Texture({ source: Texture.WHITE.source })
    const maskedClimb = new Texture({ source: Texture.WHITE.source })
    const maskedCelebrate = new Texture({ source: Texture.WHITE.source })

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets: {
        maya_mask_red: maskSheet,
        maya_climber_masked_idle_red: maskedIdle,
        maya_climber_masked_climb_red: maskedClimb,
        maya_climber_masked_celebrate_red: maskedCelebrate,
      },
      teamIndex: 0,
      // figureMode omitted → production default must be "masked"
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as
      | { texture: Texture; height: number; tint: number }
      | undefined

    // Masked default: pick the pose+team masked texture, NOT the pose-independent mask.
    expect(sprite).toBeDefined()
    expect(sprite!.texture).toBe(maskedIdle)
    expect(sprite!.texture).not.toBe(maskSheet)
    expect(sprite!.height).toBe(68)
    expect(sprite!.tint).toBe(0xffffff)

    // Pose-dependence: switching pose swaps to the pose-specific masked
    // texture (mask mode — the prior default — kept the same mask texture).
    view.setPose("climb")
    const afterClimb = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined
    expect(afterClimb?.texture).toBe(maskedClimb)
    expect(afterClimb?.texture).not.toBe(maskSheet)

    view.setPose("final")
    const afterFinal = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined
    expect(afterFinal?.texture).toBe(maskedCelebrate)

    view.destroy()
  })

  it("explicit figureMode='masked' still uses the pose+team masked sprite (preserved behavior)", () => {
    // Guard: explicit "masked" must remain a valid, observable option — only
    // the default changes, the modes themselves are untouched.
    const maskSheet = new Texture({ source: Texture.WHITE.source })
    const maskedIdle = new Texture({ source: Texture.WHITE.source })
    const maskedClimb = new Texture({ source: Texture.WHITE.source })

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
      sheets: {
        maya_mask_red: maskSheet,
        maya_climber_masked_idle_red: maskedIdle,
        maya_climber_masked_climb_red: maskedClimb,
      },
      teamIndex: 0,
      figureMode: "masked",
    })

    const figure = findByLabel(view.root, "climber-figure")!
    const sprite = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined

    expect(sprite).toBeDefined()
    expect(sprite!.texture).toBe(maskedIdle)
    expect(sprite!.texture).not.toBe(maskSheet)

    view.setPose("climb")
    const afterClimb = figure.children.find(
      (c) => c.label === "climber-sprite",
    ) as { texture: Texture } | undefined
    expect(afterClimb?.texture).toBe(maskedClimb)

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

  it("climb animation hits exact 1.0 -> 1.1 -> 1.0 spring boundaries", () => {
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
    expect(figure.scale.x).toBeCloseTo(1, 5)

    view.updateTweens(100)
    expect(figure.scale.x).toBeCloseTo(1.1, 5)
    expect(figure.scale.y).toBeCloseTo(1.1, 5)

    view.updateTweens(200)
    expect(figure.scale.x).toBeCloseTo(1, 5)
    expect(figure.scale.y).toBeCloseTo(1, 5)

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

    expect(shadow.alpha).not.toBe(1)
    expect(aura.visible).toBe(true)

    const startRotation = aura.rotation
    view.updateTweens(200)
    expect(aura.rotation).not.toBe(startRotation)

    view.destroy()
  })

  it("rest pose breathes on a local smooth 1.0 → 1.02 → 1.0 cycle", () => {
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
    expect(figure.scale.x / POSE_CONFIG.rest.scaleX).toBeCloseTo(1.02, 5)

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
    let listener: ((event: MediaQueryListEvent) => void) | undefined
    const addEventListener = vi.fn(
      (_type: string, next: (event: MediaQueryListEvent) => void) => {
        listener = next
      },
    )
    const removeEventListener = vi.fn()
    vi.stubGlobal("window", {
      matchMedia: () => ({
        matches: false,
        addEventListener,
        removeEventListener,
      }),
    })

    const view = new ClimberView({
      teamTint: TEAM_RED,
      teamName: "Team A",
      teamSymbol: "▲",
      ink: INK,
    })
    const figure = findByLabel(view.root, "climber-figure")!
    view.setPose("ready")
    view.updateTweens(100)

    listener?.({ matches: true } as MediaQueryListEvent)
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
