// e2e/vote-token-diagnosis.spec.ts — Diagnose für WP-VOTE-EXPIRED (stille Guards)
//
// Erfasst vor dem Klick: angezeigter Countdown-Wert, disabled-Zustand der
// Optionen-Buttons, Uhr-Synchronisationsdaten (offer.expiresAt, monoNow(), offsetMs).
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

test.describe("Vote Expired Diagnosis (WP-VOTE-EXPIRED)", () => {
  test("diagnose countdown state and button disabled status before vote", async ({ browser }) => {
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

      // DIAGNOSE: Powerup offer erscheint, erfasse Zustände VOR dem Vote
      await test.step("14 DIAGNOSE: capture countdown, disabled states, and clock info", async () => {
        await expect(player1.getByTestId("flb-powerup-vote")).toBeVisible({
          timeout: 10_000,
        })

        // Get gameId from URL
        const gameId = await player1.evaluate(() => {
          const match = window.location.pathname.match(/\/party\/([a-zA-Z0-9_-]+)/)
          return match ? match[1] : "UNKNOWN"
        })
        console.log(`[DIAGNOSIS] gameId = ${gameId}`)

        // Capture clock state, countdown value, and button disabled status
        const clockAndCountdown = await player1.evaluate(() => {
          // Access the lowLatencyStore state via the component render path
          // (or read from computed values on the DOM)
          const circularTimer = document.querySelector('[data-testid="flb-powerup-vote"] svg')

          // Get all option buttons
          const optionButtons = Array.from(
            document.querySelectorAll('[data-testid^="flb-powerup-option-"]')
          ) as HTMLButtonElement[]

          const optionStates = optionButtons.map((btn) => ({
            testId: btn.getAttribute("data-testid"),
            disabled: btn.disabled,
            label: btn.textContent?.trim().split("\n")[0] || "unknown",
          }))

          // Try to extract countdownSec from the CircularTimer component's displayed value
          // The CircularTimer renders the seconds count in its SVG text element
          const timerText = document.querySelector(
            '[data-testid="flb-powerup-vote"] tspan'
          )
          const displayedCountdown = timerText?.textContent || "N/A"

          return {
            displayedCountdown,
            optionStates,
            timerVisible: !!circularTimer,
          }
        })

        console.log("[DIAGNOSIS] Clock and Countdown State:")
        console.log(JSON.stringify(clockAndCountdown, null, 2))

        // Capture React component state by injecting a diagnostic hook
        const diagnosticData = await player1.evaluate(() => {
          // Try to access component internals via React DevTools hook (if available)
          // Fallback: check localStorage for clock offset and compute remaining time manually
          const playerToken = localStorage.getItem(`player_token:${gameId}`)

          // Get all localStorage entries related to timing
          const timingKeys = Object.keys(localStorage).filter(
            (k) => k.includes("offset") || k.includes("clock") || k.includes("mono")
          )

          const timingData = Object.fromEntries(
            timingKeys.map((k) => [k, localStorage.getItem(k)])
          )

          return {
            playerTokenExists: !!playerToken,
            playerTokenFirstChars: playerToken?.slice(0, 12) ?? "N/A",
            timingKeys: Object.keys(timingData),
            timingData,
            allStorageKeys: Object.keys(localStorage),
          }
        }, gameId)

        console.log("[DIAGNOSIS] Token and Timing Data:")
        console.log(JSON.stringify(diagnosticData, null, 2))

        // Submit button state
        const submitButton = player1.getByTestId("flb-powerup-submit")
        const submitDisabled = await submitButton.isDisabled()
        console.log(`[DIAGNOSIS] Submit button disabled = ${submitDisabled}`)

        // Log whether the issue is likely expired countdown or something else
        if (clockAndCountdown.optionStates.every((s) => s.disabled)) {
          console.error(
            "[DIAGNOSIS] ERROR: All option buttons are disabled. ✓ This matches WP-VOTE-EXPIRED hypothesis (cooldownSec <= 0 → cardsDisabled=true)"
          )
        } else {
          console.log(
            "[DIAGNOSIS] Option buttons are enabled. Problem may be elsewhere (token, gameId, etc.)"
          )
        }
      })

      // Now attempt the vote (expected to fail based on the diagnosis above)
      await test.step("15 ATTEMPT: click option and submit vote", async () => {
        // Try to click the first option if it's not disabled
        const firstOption = player1.getByTestId("flb-powerup-option-double_plants")

        try {
          // Check if enabled first
          const isDisabled = await firstOption.isDisabled()
          if (!isDisabled) {
            console.log("[ATTEMPT] First option is enabled; clicking...")
            await firstOption.click()

            // Wait a moment for the selection to register
            await player1.waitForTimeout(500)

            // Check if selected
            const isSelected = await firstOption.evaluate((el) =>
              el.getAttribute("aria-checked") === "true"
            )
            console.log(`[ATTEMPT] Option selected: ${isSelected}`)

            // Try to submit
            const submitButton = player1.getByTestId("flb-powerup-submit")
            const submitDisabled = await submitButton.isDisabled()
            console.log(`[ATTEMPT] Submit button disabled before click: ${submitDisabled}`)

            if (!submitDisabled) {
              await submitButton.click()
              console.log("[ATTEMPT] Vote submitted")
            } else {
              console.error("[ATTEMPT] Submit button is disabled; cannot submit")
            }
          } else {
            console.error("[ATTEMPT] First option is disabled; cannot click")
          }
        } catch (e) {
          console.error(`[ATTEMPT] Error during vote attempt: ${e}`)
        }
      })
    } finally {
      await hostCtx.close()
      await player1Ctx.close()
      await player2Ctx.close()
    }
  })
})
