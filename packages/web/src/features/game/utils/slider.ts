/**
 * Start value of a slider: the middle of the range, snapped to the step grid
 * when the step is fractional (whole-number steps keep rounding to integers).
 */
export const sliderMidpoint = (min: number, max: number, step = 1): number => {
  const grid = Number.isInteger(step) ? 1 : step
  const value = min + Math.round((max - min) / 2 / grid) * grid

  // Drop f64 noise such as 0.30000000000000004.
  return Number(value.toFixed(10))
}
