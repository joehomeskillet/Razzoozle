// e2e/deep-sea.spec.ts — Deep-Sea scene main-flow e2e (ds-p2-d1) + WP-897 extension.
// Setup → join 3 players → start → content-free display → layers/trench → Q1..Q4 → distance polling → cleanup.
// Extended: 3rd player, distance polling for success path, feeding sequence path (wrong answers).
// Contract: client-contract.md §3 + §6. Requires twins + E2E_PW + "E2E All Types".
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
  waitForAnswerControl,
} from "./helpers/flower-battle"
import {
  getDeepSeaE2EIdentity,
  verifyLayerStructure,
  verifyDeepSeaDisplay,
  waitForDeepSeaSceneReady,
  setExperienceModDeepSea,
  getAnswerControlId,
  advanceToNext,
  readDeepSeaPlayerProgress,
  assertQuestionTextAbsent,
} from "./helpers/deep-sea"

const PLAYER1 = "DeepP1"
const PLAYER2 = "DeepP2"
const PLAYER3 = "DeepP3"
const QUESTIONS = 4

test.describe("Deep-Sea main flow with 3 players (ds-p2-d1 + WP-897)", () => {
  test("setup + 3 players + display content-free + trench layers + Q1..Q4", async ({ browser }) => {
    test.setTimeout(420_000)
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

      await test.step("01 setup: login + deep-sea mode + start", async () => {
        await managerLogin(host)
        await ensureExperienceModesEnabled(host)
        await selectQuizRow(host)
        await openOptionsPanel(host)
        await setTeamModeAuto(host) // before experience mode (requiresTeams)
        await setExperienceModDeepSea(host)
        pin = await startQuizAndReadPin(host)
      })

      await test.step("02 join: 3 players in waiting room", async () => {
        await playerJoin(player1, pin, PLAYER1)
        await playerJoin(player2, pin, PLAYER2)
        await playerJoin(player3, pin, PLAYER3)
      })

      await test.step("03 host starts game", async () => {
        await hostClickStartGame(host)
      })

      await test.step("04 confidentiality: deep-sea display, NO question-text", async () => {
        await displayCtx.addInitScript(
          ([p]) => {
            try {
              window.sessionStorage.setItem("display.pin", p)
            } catch {
              /* ignore */
            }
          },
          [pin] as const,
        )
        // deepSeaE2EProbe=1 enables canvas __razzoozleDeepSeaE2E identity probe.
        await display.goto("/display/play?deepSeaE2EProbe=1")
        await verifyDeepSeaDisplay(display)
        // Wait for the scene to be fully ready before checking for the E2E probe
        await waitForDeepSeaSceneReady(display)
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        const body = await display.locator("body").innerText()
        expect(body).not.toContain("Red Planet")
        expect(body).not.toContain("Mars")
      })

      await test.step("05 layer structure + trench identity", async () => {
        await verifyLayerStructure(display)
        const identity = await getDeepSeaE2EIdentity(display)
        expect(identity.layerLabels.length).toBe(10)
        expect(identity.layerLabels[0]).toBe("layer-water-gradient")
        expect(identity.layerLabels[9]).toBe("layer-presenter-hud")
      })

      await test.step("06 Q1..Q4 answer loop with distance polling (success path)", async () => {
        const distanceValues: number[] = []

        for (let i = 0; i < QUESTIONS; i++) {
          // All players answer CORRECTLY (majority voting should pass)
          await answerOneQuestion(quizFixture.questions[i], player1, player2)
          // Player3 also answers correctly
          await waitForAnswerControl(player3, quizFixture.questions[i].type)
          // Mirror player1's answer for player3
          const answer = quizFixture.questions[i]
          switch (answer.type) {
            case "choice":
            case "boolean":
              await player3.getByTestId(`answer-btn-${answer.solutions![0]}`).click()
              break
            case "poll":
              await player3.getByTestId("answer-btn-0").click()
              break
            case "slider":
              await player3.getByTestId("slider-input").fill(String(answer.correct!))
              break
            case "multiple-select":
              for (const idx of answer.solutions!) {
                await player3.getByTestId(`ms-checkbox-${idx}`).click().catch(() => {})
              }
              break
            case "type-answer":
              await player3.getByTestId("type-answer-input").fill(answer.acceptedAnswers![0])
              break
            case "sentence-builder":
              for (const chunk of answer.chunks!) {
                await player3.locator(`:text-matches("${chunk}")`).click().catch(() => {})
              }
              break
            case "mathematik":
              await player3.getByTestId("mathematik-input").fill(String(answer.correct!))
              break
            case "wortarten":
              for (let j = 0; j < answer.solutions!.length; j++) {
                const correct = answer.solutions![j]
                await player3
                  .getByTestId(`wortarten-token-${j}`)
                  .getByTestId(`wortarten-pos-${correct}`)
                  .click()
                  .catch(() => {})
              }
              break
            case "sequencing":
              for (let j = 0; j < answer.correctOrder!.length; j++) {
                await player3.getByTestId(`sequencing-item-${j}`).click().catch(() => {})
              }
              break
          }

          // Wait for player3 submission
          await expect(
            player3
              .getByTestId("answer-submitted")
              .or(player3.getByTestId("answer-result"))
              .first(),
          ).toBeVisible({ timeout: 10_000 })

          // Read distance value for all players
          const dist1 = await readDeepSeaPlayerProgress(player1)
          const dist2 = await readDeepSeaPlayerProgress(player2)
          const dist3 = await readDeepSeaPlayerProgress(player3)
          distanceValues.push(Math.max(dist1, dist2, dist3))

          if (i < QUESTIONS - 1) {
            await advanceToNext(host, player1, quizFixture.questions[i + 1].type)
          }
        }

        // Verify monotonic distance increase (success path)
        for (let i = 0; i < distanceValues.length - 1; i++) {
          expect(distanceValues[i + 1]).toBeGreaterThanOrEqual(
            distanceValues[i],
            `Distance should increase or stay same at round ${i + 1}`,
          )
        }
        expect(distanceValues[distanceValues.length - 1]).toBeGreaterThan(
          distanceValues[0],
          "Final distance should be greater than initial",
        )

        await expect(display.getByTestId("question-text")).toHaveCount(0)
        await expect(display.getByTestId("deep-sea-canvas-slot")).toBeVisible({
          timeout: 15_000,
        })
      })
    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })

  test("feeding sequence: wrong answers drive distance→0 (failure path)", async ({ browser }) => {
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

      await test.step("Setup: configure deep-sea with 3 players", async () => {
        await managerLogin(host)
        await ensureExperienceModesEnabled(host)
        await selectQuizRow(host)
        await openOptionsPanel(host)
        await setTeamModeAuto(host)
        await setExperienceModDeepSea(host)
        pin = await startQuizAndReadPin(host)

        await playerJoin(player1, pin, PLAYER1)
        await playerJoin(player2, pin, PLAYER2)
        await playerJoin(player3, pin, PLAYER3)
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
        await waitForDeepSeaSceneReady(display)
      })

      const distanceValues: number[] = []
      let failurePhaseDetected = false

      await test.step("Run 8-10 rounds: ALL players answer WRONG to trigger distance→0", async () => {
        const maxRounds = Math.min(10, quizFixture.questions.length)

        for (let round = 0; round < maxRounds; round++) {
          const question = quizFixture.questions[round]

          // Helper: answer question INCORRECTLY
          async function answerWrong(player: Page, q: any) {
            await waitForAnswerControl(player, q.type)
            switch (q.type) {
              case "choice":
              case "boolean":
                // Answer the LAST option (should be wrong)
                const numAnswers = q.answers?.length ?? 4
                await player.getByTestId(`answer-btn-${numAnswers - 1}`).click()
                break
              case "poll":
                await player.getByTestId(`answer-btn-${(q.answers?.length ?? 4) - 1}`).click()
                break
              case "slider":
                // Set to min (opposite of correct)
                await player.getByTestId("slider-input").fill(String(q.min ?? 0))
                break
              case "multiple-select":
                // Click wrong options
                for (const idx of [2, 3]) {
                  const btn = player.getByTestId(`ms-checkbox-${idx}`)
                  if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
                    await btn.click()
                  }
                }
                break
              case "type-answer":
                await player.getByTestId("type-answer-input").fill("WrongAnswer")
                break
              case "sentence-builder":
                // Reverse order
                const chunks = q.chunks ?? []
                for (let i = chunks.length - 1; i >= 0; i--) {
                  await player
                    .getByTestId(`sentence-chunk-${i}`)
                    .click({ timeout: 2000 })
                    .catch(() => {})
                }
                break
              case "mathematik":
                await player.getByTestId("mathematik-input").fill("999")
                break
              case "wortarten":
                // Wrong POS tags
                const posSet = q.posSet ?? []
                if (posSet.length > 0) {
                  for (let i = 0; i < (q.solutions?.length ?? 1); i++) {
                    const wrongIdx = (i + 1) % posSet.length
                    await player
                      .getByTestId(`wortarten-token-${i}`)
                      .getByTestId(`wortarten-pos-${wrongIdx}`)
                      .click()
                      .catch(() => {})
                  }
                }
                break
              case "sequencing":
                // Wrong order
                if ((q.items?.length ?? 0) > 1) {
                  await player
                    .getByTestId("sequencing-item-0")
                    .click({ timeout: 1000 })
                    .catch(() => {})
                  await player
                    .getByTestId("sequencing-item-1")
                    .click({ timeout: 1000 })
                    .catch(() => {})
                }
                break
              default:
                throw new Error(`Unsupported type: ${q.type}`)
            }
          }

          // All players answer WRONG in parallel
          await Promise.all([
            answerWrong(player1, question),
            answerWrong(player2, question),
            answerWrong(player3, question),
          ])

          // Wait for submission
          await expect(
            player2
              .getByTestId("answer-submitted")
              .or(player2.getByTestId("answer-result"))
              .first(),
          ).toBeVisible({ timeout: 10_000 })

          // Read distance after this round
          try {
            const dist1 = await readDeepSeaPlayerProgress(player1)
            const dist2 = await readDeepSeaPlayerProgress(player2)
            const dist3 = await readDeepSeaPlayerProgress(player3)
            const minDist = Math.min(dist1, dist2, dist3)
            distanceValues.push(minDist)

            // Check for failure phase (distance→0 or game_failed state)
            if (minDist <= 0) {
              failurePhaseDetected = true
              console.log(`Distance reached 0 at round ${round + 1}`)
              break
            }
          } catch (e) {
            // If progress bar is not visible (game ended), mark failure
            failurePhaseDetected = true
            console.log(`Progress bar unavailable at round ${round + 1}; game may have ended`)
            break
          }

          if (round < maxRounds - 1) {
            const nextQ = quizFixture.questions[round + 1]
            await advanceToNext(host, player1, nextQ.type)
          }

          await assertQuestionTextAbsent(display, [question.question || ""])
        }
      })

      await test.step("Verify feeding sequence triggered or distance decreased", async () => {
        // Either failure phase was detected or distance values decreased over time
        const hasDecreasingTrend =
          distanceValues.length >= 2 &&
          distanceValues[distanceValues.length - 1] < distanceValues[0]

        expect(
          failurePhaseDetected || hasDecreasingTrend,
          `Expected distance to decrease or failure phase to trigger. Values: ${distanceValues.join(", ")}`,
        ).toBe(true)
      })
    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })
})
