/**
 * Pyramid climber figure aliases + frame-map regions (pyr-p5-d, revised
 * pyrpol-2 follow-up, mayafig-3: sprite-option mit vorgefärbten Team-Varianten).
 *
 * Texture frames verbatim from
 * `packages/web/src/assets/experiences/pyramid/source/vendor/frame-map.md`
 * — Pixi `Rectangle` frames only; no PNG re-crop.
 *
 * `frame-map.md` describes `climber-pose-01.png`'s left/right halves as two
 * different dancer poses, but pixel measurement (WP pyrpol-2 follow-up) shows
 * they're the same figure in two renderings: left is a black line-art figure
 * on an opaque white ground (white-keying it leaves only a thin skeleton —
 * the ornament/garment fill is white too, not transparent); right is the
 * same figure as a solid white silhouette on an opaque black ground — a
 * genuine alpha mask once the black is keyed out, safe to `sprite.tint`.
 * `chief-dancer-01.png` has the identical pair (its documented "dark negated"
 * half is that mask, not scrap). `rain-dancer-01.png` has no mask half in
 * either of its regions — it stays line-art. `ClimberPoseFrameRef.isMask`
 * records which case a given pose's frame is so `ClimberView` can key + tint
 * correctly per frame instead of guessing from the alias.
 *
 * Maya sprite option (mayafig-3): 12 vorgefärbte Team-Varianten
 * (maya-climber-{pose}-{team}.png) ersetzen die Tint-Multiplikation durch
 * vorberechnete Farbmodulation (Grau-Band auf Teamfarbe, Festfarben
 * unangetastet). ClimberView wählt die Team-Variant nach teamIndex
 * (0-3 = red/blue/green/yellow), kein sprite.tint (0xFFFFFF).
 *
 * Maya mask option (mayamask-1): 4 vorgefärbte Masken (maya-mask-{team}.png)
 * als dritter Render-Pfad neben Vektor-Maya (Fallback) und Ganzkörper-Sprites
 * (mayafig-3). Eine Maske pro Team, pose-unabhängig, ausgewählt nur nach
 * teamIndex. ClimberView nutzt figureMode==='mask' und rendert ohne
 * sprite.tint (0xFFFFFF). Ornaments + Label-Clearance bleiben wie beim
 * Sprite-Pfad.
 *
 * Maya masked sprites (mayamask-2): 12 vorgefärbte Ganzkörper-Varianten
 * (maya-climber-masked-{pose}-{team}.png) als vierter Render-Pfad.
 * Funktioniert identisch wie mayafig-3 (Pose+Team, kein sprite.tint),
 * nutzt aber die masked-Sprite-Assets statt regular Sprites.
 * ClimberView mit figureMode==='masked' wählt die Textur nach Pose + teamIndex.
 */

import { Rectangle, Texture } from "pixi.js"

