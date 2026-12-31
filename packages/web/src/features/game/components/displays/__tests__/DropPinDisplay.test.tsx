import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { cleanup, find, findAll, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { DropPinDisplay } from "../DropPinDisplay"

// Mock translations and animation hooks
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const translations: Record<string, string> = {
        "game:dropPin.correctLocation": "Correct Location",
      }
      return translations[key] || key
    },
  }),
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({
    item: () => ({}),
    container: () => ({}),
    spring: {},
    reduced: false,
  }),
}))

describe("DropPinDisplay", () => {
  it("renders nothing when no content is provided", () => {
    const html = renderToStaticMarkup(<DropPinDisplay />)
    expect(html).toBe("")
  })

  it("renders nothing when all props are empty or null", () => {
    const html = renderToStaticMarkup(
      <DropPinDisplay
        media={undefined}
        correctAnswer={undefined}
        correctHotspotIndex={null}
      />
    )
    expect(html).toBe("")
  })

  it("renders with image only", () => {
    const html = renderToStaticMarkup(
      <DropPinDisplay media={{ url: "https://example.com/image.jpg" }} />
    )

    expect(html).toContain("https://example.com/image.jpg")
    expect(html).toContain("Correct Location")
  })

  it("renders with correct answer only", () => {
    const html = renderToStaticMarkup(
      <DropPinDisplay correctAnswer="Zone A" />
    )

    expect(html).toContain("Zone A")
    expect(html).toContain("bg-state-correct")
  })

  it("translates a legacy count without changing authored answers", () => {
    const html = renderToStaticMarkup(<DropPinDisplay correctAnswer="2 zone(s)" />)
    expect(html).not.toContain("zone(s)")
    expect(html).toContain("quizz:preview.zoneCount")
  })

  it("replaces the hint when a restored stage result has a broken legacy map", () => {
    setupDom()
    try {
      const url = "/missing-map.png"
      render(<DropPinDisplay stage media={{ url }} correctAnswer="2 zone(s)" />)
      perform(() => find(p => p.src === url).onError?.())
      expect(findAll(p => p.role === "alert").map(p => p.children)).toEqual(["game:dropPin.imageFailed"])
      expect(findAll(p => p.src === url || p.children === "Correct Location")).toHaveLength(0)
    } finally {
      cleanup()
    }
  })

  it("renders with hotspot index only", () => {
    const html = renderToStaticMarkup(
      <DropPinDisplay correctHotspotIndex={0} />
    )

    expect(html).toContain("Correct Location")
  })

  it("renders with all content", () => {
    const html = renderToStaticMarkup(
      <DropPinDisplay
        media={{ url: "https://example.com/image.jpg" }}
        correctAnswer="Zone B"
        correctHotspotIndex={1}
      />
    )

    expect(html).toContain("https://example.com/image.jpg")
    expect(html).toContain("Correct Location")
    expect(html).toContain("Zone B")
  })

  it("includes proper CSS classes for styling", () => {
    const html = renderToStaticMarkup(
      <DropPinDisplay media={{ url: "test.jpg" }} />
    )

    expect(html).toContain("text-center")
    expect(html).toContain("bg-surface")
    expect(html).toContain("rounded-theme")
  })
})
