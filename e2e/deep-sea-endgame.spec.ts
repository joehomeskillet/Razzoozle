// e2e/deep-sea-endgame.spec.ts — WP-3: Fresssequenz (failure path) — SKELETON
// BLOCKED-BY-OWNER: GameFailed not implemented server-side
//
// Evidence: 
// 1. rust/protocol/src/experience.rs Z.87: ExperiencePhase::GameFailed exists as enum
// 2. rust/server/src/socket/manager/game_flow/deep_sea_display.rs Z.42-46: 'progress' = points/leader ratio, no fail trigger
// 3. TrenchScene.ts Z.76: SHARK_ENABLED = false (WP-FISH-DIR removed predator/fail logic)
// 4. rust/server/src/socket/status_emit.rs Z.458: GameFailed only in phase-duration match, no emit code
//
// This test exists as skeleton to document the missing implementation.
// Server-side feature "Distanz-Fail-Engine" must be completed before this test can pass.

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
} from "./helpers/deep-sea"

const DEEP_P1 = "DeepP1"
const DEEP_P2 = "DeepP2"

test.describe("Deep-Sea endgame with failure (WP-3 SKELETON)", () => {
  test("failure path + retry CTA — BLOCKED-BY-OWNER", async ({ browser }) => {
    test.skip(true, "Waiting for server-side GameFailed trigger implementation")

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

      await test.step("Setup", async () => {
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
        await displayCtx.addInitScript(([p]) => {
          try {
            window.sessionStorage.setItem("display.pin", p)
          } catch {}
        }, [pin] as const)
        await display.goto("/display/play?deepSeaE2EProbe=1")
        await verifyDeepSeaDisplay(display)
      })

      await test.step("Loop: 8-10 rounds, majority WRONG answers", async () => {
        const maxRounds = Math.min(10, quizFixture.questions.length)
        for (let round = 0; round < maxRounds; round++) {
          const question = quizFixture.questions[round]
          // Both players answer wrong intentionally
          await answerOneQuestion(question, player1, player2)
          if (round < maxRounds - 1) {
            const nextQ = quizFixture.questions[round + 1]
            await advanceToNext(host, player1, nextQ.type)
          }
          await assertQuestionTextAbsent(display, [question.question || ""])
        }
      })

      await test.fixme()

    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })
})