import climberPoseUrl from "../../../assets/experiences/pyramid/source/vendor/figures/climber-pose-01.png?url"
import chiefDancerUrl from "../../../assets/experiences/pyramid/source/vendor/figures/chief-dancer-01.png?url"
import rainDancerUrl from "../../../assets/experiences/pyramid/source/vendor/figures/rain-dancer-01.png?url"
import mayaClimberIdleRedUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-idle-red.png?url"
import mayaClimberIdleBlueUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-idle-blue.png?url"
import mayaClimberIdleGreenUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-idle-green.png?url"
import mayaClimberIdleYellowUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-idle-yellow.png?url"
import mayaClimberClimbRedUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-climb-red.png?url"
import mayaClimberClimbBlueUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-climb-blue.png?url"
import mayaClimberClimbGreenUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-climb-green.png?url"
import mayaClimberClimbYellowUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-climb-yellow.png?url"
import mayaClimberCelebrateRedUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-celebrate-red.png?url"
import mayaClimberCelebrateBlueUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-celebrate-blue.png?url"
import mayaClimberCelebrateGreenUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-celebrate-green.png?url"
import mayaClimberCelebrateYellowUrl from "../../../assets/experiences/pyramid/optimized/maya-climber/maya-climber-celebrate-yellow.png?url"
import mayaMaskRedUrl from "../../../assets/experiences/pyramid/optimized/maya-masks/maya-mask-red.png?url"
import mayaMaskBlueUrl from "../../../assets/experiences/pyramid/optimized/maya-masks/maya-mask-blue.png?url"
import mayaMaskGreenUrl from "../../../assets/experiences/pyramid/optimized/maya-masks/maya-mask-green.png?url"
import mayaMaskYellowUrl from "../../../assets/experiences/pyramid/optimized/maya-masks/maya-mask-yellow.png?url"
import mayaClimberMaskedIdleRedUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-idle-red.png?url"
import mayaClimberMaskedIdleBlueUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-idle-blue.png?url"
import mayaClimberMaskedIdleGreenUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-idle-green.png?url"
import mayaClimberMaskedIdleYellowUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-idle-yellow.png?url"
import mayaClimberMaskedClimbRedUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-climb-red.png?url"
import mayaClimberMaskedClimbBlueUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-climb-blue.png?url"
import mayaClimberMaskedClimbGreenUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-climb-green.png?url"
import mayaClimberMaskedClimbYellowUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-climb-yellow.png?url"
import mayaClimberMaskedCelebrateRedUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-celebrate-red.png?url"
import mayaClimberMaskedCelebrateBlueUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-celebrate-blue.png?url"
import mayaClimberMaskedCelebrateGreenUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-celebrate-green.png?url"
import mayaClimberMaskedCelebrateYellowUrl from "../../../assets/experiences/pyramid/optimized/maya-climber-masked/maya-climber-masked-celebrate-yellow.png?url"

import type { ClimberPose } from "../rendering/climberSlots"

/** Stable alias → Vite-hashed PNG URL (Vecteezy set 3296014 + new Maya sprites, 12 team-colored variants + 4 team masks + 12 masked variants). */
export const PYRAMID_FIGURE_ASSET_URLS = {
  figur_climber_pose: climberPoseUrl,
  figur_chief_dancer: chiefDancerUrl,
  figur_rain_dancer: rainDancerUrl,
  maya_climber_idle_red: mayaClimberIdleRedUrl,
  maya_climber_idle_blue: mayaClimberIdleBlueUrl,
  maya_climber_idle_green: mayaClimberIdleGreenUrl,
  maya_climber_idle_yellow: mayaClimberIdleYellowUrl,
  maya_climber_climb_red: mayaClimberClimbRedUrl,
  maya_climber_climb_blue: mayaClimberClimbBlueUrl,
  maya_climber_climb_green: mayaClimberClimbGreenUrl,
  maya_climber_climb_yellow: mayaClimberClimbYellowUrl,
  maya_climber_celebrate_red: mayaClimberCelebrateRedUrl,
  maya_climber_celebrate_blue: mayaClimberCelebrateBlueUrl,
  maya_climber_celebrate_green: mayaClimberCelebrateGreenUrl,
  maya_climber_celebrate_yellow: mayaClimberCelebrateYellowUrl,
  maya_mask_red: mayaMaskRedUrl,
  maya_mask_blue: mayaMaskBlueUrl,
  maya_mask_green: mayaMaskGreenUrl,
  maya_mask_yellow: mayaMaskYellowUrl,
  maya_climber_masked_idle_red: mayaClimberMaskedIdleRedUrl,
  maya_climber_masked_idle_blue: mayaClimberMaskedIdleBlueUrl,
  maya_climber_masked_idle_green: mayaClimberMaskedIdleGreenUrl,
  maya_climber_masked_idle_yellow: mayaClimberMaskedIdleYellowUrl,
  maya_climber_masked_climb_red: mayaClimberMaskedClimbRedUrl,
  maya_climber_masked_climb_blue: mayaClimberMaskedClimbBlueUrl,
  maya_climber_masked_climb_green: mayaClimberMaskedClimbGreenUrl,
  maya_climber_masked_climb_yellow: mayaClimberMaskedClimbYellowUrl,
  maya_climber_masked_celebrate_red: mayaClimberMaskedCelebrateRedUrl,
  maya_climber_masked_celebrate_blue: mayaClimberMaskedCelebrateBlueUrl,
  maya_climber_masked_celebrate_green: mayaClimberMaskedCelebrateGreenUrl,
  maya_climber_masked_celebrate_yellow: mayaClimberMaskedCelebrateYellowUrl,
} as const

