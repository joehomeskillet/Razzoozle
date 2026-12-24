import { describe, expect, it } from "vitest"
import { mediaUploadValidator } from "./media"

describe("mediaUploadValidator", () => {
  it("accepts the server's supported image and audio formats", () => {
    for (const mime of ["image/png", "image/jpeg", "image/webp", "audio/mpeg", "audio/mp3", "audio/wav", "audio/ogg"]) {
      expect(mediaUploadValidator.safeParse({
        filename: "asset",
        dataUrl: `data:${mime};base64,YQ==`,
      }).success).toBe(true)
    }
  })

  it.each(["video/mp4", "image/gif", "audio/flac"])("rejects %s", (mime) => {
    expect(mediaUploadValidator.safeParse({
      filename: "asset",
      dataUrl: `data:${mime};base64,YQ==`,
    }).success).toBe(false)
  })
})
