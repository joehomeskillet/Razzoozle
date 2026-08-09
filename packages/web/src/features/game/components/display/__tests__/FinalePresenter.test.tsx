/**
 * FinalePresenter Tests — WP-FIN-SHELL + Integration (2026-08-09)
 *
 * R23: TerminalViewKind-Werte kommen aus den generierten Bindings.
 * Render via renderToStaticMarkup (Repo-Muster, kein @testing-library).
 */

import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { TerminalViewKind } from "../../../../../../../../rust/protocol/bindings/TerminalViewKind"
import gameDe from "../../../../../locales/de/game.json"
import { FinalePresenter } from "../FinalePresenter"

const renderPresenter = async (data: ExperienceTransition) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["game"],
    resources: { de: { game: gameDe } },
  })
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <FinalePresenter data={data} />
    </I18nextProvider>,
  )
}

const baseData: ExperienceTransition = {
  mode: "flowerBattle",
  phase: "game_complete",
  terminalView: "final_results" as TerminalViewKind,
  resultsProjection: {
    playerRank: 1,
    displayResults: [
      { username: "Alice", points: 100, rank: 1 },
      { username: "Bob", points: 80, rank: 2 },
    ],
    teamStandings: [{ teamId: "team-1", points: 180, playerCount: 2 }],
  },
}

describe("FinalePresenter", () => {
  it("rendert FlowerBattle-Finale als Team-Platzierung", async () => {
    const html = await renderPresenter(baseData)
    expect(html).toContain("Endergebnisse")
    expect(html).toContain("Team-1")
    expect(html).toContain("180")
  })

  it("rendert Pyramiden-Finale als Team-Platzierung", async () => {
    const html = await renderPresenter({ ...baseData, mode: "pyramidClimb" })
    expect(html).toContain("Endergebnisse")
    expect(html).toContain("Team-1")
    expect(html).toContain("180")
  })

  it("rendert Tiefsee-Finale bei mode=deepSeaEscape", async () => {
    const html = await renderPresenter({ ...baseData, mode: "deepSeaEscape" })
    expect(html).toContain("Endergebnisse")
    expect(html).toContain("Alice")
  })

  it("rendert Gesamtrangliste bei terminalView=recap_leaderboard", async () => {
    const html = await renderPresenter({
      ...baseData,
      terminalView: "recap_leaderboard" as TerminalViewKind,
    })
    expect(html).toContain("Gesamtrangliste")
  })

  it("rendert nichts ohne terminalView", async () => {
    const html = await renderPresenter({ ...baseData, terminalView: undefined })
    expect(html).toBe("")
  })

  it("rendert nichts bei final_results ohne resultsProjection", async () => {
    const html = await renderPresenter({
      ...baseData,
      resultsProjection: undefined,
    })
    expect(html).toBe("")
  })

  describe("wire-enum contract (R23)", () => {
    it("TerminalViewKind deckt beide Weichen-Werte", () => {
      const finalResults: TerminalViewKind = "final_results"
      const recap: TerminalViewKind = "recap_leaderboard"
      expect(finalResults).toBe("final_results")
      expect(recap).toBe("recap_leaderboard")
    })
  })
})
