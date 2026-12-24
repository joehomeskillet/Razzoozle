import { describe, expect, it } from "vitest"
import { frameClientToImageNorm, objectContainRect } from "./imageContain"

const frame = { left: 0, top: 0, width: 1000, height: 500 }

describe("objectContainRect", () => {
  it("letterboxes a portrait inside a wide frame", () => {
    expect(objectContainRect(1000, 500, 100, 200)).toEqual({
      x: 375,
      y: 0,
      width: 250,
      height: 500,
    })
  })
})

describe("frameClientToImageNorm", () => {
  it("ignores a click in the letterbox", () => {
    expect(frameClientToImageNorm(50, 100, frame, 100, 200)).toBeNull()
  })

  it("maps the left edge of the image to 0", () => {
    expect(frameClientToImageNorm(375, 0, frame, 100, 200)).toEqual({ x: 0, y: 0 })
  })

  it("returns null before the image size is known", () => {
    expect(frameClientToImageNorm(500, 250, frame, 0, 0)).toBeNull()
  })
})
