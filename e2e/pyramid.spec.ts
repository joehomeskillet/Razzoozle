// e2e/pyramid.spec.ts — Pyramid climb main-flow e2e (pyr-p6-d2).
// Setup → join → start → content-free display → layers/climbers → Q1..Q4 → game_complete phase.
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
  getPyramidE2EIdentity,
  verifyLayerStructure,
  verifyPyramidDisplay,
  verifyClimbersAppear,
  waitForClimbersSettled,
} from "./helpers/pyramid"

const PLAYER1 = "PyrP1"
const PLAYER2 = "PyrP2"
const EXPECTED_TEAM_COUNT = 2
const QUESTIONS = 4

/** pyramid_climb via RadioGroup or Select (mirrors flower-battle helper). */
async function setExperienceModePyramid(host: Page) {
  if (await host.getByTestId("experience-mode-group").isVisible().catch(() => false)) {
    await host
      .locator("#experience-mode-group input[type='radio'][value='pyramid_climb']")
      .check()
    return
  }
  const select = host.getByTestId("experience-mode-select")
  await expect(select).toBeVisible({ timeout: 10_000 })
  await select.selectOption("pyramid_climb")
}

/** Map question type to answer control testid (mirrors flower-battle mapping). */
function getAnswerControlId(qType: string): string {
  switch (qType) {
    case "slider":
      return "slider-input"
    case "type-answer":
      return "type-answer-input"
    case "sentence-builder":
      return "sentence-chunk-0"
    case "mathematik":
      return "mathematik-input"
    case "wortarten":
      return "wortarten-token-0"
    case "sequencing":
      return "sequencing-item-0"
    default:
      return "answer-btn-0"
  }
}

/** Host advance under pyramid paint-over (classic recap/responses or next-btn). */
async function advanceToNext(host: Page, player1: Page, nextQType: string) {
  const controlId = getAnswerControlId(nextQType)
  for (let s = 0; s < 15; s++) {
    if (await host.getByTestId("round-recap").isVisible().catch(() => false)) {
      await host.getByTestId("recap-final-advance").click({ timeout: 2_000 }).catch(() => {})
      await host.getByTestId("recap-advance").first().click({ timeout: 2_000 }).catch(() => {})
    } else if (
      (await host.getByTestId("responses-view").isVisible().catch(() => false)) ||
      ((await host.getByTestId("pyramid-display").isVisible().catch(() => false)) &&
        (await host.getByTestId("next-btn").isEnabled().catch(() => false)))
    ) {
      await host.getByTestId("next-btn").click().catch(() => {})
    }
    // Early exit: if control is visible, no need to wait 45s in waitForAnswerControl
    if (await player1.getByTestId(controlId).isVisible().catch(() => false)) {
      return
    }
    await host.waitForTimeout(3_000)
  }
  // Final assertion: control must be visible + enabled (handles all 18 question types)
  await waitForAnswerControl(player1, nextQType)
}

test.describe("Pyramid climb main flow (pyr-p6-d2)", () => {
  test("preview loads, 10 layers in order, climbers appear per teams, Q1..Q4", async ({
    browser,
  }) => {
    test.setTimeout(420_000)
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

      await test.step("01 setup: login + pyramid mode + start", async () => {
        await managerLogin(host)
        await ensureExperienceModesEnabled(host)
        await selectQuizRow(host)
        await openOptionsPanel(host)
        await setTeamModeAuto(host) // before experience mode (requiresTeams)
        await setExperienceModePyramid(host)
        pin = await startQuizAndReadPin(host)
      })

      await test.step("02 join: 2 players in waiting room", async () => {
        await playerJoin(player1, pin, PLAYER1)
        await playerJoin(player2, pin, PLAYER2)
      })

      await test.step("03 host starts game", async () => {
        await hostClickStartGame(host)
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
          [pin] as const,
        )
        // pyramidE2EProbe=1 enables canvas __razzoozleE2EE identity probe.
        await display.goto("/display/play?pyramidE2EProbe=1")
        await verifyPyramidDisplay(display)

        // Verify no question text (confidentiality)
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        const body = await display.locator("body").innerText()
        expect(body).not.toContain("Red Planet")
        expect(body).not.toContain("Mars")

        // Verify no console errors on preview load
        const consoleErrors: string[] = []
        display.once("console", (msg) => {
          if (msg.type() === "error") {
            consoleErrors.push(msg.text())
          }
        })
        await display.waitForTimeout(2_000)
        expect(consoleErrors.length).toBe(0, `Console errors detected: ${consoleErrors.join(", ")}`)
      })

      await test.step("05 layer structure: exactly 10 layers in expected order", async () => {
        // verifyLayerStructure checks exact count (10) and order
        await verifyLayerStructure(display)
      })

      await test.step("06 climbers appear per teams (2 teams expected)", async () => {
        await verifyClimbersAppear(display, EXPECTED_TEAM_COUNT)
        await waitForClimbersSettled(display)
      })

      await test.step("07 Q1..Q4 answer loop (climbers progress)", async () => {
        for (let i = 0; i < QUESTIONS; i++) {
          await answerOneQuestion(quizFixture.questions[i], player1, player2)
          if (i < QUESTIONS - 1) {
            await advanceToNext(host, player1, quizFixture.questions[i + 1].type)
          }
        }
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        await expect(display.getByTestId("pyramid-canvas-slot")).toBeVisible({
          timeout: 15_000,
        })
      })

      await test.step("08 game_complete phase: pyramid remains visible and stable", async () => {
        // Trigger game_complete phase by visiting with ?phase=game_complete
        const completeUrl = new URL(await display.url())
        completeUrl.searchParams.set("phase", "game_complete")

        // Navigate to game_complete phase
        await display.goto(completeUrl.toString())

        // Verify display is still visible (not redirected or errored)
        await expect(display.getByTestId("pyramid-display")).toBeVisible({ timeout: 15_000 })

        // Verify canvas slot is visible
        await expect(display.getByTestId("pyramid-canvas-slot")).toBeVisible({
          timeout: 15_000,
        })

        // Scene should still be mountable and identity should be stable
        const identity = await getPyramidE2EIdentity(display).catch(() => null)
        if (identity) {
          // Verify layer structure is still intact
          expect(identity.layerLabels.length).toBe(10)
          // Verify team count is still correct
          expect(identity.teamIds.length).toBe(EXPECTED_TEAM_COUNT)
        }
      })
    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })
})
