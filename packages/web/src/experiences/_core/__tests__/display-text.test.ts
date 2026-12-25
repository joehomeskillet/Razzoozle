import { Container, Text } from "pixi.js"
import { expect, it, vi } from "vitest"

import { sharpenText } from "../display-text"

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
