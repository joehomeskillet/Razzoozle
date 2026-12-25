/** WCAG AA for text (design.md §7). */
const MIN_TEXT_CONTRAST = 4.5

const channelsOf = (color: number): [number, number, number] => [
  (color >> 16) & 255,
  (color >> 8) & 255,
  color & 255,
]

function luminance(color: number): number {
  const [r, g, b] = channelsOf(color).map((channel) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function pixiContrastRatio(a: number, b: number): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/**
 * Shades a palette color away from the chip background (towards black on light
 * chips, white on dark ones) until it reads as text. Colors that already pass
 * come back unchanged, so the hue still belongs to the scene palette.
 */
export function ensureReadableColor(color: number, background: number): number {
  // Black and white contrast equally at this background luminance.
  const target = luminance(background) > 0.179 ? 0 : 255
  let readable = color
  for (
    let percent = 5;
    percent <= 100 && pixiContrastRatio(readable, background) < MIN_TEXT_CONTRAST;
    percent += 5
  ) {
    const [r, g, b] = channelsOf(color).map((channel) =>
      Math.round(channel + ((target - channel) * percent) / 100),
    ) as [number, number, number]
    readable = (r << 16) | (g << 8) | b
  }
  return readable
}
