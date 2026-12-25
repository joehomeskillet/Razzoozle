import { decimalPlaces, sliderDefaultStep } from "@razzoozle/common/utils/slider"

export { sliderDefaultStep }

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
