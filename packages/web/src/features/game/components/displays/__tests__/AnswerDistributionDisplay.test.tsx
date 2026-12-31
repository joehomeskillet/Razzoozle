import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { AnswerDistributionDisplay } from "../AnswerDistributionDisplay"

// Mock animation hook
vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({
    item: () => ({}),
    container: () => ({}),
    tween: () => ({}),
    spring: {},
    reduced: false,
  }),
}))

// Mock utility functions
vi.mock("@razzoozle/web/features/game/utils/answers", () => ({
  RIGHT_MARK: "bg-ink text-surface",
  answerLabel: (key: number) => String.fromCharCode(65 + key), // A, B, C, D
  answerColor: (key: number) => `bg-answer-${key + 1}`,
}))

describe("AnswerDistributionDisplay", () => {
  it("renders bar chart with correct number of bars", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["Option A", "Option B", "Option C"]}
        responses={{ "0": 15, "1": 10, "2": 5 }}
        percentages={{ "0": "50%", "1": "33%", "2": "17%" }}
      />
    )

    // Should contain the response counts
    expect(html).toContain("15")
    expect(html).toContain("10")
    expect(html).toContain("5")
  })

  it("renders answer labels correctly", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["First", "Second"]}
        responses={{ "0": 20, "1": 30 }}
        percentages={{ "0": "40%", "1": "60%" }}
      />
    )

    // Verify labels (A for first, B for second)
    expect(html).toContain("A")
    expect(html).toContain("B")
  })

  it("applies height from percentages prop", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["Option"]}
        responses={{ "0": 100 }}
        percentages={{ "0": "75%" }}
      />
    )

    expect(html).toContain("height:75%")
  })

  it("lets every bar grow from the bottom instead of standing there at once", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["A", "B"]}
        responses={{ "0": 1, "1": 3 }}
        percentages={{ "0": "25%", "1": "75%" }}
      />,
    )

    const bars = html.match(/<div data-testid="distribution-bar-\d"[^>]*>/g)
    expect(bars).toHaveLength(2)
    for (const bar of bars!) {
      expect(bar).toContain("transform:scaleY(0)")
      expect(bar).toContain("origin-bottom")
    }
  })

  it("uses correct color classes for each answer", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["A", "B"]}
        responses={{ "0": 10, "1": 20 }}
        percentages={{ "0": "33%", "1": "67%" }}
      />
    )

    expect(html).toContain("bg-answer-1")
    expect(html).toContain("bg-answer-2")
  })

  it("handles missing response counts with zero default", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["X", "Y"]}
        responses={{ "1": 50 }}
        percentages={{ "0": "0%", "1": "100%" }}
      />
    )

    // First answer should show 0
    expect(html).toContain("0")
    expect(html).toContain("50")
  })

  it("includes grid layout with correct template columns", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["1", "2", "3", "4"]}
        responses={{ "0": 5, "1": 10, "2": 15, "3": 20 }}
        percentages={{
          "0": "20%",
          "1": "40%",
          "2": "60%",
          "3": "80%",
        }}
      />
    )

    expect(html).toContain("grid")
    expect(html).toContain("grid-template-columns:repeat(4, 1fr)")
  })

  it("includes motion container classes", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["Test"]}
        responses={{ "0": 1 }}
        percentages={{ "0": "100%" }}
      />
    )

    // Verify grid and flex layout classes
    expect(html).toContain("grid")
    expect(html).toContain("items-end")
    expect(html).toContain("gap-4")
  })

  it("names the shape in every bar without displaying the letter (A–D)", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["First", "Second", "Third", "Fourth"]}
        responses={{ "0": 10, "1": 20, "2": 30, "3": 40 }}
        percentages={{ "0": "10%", "1": "20%", "2": "30%", "3": "40%" }}
      />
    )

    // Four inline SVG shape icons (triangle, diamond, circle, square)
    expect(html.match(/<svg\b/g)?.length).toBe(4)
    expect(html).toContain('<polygon points="12,3 22,21 2,21"')
    expect(html).toContain('<polygon points="12,2 22,12 12,22 2,12"')
    expect(html).toContain('<circle cx="12" cy="12" r="10"')
    expect(html).toContain('<rect x="3" y="3" width="18" height="18" rx="1.5"')

    // Every shape has a letter for screen readers.
    for (const letter of ["A", "B", "C", "D"]) {
      expect(html).toContain(`aria-label="${letter}"`)
      expect(html).not.toContain(`>${letter}<`)
    }
  })

  it("renders the count outside the scaled bar so small shares never clip it", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["A", "B"]}
        responses={{ "0": 2, "1": 23 }}
        percentages={{ "0": "8%", "1": "92%" }}
      />,
    )

    const bars = html.match(/<div data-testid="distribution-bar-\d"[^>]*>.*?<\/div>/g)
    expect(bars).toHaveLength(2)
    for (const bar of bars!) {
      expect(bar).toMatch(/><\/div>$/)
    }
    expect(html).toMatch(/>2<\/span>/)
    expect(html).toMatch(/>23<\/span>/)
  })

  it("caps desktop chart height at clamp(10rem,28vh,32rem) so two answer rows stay visible", () => {
    const html = renderToStaticMarkup(
      <AnswerDistributionDisplay
        answers={["A", "B", "C", "D"]}
        responses={{ "0": 1, "1": 2, "2": 3, "3": 4 }}
        percentages={{ "0": "25%", "1": "50%", "2": "75%", "3": "100%" }}
      />
    )

    expect(html).toContain("md:max-h-[clamp(10rem,28vh,32rem)]")
    expect(html).not.toContain("lg:h-[clamp(16rem,45vh,32rem)]")
  })
})
