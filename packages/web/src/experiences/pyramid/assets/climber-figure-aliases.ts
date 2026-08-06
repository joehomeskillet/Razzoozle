/**
 * Pyramid climber figure aliases + frame-map regions (pyr-p5-d).
 *
 * Texture frames verbatim from
 * `packages/web/src/assets/experiences/pyramid/source/vendor/frame-map.md`
 * — Pixi `Rectangle` frames only; no PNG re-crop.
 *
 * Sheets are expected as white-alpha masks so `sprite.tint` (from `--team-*`)
 * fully controls team color (GardenLocustController / design §2.3).
 */

import { Rectangle, Texture } from "pixi.js"

import climberPoseUrl from "../../../assets/experiences/pyramid/source/vendor/figures/climber-pose-01.png?url"
import chiefDancerUrl from "../../../assets/experiences/pyramid/source/vendor/figures/chief-dancer-01.png?url"
import rainDancerUrl from "../../../assets/experiences/pyramid/source/vendor/figures/rain-dancer-01.png?url"

import type { ClimberPose } from "../rendering/climberSlots"

/** Stable alias → Vite-hashed PNG URL (Vecteezy set 3296014 substitutes). */
export const PYRAMID_FIGURE_ASSET_URLS = {
  figur_climber_pose: climberPoseUrl,
  figur_chief_dancer: chiefDancerUrl,
  figur_rain_dancer: rainDancerUrl,
} as const

export type PyramidFigureAssetAlias = keyof typeof PYRAMID_FIGURE_ASSET_URLS

export const PYRAMID_FIGURE_ALIASES = Object.keys(
  PYRAMID_FIGURE_ASSET_URLS,
) as PyramidFigureAssetAlias[]

/** Pixel frame `{ x, y, w, h }` from frame-map.md (0-indexed). */
export type FrameRect = Readonly<{ x: number; y: number; w: number; h: number }>

/**
 * Sheet regions from frame-map.md (Figuren section).
 * Dark/negated and scene-skip regions are intentionally omitted.
 */
export const FIGURE_SHEET_FRAMES = {
  figur_climber_pose: {
    left: { x: 0, y: 0, w: 384, h: 768 } satisfies FrameRect,
    right: { x: 384, y: 0, w: 384, h: 768 } satisfies FrameRect,
  },
  figur_chief_dancer: {
    light: { x: 0, y: 0, w: 385, h: 768 } satisfies FrameRect,
  },
  figur_rain_dancer: {
    main: { x: 182, y: 0, w: 363, h: 768 } satisfies FrameRect,
  },
} as const

export interface ClimberPoseFrameRef {
  alias: PyramidFigureAssetAlias
  frame: FrameRect
}

/**
 * Pose → sheet region (frame-map usage notes + Design §3).
 *
 * Deviation (inline, do not invent extra crops): only four distinct regions
 * across three sheets. `ready` reuses idle (standing left); `final` reuses
 * cheer (chief light / Terrassen-Rast) until more pose frames ship.
 */
export const CLIMBER_POSE_FRAME_MAP: Record<ClimberPose, ClimberPoseFrameRef> = {
  idle: {
    alias: "figur_climber_pose",
    frame: FIGURE_SHEET_FRAMES.figur_climber_pose.left,
  },
  ready: {
    alias: "figur_climber_pose",
    frame: FIGURE_SHEET_FRAMES.figur_climber_pose.left,
  },
  climb: {
    alias: "figur_climber_pose",
    frame: FIGURE_SHEET_FRAMES.figur_climber_pose.right,
  },
  rest: {
    alias: "figur_rain_dancer",
    frame: FIGURE_SHEET_FRAMES.figur_rain_dancer.main,
  },
  cheer: {
    alias: "figur_chief_dancer",
    frame: FIGURE_SHEET_FRAMES.figur_chief_dancer.light,
  },
  final: {
    alias: "figur_chief_dancer",
    frame: FIGURE_SHEET_FRAMES.figur_chief_dancer.light,
  },
}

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
