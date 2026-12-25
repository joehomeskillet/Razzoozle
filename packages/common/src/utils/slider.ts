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
