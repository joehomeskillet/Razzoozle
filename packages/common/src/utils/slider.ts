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

export const SLIDER_TOLERANCE_FRACTION = 0.05

export const SLIDER_PRECISIONS = ["exact", "rough"] as const
export type SliderPrecision = (typeof SLIDER_PRECISIONS)[number]

export const sliderTolerance = (q: {
  min: number
  max: number
  correct: number
  step?: number
  precision?: SliderPrecision
}): number => {
  const { min, max, correct, step, precision } = q
  const range = max - min
  if (precision === undefined) {
    return Math.max(step ?? 0, range * SLIDER_TOLERANCE_FRACTION)
  }

  const effectiveStep = step ?? sliderDefaultStep(min, max)
  if (precision === "rough") return Math.max(effectiveStep, range * 0.1)

  const nearest = sliderNearestTarget(min, max, correct, effectiveStep) ?? correct
  return Math.max(effectiveStep / 2, Math.abs(correct - nearest))
}

/**
 * Accepted interval around `correct`. An explicit precision reports its
 * first and last selectable values. Legacy questions keep the raw interval.
 */
export const sliderToleranceRange = (
  min: number,
  max: number,
  correct: number,
  step?: number,
  precision?: SliderPrecision,
): { min: number; max: number } | undefined => {
  if (
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    !Number.isFinite(correct) ||
    min >= max ||
    correct < min ||
    correct > max ||
    (step !== undefined && (!Number.isFinite(step) || step <= 0)) ||
    [min, max, correct, step ?? 0].some((v) => Math.abs(v) > Number.MAX_SAFE_INTEGER)
  ) {
    return undefined
  }

  const tolerance = sliderTolerance({ min, max, correct, step, precision })
  const lower = Math.max(min, correct - tolerance)
  const upper = Math.min(max, correct + tolerance)

  if (precision !== undefined) {
    const gridStep = step ?? sliderDefaultStep(min, max)
    const end = (max - min) / gridStep
    const nextTick = Math.ceil(end)
    const lastTick = sliderGridValue(min, gridStep, nextTick) <= max
      ? nextTick
      : Math.floor(end)

    const endpoint = (limit: number, side: -1 | 1): number => {
      // Try the outer tick first. The scorer accepts a small f64 margin, so
      // a boundary such as 0.3 with step 0.1 can land on either side of it.
      const position = (limit - min) / gridStep
      // Beyond f64 tick indices the step is finer than the number can represent.
      if (!Number.isFinite(position)) return limit
      const tick = Math.min(side === -1 ? Math.floor(position) : Math.ceil(position), lastTick)
      const value = sliderGridValue(min, gridStep, tick)
      const margin = Math.min(
        2 * Number.EPSILON * (Math.abs(value) + Math.abs(correct) + tolerance),
        gridStep * 0.45,
      )
      return Math.abs(value - correct) <= tolerance + margin
        ? value
        : sliderGridValue(min, gridStep, tick - side)
    }

    const first = endpoint(lower, -1)
    const last = endpoint(upper, 1)
    return first <= last ? { min: first, max: last } : undefined
  }

  const places = Math.min(
    100,
    Math.max(
      decimalPlaces(min),
      decimalPlaces(max),
      decimalPlaces(correct),
      step !== undefined ? decimalPlaces(step) : 0,
    ) + 2,
  )
  const round = (n: number) => {
    const val = Number(n.toFixed(places))
    return val === 0 ? 0 : val
  }

  return {
    min: round(lower),
    max: round(upper),
  }
}
