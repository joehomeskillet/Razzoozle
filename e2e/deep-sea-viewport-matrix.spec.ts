// e2e/deep-sea-viewport-matrix.spec.ts — WP-5: Viewport matrix + overflow handling
// Tests: HUD responsiveness across 4 viewport sizes, overflow UI fallback (1024x768).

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
  assertQuestionTextAbsent,
  verifyDeepSeaDisplay,
  DEEP_SEA_VIEWPORT_MATRIX,
  DEEP_SEA_OVERFLOW_VIEWPORT,
} from "./helpers/deep-sea"

const DEEP_P1 = "DeepP1"
const DEEP_P2 = "DeepP2"

test.describe("Deep-Sea viewport matrix (WP-5)", () => {
  test("presenter HUD responsiveness across viewports", async ({ browser }) => {
    test.setTimeout(600_000)
    const hostCtx = await browser.newContext()
    const player1Ctx = await browser.newContext()
    const player2Ctx = await browser.newContext()
    const displayCtx = await browser.newContext()

    const host = await hostCtx.newPage()
    const player1 = await player1Ctx.newPage()
    const player2 = await player2Ctx.newPage()
    const display = await displayCtx.newPage()

    const ctxs: BrowserContext[] = [hostCtx, player1Ctx, player2Ctx, displayCtx]

    try {
      let pin = ""

      await test.step("Setup: 2 players", async () => {
        await managerLogin(host)
        await ensureExperienceModesEnabled(host)
        await selectQuizRow(host)
        await openOptionsPanel(host)
        await setTeamModeAuto(host)
        await setExperienceModDeepSea(host)
        pin = await startQuizAndReadPin(host)

        await playerJoin(player1, pin, DEEP_P1)
        await playerJoin(player2, pin, DEEP_P2)
      })

      await test.step("Start game", async () => {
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
      })

      // Test normal viewport sizes
      for (const viewportSize of DEEP_SEA_VIEWPORT_MATRIX) {
        await test.step(`Viewport ${viewportSize.width}x${viewportSize.height}`, async () => {
          await display.setViewportSize(viewportSize)
          await verifyDeepSeaDisplay(display)
          const question = quizFixture.questions[0]
          await assertQuestionTextAbsent(display, [question.question || ""])
        })
      }

      // Play a few rounds to get into active game state
      await test.step("Play 2 rounds for phase testing", async () => {
        for (let round = 0; round < 2; round++) {
          const question = quizFixture.questions[round]
          await answerOneQuestion(question, player1, player2)
          if (round < 1) {
            const nextQ = quizFixture.questions[round + 1]
            await advanceToNext(host, player1, nextQ.type)
          }
        }
      })

      // Test overflow viewport (1024x768)
      await test.step(`Overflow viewport ${DEEP_SEA_OVERFLOW_VIEWPORT.width}x${DEEP_SEA_OVERFLOW_VIEWPORT.height}`, async () => {
        await display.setViewportSize(DEEP_SEA_OVERFLOW_VIEWPORT)

        const overflowIndicator = display.getByTestId("deep-sea-rank-overflow")
        const overflowExists = await overflowIndicator.isVisible().catch(() => false)

        if (overflowExists) {
          // Overflow fallback is shown
          await expect(overflowIndicator).toBeVisible()
        } else {
          // No horizontal scroll
          const noScroll = await display.evaluate(() => {
            return document.documentElement.scrollWidth <= document.documentElement.clientWidth
          })
          expect(noScroll).toBe(true)
        }

        const question = quizFixture.questions[1]
        await assertQuestionTextAbsent(display, [question.question || ""])
      })

    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })
})