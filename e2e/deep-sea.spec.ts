// e2e/deep-sea.spec.ts — Deep-Sea scene main-flow e2e (ds-p2-d1).
// Setup → join → start → content-free display → layers/trench → Q1..Q4 → cleanup.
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
} from "./helpers/deep-sea"

const PLAYER1 = "DeepP1"
const PLAYER2 = "DeepP2"
const QUESTIONS = 4

/** deep_sea via RadioGroup or Select (mirrors flower-battle helper). */
async function setExperienceModDeepSea(host: Page) {
  if (await host.getByTestId("experience-mode-group").isVisible().catch(() => false)) {
    await host
      .locator("#experience-mode-group input[type='radio'][value='deep_sea_escape']")
      .check()
    return
  }
  const select = host.getByTestId("experience-mode-select")
  await expect(select).toBeVisible({ timeout: 10_000 })
  await select.selectOption("deep_sea_escape")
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

/** Host advance under deep-sea paint-over (classic recap/responses or next-btn). */
async function advanceToNext(host: Page, player1: Page, nextQType: string) {
  const controlId = getAnswerControlId(nextQType)
  for (let s = 0; s < 15; s++) {
    if (await host.getByTestId("round-recap").isVisible().catch(() => false)) {
      await host.getByTestId("recap-final-advance").click({ timeout: 2_000 }).catch(() => {})
      await host.getByTestId("recap-advance").first().click({ timeout: 2_000 }).catch(() => {})
    } else if (
      (await host.getByTestId("responses-view").isVisible().catch(() => false)) ||
      ((await host.getByTestId("deep-sea-display").isVisible().catch(() => false)) &&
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

test.describe("Deep-Sea main flow (ds-p2-d1)", () => {
  test("setup + display content-free + trench layers + Q1..Q4", async ({ browser }) => {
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

      await test.step("01 setup: login + deep-sea mode + start", async () => {
        await managerLogin(host)
        await ensureExperienceModesEnabled(host)
        await selectQuizRow(host)
        await openOptionsPanel(host)
        await setTeamModeAuto(host) // before experience mode (requiresTeams)
        await setExperienceModDeepSea(host)
        pin = await startQuizAndReadPin(host)
      })

      await test.step("02 join: 2 players in waiting room", async () => {
        await playerJoin(player1, pin, PLAYER1)
        await playerJoin(player2, pin, PLAYER2)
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

      await test.step("06 Q1..Q4 answer loop (trench progresses)", async () => {
        for (let i = 0; i < QUESTIONS; i++) {
          await answerOneQuestion(quizFixture.questions[i], player1, player2)
          if (i < QUESTIONS - 1) {
            await advanceToNext(host, player1, quizFixture.questions[i + 1].type)
          }
        }
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        await expect(display.getByTestId("deep-sea-canvas-slot")).toBeVisible({
          timeout: 15_000,
        })
      })
    } finally {
      await Promise.all(ctxs.map((c) => c.close()))
    }
  })
})
