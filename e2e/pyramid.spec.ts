// e2e/pyramid.spec.ts — Pyramid climb main-flow e2e (pyr-p6-d2).
// Setup → join → start → content-free display → layers/climbers → Q1..Q4 → game_complete phase.
// Contract: client-contract.md §3 + §6. Requires a live twin and E2E credentials.
import { expect, test } from "@playwright/test"
import quizFixture from "./fixtures/all-types-quiz.json" with { type: "json" }
import { answerOneQuestion, advanceToLeaderboardAndNext } from "./helpers/flower-battle"
import {
  finishExperienceGame,
  joinLivePlayer,
  openLiveGame,
  playerViewports,
  startLiveGame,
} from "./helpers/live-game"
import {
  verifyLayerStructure,
  submitPyramidConfidence,
  verifyPyramidDisplay,
  verifyClimbersAppear,
  waitForClimbersSettled,
} from "./helpers/pyramid"

const PLAYER1 = "PyrP1"
const PLAYER2 = "PyrP2"
const EXPECTED_TEAM_COUNT = 2
const questions = [0, 1, 2, 4].map((index) => ({
  ...quizFixture.questions[index],
  time: 60,
}))


test.describe("Pyramid climb main flow (pyr-p6-d2)", () => {
  test("preview loads, 10 layers in order, climbers appear per teams, Q1..Q4", async ({
    browser,
    page: host,
  }) => {
    test.setTimeout(420_000)
    const game = await openLiveGame(host, { questions, experienceMode: "pyramid_climb", autoTeams: true })
    try {
      const [player1, player2] = await test.step("01–02 setup and join two teams", async () =>
        Promise.all([
          joinLivePlayer(browser, game, { ...playerViewports[0], name: PLAYER1 }),
          joinLivePlayer(browser, game, { ...playerViewports[1], name: PLAYER2 }),
        ]),
      )
      const displayCtx = await browser.newContext()
      game.playerContexts.push(displayCtx)
      const display = await displayCtx.newPage()
      const consoleErrors: string[] = []
      display.on("console", (message) => {
        if (message.type() === "error") {
          consoleErrors.push(`${message.location().url}: ${message.text()}`)
        }
      })

      await test.step("03 host starts game", async () => {
        await startLiveGame(game)
      })

      await test.step("04 preview: pyramid display loads, NO question-text, NO console errors", async () => {
        await displayCtx.addInitScript(
          ([p]) => {
            try {
              window.sessionStorage.setItem("display.pin", p)
            } catch {
              /* ignore */
            }
          },
          [game.pin] as const,
        )
        // pyramidE2EProbe=1 enables canvas __razzoozleE2EE identity probe.
        await display.goto("/display/play?pyramidE2EProbe=1")
        await verifyPyramidDisplay(display)
        await waitForClimbersSettled(display)

        // Verify no question text (confidentiality)
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        const body = await display.locator("body").innerText()
        expect(body).not.toContain("Red Planet")
        expect(body).not.toContain("Mars")

        // Report preview errors without losing evidence from the following rounds.
        expect.soft(consoleErrors, "Console errors on the pyramid display").toEqual([])
      })

      await test.step("05 layer structure: exactly 10 layers in expected order", async () => {
        // verifyLayerStructure checks exact count (10) and order
        await verifyLayerStructure(display)
      })

      await test.step("06 climbers appear per teams (2 teams expected)", async () => {
        await verifyClimbersAppear(display, EXPECTED_TEAM_COUNT)
      })

      await test.step("07 Q1..Q4 answer loop (climbers progress)", async () => {
        for (const [index, question] of questions.entries()) {
          await answerOneQuestion(question, player1, player2)
          await submitPyramidConfidence([player1, player2])
          await expect(player1.getByTestId("answer-result")).toBeVisible({ timeout: 20_000 })
          if (index < questions.length - 1) {
            await advanceToLeaderboardAndNext(host, player1, questions[index + 1].type)
          }
        }
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        await expect(display.getByTestId("pyramid-canvas-slot")).toBeVisible({
          timeout: 15_000,
        })
      })

      await test.step("08 game_complete: real pyramid finale", async () => {
        await finishExperienceGame(game)
        await expect(display.getByTestId("finale-container")).toBeVisible({ timeout: 15_000 })
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        await expect(player1.getByTestId("finale-container").getByText(PLAYER1, { exact: true })).toBeVisible()
        await expect(player2.getByTestId("finale-container").getByText(PLAYER2, { exact: true })).toBeVisible()
      })
    } finally {
      await game.cleanup()
    }
  })
})
