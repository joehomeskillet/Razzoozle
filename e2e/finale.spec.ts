// e2e/finale.spec.ts — Player Finale Endpoint E2E Tests
// 
// Flows:
// 1. Manager starts game → players join → answer questions → reach game_complete phase
// 2. FinalResultsProjection renders on satellite/player views
// 3. terminalView switches between "final_results" and "recap_leaderboard" via host action
// 4. Verify the 44px standings rows and rank labels in all six locales
//
// Status: Integration test against live twins (requires auth credentials + E2E_PW env)

import { expect, test, type Browser, type Page } from "@playwright/test"
import { playerJoin } from "./helpers/flower-battle"
import {
  answerLiveQuestion,
  finishExperienceGame,
  openBeamer,
  openLiveGame,
  playerViewports,
  startLiveGame,
  type LiveGame,
} from "./helpers/live-game"

const questions = [{
  type: "choice",
  question: "What is two plus two?",
  answers: ["Three", "Four"],
  solutions: [1],
  time: 60,
  cooldown: 5,
}]

async function joinFinalePlayers(browser: Browser, game: LiveGame, languages: string[]) {
  return Promise.all(languages.map(async (language, index) => {
    const context = await browser.newContext({
      ...playerViewports[index % playerViewports.length],
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    })
    game.playerContexts.push(context)
    const player = await context.newPage()
    await player.addInitScript((lang) => localStorage.setItem("i18nextLng", lang), language)
    await playerJoin(player, game.pin, `Finale-${index + 1}`)
    await expect(game.host.getByText(`Finale-${index + 1}`, { exact: true })).toBeVisible()
    return player
  }))
}

async function playFinale(game: LiveGame, players: Page[]) {
  await startLiveGame(game)
  await Promise.all(players.map((player) => answerLiveQuestion(player, "Four")))
  await finishExperienceGame(game)
}

test.describe("PlayerFinalResults — Finale-Ansicht (Integration gegen Live-Twin)", () => {
  test.setTimeout(120_000)

  test("displays final results and recap leaderboard after game_complete", async ({ browser, page }) => {
    const game = await openLiveGame(page, { questions, experienceMode: "flower_battle", autoTeams: true })
    try {
      const beamer = await openBeamer(browser, game)
      const players = await joinFinalePlayers(browser, game, ["de", "de"])
      await playFinale(game, players)

      const playerFinale = players[0].getByTestId("finale-container")
      await expect(playerFinale.getByText("Deine Platzierung", { exact: true })).toBeVisible()
      await expect(beamer.getByTestId("finale-container")).toBeVisible()

      await page.getByRole("button", { name: "Gesamtrangliste", exact: true }).click()
      const standings = beamer.getByTestId("final-standings")
      await expect(standings.getByText("Finale-1", { exact: true })).toBeVisible()
      await expect(standings.getByText("Finale-2", { exact: true })).toBeVisible()
      await expect(playerFinale).toBeVisible()

      await page.getByRole("button", { name: "Zurück", exact: true }).click()
      await expect(beamer.getByTestId("finale-container")).toBeVisible()
      await expect(standings).toHaveCount(0)
      await expect(playerFinale).toBeVisible()
    } finally {
      await game.cleanup()
    }
  })

  test("respects 44px minimum touch target for player entries", async ({ browser, page }) => {
    const game = await openLiveGame(page, { questions, experienceMode: "flower_battle", autoTeams: true })
    try {
      const players = await joinFinalePlayers(browser, game, ["de", "de", "de"])
      await playFinale(game, players)

      for (const [index, player] of players.entries()) {
        const ownRow = player.getByTestId("finale-container").locator('[aria-current="true"]')
        await expect(ownRow.getByText(`Finale-${index + 1}`, { exact: true })).toBeVisible()
        expect((await ownRow.boundingBox())?.height).toBeGreaterThanOrEqual(44)
      }
    } finally {
      await game.cleanup()
    }
  })

  test("applies i18n translations correctly for final results", async ({ browser, page }) => {
    const rankLabels = {
      de: "Deine Platzierung",
      en: "Your rank",
      fr: "Ton rang",
      it: "La tua posizione",
      es: "Tu rango",
      zh: "你的排名",
    }
    const game = await openLiveGame(page, { questions, experienceMode: "flower_battle", autoTeams: true })
    try {
      const labels = Object.values(rankLabels)
      const players = await joinFinalePlayers(browser, game, Object.keys(rankLabels))
      await playFinale(game, players)

      for (const [index, player] of players.entries()) {
        await expect(player.getByTestId("finale-container").getByText(labels[index], { exact: true })).toBeVisible()
      }
    } finally {
      await game.cleanup()
    }
  })
})
