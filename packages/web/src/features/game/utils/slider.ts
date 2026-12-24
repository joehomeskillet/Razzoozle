/** Decimal places of the shortest notation: 0.25 → 2, 1e-11 → 11. */
const decimalPlaces = (n: number): number => {
  const [mantissa, exponent = "0"] = String(n).split("e")

  return Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent))
}

/**
 * Start value of a slider: the middle of the range, snapped to the step grid
 * when the step is fractional (whole-number steps keep rounding to integers).
 */
export const sliderMidpoint = (min: number, max: number, step = 1): number => {
  const grid = Number.isInteger(step) ? 1 : step
  const value = min + Math.round((max - min) / 2 / grid) * grid
  const places = Math.max(decimalPlaces(min), decimalPlaces(grid))

  // Drop f64 noise such as 0.30000000000000004. toFixed allows 100 places.
  return places > 100 ? value : Number(value.toFixed(places))
}
