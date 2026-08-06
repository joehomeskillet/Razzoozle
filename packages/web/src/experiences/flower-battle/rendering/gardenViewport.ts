/**
 * FLB-specific viewport surface: the fixed 1920×1080 logical garden size and
 * a garden-defaulted wrapper around the experience-neutral core (CORE-1).
 * Core math lives in `experiences/_core/viewport/`.
 */

import {
  fitLogicalViewport as fitLogicalViewportCore,
  type LetterboxTransform,
} from "../../_core/viewport"

export {
  computeVisibleLogicalRect,
  type LetterboxTransform,
  type LogicalRect,
  type Size2D,
} from "../../_core/viewport"

export const GARDEN_LOGICAL_WIDTH = 1920
export const GARDEN_LOGICAL_HEIGHT = 1080

/** Cover-fit with the garden's fixed logical size as default. */
export function fitLogicalViewport(
  screenWidth: number,
  screenHeight: number,
  logicalWidth: number = GARDEN_LOGICAL_WIDTH,
  logicalHeight: number = GARDEN_LOGICAL_HEIGHT,
): LetterboxTransform {
  return fitLogicalViewportCore(
    screenWidth,
    screenHeight,
    logicalWidth,
    logicalHeight,
  )
}