export type PyramidFigureAssetAlias = keyof typeof PYRAMID_FIGURE_ASSET_URLS

export const PYRAMID_FIGURE_ALIASES = Object.keys(
  PYRAMID_FIGURE_ASSET_URLS,
) as PyramidFigureAssetAlias[]

/** Pixel frame `{ x, y, w, h }` from frame-map.md (0-indexed). */
export type FrameRect = Readonly<{ x: number; y: number; w: number; h: number }>

/**
 * Sheet regions from frame-map.md (Figuren section). Scene-skip regions
 * (rain-dancer's weather-scene left half) stay omitted; the chief-dancer
 * "dark negated" half is now wired up as `dark` — it's the usable alpha
 * mask, not scrap (see file docstring).
 *
 * Maya sprites are single full-frame assets (entire frame is used).
 */
export const FIGURE_SHEET_FRAMES = {
  figur_climber_pose: {
    /** Black line-art on white — thin skeleton once white-keyed; unused below. */
    left: { x: 0, y: 0, w: 384, h: 768 } satisfies FrameRect,
    /** White silhouette on black — the alpha mask; used for every pose below. */
    right: { x: 384, y: 0, w: 384, h: 768 } satisfies FrameRect,
  },
  figur_chief_dancer: {
    /** Black line-art on white — thin skeleton once white-keyed; unused below. */
    light: { x: 0, y: 0, w: 385, h: 768 } satisfies FrameRect,
    /** White silhouette on black — the alpha mask; used for cheer/final. */
    dark: { x: 385, y: 0, w: 385, h: 768 } satisfies FrameRect,
  },
  figur_rain_dancer: {
    /** No mask half in this sheet — stays black line-art on white. */
    main: { x: 182, y: 0, w: 363, h: 768 } satisfies FrameRect,
  },
} as const

export interface ClimberPoseFrameRef {
  alias: PyramidFigureAssetAlias
  frame: FrameRect
  /**
   * True when `frame` is a white-silhouette-on-black alpha mask (safe to
   * `sprite.tint`); false when it's black line-art on white (key the white,
   * never tint — see file docstring).
   */
  isMask: boolean
}

/**
 * Pose → sheet region (frame-map usage notes + Design §3, revised
 * pyrpol-2 follow-up, mayafig-3 update).
 *
 * Deviation (inline, do not invent extra crops): only three distinct mask
 * regions exist across two sheets, so `idle`/`ready`/`climb` share the one
 * `figur_climber_pose` mask and `final` reuses `cheer`'s `figur_chief_dancer`
 * mask. `rest` has no mask available (`figur_rain_dancer` docstring above)
 * and stays a plain silhouette.
 */
export const CLIMBER_POSE_FRAME_MAP: Record<ClimberPose, ClimberPoseFrameRef> = {
  idle: {
    alias: "figur_climber_pose",
    frame: FIGURE_SHEET_FRAMES.figur_climber_pose.right,
    isMask: true,
  },
  ready: {
    alias: "figur_climber_pose",
    frame: FIGURE_SHEET_FRAMES.figur_climber_pose.right,
    isMask: true,
  },
  climb: {
    alias: "figur_climber_pose",
    frame: FIGURE_SHEET_FRAMES.figur_climber_pose.right,
    isMask: true,
  },
  rest: {
    alias: "figur_rain_dancer",
    frame: FIGURE_SHEET_FRAMES.figur_rain_dancer.main,
    isMask: false,
  },
  cheer: {
    alias: "figur_chief_dancer",
    frame: FIGURE_SHEET_FRAMES.figur_chief_dancer.dark,
    isMask: true,
  },
  final: {
    alias: "figur_chief_dancer",
    frame: FIGURE_SHEET_FRAMES.figur_chief_dancer.dark,
    isMask: true,
  },
}

