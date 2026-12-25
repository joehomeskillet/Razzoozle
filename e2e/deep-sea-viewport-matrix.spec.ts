// e2e/deep-sea-viewport-matrix.spec.ts — WP-5: Viewport matrix + overflow handling
// Tests: HUD responsiveness across 4 viewport sizes, overflow UI fallback (1024x768).

import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"
import quizFixture from "./fixtures/all-types-quiz.json" with { type: "json" }
import { answerOneQuestion, hostClickStartGame, playerJoin } from "./helpers/flower-battle"
import {
  openDeepSeaGame,
  advanceToNext,
  assertQuestionTextAbsent,
  verifyDeepSeaDisplay,
  DEEP_SEA_VIEWPORT_MATRIX,
  DEEP_SEA_OVERFLOW_VIEWPORT,
} from "./helpers/deep-sea"
import type { LiveGame } from "./helpers/live-game"

const DEEP_P1 = "DeepP1"
const DEEP_P2 = "DeepP2"

test("reef sprites keep their size and have transparent edges where the neighbouring motifs were", async ({ page }) => {
  for (const [name, width, height, edges] of [
    ["kelp/kelp-fern-01", 671, 824, [[0, 0, 671, 5]]],
    ["kelp/kelp-blade-01", 250, 900, [[220, 0, 30, 140]]],
    ["kelp/kelp-blade-02", 183, 900, [[0, 700, 24, 200], [168, 874, 15, 26]]],
    ["coral/coral-branch-orange", 620, 613, [[0, 0, 12, 14], [288, 608, 47, 5]]],
    ["coral/coral-tree-green", 599, 665, [[416, 645, 79, 20], [46, 128, 18, 14]]],
  ] as const) {
    const file = new URL(`../packages/web/src/assets/experiences/deep-sea/vendor/${name}.png`, import.meta.url)
    const png = (await readFile(file)).toString("base64")
    const result = await page.evaluate(async ({ png, edges }) => {
      const image = new Image()
      image.src = "data:image/png;base64," + png
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext("2d")!
      ctx.drawImage(image, 0, 0)
      const clear = edges.every(([x, y, w, h]) =>
        ctx.getImageData(x, y, w, h).data.every((value, i) => i % 4 !== 3 || value === 0))
      return { width: image.width, height: image.height, clear }
    }, { png, edges })
    expect.soft(result, name).toEqual({ width, height, clear: true })
  }
})

test.describe("Deep-Sea viewport matrix (WP-5)", () => {
  test("presenter HUD responsiveness across viewports", async ({ browser }) => {
    test.setTimeout(600_000)
    const hostCtx = await browser.newContext()
    const player1Ctx = await browser.newContext()
    const player2Ctx = await browser.newContext()

    const host = await hostCtx.newPage()
    const player1 = await player1Ctx.newPage()
    const player2 = await player2Ctx.newPage()
    const contexts = [hostCtx, player1Ctx, player2Ctx]
    let game: LiveGame | undefined
    try {

      await test.step("Setup: 2 players", async () => {
        game = await openDeepSeaGame(host)
        const { pin } = game

        await playerJoin(player1, pin, DEEP_P1)
        await playerJoin(player2, pin, DEEP_P2)
      })

      await test.step("Start game", async () => {
        await hostClickStartGame(host)
      })

      // The display requests fullscreen on mount. Set the viewport before navigation.
      const openDisplay = async (viewport: { width: number; height: number }) => {
        const context = await browser.newContext({ viewport })
        contexts.push(context)
        await context.addInitScript(
          (pin) => window.sessionStorage.setItem("display.pin", pin),
          game!.pin,
        )
        const display = await context.newPage()
        await display.goto("/display/play?deepSeaE2EProbe=1")
        await verifyDeepSeaDisplay(display)
        await expect(display.getByTestId("deep-sea-presenter-hud")).toBeVisible()
        expect(await display.evaluate(() => ({
          width: window.innerWidth,
          height: window.innerHeight,
        }))).toEqual(viewport)
        return display
      }

      // Test normal viewport sizes
      for (const viewportSize of DEEP_SEA_VIEWPORT_MATRIX) {
        await test.step(`Viewport ${viewportSize.width}x${viewportSize.height}`, async () => {
          const display = await openDisplay(viewportSize)
          const question = quizFixture.questions[0]
          await assertQuestionTextAbsent(display, [question.question || ""])
          await display.context().close()
        })
      }

      // Play a few rounds to get into active game state
      await test.step("Play 2 rounds for phase testing", async () => {
        for (let round = 0; round < 2; round++) {
          const question = quizFixture.questions[round]
          await answerOneQuestion(question, player1, player2)
          if (round < 1) {
            const nextQ = quizFixture.questions[round + 1]
            await advanceToNext(host, player1, nextQ.type)
          }
        }
      })

      // Test overflow viewport (1024x768)
      await test.step(`Overflow viewport ${DEEP_SEA_OVERFLOW_VIEWPORT.width}x${DEEP_SEA_OVERFLOW_VIEWPORT.height}`, async () => {
        const display = await openDisplay(DEEP_SEA_OVERFLOW_VIEWPORT)

        const overflowIndicator = display.getByTestId("deep-sea-rank-overflow")
        const overflowExists = await overflowIndicator.isVisible().catch(() => false)

        if (overflowExists) {
          // Overflow fallback is shown
          await expect(overflowIndicator).toBeVisible()
        } else {
          // No horizontal scroll
          const noScroll = await display.evaluate(() => {
            return document.documentElement.scrollWidth <= document.documentElement.clientWidth
          })
          expect(noScroll).toBe(true)
        }

        const question = quizFixture.questions[1]
        await assertQuestionTextAbsent(display, [question.question || ""])
      })

    } finally {
      try {
        await game?.cleanup()
      } finally {
        await Promise.all(contexts.map((context) => context.close()))
      }
    }
  })
})
