/**
 * Text that Pixi draws for a beamer or TV: the paired screen (/display,
 * /satellite) and the host. It is read from the back of a classroom, so its size
 * is a share of the screen instead of a number of pixels.
 */

import { Matrix, type Text } from "pixi.js"

/** Names, ranks and points: 26px at 1366x768 and 37px at 1920x1080, like `text-stage-label`. */
const TEXT_SHARE = 0.034

/** Rough glyph width in em. */
const GLYPH_WIDTH = 10.5 / 18

export const FALLBACK_FONT = "sans-serif"
export const FONT_FAMILY = `Rubik Variable, ${FALLBACK_FONT}`

/** Smallest font size on a stage, in its own units. A portrait stage counts as 4:3. */
export function displayFontSize(width: number, height: number): number {
  return Math.min(height, width * 0.75) * TEXT_SHARE
}

/**
 * The same on the host, whose toolbar takes height from the scene but not from
 * the text: many teachers project the host.
 */
export function wallFontSize(width: number, height: number): number {
  return displayFontSize(width, Math.max(height, globalThis.innerHeight ?? 0))
}

/** A phone in the hand needs no share of the screen but a size. */
const MIN_NAME_SIZE = 16

/** Names in a scene that is drawn at `scale`, in the units of the scene. */
export function sceneNameSize(width: number, height: number, scale: number): number {
  return Math.max(MIN_NAME_SIZE, wallFontSize(width, height)) / scale
}

/**
 * Shows a name in the fallback font until Rubik is there. Pixi caches metrics by
 * font name, including those measured before Rubik loads.
 */
export function setNameText(label: Text, name: string, onFont?: () => void): void {
  if (label.text === name) return
  label.text = name
  label.style.fontFamily = FALLBACK_FONT
  if (typeof document === "undefined" || !document.fonts) return
  document.fonts.load('600 18px "Rubik Variable"', name).then(
    () => {
      if (label.destroyed || label.text !== name) return
      label.style.fontFamily = FONT_FAMILY
      onFont?.()
    },
    () => { /* Keep the fallback when offline. */ },
  )
}

/** Canvas metrics where there are any (browser), else an estimate from the glyph count. */
export function textWidth(label: Text): number {
  let width = 0
  try {
    width = Math.round(label.width)
  } catch {
    // Node has no canvas.
  }
  return width || label.text.length * label.style.fontSize * GLYPH_WIDTH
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
