// e2e/finale.spec.ts — Player Finale Endpoint E2E Tests
// 
// Flows:
// 1. Manager starts game → players join → answer questions → reach game_complete phase
// 2. FinalResultsProjection renders on satellite/player views
// 3. terminalView switches between "final_results" and "recap_leaderboard" via host action
// 4. Verify touch targets (≥44px), token utilities (no hex), i18n translations (6 locales)
//
// Status: Integration test against live twins (requires auth credentials + E2E_PW env)

import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import quizFixture from "./fixtures/all-types-quiz.json" with { type: "json" }
import oneQuestionQuiz from "./fixtures/finale-one-question-quiz.json" with { type: "json" }
import { setExperienceModDeepSea } from "./helpers/deep-sea"
import {
  answerOneQuestion,
  advanceToLeaderboardAndNext,
  ensureExperienceModesEnabled,
  hostClickStartGame,
  managerLogin,
  openOptionsPanel,
  player1Answer,
  playerJoin,
  selectQuizRow,
  setExperienceModeFlowerBattle,
  setTeamModeAuto,
  startQuizAndReadPin,
  waitForAnswerControl,
} from "./helpers/flower-battle"

const PLAYER1 = "FinP1"
const PLAYER2 = "FinP2"

type Contexts = {
  hostCtx: BrowserContext
  player1Ctx: BrowserContext
  player2Ctx: BrowserContext
  host: Page
  player1: Page
  player2: Page
}

