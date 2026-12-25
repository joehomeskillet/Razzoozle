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
  await page.getByTestId("join-submit").click()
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
            await expect(player.getByTestId("finale-container").locator('[aria-current="true"]'))
              .toContainText(`Stage-${index + 1}`)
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
