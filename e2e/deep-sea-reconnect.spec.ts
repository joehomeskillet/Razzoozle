// e2e/deep-sea-reconnect.spec.ts — WP-4: Display reconnect during game
// Tests: page.reload() on display during active round recovers state without replay.
// Server fix verified: rust/server/src/socket/manager/auth.rs Z.49-108 (WP #959)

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
  getDeepSeaE2EIdentity,
} from "./helpers/deep-sea"

const DEEP_P1 = "DeepP1"
const DEEP_P2 = "DeepP2"

test.describe("Deep-Sea display reconnect (WP-4)", () => {
  test("reconnect during game + instant recovery", async ({ browser }) => {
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

      await test.step("Start game + display", async () => {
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

      let progressAtReload = 0

      await test.step("Play until progress in [30,70]", async () => {
        let round = 0
        const maxRounds = 8
        while (round < maxRounds) {
          const question = quizFixture.questions[Math.min(round, quizFixture.questions.length - 1)]
          await answerOneQuestion(question, player1, player2)
          if (round < maxRounds - 1) {
            const nextQ = quizFixture.questions[Math.min(round + 1, quizFixture.questions.length - 1)]
            await advanceToNext(host, player1, nextQ.type)
          }

          const progress = await readDeepSeaPlayerProgress(player1)
          if (progress >= 30 && progress <= 70) {
            progressAtReload = progress
            break
          }
          round++
        }

        expect(progressAtReload).toBeGreaterThanOrEqual(30)
        expect(progressAtReload).toBeLessThanOrEqual(70)
      })

      let reloadStartTime = 0

      await test.step("Reload display", async () => {
        reloadStartTime = Date.now()
        await display.reload()
      })

      await test.step("Verify post-reload recovery < 10s", async () => {
        const startMs = Date.now()
        await expect(display.getByTestId("deep-sea-canvas-slot")).toBeVisible({ timeout: 10_000 })
        const elapsed = Date.now() - startMs
        expect(elapsed).toBeLessThan(10_000)

        // Verify no replay: full 10-layer identity available immediately
        const identity = await getDeepSeaE2EIdentity(display)
        expect(identity.layerLabels.length).toBe(10)
      })

      await test.step("Verify confidentiality survives reconnect", async () => {
        const lastQuestion = quizFixture.questions[Math.min(5, quizFixture.questions.length - 1)]
        await assertQuestionTextAbsent(display, [lastQuestion.text || ""])
      })

    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })
})