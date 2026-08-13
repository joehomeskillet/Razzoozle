// e2e/deep-sea-success-path.spec.ts — WP-2: Success path + 3 players
// Tests: 3-player majority voting, monotonic progress tracking, question confidentiality.

import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import quizFixture from "./fixtures/all-types-quiz.json" with { type: "json" }
import {
  answerOneQuestion,
  ensureExperienceModesEnabled,
  hostClickStartGame,
  managerLogin,
  openOptionsPanel,
  playerJoin,
  selectQuizRow,
  setTeamModeAuto,
  startQuizAndReadPin,
} from "./helpers/flower-battle"
import {
  setExperienceModDeepSea,
  advanceToNext,
  readDeepSeaPlayerProgress,
  assertQuestionTextAbsent,
  verifyDeepSeaDisplay,
} from "./helpers/deep-sea"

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

    try {
      let pin = ""

      await test.step("Setup: login + 3 players join", async () => {
        await managerLogin(host)
        await ensureExperienceModesEnabled(host)
        await selectQuizRow(host)
        await openOptionsPanel(host)
        await setTeamModeAuto(host)
        await setExperienceModDeepSea(host)
        pin = await startQuizAndReadPin(host)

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
          [pin] as const,
        )
        await display.goto("/display/play?deepSeaE2EProbe=1")
        await verifyDeepSeaDisplay(display)
      })

      const progressValues: number[] = []

      await test.step("Loop: 6 rounds with majority correct answers", async () => {
        for (let round = 0; round < NUM_ROUNDS; round++) {
          const qIdx = Math.min(round, quizFixture.questions.length - 1)
          const question = quizFixture.questions[qIdx]

          await answerOneQuestion(question, player1, player2)
          if (round < NUM_ROUNDS - 1) {
            const nextQ = quizFixture.questions[Math.min(qIdx + 1, quizFixture.questions.length - 1)]
            await advanceToNext(host, player1, nextQ.type)
          }

          const progress = await readDeepSeaPlayerProgress(player1)
          progressValues.push(progress)
          await assertQuestionTextAbsent(display, [question.question || ""])
        }
      })

      await test.step("Verify monotonic progress", async () => {
        for (let i = 0; i < progressValues.length - 1; i++) {
          expect(progressValues[i + 1]).toBeGreaterThanOrEqual(progressValues[i])
        }
        expect(progressValues[progressValues.length - 1]).toBeGreaterThan(progressValues[0])
      })

    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })
})