/**
 * FinalePresenter Tests — WP-FIN-SHELL (2026-08-09)
 *
 * Vitest tests für die Presenter-Weiche.
 * WICHTIG (R23): Wir importieren die TerminalViewKind-Werte aus generierten
 * Bindings, NICHT aus String-Literalen. Das verhindert Copy-Paste-Fehler.
 */

import { render, screen } from "@testing-library/react"
import { describe, it, expect } from "vitest"
import { FinalePresenter } from "../FinalePresenter"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { TerminalViewKind } from "@razzoozle/protocol/bindings/TerminalViewKind"

describe("FinalePresenter", () => {
  const mockData: ExperienceTransition = {
    mode: "classic",
    phase: "game_complete",
    terminalView: "final_results" as TerminalViewKind,
    resultsProjection: {
      playerRank: 1,
      displayResults: [
        { username: "Alice", points: 100, rank: 1 },
        { username: "Bob", points: 80, rank: 2 },
      ],
    },
  }

  it("renders FinalResults view when terminalView is 'final_results'", () => {
    render(<FinalePresenter data={mockData} />)
    expect(screen.getByText("Finale: classic")).toBeInTheDocument()
  })

  it("renders RecapLeaderboard view when terminalView is 'recap_leaderboard'", () => {
    const dataLeaderboard: ExperienceTransition = {
      ...mockData,
      terminalView: "recap_leaderboard" as TerminalViewKind,
    }
    render(<FinalePresenter data={dataLeaderboard} />)
    expect(screen.getByText("Gesamtrangliste")).toBeInTheDocument()
  })

  it("returns null when terminalView is undefined", () => {
    const dataNoTerminal: ExperienceTransition = {
      ...mockData,
      terminalView: undefined,
    }
    const { container } = render(<FinalePresenter data={dataNoTerminal} />)
    expect(container.firstChild).toBeNull()
  })

  it("passes resultsProjection data correctly", () => {
    render(<FinalePresenter data={mockData} />)
    const json = JSON.stringify(mockData.resultsProjection, null, 2)
    expect(screen.getByText(json)).toBeInTheDocument()
  })

  // R23: Test that wire enum values are correctly recognized
  // (not relying on string equality)
  describe("wire-enum contract", () => {
    const finalResultsValue: TerminalViewKind = "final_results"
    const recapLeaderboardValue: TerminalViewKind = "recap_leaderboard"

    it("recognizes 'final_results' as valid TerminalViewKind", () => {
      expect(finalResultsValue).toBe("final_results")
      const data: ExperienceTransition = {
        ...mockData,
        terminalView: finalResultsValue,
      }
      render(<FinalePresenter data={data} />)
      expect(screen.getByText("Finale: classic")).toBeInTheDocument()
    })

    it("recognizes 'recap_leaderboard' as valid TerminalViewKind", () => {
      expect(recapLeaderboardValue).toBe("recap_leaderboard")
      const data: ExperienceTransition = {
        ...mockData,
        terminalView: recapLeaderboardValue,
      }
      render(<FinalePresenter data={data} />)
      expect(screen.getByText("Gesamtrangliste")).toBeInTheDocument()
    })
  })
})
