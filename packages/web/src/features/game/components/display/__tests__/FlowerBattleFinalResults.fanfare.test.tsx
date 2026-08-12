import { describe, it, expect, beforeEach, vi } from "vitest"
import { render } from "@testing-library/react"
import FlowerBattleFinalResults from "../FlowerBattleFinalResults"
import * as fanfareSound from "../../utils/finaleFanfareSound"
import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"

// Mock the fanfare sound hook
vi.mock("../../utils/finaleFanfareSound", () => ({
  playFinaleFanfareSound: vi.fn(),
}))

// Mock react-i18next
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (key.startsWith("game:teams.")) {
        return opts?.defaultValue || "Team"
      }
      if (key === "game:leaderboard.place") {
        return `Place ${opts?.rank}`
      }
      if (key === "game:podium.points") {
        return "Points"
      }
      return key
    },
  }),
}))

describe("FlowerBattleFinalResults with Fanfare (WP-33a)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("should trigger playFinaleFanfareSound on mount", () => {
    const projection: FinalResultsProjection = {
      teamStandings: [
        { teamId: "red", points: 100 },
        { teamId: "blue", points: 80 },
      ],
      displayResults: [],
    }

    render(
      <FlowerBattleFinalResults
        projection={projection}
        heading="Final Results"
      />
    )

    expect(fanfareSound.playFinaleFanfareSound).toHaveBeenCalledTimes(1)
  })

  it("should render finale container with correct test ID", () => {
    const projection: FinalResultsProjection = {
      teamStandings: [],
      displayResults: [
        { rank: 1, username: "Player 1", points: 100 },
      ],
    }

    const { getByTestId } = render(
      <FlowerBattleFinalResults
        projection={projection}
        heading="Game Over"
      />
    )

    expect(getByTestId("finale-container")).toBeTruthy()
  })

  it("should render heading with correct text", () => {
    const projection: FinalResultsProjection = {
      teamStandings: [],
      displayResults: [],
    }

    const { getByText } = render(
      <FlowerBattleFinalResults
        projection={projection}
        heading="Champion Results"
      />
    )

    expect(getByText("Champion Results")).toBeTruthy()
  })

  it("should only play fanfare once despite multiple renders", () => {
    const projection: FinalResultsProjection = {
      teamStandings: [{ teamId: "red", points: 100 }],
      displayResults: [],
    }

    const { rerender } = render(
      <FlowerBattleFinalResults
        projection={projection}
        heading="Results"
      />
    )

    // Clear mock call count
    vi.clearAllMocks()

    // Re-render with same props
    rerender(
      <FlowerBattleFinalResults
        projection={projection}
        heading="Results"
      />
    )

    // Effect should NOT run again (empty dependency array)
    expect(fanfareSound.playFinaleFanfareSound).not.toHaveBeenCalled()
  })
})
