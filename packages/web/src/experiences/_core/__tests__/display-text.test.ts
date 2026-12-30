import { Container, Text } from "pixi.js"
import { expect, it, vi } from "vitest"

import { displayFontSize, sceneNameSize, sharpenText } from "../display-text"

it.each([
  [1366, 768, 26.1],
  [1920, 1080, 36.7],
  [1024, 768, 26.1],
])("draws names for the last row at %ix%i", (width, height, expected) => {
  expect(Math.abs(displayFontSize(width, height) - expected)).toBeLessThan(0.2)
})

it.each([
  ["paired screen", 768, 0.711, 26.1],
  ["host below its toolbar", 692, 0.711, 26.1],
])("names on the %s have the same size on the wall", (_screen, height, scale, expected) => {
  vi.stubGlobal("innerHeight", 768)
  expect(Math.abs(sceneNameSize(1366, height, scale) * scale - expected)).toBeLessThan(0.2)
  // At 4:3 the toolbar makes the scene smaller, but not its names.
  expect(sceneNameSize(1024, height, 0.641) * 0.641).toBeCloseTo(displayFontSize(1024, 768))
  // A host on a phone.
  expect(sceneNameSize(390, height, 0.7) * 0.7).toBeCloseTo(16)
  vi.unstubAllGlobals()
})

it("follows the scale of the scene without a new matrix per frame", () => {
  const scene = new Container()
  const text = new Text({ text: "Mia" })
  scene.addChild(text)
  sharpenText(text)
  const transform = vi.spyOn(text, "getGlobalTransform")
  for (const scale of [1, 2.5]) {
    scene.scale.set(scale)
    text.onRender!({ resolution: 1 } as never)
    expect(text.resolution).toBe(Math.ceil(scale))
  }
  const [first, second] = transform.mock.results
  expect(second!.value).toBe(first!.value)
})
