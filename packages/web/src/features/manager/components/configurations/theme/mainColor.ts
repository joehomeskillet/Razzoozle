import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { hexToRgb, relativeLuminance, type Rgb } from "@razzoozle/web/features/manager/components/console/contrast"

export const MAIN_TONES = [
  { id: "night", hex: DEFAULT_THEME.colorPrimary },
  { id: "lake", hex: "#004F52" },
  { id: "fir", hex: "#214E39" },
  { id: "slate", hex: "#2D4267" },
  { id: "plum", hex: "#583856" },
  { id: "rust", hex: "#6E3624" },
] as const

const MIN_CONTRAST_TO_WHITE = 7
const contrastToWhite = (color: Rgb) => 1.05 / (relativeLuminance(color) + 0.05)

const darken = ({ r, g, b }: Rgb, percent: number): Rgb => {
  const part = (channel: number) => Math.floor((channel * percent) / 100)
  return { r: part(r), g: part(g), b: part(b) }
}

/** Darkens a colour in steps of one percent until white text on it is easy to read. */
export function effectiveMainColor(hex: string): { hex: string; darkened: boolean } {
  const color = hexToRgb(hex)
  if (!color) return { hex, darkened: false }

  let percent = 100
  while (contrastToWhite(darken(color, percent)) < MIN_CONTRAST_TO_WHITE) percent -= 1
  if (percent === 100) return { hex, darkened: false }

  const { r, g, b } = darken(color, percent)
  const digits = [r, g, b].map((channel) => channel.toString(16).padStart(2, "0"))
  return { hex: `#${digits.join("")}`, darkened: true }
}
