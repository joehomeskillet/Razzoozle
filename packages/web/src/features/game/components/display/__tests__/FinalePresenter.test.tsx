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
import hudDe from "../../../../../locales/de/experience_hud.json"
import { FinalePresenter } from "../FinalePresenter"

const renderPresenter = async (data: ExperienceTransition) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["game"],
    resources: { de: { game: gameDe, experience_hud: hudDe } },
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
  const background = { seed: "7", recipeVersion: 1 }
  const teams = [
    { teamId: "red", points: 500, playerCount: 2 },
    { teamId: "blue", points: 500, playerCount: 1 },
    { teamId: "green", points: 200, playerCount: 1 },
  ]

  it("keeps tied quiz scores level even when the climbers reached different steps", async () => {
    const html = await renderPresenter({
      ...baseData, mode: "pyramidClimb",
      resultsProjection: { displayResults: [], teamStandings: teams },
      payload: { mode: "pyramid", data: { background, stepCount: 12,
        teamSteps: teams.map(({ teamId, points }, i) => ({
          teamId, name: teamId, score: points, step: 4 + i, rank: i + 1, delta: 0, answeredCount: 1, memberCount: 1,
        })),
      } },
    })
    const rows = html.split("<li ").slice(1)
    expect(rows[0]).toContain("Adler")
    expect(rows[0]).toContain("Stufe 5")
    expect(rows[1]).toContain("Stufe 4")
    expect(rows[1]).toContain("Platz 1")
    expect(rows[2]).toContain("Platz 3")
  })

  it("shows the flower and the points of a team, and nothing that does not decide", async () => {
    const html = await renderPresenter({
      ...baseData,
      resultsProjection: { displayResults: [], teamStandings: teams.map((team, i) => ({
        ...team, rank: i + 1, growthStage: 9 - i,
      })) },
      payload: { mode: "flowerBattle", data: { state: { background, phase: "end", powerups: [],
        teams: teams.map(({ teamId }, i) => ({
          name: teamId, growthStage: 9 - i, sunPoints: 2, sunPointsTarget: 4,
          members: [], shield: 0, hp: 100, effects: [],
        })),
      } } },
    })
    const rows = html.split("<li ").slice(1)
    expect(rows[0]).toContain("Blüte 9")
    expect(rows[0]).toContain("Punkte: 500")
    expect(rows[1]).toContain("Platz 2")
    expect(html).not.toContain("Sonnenpunkte")
  })

  it("ends the deep sea with the points, as the phones do", async () => {
    const html = await renderPresenter({
      ...baseData, mode: "deepSeaEscape",
      payload: { mode: "deepSea", data: { background, players: [
        { playerId: "b", name: "Bob", rank: 2, score: 80, streak: 0, answered: true, progress: 0.8 },
        { playerId: "a", name: "Alice", rank: 1, score: 100, streak: 0, answered: true, progress: 1 },
      ] } },
    })
    expect(html.split("<li ").slice(1)[1]).toContain('<span aria-hidden="true">')
    expect(html).not.toMatch(/\d\s%/)
  })

  it("rendert FlowerBattle-Finale als Team-Platzierung", async () => {
    const html = await renderPresenter(baseData)
    expect(html).toContain("Rangliste")
    expect(html).toContain("Team-1")
    expect(html).toContain("180")
  })

  it("rendert Pyramiden-Finale als Team-Platzierung", async () => {
    const html = await renderPresenter({ ...baseData, mode: "pyramidClimb" })
    expect(html).toContain("Rangliste")
    expect(html).toContain("Team-1")
    expect(html).toContain("180")
  })

  it("rendert Tiefsee-Finale bei mode=deepSeaEscape", async () => {
    const html = await renderPresenter({ ...baseData, mode: "deepSeaEscape" })
    expect(html).toContain("Rangliste")
    expect(html).toContain("Alice")
  })

  it.each(["flowerBattle", "pyramidClimb", "deepSeaEscape"])("zeigt den Ergebniskopf ohne Bild in %s", async (mode) => {
    const html = await renderPresenter({ ...baseData, mode })
    const heading = html.slice(html.indexOf("<header"), html.indexOf("</header>"))
    expect(heading).toContain("Rangliste")
    expect(heading).not.toContain("<img")
  })

  it("zeigt bei game_failed weiterhin die Ergebnisse, ohne Weltbild", async () => {
    const html = await renderPresenter({ ...baseData, phase: "game_failed" })
    expect(html).toContain("Team-1")
    expect(html).not.toContain("rz-world-")
  })

  it("keeps the standings without art when the Deep Sea result records a failure", async () => {
    const html = await renderPresenter({
      ...baseData,
      mode: "deepSeaEscape",
      resultsProjection: { ...baseData.resultsProjection!, winnerTeamIds: [] },
    })
    expect(html).toContain("Alice")
    expect(html).not.toContain("rz-world-")
  })

  it("rendert Gesamtrangliste bei terminalView=recap_leaderboard", async () => {
    const html = await renderPresenter({
      ...baseData,
      terminalView: "recap_leaderboard" as TerminalViewKind,
    })
    expect(html).toContain("Rangliste")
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
