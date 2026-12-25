// e2e/deep-sea-endgame.spec.ts — WP-3: Deep-Sea endgame failure path
// GameFailed-Serverpfad existiert (deep_sea_tick.rs, check_deep_sea_outcome)
// Trigger per Owner-Entscheid 2026-08-13 deaktiviert (DEEP_SEA_GAME_FAILED_ENABLED=false)
// Spec reaktivieren wenn der Owner den Trigger einschaltet.

import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import quizFixture from "./fixtures/all-types-quiz.json" with { type: "json" }
import {
  ensureExperienceModesEnabled,
  ensureTeamModeEnabled,
  hostClickStartGame,
  managerLogin,
  openOptionsPanel,
  playerJoin,
  selectQuizRow,
  setTeamModeAuto,
  startQuizAndReadPin,
  waitForAnswerControl,
} from "./helpers/flower-battle"
import {
  setExperienceModDeepSea,
  advanceToNext,
  assertQuestionTextAbsent,
  verifyDeepSeaDisplay,
} from "./helpers/deep-sea"

const DEEP_P1 = "DeepP1"
const DEEP_P2 = "DeepP2"

// Helper: answer question INCORRECTLY to drive scoring gap for GameFailed trigger
async function answerQuestionWrong(q: any, page: Page) {
  await waitForAnswerControl(page, q.type)
  
  switch (q.type) {
    case "choice":
    case "boolean":
      // Answer the LAST option (should be wrong)
      await page.getByTestId(`answer-btn-${(q.answers?.length ?? 4) - 1}`).click()
      return
    case "poll":
      // Pick the last option
      await page.getByTestId(`answer-btn-${(q.answers?.length ?? 4) - 1}`).click()
      return
    case "slider":
      // Set to min (opposite of correct)
      await page.getByTestId("slider-input").fill(String(q.min ?? 0))
      return
    case "multiple-select":
      // Click wrong options
      for (const idx of [2, 3]) {
        const btn = page.getByTestId(`ms-checkbox-${idx}`)
        if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
          await btn.click()
        }
      }
      return
    case "type-answer":
      // Wrong text
      await page.getByTestId("type-answer-input").fill("WrongAnswer")
      return
    case "sentence-builder":
      // Reverse order
      const chunks = q.chunks ?? []
      for (let i = chunks.length - 1; i >= 0; i--) {
        await page.getByTestId(`sentence-chunk-${i}`).click({ timeout: 2000 }).catch(() => {})
      }
      return
    case "mathematik":
      // Wrong number
      await page.getByTestId("mathematik-input").fill("999")
      return
    case "wortarten":
      // Wrong POS tags
      const posSet = q.posSet ?? []
      if (posSet.length > 0) {
        for (let i = 0; i < (q.solutions?.length ?? 1); i++) {
          const wrongIdx = (i + 1) % posSet.length
          await page
            .getByTestId(`wortarten-token-${i}`)
            .getByTestId(`wortarten-pos-${wrongIdx}`)
            .click()
            .catch(() => {})
        }
      }
      return
    case "sequencing":
      // Wrong order
      if ((q.items?.length ?? 0) > 1) {
        await page.getByTestId("sequencing-item-0").click({ timeout: 1000 }).catch(() => {})
        await page.getByTestId("sequencing-item-1").click({ timeout: 1000 }).catch(() => {})
      }
      return
    default:
      throw new Error(`Unsupported type: ${q.type}`)
  }
}

