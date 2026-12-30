// e2e/finale.spec.ts — Player Finale Endpoint E2E Tests
// 
// Flows:
// 1. Manager starts game → players join → answer questions → reach game_complete phase
// 2. The end board opens on satellite and phones
// 3. terminalView switches between "final_results" and "recap_leaderboard" via host action
// 4. Verify the 44px standings rows and rank labels in all six locales
//
// Status: Integration test against live twins (requires auth credentials + E2E_PW env)

import { expect, test, type Browser, type Page } from "@playwright/test"
import de from "../packages/web/src/locales/de/game.json" with { type: "json" }
import en from "../packages/web/src/locales/en/game.json" with { type: "json" }
import es from "../packages/web/src/locales/es/game.json" with { type: "json" }
import fr from "../packages/web/src/locales/fr/game.json" with { type: "json" }
import it from "../packages/web/src/locales/it/game.json" with { type: "json" }
import zh from "../packages/web/src/locales/zh/game.json" with { type: "json" }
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
      await expect(playerFinale.getByRole("heading", { name: /gewinn/ })).toBeVisible()
      await expect(beamer.getByTestId("finale-container")).toBeVisible()

      await page.getByRole("button", { name: "Alle Plätze", exact: true }).click()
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
        await player.getByTestId("finale-container").getByRole("button", { name: "Rangliste", exact: true }).click()
        const ownRow = player.getByTestId("finale-container").locator('[aria-current="true"]')
        await expect(ownRow.getByText(`Finale-${index + 1}`, { exact: true })).toBeVisible()
        expect((await ownRow.boundingBox())?.height).toBeGreaterThanOrEqual(44)
      }
    } finally {
      await game.cleanup()
    }
  })

  test("applies i18n translations correctly for final results", async ({ browser, page }) => {
    const newGame = {
      de: de.finalResults.newGame,
      en: en.finalResults.newGame,
      fr: fr.finalResults.newGame,
      it: it.finalResults.newGame,
      es: es.finalResults.newGame,
      zh: zh.finalResults.newGame,
    }
    const game = await openLiveGame(page, { questions, experienceMode: "flower_battle", autoTeams: true })
    try {
      const labels = Object.values(newGame)
      const players = await joinFinalePlayers(browser, game, Object.keys(newGame))
      await playFinale(game, players)

      for (const [index, player] of players.entries()) {
        await expect(player.getByTestId("player-finished-new-game")).toHaveText(labels[index])
      }
    } finally {
      await game.cleanup()
    }
  })
})
