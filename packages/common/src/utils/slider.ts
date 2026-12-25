/** Decimal places of the shortest notation: 0.25 → 2, 1e-11 → 11. */
export const decimalPlaces = (n: number): number => {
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

/** Value on the step grid, without f64 noise such as 0.30000000000000004. */
export const sliderGridValue = (min: number, step: number, ticks: number): number => {
  const value = min + ticks * step
  const places = Math.max(decimalPlaces(min), decimalPlaces(step))

  // toFixed allows 100 places.
  return places > 100 ? value : Number(value.toFixed(places))
}

/**
 * The selectable value nearest to a target beside the step grid. Undefined for
 * a target on the grid and for numbers that the validators reject.
 */
export const sliderNearestTarget = (
  min: number,
  max: number,
  correct: number,
  step = sliderDefaultStep(min, max),
): number | undefined => {
  if (!(step > 0 && correct >= min && correct <= max)) {
    return undefined
  }

  // The input ends at the last step within the range: 9 for 0 to 10 by 3.
  const lastTick = Math.floor((max - min) / step + 1e-9)
  const ticks = Math.min(Math.round((correct - min) / step), lastTick)
  const nearest = sliderGridValue(min, step, ticks)

  return nearest === correct ? undefined : nearest
}