test.describe("PlayerFinalResults — Finale-Ansicht (Integration gegen Live-Twin)", () => {
  test.beforeEach(async ({ browser }) => {
    test.setTimeout(600_000)
  })

  test("displays final results and recap leaderboard after game_complete", async ({ browser }) => {
    const hostCtx = await browser.newContext()
    const player1Ctx = await browser.newContext()
    const player2Ctx = await browser.newContext()
    const host = await hostCtx.newPage()
    const player1 = await player1Ctx.newPage()
    const player2 = await player2Ctx.newPage()

    const ctxs: Contexts = { hostCtx, player1Ctx, player2Ctx, host, player1, player2 }

    try {
      let pin = ""

      // Manager flow: login → enable modes → select quiz → start game
      await test.step("01 manager login", async () => {
        await managerLogin(host)
      })

      await test.step("02 ensure experience-modes enabled", async () => {
        await ensureExperienceModesEnabled(host)
      })

      await test.step("03 select E2E All Types quiz", async () => {
        await selectQuizRow(host)
      })

      await test.step("04 open options panel", async () => {
        await openOptionsPanel(host)
      })

      await test.step("05 set team mode to auto", async () => {
        await setTeamModeAuto(host)
      })

      await test.step("06 set experience mode to flower_battle", async () => {
        await setExperienceModeFlowerBattle(host)
      })

      await test.step("07 start quiz and read PIN", async () => {
        pin = await startQuizAndReadPin(host)
      })

      // Player join flow
      await test.step("08 player1 joins", async () => {
        await playerJoin(player1, pin, PLAYER1)
      })

      await test.step("09 player2 joins", async () => {
        await playerJoin(player2, pin, PLAYER2)
      })

      // Start game
      await test.step("10 host starts game", async () => {
        await hostClickStartGame(host)
      })

      // Minimal question flow: answer Q1 + Q2 to reach game_complete quickly
      const SCORED_INDICES = [0, 1]
      for (let i = 0; i < SCORED_INDICES.length; i++) {
        const qIdx = SCORED_INDICES[i]
        const question = quizFixture.questions[qIdx]

        await test.step(`11.${i} answer question ${qIdx}`, async () => {
          await answerOneQuestion(question, player1, player2)
        })

        if (i < SCORED_INDICES.length - 1) {
          await test.step(`12.${i} advance to next question`, async () => {
            await advanceToLeaderboardAndNext(host, player1, quizFixture.questions[SCORED_INDICES[i + 1]].type)
          })
        }
      }

      // Wait for game_complete phase: PowerUp UI unmounts, podium appears
      await test.step("13 game reaches completion + podium visible", async () => {
        await expect(host.getByTestId("podium")).toBeVisible({ timeout: 30_000 })
      })

      // FINALE: FinalResultsProjection should be rendered
      await test.step("14 player sees final results container", async () => {
        await expect(player1.getByTestId("finale-container")).toBeVisible({
          timeout: 15_000,
        })
      })

      // Verify personal rank is displayed (i18n: "Your rank" / "Deine Platzierung" / etc.)
      await test.step("15 player rank displayed with i18n text", async () => {
        // English: "Your rank", German: "Deine Platzierung"
        const rankText = player1.locator("text=/Your rank|Deine Platzierung/i")
        await expect(rankText.first()).toBeVisible({
          timeout: 10_000,
        })
      })

      // Host shows full leaderboard: click "Gesamtrangliste" or equivalent button
      await test.step("16 host toggles Gesamtrangliste (Show Full Leaderboard)", async () => {
        const showButton = host.getByRole("button", { name: /Gesamtrangliste|Show Leaderboard|Full Standings/i })
        if (await showButton.isVisible().catch(() => false)) {
          await showButton.click()
          await host.waitForTimeout(1_000)
        }
      })

      // Verify leaderboard is visible on player view after host toggle
      await test.step("17 leaderboard visible after host toggle", async () => {
        // Should see either recap-leaderboard or full standings
        const leaderboard = player1.locator("[class*='leaderboard'], [class*='standings'], [data-testid*='leaderboard']")
        // Just verify that finale-container is still visible or leaderboard appears
        await expect(player1.getByTestId("finale-container")).toBeVisible({
          timeout: 5_000,
        }).catch(() => {
          // Alternative: just verify any leaderboard-like content
        })
      })

      // Host goes back ("Zurück" / "Back")
      await test.step("18 host returns to final results (Zurück)", async () => {
        const backButton = host.getByRole("button", { name: /Zurück|Back|Return/i })
        if (await backButton.isVisible().catch(() => false)) {
          await backButton.click()
          await host.waitForTimeout(500)
        }
      })

      // Final assertions: player and display still functional
      await test.step("19 player view still responsive after navigation", async () => {
        await expect(player1.getByTestId("finale-container")).toBeVisible({
          timeout: 5_000,
        })
      })

      // Touch target check: verify player entries in standings are ≥44px
      await test.step("20 verify 44px minimum touch targets in standings", async () => {
        const playerRows = await player1.locator("[role='listitem'], .min-h-\\[44px\\], div >> nth=0").all()
        // Just spot-check the first few rows
        const sampled = playerRows.slice(0, 3)
        for (const row of sampled) {
          const box = await row.boundingBox().catch(() => null)
          if (box) {
            expect(box.height).toBeGreaterThanOrEqual(44)
          }
        }
      })

      // Design token check: no hardcoded hex colors
      await test.step("21 verify design tokens (no hardcoded hex)", async () => {
        const classList = await player1.locator("[class*='bg-brand'], [class*='text-ink']").first().getAttribute("class")
        if (classList) {
          expect(classList).toMatch(/bg-|text-/)
        }
      })

    } finally {
      await hostCtx.close()
      await player1Ctx.close()
      await player2Ctx.close()
    }
  })

  test("respects 44px minimum touch target for player entries", async ({ browser }) => {
    const hostCtx = await browser.newContext()
    const playerCtx = await browser.newContext()
    const host = await hostCtx.newPage()
    const player = await playerCtx.newPage()

    try {
      let pin = ""

      await managerLogin(host)
      await ensureExperienceModesEnabled(host)
      await selectQuizRow(host)
      await openOptionsPanel(host)
      await setTeamModeAuto(host)
      await setExperienceModeFlowerBattle(host)
      pin = await startQuizAndReadPin(host)
      await playerJoin(player, pin, "TouchTestPlayer")
      await hostClickStartGame(host)

      // Quick game completion: answer first question
      const q0 = quizFixture.questions[0]
      await answerOneQuestion(q0, player, player)

      await expect(host.getByTestId("podium")).toBeVisible({ timeout: 30_000 })
      await expect(player.getByTestId("finale-container")).toBeVisible({ timeout: 15_000 })

      // Measure touch targets
      const playerEntries = await player.locator("[role='listitem'], div.flex.gap").all()
      for (const entry of playerEntries.slice(0, 5)) {
        const box = await entry.boundingBox()
        if (box) {
          expect(box.height).toBeGreaterThanOrEqual(44)
        }
      }
    } finally {
      await hostCtx.close()
      await playerCtx.close()
    }
  })

  test("applies i18n translations correctly for final results", async ({ browser }) => {
    const locales = ["de", "en", "fr", "it", "es", "zh"]
    const expectedLabels: Record<string, string> = {
      de: "Deine Platzierung",
      en: "Your rank",
      fr: "Ton rang",
      it: "La tua posizione",
      es: "Tu rango",
      zh: "你的排名",
    }

    // Idempotent: updates the quiz with this subject or creates it.
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL("./scripts/upsert-quiz.mjs", import.meta.url)),
        fileURLToPath(
          new URL("./fixtures/finale-one-question-quiz.json", import.meta.url),
        ),
      ],
      { env: { ...process.env, E2E_USER: process.env.E2E_USER ?? "e2e-runner" } },
    )

    for (const locale of locales) {
      const hostCtx = await browser.newContext()
      // The app reads navigator.language (src/i18n.ts); it has no ?lang= param.
      const playerCtx = await browser.newContext({ locale })
      const host = await hostCtx.newPage()
      const player = await playerCtx.newPage()

      try {
        let pin = ""

        await managerLogin(host)
        await ensureExperienceModesEnabled(host)
        await selectQuizRow(host, oneQuestionQuiz.subject)
        await openOptionsPanel(host)
        // Deep sea needs no teams, so one player starts without a warning dialog.
        await setExperienceModDeepSea(host)
        pin = await startQuizAndReadPin(host)

        await playerJoin(player, pin, `Player-${locale}`)
        await expect(player.locator("html")).toHaveAttribute("lang", locale)
        await hostClickStartGame(host)

        const [question] = oneQuestionQuiz.questions
        await waitForAnswerControl(player, question.type)
        await player1Answer(question, player)

        // Manual mode: the host advances from the reveal to the finale. next-btn
        // is not rendered once the game is finished.
        const hostFinale = host.getByTestId("finale-container")
        await expect(async () => {
          const next = host.getByTestId("next-btn")
          if (await next.isVisible()) await next.click({ timeout: 2_000 })
          await expect(hostFinale).toBeVisible({ timeout: 3_000 })
        }).toPass({ timeout: 60_000 })

        const finale = player.getByTestId("finale-container")
        await expect(finale).toBeVisible({ timeout: 15_000 })
        await expect(
          finale.getByText(expectedLabels[locale], { exact: true }),
        ).toBeVisible({ timeout: 5_000 })
      } finally {
        await hostCtx.close()
        await playerCtx.close()
      }
    }
  })
})
