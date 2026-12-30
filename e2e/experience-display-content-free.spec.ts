// e2e/experience-display-content-free.spec.ts — WP #877 smoke test.
//
// Requires: twins running externally, E2E_PW set, quiz "E2E All Types" upserted
// (same fixture as answer-flow.spec.ts). Sibling of answer-flow.spec.ts by
// design — same login/join/start helpers, single browser context.
//
// Scope: this is the REGRESSION GUARD half of WP #877's content-free display
// projection — a game created WITHOUT an experience mode (the fixture/UI here
// never sets one) must render byte-identically to pre-#877 behaviour on the
// presenter screen: normal question content, no World-Shell blackout. The
// POSITIVE half: each experience opens its own live game and verifies the
// paired beamer's content-free projection through the terminal phase.
import { expect, test, type Page } from "@playwright/test"
import quizFixture from "./fixtures/all-types-quiz.json" with { type: "json" }
import {
  answerLiveQuestion,
  finishExperienceGame,
  joinLivePlayer,
  openBeamer,
  openLiveGame,
  playerViewports,
  startLiveGame,
} from "./helpers/live-game"
import { submitPyramidConfidence } from "./helpers/pyramid"

const E2E_USER = process.env.E2E_USER ?? "admin"
const QUIZ_SUBJECT = quizFixture.subject
const PLAYER1 = "ExpDisplayP1"

async function managerLogin(host: Page) {
  const password = process.env.E2E_PW
  if (!password) {
    throw new Error("E2E_PW env is required for manager login")
  }
  await host.goto("/manager")
  await host.getByTestId("login-username").fill(E2E_USER)
  await host.getByTestId("login-password").fill(password)
  await host.getByTestId("login-submit").click()
}

async function startAllTypesQuiz(host: Page): Promise<string> {
  const row = host
    .getByTestId(/^quizz-row-/)
    .filter({ has: host.getByText(QUIZ_SUBJECT, { exact: true }) })
    .first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  await row.click()
  await host.getByTestId("quizz-start-btn").click()

  const pinEl = host.getByTestId("game-pin")
  await expect(pinEl).toBeVisible({ timeout: 30_000 })
  const pin = (await pinEl.innerText()).replace(/\s+/g, "").trim()
  expect(pin.length).toBeGreaterThan(0)
  return pin
}

async function playerJoin(page: Page, pin: string, username: string) {
  await page.goto("/")
  await page.getByTestId("pin-input-digit-0").click()
  await page.keyboard.type(pin)
  await page.getByTestId("username-input").fill(username)
  await page.getByTestId("join-submit").click()
  await expect(page.getByTestId("waiting-room")).toBeVisible({
    timeout: 30_000,
  })
}

