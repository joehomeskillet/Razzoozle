import { sliderDefaultStep, sliderGridValue } from "@razzoozle/common/utils/slider"

export { sliderDefaultStep }

/** Start value of a slider: the value on the step grid nearest to the middle. */
export const sliderMidpoint = (
  min: number,
  max: number,
  step = sliderDefaultStep(min, max),
): number => sliderGridValue(min, step, Math.round((max - min) / 2 / step))