test.describe("Deep-Sea endgame with failure (WP-3)", () => {
  test("GameFailed phase triggered when avg_points < leader_points/10", async ({
    browser,
  }) => {
    test.skip(true, "GameFailed trigger disabled per owner decision 2026-08-13; re-enable when owner sets DEEP_SEA_GAME_FAILED_ENABLED=true")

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
    let gameFailedPhaseReceived = false

    try {
      let pin = ""

      await test.step("Setup: configure deep-sea with 2 players", async () => {
        await managerLogin(host)
        await ensureExperienceModesEnabled(host)
        await ensureTeamModeEnabled(host)
        await selectQuizRow(host)
        await openOptionsPanel(host)
        await setTeamModeAuto(host)
        await setExperienceModDeepSea(host)
        pin = await startQuizAndReadPin(host)

        await playerJoin(player1, pin, DEEP_P1)
        await playerJoin(player2, pin, DEEP_P2)
      })

      await test.step("Start game and monitor game:experience events", async () => {
        // Capture game:experience events on display
        await displayCtx.addInitScript(() => {
          ;(window as any).__gameExperienceEvents = []
        })

        await hostClickStartGame(host)
        await displayCtx.addInitScript(([p]) => {
          try {
            window.sessionStorage.setItem("display.pin", p)
          } catch {}
        }, [pin] as const)
        await display.goto("/display/play?deepSeaE2EProbe=1")
        await verifyDeepSeaDisplay(display)
      })

      await test.step("Run 8-10 rounds: P1 correct, P2 wrong → GameFailed trigger", async () => {
        const maxRounds = Math.min(10, quizFixture.questions.length)

        for (let round = 0; round < maxRounds; round++) {
          const question = quizFixture.questions[round]

          // Player 1: CORRECT answers to build leader score
          const p1Task = (async () => {
            await waitForAnswerControl(player1, question.type)
            switch (question.type) {
              case "choice":
              case "boolean":
                await player1.getByTestId(`answer-btn-${question.solutions![0]}`).click()
                break
              case "poll":
                await player1.getByTestId("answer-btn-0").click()
                break
              case "slider":
                await player1.getByTestId("slider-input").fill(String(question.correct!))
                break
              case "multiple-select":
                for (const idx of question.solutions!) {
                  await player1
                    .getByTestId(`ms-checkbox-${idx}`)
                    .click()
                    .catch(() => {})
                }
                break
              case "type-answer":
                await player1
                  .getByTestId("type-answer-input")
                  .fill(question.acceptedAnswers![0])
                break
              case "sentence-builder":
                for (const chunk of question.chunks!) {
                  await player1
                    .locator(`:text-matches("${chunk}")`)
                    .click()
                    .catch(() => {})
                }
                break
              case "mathematik":
                await player1.getByTestId("mathematik-input").fill(String(question.correct!))
                break
              case "wortarten":
                for (let i = 0; i < question.solutions!.length; i++) {
                  const correct = question.solutions![i]
                  await player1
                    .getByTestId(`wortarten-token-${i}`)
                    .getByTestId(`wortarten-pos-${correct}`)
                    .click()
                    .catch(() => {})
                }
                break
              case "sequencing":
                for (let i = 0; i < question.correctOrder!.length; i++) {
                  await player1
                    .getByTestId(`sequencing-item-${i}`)
                    .click()
                    .catch(() => {})
                }
                break
            }
          })()

          // Player 2: WRONG answers to fall behind
          const p2Task = answerQuestionWrong(question, player2)

          await Promise.all([p1Task, p2Task])

          // Wait for submission
          await expect(
            player2
              .getByTestId("answer-submitted")
              .or(player2.getByTestId("answer-result"))
              .first(),
          ).toBeVisible({ timeout: 10_000 })

          // Check for GameFailed after reveal
          const events = (await display.evaluate(() => {
            return (window as any).__gameExperienceEvents || []
          })) as any[]

          for (const evt of events) {
            if (evt.phase === "game_failed") {
              gameFailedPhaseReceived = true
              console.log(`GameFailed phase received at round ${round + 1}`)
              break
            }
          }

          if (gameFailedPhaseReceived) break

          if (round < maxRounds - 1) {
            const nextQ = quizFixture.questions[round + 1]
            await advanceToNext(host, player1, nextQ.type)
          }

          await assertQuestionTextAbsent(display, [question.question || ""])
        }
      })

      await test.step("Assert game_failed phase received from server", async () => {
        // Final poll for the event
        for (let poll = 0; poll < 15; poll++) {
          const events = (await display.evaluate(() => {
            return (window as any).__gameExperienceEvents || []
          })) as any[]

          for (const evt of events) {
            if (evt.phase === "game_failed" && evt.mode === "deepSeaEscape") {
              gameFailedPhaseReceived = true
              break
            }
          }

          if (gameFailedPhaseReceived) break
          await display.waitForTimeout(2000)
        }

        expect(
          gameFailedPhaseReceived,
          "Expected game:experience event with phase='game_failed' and mode='deepSeaEscape'",
        ).toBe(true)
      })
    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })
})
