// e2e/vote-token-diagnosis.spec.ts — Diagnose für WP-VOTE-TOKEN
//
// Prüft, ob der player_token im localStorage vorhanden ist, bevor der Vote
// gesendet wird. Läuft bis zur Powerup-Offer-Phase und dumpt localStorage.
import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import quizFixture from "./fixtures/all-types-quiz.json" with { type: "json" }
import {
  answerOneQuestion,
  advanceToLeaderboardAndNext,
  ensureExperienceModesEnabled,
  hostClickStartGame,
  managerLogin,
  openOptionsPanel,
  playerJoin,
  selectQuizRow,
  setExperienceModeFlowerBattle,
  setTeamModeAuto,
  startQuizAndReadPin,
} from "./helpers/flower-battle"

const SCORED_QUESTION_INDICES = [0, 1, 2, 4, 5, 6, 7, 8, 9, 13, 14, 15]
const PLAYER1 = "VoteDiagP1"
const PLAYER2 = "VoteDiagP2"

test.describe("Vote Token Diagnosis (WP-VOTE-TOKEN)", () => {
  test("dump localStorage before powerup vote", async ({ browser }) => {
    test.setTimeout(300_000)

    const hostCtx = await browser.newContext()
    const player1Ctx = await browser.newContext()
    const player2Ctx = await browser.newContext()
    const host = await hostCtx.newPage()
    const player1 = await player1Ctx.newPage()
    const player2 = await player2Ctx.newPage()

    try {
      let pin = ""

      await test.step("01 manager login", async () => {
        await managerLogin(host)
      })

      await test.step("02 enable experience-modes", async () => {
        await ensureExperienceModesEnabled(host)
      })

      await test.step("03 select quiz", async () => {
        await selectQuizRow(host)
      })

      await test.step("04 open options panel", async () => {
        await openOptionsPanel(host)
      })

      await test.step("05 set team mode", async () => {
        await setTeamModeAuto(host)
      })

      await test.step("06 set flower_battle mode", async () => {
        await setExperienceModeFlowerBattle(host)
      })

      await test.step("07 start quiz", async () => {
        pin = await startQuizAndReadPin(host)
      })

      await test.step("08 player1 joins", async () => {
        await playerJoin(player1, pin, PLAYER1)
      })

      await test.step("09 player2 joins", async () => {
        await playerJoin(player2, pin, PLAYER2)
      })

      await test.step("10 host starts game", async () => {
        await hostClickStartGame(host)
      })

      await test.step("11 Q1", async () => {
        await answerOneQuestion(quizFixture.questions[SCORED_QUESTION_INDICES[0]], player1, player2)
      })

      await test.step("12 advance to Q2", async () => {
        await advanceToLeaderboardAndNext(host, player1, "boolean")
      })

      await test.step("13 Q2", async () => {
        await answerOneQuestion(quizFixture.questions[SCORED_QUESTION_INDICES[1]], player1, player2)
      })

      // DIAGNOSE: Powerup offer erscheint, prüfe localStorage VOR Vote
      await test.step("14 DIAGNOSE: dump localStorage before powerup vote", async () => {
        await expect(player1.getByTestId("flb-powerup-vote")).toBeVisible({
          timeout: 10_000,
        })

        // Get gameId from URL or store
        const gameId = await player1.evaluate(() => {
          // Try to extract from URL
          const match = window.location.pathname.match(/\/party\/([a-zA-Z0-9_-]+)/)
          return match ? match[1] : "UNKNOWN"
        })
        console.log(`[DIAGNOSIS] gameId = ${gameId}`)

        // Dump entire localStorage
        const localStorageData = await player1.evaluate(() => {
          const entries = Object.entries(localStorage)
            .map(([k, v]) => {
              // Truncate large values for readability
              const val = String(v).slice(0, 12)
              return [k, val]
            })
          return entries
        })

        console.log("[DIAGNOSIS] localStorage entries:")
        console.log(JSON.stringify(localStorageData, null, 2))

        // Explicitly check for player_token:${gameId}
        const playerToken = await player1.evaluate((gid) => {
          return localStorage.getItem(`player_token:${gid}`)
        }, gameId)

        console.log(`[DIAGNOSIS] player_token:${gameId} = ${playerToken ?? "NOT_FOUND"}`)

        // Log to stdout (will be captured by test reporter)
        if (!playerToken) {
          console.error(`[DIAGNOSIS] ERROR: player_token:${gameId} is missing from localStorage!`)
        } else {
          console.log(`[DIAGNOSIS] SUCCESS: player_token found (first 12 chars: ${playerToken.slice(0, 12)})`)
        }
      })
    } finally {
      await hostCtx.close()
      await player1Ctx.close()
      await player2Ctx.close()
    }
  })
})
