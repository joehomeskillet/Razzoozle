// e2e/deep-sea-success-path.spec.ts — WP-2: Success path + 3 players
// Tests: 3-player majority voting, monotonic progress tracking, question confidentiality.

import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import { hostClickStartGame, playerJoin } from "./helpers/flower-battle"
import {
  answerDeepSeaRound,
  deepSeaQuestions,
  openDeepSeaGame,
  advanceToNext,
  readDeepSeaPlayerProgress,
  assertQuestionTextAbsent,
  verifyDeepSeaDisplay,
} from "./helpers/deep-sea"
import type { LiveGame } from "./helpers/live-game"

const DEEP_P1 = "DeepP1"
const DEEP_P2 = "DeepP2"
const DEEP_P3 = "DeepP3"
const NUM_ROUNDS = 6

test.describe("Deep-Sea success path with 3 players (WP-2)", () => {
  test("3-player majority voting + monotonic progress", async ({ browser }) => {
    test.setTimeout(600_000)
    const hostCtx = await browser.newContext()
    const player1Ctx = await browser.newContext()
    const player2Ctx = await browser.newContext()
    const player3Ctx = await browser.newContext()
    const displayCtx = await browser.newContext()

    const host = await hostCtx.newPage()
    const player1 = await player1Ctx.newPage()
    const player2 = await player2Ctx.newPage()
    const player3 = await player3Ctx.newPage()
    const display = await displayCtx.newPage()

    const ctxs: BrowserContext[] = [hostCtx, player1Ctx, player2Ctx, player3Ctx, displayCtx]

    let game: LiveGame | undefined
    try {

      await test.step("Setup: login + 3 players join", async () => {
        game = await openDeepSeaGame(host)
        const { pin } = game

        await playerJoin(player1, pin, DEEP_P1)
        await playerJoin(player2, pin, DEEP_P2)
        await playerJoin(player3, pin, DEEP_P3)
      })

      await test.step("Start game and display", async () => {
        await hostClickStartGame(host)

        await displayCtx.addInitScript(
          ([p]) => {
            try {
              window.sessionStorage.setItem("display.pin", p)
            } catch {}
          },
          [game!.pin] as const,
        )
        await display.goto("/display/play?deepSeaE2EProbe=1")
        await verifyDeepSeaDisplay(display)
      })

      const progressValues = [await readDeepSeaPlayerProgress(player1)]
      let score = 0
      const ownScore = player1.getByTestId("deep-sea-player-status-score-pill")

      await test.step("Loop: 6 rounds with majority correct answers", async () => {
        for (let round = 0; round < NUM_ROUNDS; round++) {
          const question = deepSeaQuestions[round]
          await answerDeepSeaRound(question, [player1, player2, player3], [player2])

          await expect.poll(async () => Number(await ownScore.innerText())).toBeGreaterThan(score)
          score = Number(await ownScore.innerText())
          const progress = await Promise.all([player1, player3].map(readDeepSeaPlayerProgress))
          progressValues.push(Math.max(...progress))
          await assertQuestionTextAbsent(display, [question.question])
          if (round < NUM_ROUNDS - 1) {
            await advanceToNext(host, player1, deepSeaQuestions[round + 1].type)
          }
        }
      })

      await test.step("Verify monotonic progress", async () => {
        for (let i = 0; i < progressValues.length - 1; i++) {
          expect(progressValues[i + 1]).toBeGreaterThanOrEqual(progressValues[i])
        }
        expect(progressValues[progressValues.length - 1]).toBeGreaterThan(progressValues[0])
      })

    } finally {
      try {
        await game?.cleanup()
      } finally {
        await Promise.all(ctxs.map((context) => context.close()))
      }
    }
  })
})
