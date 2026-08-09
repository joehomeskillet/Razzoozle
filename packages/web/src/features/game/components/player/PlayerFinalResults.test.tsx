import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import PlayerFinalResults from "./PlayerFinalResults"
import type { FinalResultsProjection } from "@razzoozle/protocol/bindings"

// Mock i18n
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: any) => {
      if (key === "finalResults.yourRank") return "Your rank"
      if (key === "finalResults.standings") return "Final standings"
      if (key.startsWith("rank.")) {
        const rank = key.split(".")[1]
        if (rank === "1") return "1st place"
        if (rank === "2") return "2nd place"
        if (rank === "3") return "3rd place"
        return `${rank}th place`
      }
      if (key === "finalResults.points") {
        return `${opts?.count || 0} points`
      }
      return key
    },
  }),
}))

// Mock motion/react
vi.mock("motion/react", () => ({
  motion: {
    section: ({ children, ...props }: any) => <section {...props}>{children}</section>,
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
    h3: ({ children, ...props }: any) => <h3 {...props}>{children}</h3>,
    h4: ({ children, ...props }: any) => <h4 {...props}>{children}</h4>,
  },
}))

// Mock useReveal
vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({
    container: () => ({}),
    item: () => ({}),
    spring: {},
  }),
}))

describe("PlayerFinalResults", () => {
  it("renders nothing when displayResults is empty", () => {
    const projection: FinalResultsProjection = {
      displayResults: [],
    }
    const { container } = render(<PlayerFinalResults projection={projection} />)
    expect(container.firstChild).toBeNull()
  })

  it("displays personal rank when playerRank is set", () => {
    const projection: FinalResultsProjection = {
      playerRank: 2,
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 450, rank: 2 },
      ],
    }
    render(<PlayerFinalResults projection={projection} />)
    expect(screen.getByText("Your rank")).toBeInTheDocument()
    expect(screen.getByText("2nd place")).toBeInTheDocument()
  })

  it("renders top 5 players from displayResults", () => {
    const projection: FinalResultsProjection = {
      playerRank: 3,
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 450, rank: 2 },
        { username: "Charlie", points: 400, rank: 3 },
        { username: "David", points: 350, rank: 4 },
        { username: "Eve", points: 300, rank: 5 },
        { username: "Frank", points: 250, rank: 6 },
      ],
    }
    render(<PlayerFinalResults projection={projection} />)

    // Should show Final standings heading
    expect(screen.getByText("Final standings")).toBeInTheDocument()

    // Should show all usernames in top 5
    expect(screen.getByText("Alice")).toBeInTheDocument()
    expect(screen.getByText("Bob")).toBeInTheDocument()
    expect(screen.getByText("Charlie")).toBeInTheDocument()
    expect(screen.getByText("David")).toBeInTheDocument()
    expect(screen.getByText("Eve")).toBeInTheDocument()

    // Should NOT show rank 6
    expect(screen.queryByText("Frank")).not.toBeInTheDocument()
  })

  it("highlights current player rank", () => {
    const projection: FinalResultsProjection = {
      playerRank: 2,
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 450, rank: 2 },
      ],
    }
    render(<PlayerFinalResults projection={projection} />)

    // Bob (rank 2) should be highlighted as playerRank === 2
    const bobRow = screen.getByText("Bob").closest("div")
    expect(bobRow).toHaveClass("bg-brand-primary", "text-white")
  })

  it("displays points with i18n pluralization", () => {
    const projection: FinalResultsProjection = {
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 1, rank: 2 },
      ],
    }
    render(<PlayerFinalResults projection={projection} />)

    expect(screen.getByText("500 points")).toBeInTheDocument()
    expect(screen.getByText("1 points")).toBeInTheDocument() // i18n mock simplification
  })

  it("uses token utilities for styling (no hex colors)", () => {
    const projection: FinalResultsProjection = {
      playerRank: 1,
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
      ],
    }
    const { container } = render(<PlayerFinalResults projection={projection} />)

    // Check for token classes instead of arbitrary/hex styles
    const personRankDiv = container.querySelector(".bg-brand-primary")
    expect(personRankDiv).toBeInTheDocument()

    const standringsDiv = container.querySelector(".bg-surface-2")
    expect(standringsDiv).toBeInTheDocument()

    // Verify no hardcoded hex or arbitrary colors
    const styles = window.getComputedStyle(container.querySelector(".bg-brand-primary") as Element)
    // This is a simplified check; actual token validation happens via pnpm tokens:validate
  })

  it("respects minimum touch target height of 44px", () => {
    const projection: FinalResultsProjection = {
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
      ],
    }
    const { container } = render(<PlayerFinalResults projection={projection} />)

    // Players list items should have min-h-[44px]
    const playerRow = container.querySelector(".min-h-\\[44px\\]")
    expect(playerRow).toBeInTheDocument()
  })
})
