import { describe, expect, it } from "vitest"
import {
  frameClientToImageNorm,
  frameZoneToImage,
  objectContainRect,
  pinPointFromClient,
} from "./imageContain"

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

describe("frameZoneToImage", () => {
  it("maps a zone that covers the portrait and drops a letterbox zone", () => {
    const content = objectContainRect(1000, 500, 100, 200)
    const wide = { width: 1000, height: 500 }
    const covering = {
      x: content.x / wide.width,
      y: content.y / wide.height,
      w: content.width / wide.width,
      h: content.height / wide.height,
    }
    expect(frameZoneToImage(covering, content, wide)).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    expect(frameZoneToImage({ x: 0.05, y: 0.4, w: 0.1, h: 0.2 }, content, wide)).toBeNull()
  })
})

describe("pinPointFromClient", () => {
  it("keeps a legacy frame hit in the portrait letterbox and rejects it on the image", () => {
    const wide = { left: 0, top: 0, width: 1600, height: 900 }
    const zone = { x: 0.05, y: 0.4, w: 0.1, h: 0.2 }
    const clientX = (zone.x + zone.w / 2) * wide.width
    const clientY = (zone.y + zone.h / 2) * wide.height
    expect(pinPointFromClient("image", clientX, clientY, wide, 900, 1600)).toBeNull()
    const framePoint = pinPointFromClient("frame", clientX, clientY, wide, 900, 1600)
    expect(framePoint).not.toBeNull()
    expect(framePoint!.x).toBeGreaterThanOrEqual(zone.x)
    expect(framePoint!.x).toBeLessThanOrEqual(zone.x + zone.w)
    expect(framePoint!.y).toBeGreaterThanOrEqual(zone.y)
    expect(framePoint!.y).toBeLessThanOrEqual(zone.y + zone.h)
  })
})
