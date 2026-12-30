// e2e/deep-sea.spec.ts — Deep-Sea scene main-flow e2e (ds-p2-d1) + WP-897 extension.
// Setup → join 3 players → start → content-free display → layers/trench → Q1..Q4 → distance polling → cleanup.
// Extended: 3rd player, progress after correct answers and zero progress on wrong answers.
// Contract: client-contract.md §3 + §6. Requires twins + E2E_PW + "E2E All Types".
import { expect, test, type BrowserContext } from "@playwright/test"
import { hostClickStartGame } from "./helpers/flower-battle"
import {
  answerDeepSeaRound,
  deepSeaQuestions,
  getDeepSeaE2EIdentity,
  verifyLayerStructure,
  verifyDeepSeaDisplay,
  waitForDeepSeaSceneReady,
  openDeepSeaGame,
  advanceToNext,
  joinDeepSea,
  readDeepSeaPlayerProgress,
  assertQuestionTextAbsent,
} from "./helpers/deep-sea"
import type { LiveGame } from "./helpers/live-game"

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

    let game: LiveGame | undefined
    try {

      await test.step("01 setup: login + deep-sea mode + start", async () => {
        game = await openDeepSeaGame(host)
      })

      await test.step("02 join: 3 players in waiting room", async () => {
        const { pin } = game!
        await joinDeepSea(player1, pin, PLAYER1)
        await joinDeepSea(player2, pin, PLAYER2)
        await joinDeepSea(player3, pin, PLAYER3)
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
          [game!.pin] as const,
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
        const distanceValues = [await readDeepSeaPlayerProgress(player1)]

        for (let i = 0; i < QUESTIONS; i++) {
          const question = deepSeaQuestions[i]
          await answerDeepSeaRound(question, [player1, player2, player3])

          // Read distance value for all players
          const dist1 = await readDeepSeaPlayerProgress(player1)
          const dist2 = await readDeepSeaPlayerProgress(player2)
          const dist3 = await readDeepSeaPlayerProgress(player3)
          distanceValues.push(Math.max(dist1, dist2, dist3))

          if (i < QUESTIONS - 1) {
            await advanceToNext(host, player1, deepSeaQuestions[i + 1].type)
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
      try {
        await game?.cleanup()
      } finally {
        await Promise.all(ctxs.map((context) => context.close()))
      }
    }
  })

  test("wrong answers keep all three fish at zero progress", async ({ browser }) => {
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

    let game: LiveGame | undefined
    try {

      await test.step("Setup: configure deep-sea with 3 players", async () => {
        game = await openDeepSeaGame(host)
        const { pin } = game

        await joinDeepSea(player1, pin, PLAYER1)
        await joinDeepSea(player2, pin, PLAYER2)
        await joinDeepSea(player3, pin, PLAYER3)
      })

      await test.step("Start game and display", async () => {
        await hostClickStartGame(host)

        await displayCtx.addInitScript(
          ([p]) => {
            try {
              window.sessionStorage.setItem("display.pin", p)
            } catch {}
          },
          [game!.pin] as const,
        )
        await display.goto("/display/play?deepSeaE2EProbe=1")
        await verifyDeepSeaDisplay(display)
        await waitForDeepSeaSceneReady(display)
      })

      await test.step("Run nine scored rounds with all three players answering incorrectly", async () => {
        const maxRounds = deepSeaQuestions.length
        const players = [player1, player2, player3]
        for (let round = 0; round < maxRounds; round++) {
          const question = deepSeaQuestions[round]
          await answerDeepSeaRound(question, players, players)

          await expect.poll(() => Promise.all(players.map(readDeepSeaPlayerProgress))).toEqual([0, 0, 0])
          await assertQuestionTextAbsent(display, [question.question])
          if (round < maxRounds - 1) {
            await advanceToNext(host, player1, deepSeaQuestions[round + 1].type)
          }
        }
      })

    } finally {
      try {
        await game?.cleanup()
      } finally {
        await Promise.all(ctxs.map((context) => context.close()))
      }
    }
  })
})