/** Team name → asset suffix mapping (0-3 = red/blue/green/yellow). */
export const MAYA_CLIMBER_TEAMS = ["red", "blue", "green", "yellow"] as const
export type MayaClimberTeam = typeof MAYA_CLIMBER_TEAMS[number]

/** Build a sub-texture via Pixi Rectangle frame (no PNG re-crop). */
export function createClimberPoseTexture(
  sheet: Texture,
  frame: FrameRect,
): Texture {
  return new Texture({
    source: sheet.source,
    frame: new Rectangle(frame.x, frame.y, frame.w, frame.h),
  })
}

/**
 * Build asset alias for maya sprite: maya_climber_${pose}_${team}.
 * Returns undefined if pose/team combo is unmapped.
 */
export function getMayaSpriteAlias(
  pose: ClimberPose,
  teamIndex: number,
): PyramidFigureAssetAlias | undefined {
  const team = MAYA_CLIMBER_TEAMS[teamIndex % MAYA_CLIMBER_TEAMS.length]
  if (!team) return undefined

  // Only idle, climb, cheer, final have maya sprites
  if (pose !== "idle" && pose !== "climb" && pose !== "cheer" && pose !== "final") {
    return undefined
  }

  // Map cheer/final to "celebrate" asset
  const poseKey = pose === "cheer" || pose === "final" ? "celebrate" : pose
  const alias = `maya_climber_${poseKey}_${team}` as PyramidFigureAssetAlias

  // Verify alias exists
  return alias in PYRAMID_FIGURE_ASSET_URLS ? alias : undefined
}

/**
 * Build asset alias for maya masked sprite: maya_climber_masked_${pose}_${team}.
 * Returns undefined if pose/team combo is unmapped (mayamask-2).
 */
export function getMayaMaskedSpriteAlias(
  pose: ClimberPose,
  teamIndex: number,
): PyramidFigureAssetAlias | undefined {
  const team = MAYA_CLIMBER_TEAMS[teamIndex % MAYA_CLIMBER_TEAMS.length]
  if (!team) return undefined

  // Only idle, climb, cheer, final have masked sprites
  if (pose !== "idle" && pose !== "climb" && pose !== "cheer" && pose !== "final") {
    return undefined
  }

  // Map cheer/final to "celebrate" asset
  const poseKey = pose === "cheer" || pose === "final" ? "celebrate" : pose
  const alias = `maya_climber_masked_${poseKey}_${team}` as PyramidFigureAssetAlias

  // Verify alias exists
  return alias in PYRAMID_FIGURE_ASSET_URLS ? alias : undefined
}

/**
 * Build asset alias for maya mask: maya_mask_${team}. Mask is pose-independent
 * (one mask per team, all poses) — WP mayamask-1 third render path.
 * teamIndex is the slot index from `climberSlots.ts`'s `reconcile()` (0-3).
 * Out-of-range indices return undefined rather than wrapping — silently
 * cycling back to red hides caller bugs in the preview/UI layer.
 */
export function getMayaMaskAlias(
  teamIndex: number,
): PyramidFigureAssetAlias | undefined {
  if (!Number.isInteger(teamIndex) || teamIndex < 0 || teamIndex >= MAYA_CLIMBER_TEAMS.length) {
    return undefined
  }
  const team = MAYA_CLIMBER_TEAMS[teamIndex]
  if (!team) return undefined
  const alias = `maya_mask_${team}` as PyramidFigureAssetAlias
  return alias in PYRAMID_FIGURE_ASSET_URLS ? alias : undefined
}
