import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import QuestionMedia from "./QuestionMedia"

const renderAt = (pathname: string, type: "image" | "video") => {
  vi.stubGlobal("window", { location: { pathname } })
  return renderToStaticMarkup(
    <QuestionMedia media={{ type, url: "/media/q.webp" }} alt="Frage" />,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("QuestionMedia on a weak handset", () => {
  it("reserves an image frame on the player and solo routes", () => {
    for (const path of ["/party/game-a", "/quizz/abc/solo"]) {
      const html = renderAt(path, "image")
      expect(html).toContain('class="mx-auto h-60 w-full sm:h-100"')
      expect(html).toContain('class="h-full w-full rounded-md object-contain"')
    }
  })

  it("starts video only after a tap and keeps it inline on the answering device", () => {
    const html = renderAt("/party/game-a", "video")

    expect(html).toContain('playsInline=""')
    expect(html).toContain('preload="metadata"')
    expect(html).toContain("aspect-video")
    expect(html).not.toContain("autoPlay")
  })

  it("keeps autoplay on the beamer and the host stage", () => {
    for (const path of ["/party/manager/game-a", "/display/play", "/satellite/game-a"]) {
      const html = renderAt(path, "video")
      expect(html).toContain('autoPlay=""')
      expect(html).toContain('playsInline=""')
      expect(html).not.toContain('preload="metadata"')
    }
  })
})
