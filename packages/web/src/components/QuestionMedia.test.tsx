import { MEDIA_TYPES } from "@razzoozle/common/constants"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import QuestionMedia from "./QuestionMedia"

describe("QuestionMedia", () => {
  it("sets playsInline so a phone does not open the video fullscreen", () => {
    const html = renderToStaticMarkup(
      <QuestionMedia media={{ type: MEDIA_TYPES.VIDEO, url: "/clip.mp4" }} alt="Frage" />,
    )
    expect(html).toContain("<video")
    // react-dom/server keeps the React prop name; the DOM attribute is playsinline.
    expect(html).toMatch(/playsinline|playsInline/)
  })
})
