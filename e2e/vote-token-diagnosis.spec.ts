// e2e/vote-token-diagnosis.spec.ts — Diagnose für WP-VOTE-EXPIRED (Console & WebSocket Capture)
//
// Erfasst WÄHREND des Vote-Klicks: Browser-Konsole (console.warn von Guards),
// WebSocket submitPowerupVote frames, page errors.
// Beantwortet: (a) Greift ein Guard? (console.warn sichtbar?)
//             (b) Geht der Emit raus? (WebSocket frame captured?)
//             (c) Socket verbunden? (framesent vs. framereceived)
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
  test("diagnose console logs, websocket frames, and guard behavior during vote", async ({
    browser,
  }) => {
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

      // DIAGNOSE: Powerup offer erscheint
      await test.step("14 DIAGNOSE: pre-click state capture (countdown, buttons, token)", async () => {
        await expect(player1.getByTestId("flb-powerup-vote")).toBeVisible({
          timeout: 10_000,
        })

        const gameId = await player1.evaluate(() => {
          const match = window.location.pathname.match(/\/party\/([a-zA-Z0-9_-]+)/)
          return match ? match[1] : "UNKNOWN"
        })
        console.log(`[PRE-CLICK] gameId = ${gameId}`)

        // Capture pre-click state
        const preClickState = await player1.evaluate(() => {
          const optionButtons = Array.from(
            document.querySelectorAll('[data-testid^="flb-powerup-option-"]')
          ) as HTMLButtonElement[]

          const optionStates = optionButtons.map((btn) => ({
            testId: btn.getAttribute("data-testid"),
            disabled: btn.disabled,
          }))

          // Find countdown value — look for tspan with just numbers
          const svgTexts = Array.from(document.querySelectorAll("tspan")).map((el) =>
            el.textContent?.trim()
          )
          const countdownMatch = svgTexts.find((text) => /^\d+$/.test(text || ""))
          const displayedCountdown = countdownMatch || "N/A"

          return {
            displayedCountdown,
            optionStates,
            allTspanTexts: svgTexts.filter((t) => t),
          }
        })

        console.log(`[PRE-CLICK] displayedCountdown = ${preClickState.displayedCountdown}`)
        preClickState.optionStates.forEach((opt) => {
          console.log(`[PRE-CLICK] ${opt.testId}: disabled=${opt.disabled}`)
        })

        // Check token
        const playerToken = await player1.evaluate((gid) => {
          return localStorage.getItem(`player_token:${gid}`)
        }, gameId)
        console.log(`[PRE-CLICK] playerToken exists: ${!!playerToken}`)
      })

      // CRITICAL: Register listeners BEFORE clicking
      await test.step("15 REGISTER LISTENERS: console, errors, websocket", async () => {
        const consoleLogs: Array<{ type: string; text: string }> = []
        const pageErrors: string[] = []
        const websocketFrames: Array<{ direction: string; data: string; timestamp: number }> = []

        // Capture console messages
        player1.on("console", (msg) => {
          consoleLogs.push({
            type: msg.type(),
            text: msg.text(),
          })
          // Also log to stdout so team lead can see in real time
          // Playwright meldet Warnungen als "warning" (nicht "warn") —
          // sonst verpasst der Mitschnitt genau die Guard-Warnungen.
          if (msg.type() === "warning" || msg.type() === "error") {
            console.log(`[CONSOLE-${msg.type().toUpperCase()}] ${msg.text()}`)
          }
        })

        // Capture page errors
        player1.on("pageerror", (err) => {
          pageErrors.push(err.toString())
          console.error(`[PAGE-ERROR] ${err}`)
        })

        // Capture WebSocket frames
        player1.on("websocket", (ws) => {
          ws.on("framesent", (frame) => {
            const payload = typeof frame.payload === "string"
              ? frame.payload
              : Buffer.from(frame.payload).toString("utf-8")

            if (payload.includes("submitPowerupVote") || payload.includes("SUBMIT_POWERUP_VOTE")) {
              const entry = {
                direction: "client -> server",
                data: payload.slice(0, 200),
                timestamp: Date.now(),
              }
              websocketFrames.push(entry)
              console.log(`[WEBSOCKET-SENT] ${entry.data}`)
            }
          })

          ws.on("framereceived", (frame) => {
            const payload = typeof frame.payload === "string"
              ? frame.payload
              : Buffer.from(frame.payload).toString("utf-8")

            if (
              payload.includes("submitPowerupVote") ||
              payload.includes("powerup") ||
              payload.includes("vote")
            ) {
              const entry = {
                direction: "server -> client",
                data: payload.slice(0, 200),
                timestamp: Date.now(),
              }
              websocketFrames.push(entry)
              console.log(`[WEBSOCKET-RECV] ${entry.data}`)
            }
          })
        })

        // Click sequence
        console.log("\n[CLICK-SEQ] Starting vote sequence...")

        // Optionen sind pro game_id geseedet (offer_seed) — nie hartkodieren.
        const firstOption = player1
          .getByTestId(/^flb-powerup-option-/)
          .first()
        const optionDisabled = await firstOption.isDisabled()

        if (!optionDisabled) {
          console.log(`[CLICK-SEQ] Option NOT disabled, clicking...`)
          await firstOption.click()
          await player1.waitForTimeout(300)

          const isSelected = await firstOption.evaluate((el) =>
            el.getAttribute("aria-checked") === "true"
          )
          console.log(`[CLICK-SEQ] Option selected: ${isSelected}`)

          const submitButton = player1.getByTestId("flb-powerup-submit")
          const submitDisabled = await submitButton.isDisabled()
          console.log(`[CLICK-SEQ] Submit button disabled: ${submitDisabled}`)

          if (!submitDisabled) {
            console.log(`[CLICK-SEQ] Submit button NOT disabled, clicking...`)
            await submitButton.click()
            console.log(`[CLICK-SEQ] Submit clicked, waiting for responses...`)

            // Wait for async operations to complete
            await player1.waitForTimeout(2000)
          } else {
            console.error(`[CLICK-SEQ] Submit button IS disabled, cannot proceed`)
          }
        } else {
          console.error(`[CLICK-SEQ] Option IS disabled, cannot click`)
        }

        // Output all captured data
        await test.step("16 OUTPUT CAPTURED DATA", async () => {
          console.log("\n========== CONSOLE LOGS ==========")
          if (consoleLogs.length === 0) {
            console.log("[INFO] No console logs captured")
          } else {
            consoleLogs.forEach((log) => {
              console.log(`[${log.type.toUpperCase()}] ${log.text}`)
            })
          }

          console.log("\n========== PAGE ERRORS ==========")
          if (pageErrors.length === 0) {
            console.log("[INFO] No page errors captured")
          } else {
            pageErrors.forEach((err) => {
              console.error(`[ERROR] ${err}`)
            })
          }

          console.log("\n========== WEBSOCKET FRAMES ==========")
          if (websocketFrames.length === 0) {
            console.log("[INFO] No submitPowerupVote frames captured")
          } else {
            websocketFrames.forEach((frame) => {
              console.log(`[${frame.direction}] ${frame.data}`)
            })
          }

          // Analysis: which guard (if any) blocked?
          console.log("\n========== DIAGNOSIS ANALYSIS ==========")
          const selectGuardLog = consoleLogs.find((l) =>
            l.text.includes("handleSelect") && l.text.includes("rejected")
          )
          const submitGuardLog = consoleLogs.find((l) =>
            l.text.includes("handleSubmit") && l.text.includes("rejected")
          )
          const emitFrame = websocketFrames.find((f) => f.direction === "client -> server")

          if (selectGuardLog) {
            console.error(`[GUARD-TRIGGERED] handleSelect guard: ${selectGuardLog.text}`)
          } else if (submitGuardLog) {
            console.error(`[GUARD-TRIGGERED] handleSubmit guard: ${submitGuardLog.text}`)
          } else if (!emitFrame) {
            console.error(
              `[GUARD-TRIGGERED] No emit captured & no guard console.warn. Either: (a) async block before handleSubmit, (b) socket disconnected, (c) guard log missed.`
            )
          } else {
            console.log(`[EMIT-SUCCESS] Emit went out to server. Server may have rejected it.`)
          }
        })
      })
    } finally {
      await hostCtx.close()
      await player1Ctx.close()
      await player2Ctx.close()
    }
  })
})
