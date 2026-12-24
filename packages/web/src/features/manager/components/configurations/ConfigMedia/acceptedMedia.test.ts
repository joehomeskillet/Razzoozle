import { describe, expect, it } from "vitest"

import {
  isAcceptedManagerMedia,
  MANAGER_MEDIA_ACCEPT,
} from "./acceptedMedia"

describe("isAcceptedManagerMedia", () => {
  it("offers only the image and audio types the server stores", () => {
    expect(isAcceptedManagerMedia("image/png")).toBe(true)
    expect(isAcceptedManagerMedia("image/jpeg")).toBe(true)
    expect(isAcceptedManagerMedia("audio/mpeg")).toBe(true)
    expect(isAcceptedManagerMedia("audio/ogg")).toBe(true)
    expect(isAcceptedManagerMedia("video/mp4")).toBe(false)
    expect(isAcceptedManagerMedia("image/svg+xml")).toBe(false)
    expect(MANAGER_MEDIA_ACCEPT.split(",")).not.toContain("video/mp4")
    expect(MANAGER_MEDIA_ACCEPT.includes("video/*")).toBe(false)
  })
})
