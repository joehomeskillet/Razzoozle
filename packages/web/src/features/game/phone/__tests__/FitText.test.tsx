import { expect, it } from "vitest"
import { fitSize } from "../FitText"

it("fit_size_cases", () => {
  const fit = (oneLine: number, longestWord: number, available = 350) =>
    fitSize({ oneLine, longestWord, available, max: 180, min: 40 })

  expect(fit(240, 240)).toEqual({ size: 145, wrap: false, breakWord: false })
  expect(fit(90, 90)).toEqual({ size: 180, wrap: false, breakWord: false })
  expect(fit(1200, 500)).toEqual({ size: 40, wrap: true, breakWord: false })
  expect(fit(1400, 1400)).toEqual({ size: 25, wrap: true, breakWord: false })
  expect(fit(2400, 2400)).toEqual({ size: 17, wrap: true, breakWord: true })
  expect(fit(240, 240, 0)).toEqual({ size: 40, wrap: true, breakWord: false })
})
