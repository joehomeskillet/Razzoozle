import { expect, it } from "vitest"
import { twMerge } from "./twMerge"

it.each([
  ["rounded-theme", "rounded-lg"],
  ["text-stage-title", "text-base"],
  ["text-stage-value", "text-lg"],
  ["text-stage-label", "text-sm"],
  ["shadow-flat", "shadow-none"],
])("resolves %s in either order without losing colours", (theme, standard) => {
  const colours = "text-game-fg shadow-ink"
  expect(twMerge(colours, theme, standard)).toBe(`${colours} ${standard}`)
  expect(twMerge(colours, standard, theme)).toBe(`${colours} ${theme}`)
})
