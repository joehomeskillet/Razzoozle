import { expect, it } from "vitest"
import { figuresFor, landscapeHeight } from "./landscapeFit"

it.each([
  ["lobby", "stage", "full", 1366, 768, 123.3],
  ["podium", "stage", "full", 1366, 768, 119.7],
  ["ranking", "stage", "full", 1366, 768, 0],
  ["lobby", "stage", "side", 1366, 768, 95.1],
  ["question", "stage", "full", 1366, 768, 0],
  ["question", "stage", "side", 1366, 768, 0],
  ["reveal", "stage", "full", 1366, 768, 0],
  ["work", "stage", "full", 1366, 768, 0],
  ["lobby", "stage", "full", 1366, 700, 0],
  ["lobby", "stage", "full", 1000, 768, 0],
  ["lobby", "stage", "full", 2000, 1000, 0],
  ["start", "phone", "full", 390, 844, 214.0],
  ["lobby", "phone", "full", 390, 844, 214.0],
  ["question", "phone", "full", 390, 844, 0],
  ["start", "phone", "full", 390, 667, 139.1],
  ["start", "phone", "full", 360, 576, 0],
  ["start", "phone", "none", 390, 844, 0],
  // A laptop shows the picture of the waiting room behind the entry.
  ["start", "phone", "full", 1366, 768, 123.3],
  ["start", "phone", "full", 1920, 1080, 173.2],
  ["start", "phone", "full", 1024, 1024, 92.4],
  ["start", "phone", "none", 1366, 768, 0],
  ["start", "phone", "full", 1366, 719, 0],
  ["start", "phone", "full", 1023, 768, 0],
  ["start", "phone", "full", 2000, 1000, 0],
  // An upright tablet shows the pair as well, on the entry and in the waiting room.
  ["start", "phone", "full", 768, 1024, 153.6],
  ["lobby", "phone", "full", 768, 1024, 153.6],
  ["start", "phone", "full", 820, 1180, 164],
  ["start", "phone", "none", 768, 1024, 0],
  ["question", "phone", "full", 768, 1024, 0],
  ["start", "phone", "full", 600, 960, 0],
  ["lobby", "phone", "full", 768, 899, 0],
  ["lobby", "phone", "full", 1366, 768, 0],
  ["lobby", "stage", "none", 1366, 768, 0],
] as const)("landscapeHeight: %s, %s, %s, %d × %d", (scene, surface, fit, width, height, expected) => {
  expect(Math.abs(landscapeHeight(scene, surface, fit, width, height) - expected)).toBeLessThanOrEqual(0.5)
})

it.each([
  ["phone", 390, 844, "duo"],
  ["phone", 375, 667, "duo"],
  ["phone", 768, 1024, "pair"],
  ["phone", 1366, 768, "pair"],
  ["stage", 1366, 768, "pair"],
] as const)("figuresFor: %s, %d × %d", (surface, width, height, figures) => {
  expect(figuresFor(surface, width, height)).toBe(figures)
})