test.describe("Experience Display Content-Free Payload (WP #877)", () => {
  test("classic-mode game shows question content on the presenter screen (no World-Shell blackout)", async ({
    browser,
  }) => {
    test.setTimeout(120_000)

    const hostCtx = await browser.newContext()
    const playerCtx = await browser.newContext()
    const host = await hostCtx.newPage()
    const player = await playerCtx.newPage()

    try {
      await test.step("manager login", async () => {
        await managerLogin(host)
      })

      let pin = ""
      await test.step("start E2E All Types quiz (no experience mode selected)", async () => {
        pin = await startAllTypesQuiz(host)
      })

      await test.step("player joins waiting room", async () => {
        await playerJoin(player, pin, PLAYER1)
      })

      await test.step("host starts game", async () => {
        const startOrNext = host.getByTestId("next-btn").or(
          host.getByTestId("quizz-start-btn"),
        )
        await expect(startOrNext.first()).toBeVisible({ timeout: 15_000 })
        await startOrNext.first().click()
      })

      // Classic mode: register_create's `validated_experience_mode` is None,
      // so status_emit's broadcast_status never emits `game:experience` — the
      // presenter's `experienceTransition` stays null and it falls through to
      // the normal CurrentComponent (Question), exactly like pre-#877.
      await test.step("presenter renders normal question content, not the World-Shell", async () => {
        await expect(host.getByTestId("question-text").first()).toBeVisible({
          timeout: 45_000,
        })
        // The World-Shell has no question-text testid by construction
        // (ExperienceDisplay.test.tsx asserts this); a passing question-text
        // wait above already proves it isn't mounted, this just documents why.
      })
    } finally {
      await hostCtx.close()
      await playerCtx.close()
    }
  })

  const modes = [
    { mode: "pyramid_climb", canvas: "pyramid-pixi-canvas", wire: "pyramidClimb", autoTeams: true },
    { mode: "flower_battle", canvas: "garden-pixi-canvas", wire: "flowerBattle", autoTeams: true },
    { mode: "deep_sea_escape", canvas: "deep-sea-pixi-canvas", wire: "deepSeaEscape", autoTeams: false },
  ] as const

  for (const { mode, canvas, wire, autoTeams } of modes) {
    test(`${mode}: content-free beamer and phone through round, resolution and finale`, async ({ page: host, browser }, testInfo) => {
      test.setTimeout(120_000)
      const question = { ...quizFixture.questions[0], time: 60 }
      const game = await openLiveGame(host, { questions: [question], experienceMode: mode, autoTeams })
      try {
        const phases: string[] = []
        const beamer = await openBeamer(browser, game, (page) => {
          page.on("websocket", (socket) => {
            socket.on("framereceived", ({ payload }) => {
              const raw = payload.toString()
              if (!raw.startsWith('42["game:experience",')) return
              const [, transition] = JSON.parse(raw.slice(2))
              if (transition.mode === wire) phases.push(transition.phase)
            })
          })
        })
        const players = await Promise.all(playerViewports.map((viewport, index) =>
          joinLivePlayer(browser, game, { ...viewport, name: `Stage-${index + 1}` }),
        ))
        const solution = question.answers![question.solutions![0]]
        const capture = async (phase: string) => {
          const options = { scale: "css", timeout: 25_000 } as const
          await Promise.all([
            beamer.screenshot({ ...options, path: testInfo.outputPath(`${phase}-beamer.png`) }),
            players[1].screenshot({ ...options, path: testInfo.outputPath(`${phase}-handy-390.png`) }),
          ])
        }
        const expectContentFree = async () => {
          await expect(beamer.getByTestId("question-text")).toHaveCount(0)
          await expect(beamer.getByText(question.question, { exact: true })).toHaveCount(0)
          for (const answer of question.answers!) {
            await expect(beamer.getByText(answer, { exact: true })).toHaveCount(0)
          }
        }

        await test.step("Round: real scene and enabled answers", async () => {
          await startLiveGame(game)
          await expect.poll(() => phases, { timeout: 20_000 }).toContain("question")
          await expect(beamer.getByTestId(canvas)).toBeVisible({ timeout: 20_000 })
          await Promise.all(players.map((player) =>
            expect(player.getByTestId("answer-btn-0")).toBeEnabled({ timeout: 20_000 }),
          ))
          await expectContentFree()
          await capture("runde")
        })

        await test.step("Resolution: real reveal and content-free scene", async () => {
          await Promise.all(players.map((player) => answerLiveQuestion(player, solution)))
          if (mode === "pyramid_climb") await submitPyramidConfidence(players)
          await expect.poll(() => phases, { timeout: 20_000 }).toContain("resolution")
          await Promise.all(players.map((player) =>
            expect(player.getByTestId("answer-result")).toBeVisible({ timeout: 20_000 }),
          ))
          await expectContentFree()
          await capture("aufloesung")
        })

        await test.step("Finale: terminal projection on beamer and every phone", async () => {
          await finishExperienceGame(game)
          await expect.poll(() => phases).toContain("game_complete")
          await expect(beamer.getByTestId("finale-container")).toBeVisible()
          for (const [index, player] of players.entries()) {
            const finale = player.getByTestId("finale-container")
            await expect(finale).toContainText(`Stage-${index + 1}`)
            // The own row stands in the table behind the button.
            await finale.getByRole("button", { name: "Rangliste", exact: true }).click()
            await expect(finale.locator('[aria-current="true"]')).toContainText(`Stage-${index + 1}`)
            await finale.getByRole("button", { name: "Zurück", exact: true }).click()
          }
          await expectContentFree()
          await capture("finale")
        })
      } finally {
        await game.cleanup()
      }
    })
  }
})

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`deep sea recovers from WebGL context loss (${reducedMotion})`, async ({ page: host, browser }) => {
    test.setTimeout(120_000)
    const question = { ...quizFixture.questions[0], time: 60 }
    const game = await openLiveGame(host, { questions: [question], experienceMode: "deep_sea_escape", autoTeams: false })
    try {
      const beamer = await openBeamer(browser, game, async (page) => {
        await page.emulateMedia({ reducedMotion })
        await page.addInitScript(() => {
          // Keep the last frame readable even when reduced motion stops the ticker.
          HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
            apply(getContext, canvas: HTMLCanvasElement, [kind, options]) {
              if (canvas.dataset.testid === "deep-sea-pixi-canvas" && /^webgl2?$/.test(kind)) {
                options = { ...options, preserveDrawingBuffer: true }
              }
              return Reflect.apply(getContext, canvas, [kind, options])
            },
          })
        })
      })
      await joinLivePlayer(browser, game, { ...playerViewports[1], name: PLAYER1 })
      await startLiveGame(game)

      const canvas = beamer.getByTestId("deep-sea-pixi-canvas")
      const fallback = beamer.getByTestId("deep-sea-static-fallback")
      await expect(canvas.locator("..")).toHaveAttribute("data-ready", "true", { timeout: 30_000 })
      const painted = () => canvas.evaluate((element: HTMLCanvasElement) => {
        const gl = element.getContext("webgl2") ?? element.getContext("webgl")
        if (!gl || gl.isContextLost()) return false
        const frame = document.createElement("canvas")
        frame.width = 1
        frame.height = 2
        const context = frame.getContext("2d")!
        context.drawImage(element, 0, 0, 1, 2)
        const pixels = context.getImageData(0, 0, 1, 2).data
        return pixels[3] > 0 && pixels[7] > 0 && pixels.slice(0, 3).some((value, index) => value !== pixels[index + 4])
      })
      await expect.poll(painted).toBe(true)

      const loseContext = (restore: boolean) => canvas.evaluate(async (element: HTMLCanvasElement, restore) => {
        const gl = element.getContext("webgl2") ?? element.getContext("webgl")
        const extension = gl?.getExtension("WEBGL_lose_context")
        if (!extension) throw new Error("WEBGL_lose_context is unavailable on the deep sea canvas")
        const lost = new Promise<void>((resolve) => element.addEventListener("webglcontextlost", () => resolve(), { once: true }))
        extension.loseContext()
        await lost
        if (!restore) return

        await new Promise((resolve) => setTimeout(resolve, 1_000))
        const restored = new Promise<void>((resolve) => element.addEventListener("webglcontextrestored", () => resolve(), { once: true }))
        extension.restoreContext()
        await restored
      }, restore)

      await loseContext(true)
      await expect.poll(painted).toBe(true)
      // The first loss must leave no fallback timer behind.
      await beamer.waitForTimeout(2_100)
      await expect(fallback).toHaveCount(0)
      await expect(canvas).toBeVisible()

      await loseContext(false)
      await beamer.waitForTimeout(2_500)
      await expect(fallback).toHaveCount(0)
      await expect(fallback).toBeVisible({ timeout: 2_500 })
      await expect(canvas).toHaveCount(0)
    } finally {
      await game.cleanup()
    }
  })
}
