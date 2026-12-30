import { getThemeTokenCssVar, type CssTokenName } from "@razzoozle/common/theme-tokens"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { cssColorToPixiNumber } from "@razzoozle/web/experiences/_core/color/resolveThemeColor"

export interface ShaderTokenColor {
  r: number
  g: number
  b: number
  a: number
  floatArray: Float32Array
}

/**
 * HyperShader Token Sync — GPU-Accelerated WebGL/Canvas Token Synchronizer.
 * Reads active CSS custom properties and converts them into Float32Array UBO buffers
 * and RGBA tuples for 60 FPS Canvas, WebGL, and dynamic confetti/particle rendering.
 */

const defaultColor = Number.parseInt(DEFAULT_THEME.colorPrimary.slice(1), 16)

/**
 * Retrieves a type-safe token color as a Float32Array suitable for WebGL UBO buffer subData.
 */
export function getTokenFloat32Buffer(token: CssTokenName): Float32Array {
  const varExpr = getThemeTokenCssVar(token)
  const rawVal =
    typeof window !== "undefined"
      ? getComputedStyle(document.documentElement).getPropertyValue(varExpr.slice(4, -1)).trim()
      : ""

  const color = cssColorToPixiNumber(rawVal) ?? defaultColor
  return new Float32Array([((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, 1])
}

/**
 * Returns a Canvas 2D/Confetti compatible RGBA string for a design token.
 */
export function getTokenCanvasRgba(token: CssTokenName, alpha = 1.0): string {
  const buf = getTokenFloat32Buffer(token)
  const r = Math.round(buf[0] * 255)
  const g = Math.round(buf[1] * 255)
  const b = Math.round(buf[2] * 255)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
