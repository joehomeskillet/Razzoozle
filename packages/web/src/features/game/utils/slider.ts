/** Decimal places of the shortest notation: 0.25 → 2, 1e-11 → 11. */
const decimalPlaces = (n: number): number => {
  const [mantissa, exponent = "0"] = String(n).split("e")

  return Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent))
}

/**
 * Step of a slider that defines none: 1, or the power of ten that the range
 * needs. At most a tenth of the range keeps every target within the scoring
 * tolerance (5 % of the range), and both ends are reachable.
 */
export const sliderDefaultStep = (min: number, max: number): number => {
  const places = Math.max(
    decimalPlaces(min),
    decimalPlaces(max),
    max > min ? Math.ceil(-Math.log10((max - min) / 10)) : 0,
  )

  return Number(`1e-${places}`)
}

/** Start value of a slider: the value on the step grid nearest to the middle. */
export const sliderMidpoint = (
  min: number,
  max: number,
  step = sliderDefaultStep(min, max),
): number => {
  const value = min + Math.round((max - min) / 2 / step) * step
  const places = Math.max(decimalPlaces(min), decimalPlaces(step))

  // Drop f64 noise such as 0.30000000000000004. toFixed allows 100 places.
  return places > 100 ? value : Number(value.toFixed(places))
}
