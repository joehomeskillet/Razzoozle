import { act } from "react"
import { cleanup, find, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import gameDe from "@razzoozle/web/locales/de/game.json"
import { MicroLessonViewer } from "./MicroLessonViewer"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; current?: number; total?: number; index?: number }) => {
      const label = key.replace("game:microLesson.", "") as keyof typeof gameDe.microLesson
      let str = gameDe.microLesson[label] ?? options?.defaultValue ?? key
      if (options?.current) str = str.replace("{{current}}", String(options.current))
      if (options?.total) str = str.replace("{{total}}", String(options.total))
      if (options?.index) str = str.replace("{{index}}", String(options.index))
      return str
    },
  }),
}))

describe("MicroLessonViewer Component (Issue #470 / SDD #470)", () => {
  const sampleSlides = [
    { id: "slide-1", title: "Einführung in Antigravity", content: "Antigravity ist das neue Agentic Platform System.", type: "text" as const },
    { id: "slide-2", title: "Architektur", content: "Monorepo mit Node, Socket.io und Rust Backend.", type: "text" as const },
  ]

  it("renders first slide title and content initially", () => {
    const html = renderToStaticMarkup(
      <MicroLessonViewer slides={sampleSlides} />
    )

    expect(html).toContain("Einführung in Antigravity")
    expect(html).toContain("Antigravity ist das neue Agentic Platform System.")
    expect(html).toContain("Abschnitt 1 von 2")
  })

  it("formats each line while preserving numbered and bulleted prefixes", () => {
    const html = renderToStaticMarkup(
      <MicroLessonViewer slides={[{ ...sampleSlides[0], content: "Zähle bis **sechs**.\n1. **Eins**\n- **Zwei**" }]} />,
    )
    expect(html).toContain("<strong>sechs</strong>")
    expect(html).toContain("1. <strong>Eins</strong>")
    expect(html).toContain("- <strong>Zwei</strong>")
  })

  it("starts every new slide at its top and hands it the focus, so that it is read out", () => {
    setupDom()
    const focused: unknown[] = []
    const scrolled = vi.fn()
    const create = document.createElement.bind(document)
    document.createElement = ((tag: string) =>
      Object.assign(create(tag), {
        focus(this: HTMLElement) { focused.push(this.getAttribute("data-testid")) },
        scrollIntoView: scrolled,
      })) as typeof document.createElement
    try {
      render(<MicroLessonViewer slides={sampleSlides} />)
      expect(focused).toEqual([])
      expect(scrolled).not.toHaveBeenCalled()

      const press = (id: string) => act(() => find((p) => p["data-testid"] === id).onClick({ timeStamp: 1000 }))
      press("microlesson-next")
      expect(focused).toEqual(["microlesson-slide-slide-2"])
      expect(find((p) => p["data-testid"] === "microlesson-slide-slide-2").tabIndex).toBe(-1)
      expect(scrolled).toHaveBeenCalledOnce()
      press("microlesson-prev")
      expect(focused.at(-1)).toBe("microlesson-slide-slide-1")
      expect(scrolled).toHaveBeenCalledTimes(2)
    } finally {
      cleanup()
    }
  })

  it("renders slide counter and dots container", () => {
    const html = renderToStaticMarkup(
      <MicroLessonViewer slides={sampleSlides} />
    )

    expect(html).toContain('data-testid="microlesson-dots"')
    expect(html).toContain('data-testid="microlesson-slide-slide-1"')
  })

  it.each([false, true])("sets disabled=%s on every slide button", (disabled) => {
    const html = renderToStaticMarkup(<MicroLessonViewer slides={sampleSlides} disabled={disabled} />)
    const dots = html.match(/<button[^>]*aria-label="Zu Abschnitt [12] wechseln"[^>]*>/g) ?? []
    expect(dots).toHaveLength(sampleSlides.length)
    for (const dot of dots) expect(dot.includes('disabled=""')).toBe(disabled)
  })

  it("drops the counter, dots and back button for a single slide", () => {
    const html = renderToStaticMarkup(
      <MicroLessonViewer slides={sampleSlides.slice(0, 1)} />
    )

    expect(html).toContain("Einführung in Antigravity")
    expect(html).not.toContain('data-testid="microlesson-dots"')
    expect(html).not.toContain('data-testid="microlesson-prev"')
    expect(html).not.toContain("Abschnitt 1 von 1")
  })

  it("disables prev button on first slide", () => {
    const html = renderToStaticMarkup(
      <MicroLessonViewer slides={sampleSlides} />
    )

    expect(html).toContain('data-testid="microlesson-prev"')
    expect(html).toContain("disabled")
  })

  it("supports testIdPrefix prop for custom test isolation", () => {
    const html = renderToStaticMarkup(
      <MicroLessonViewer slides={sampleSlides} testIdPrefix="kiosk-" />
    )

    expect(html).toContain('data-testid="kiosk-microlesson-container"')
    expect(html).toContain('data-testid="kiosk-microlesson-prev"')
    expect(html).toContain('data-testid="kiosk-microlesson-next"')
  })

  it("renders image media element when type is image", () => {
    const mediaSlides = [
      { id: "slide-1", title: "Image Slide", content: "Description", type: "image" as const, mediaUrl: "https://example.com/demo.png" },
    ]

    const html = renderToStaticMarkup(
      <MicroLessonViewer slides={mediaSlides} />
    )

    expect(html).toContain('src="https://example.com/demo.png"')
  })

  it("exports MicroLessonViewer function component", () => {
    expect(typeof MicroLessonViewer).toBe("function")
  })
})
