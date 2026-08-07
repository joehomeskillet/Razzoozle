/**
 * Pyramid climber figure aliases + frame-map regions (pyr-p5-d, revised
 * pyrpol-2 follow-up).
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
 * Sheet regions from frame-map.md (Figuren section). Scene-skip regions
 * (rain-dancer's weather-scene left half) stay omitted; the chief-dancer
 * "dark negated" half is now wired up as `dark` — it's the usable alpha
 * mask, not scrap (see file docstring).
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
 * pyrpol-2 follow-up).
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
