import { expect, it } from "vitest"
import { mediaDisplayName } from "./acceptedMedia"

it.each([
  ["mass-hoch-76b9beec.webp", "mass-hoch"],
  ["foto-2026.webp", "foto-2026"],
  ["foto-20261230.webp", "foto-20261230"],
  ["foto-20261230-76b9beec.webp", "foto-20261230"],
  ["01a2aef4-d3ad-7634-8f0e-1b2c3d4e5f60-igel-9ce1f56a.webp", "igel"],
  ["MASS Hoch.v2.PNG", "MASS Hoch.v2"],
  ["76b9beec.webp", "76b9beec"],
  [".webp", ".webp"],
])("zeigt %s als %s", (filename, shown) => {
  expect(mediaDisplayName(filename)).toBe(shown)
})
