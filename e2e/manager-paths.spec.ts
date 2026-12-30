// The way of a teacher through two games against the real server, with counted clicks
// (plan 03, task 28). Pages and windows are measured in managerBounds.spec.ts.
import { expect, test, type Page } from "@playwright/test"
import deGame from "../packages/web/src/locales/de/game.json" with { type: "json" }
import deManager from "../packages/web/src/locales/de/manager.json" with { type: "json" }
import {
  advanceLiveQuestion,
  answerLiveQuestion,
  joinLivePlayer,
  openLiveGame,
  startLiveGame,
} from "./helpers/live-game"
import { button } from "./helpers/editor"

const { after, satellite } = deManager
const question = {
  type: "choice",
  answers: ["Drei", "Vier", "Fünf", "Sechs"],
  solutions: [1],
  // The shortest limit there is, so that the game without a limit outlives it quickly.
  time: 5,
  cooldown: 3,
}
const lena = { name: "Lena", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 }

test.use({ locale: "de-CH", viewport: { width: 1366, height: 768 }, trace: "off", screenshot: "off", video: "off" })
test.setTimeout(240_000)

/** Counts presses from now on, across reloads of the page. */
const countClicks = async (page: Page) => {
  let clicks = 0
  await page.exposeFunction("countClick", () => { clicks += 1 })
  const listen = () => addEventListener("pointerdown", () => {
    void (window as unknown as { countClick: () => void }).countClick()
  }, true)
  await page.addInitScript(listen)
  await page.evaluate(listen)
  return () => clicks
}

test("a second game takes one click, the beamer none, and the result outlives a new sign-in", async ({ page: host, browser }) => {
  const game = await openLiveGame(host, {
    questions: [
      { ...question, question: "Wie viel ist zwei plus zwei?" },
      { ...question, question: "Wie viel ist eins plus drei?" },
    ],
    timeLimit: false,
    hostSignsOut: true,
  })
  try {
    const beamerContext = await browser.newContext({ locale: "de-CH", viewport: { width: 1920, height: 1080 } })
    game.playerContexts.push(beamerContext)
    const beamer = await beamerContext.newPage()
    const beamerPin = async () => (await beamer.getByTestId("game-pin").innerText()).replace(/\s+/g, "")

    await test.step("The host pairs the beamer by its code", async () => {
      await beamer.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
      await beamer.goto(new URL("/display", host.url()).href)
      const code = await beamer.getByText(/^[A-Z0-9]{6}$/).innerText()
      await button(host, satellite.title).click()
      const dialog = host.getByRole("dialog", { name: satellite.title, exact: true })
      await dialog.getByRole("textbox", { name: satellite.codeLabel }).fill(code)
      await dialog.getByRole("button", { name: satellite.pair, exact: true }).click()
      await expect(beamer.getByTestId("game-pin")).toBeVisible()
      expect(await beamerPin()).toBe(game.pin)
      await host.keyboard.press("Escape")
    })
    const hostClicks = await countClicks(host)
    const beamerClicks = await countClicks(beamer)

    await test.step("Without a time limit a question stays open until the host solves it", async () => {
      const player = await joinLivePlayer(browser, game, lena)
      await startLiveGame(game)
      const answer = player.getByRole("button").filter({ has: player.getByText("Vier", { exact: true }) })
      await expect(answer).toBeEnabled({ timeout: 20_000 })
      // Longer than the limit of the question.
      await host.waitForTimeout(7_000)
      await expect(host.getByTestId("responses-view")).toHaveCount(0)
      for (const last of [false, true]) {
        await answerLiveQuestion(player, "Vier")
        await button(host, deGame.controls.revealAnswer).click()
        await advanceLiveQuestion(game, last)
      }
      await expect(button(host, after.again)).toBeVisible({ timeout: 30_000 })
    })

    await test.step("«Nochmals spielen»: one click, and the beamer follows by itself", async () => {
      const before = hostClicks()
      const beamerBefore = beamerClicks()
      const oldAddress = host.url()
      await button(host, after.again).click()
      await expect(host.getByTestId("game-pin")).toBeVisible({ timeout: 20_000 })
      expect(host.url()).not.toBe(oldAddress)
      expect(hostClicks() - before).toBe(1)

      game.pin = (await host.getByTestId("game-pin").innerText()).replace(/\s+/g, "")
      await expect.poll(beamerPin, { timeout: 20_000 }).toBe(game.pin)
      expect(beamerClicks() - beamerBefore).toBe(0)
    })

    await test.step("A reloaded beamer returns to the same game", async () => {
      await beamer.reload()
      await expect(beamer.getByTestId("game-pin")).toBeVisible({ timeout: 20_000 })
      expect(await beamerPin()).toBe(game.pin)
      expect(beamerClicks()).toBe(0)
    })

    await test.step("Ending early keeps what is solved and opens the result", async () => {
      const player = await joinLivePlayer(browser, game, { ...lena, name: "Nora" })
      await startLiveGame(game)
      await answerLiveQuestion(player, "Vier")
      // The second game has kept the choice to play without a limit.
      await button(host, deGame.controls.revealAnswer).click()
      await expect(host.getByTestId("responses-view")).toBeVisible({ timeout: 20_000 })
      await button(host, after.exit).click()
      const question = host.getByRole("alertdialog", { name: after.exitTitle })
      await question.getByRole("button", { name: after.exit, exact: true }).click()
      await expect(host.getByText(after.ended)).toBeVisible({ timeout: 20_000 })
      await button(host, after.result).click()
      const result = host.getByRole("dialog")
      await expect(result).toContainText(game.title)
      await expect(result).toContainText("Nora")
      await host.keyboard.press("Escape")
      await expect(result).toHaveCount(0)
    })

    await test.step("Signed out and in again, both results are there", async () => {
      await button(host, deManager.logout).click()
      await expect(host.getByTestId("login-password")).toBeEditable()
      await host.getByTestId("login-username").fill(process.env.E2E_USER!)
      await host.getByTestId("login-password").fill(process.env.E2E_PW!)
      await host.getByTestId("login-submit").click()
      await host.getByRole("tab", { name: deManager.tabs.results, exact: true }).click()
      await expect(host.getByRole("tabpanel").getByText(game.title, { exact: true })).toHaveCount(2)
    })
  } finally {
    await game.cleanup()
  }
})
