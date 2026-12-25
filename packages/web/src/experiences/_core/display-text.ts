/**
 * Text that Pixi draws for a beamer or TV (/display, /satellite). It is read
 * from the back of a classroom, so its size is a share of the stage instead of
 * a number of pixels. Phones and the host console keep their own sizes.
 */

import { Matrix, type Text } from "pixi.js"

/** Names, ranks and points: 24px at 1920x1080, 48px at 3840x2160. */
const TEXT_SHARE = 1 / 45

/** GameWrapper marks the screens nobody operates. */
export function isDisplayStage(canvas: Element): boolean {
  return Boolean(canvas.closest?.('[data-audience="display"]'))
}

/** Smallest font size on a stage, in its own units. A portrait stage counts as 4:3. */
export function displayFontSize(width: number, height: number): number {
  return Math.min(height, width * 0.75) * TEXT_SHARE
}

const transform = new Matrix()

/**
 * A scaled scene would stretch glyphs drawn at their nominal size. Each new
 * resolution is a new texture, so it only changes together with the scale.
 */
export function sharpenText(text: Text): void {
  text.onRender = (renderer) => {
    const resolution = Math.ceil(text.getGlobalTransform(transform).a * renderer.resolution)
    if (resolution > 0 && text.resolution !== resolution) text.resolution = resolution
  }
}
