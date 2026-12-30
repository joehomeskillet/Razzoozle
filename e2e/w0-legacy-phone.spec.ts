import { expect, test, type Page } from "@playwright/test"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { STATUS } from "../packages/common/src/types/game/status"
import {
  advanceLiveQuestion,
  answerLiveQuestion,
  openLiveGame,
  openPlayerJoin,
  playerViewports,
  startLiveGame,
  submitPlayerName,
} from "./helpers/live-game"

const legacyDist = process.env.E2E_LEGACY_DIST
const wintertiere = [{
  type: "choice",
  question: "Welches Tier hält Winterschlaf?",
  answers: ["Igel", "Fuchs"],
  solutions: [0],
  time: 60,
  cooldown: 5,
}]

// Serve only the old phone's app from cand2. Both phones use the same Rust origin.
async function useLegacyApp(page: Page, origin: string, directory: string) {
  const root = path.resolve(directory)
  const index = await readFile(path.join(root, "index.html"), "utf8")
  const current = await page.request.get(origin)
  expect(current.ok()).toBe(true)
  expect(index, "The old and new builds must differ").not.toBe(await current.text())
  await page.route(`${origin}/**`, async (route) => {
    const request = route.request()
    if (request.resourceType() === "document") {
      return route.fulfill({ body: index, contentType: "text/html" })
    }
    const { pathname } = new URL(request.url())
    if (!pathname.startsWith("/assets/")) return route.continue()
    const file = path.resolve(root, "." + decodeURIComponent(pathname))
    if (!file.startsWith(root + path.sep)) return route.abort()
    return route.fulfill({ path: file })
  })
}

// The old app sends a typed PIN only by its button and names its second step differently.
async function joinWithLegacyApp(page: Page, origin: string, pin: string, name: string) {
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
  await page.goto(origin)
  await page.getByTestId("pin-input-digit-0").click()
  await page.keyboard.type(pin)
  await page.getByTestId("join-submit").click()
  await page.getByRole("textbox", { name: "Spitzname" }).fill(name)
  await page.getByRole("button", { name: "Beitreten", exact: true }).click()
}

test.skip(!legacyDist, "Set E2E_LEGACY_DIST to the prebuilt cand2 dist directory")

test("w0_old_and_new_phone_pass_same_round", async ({ browser, page, baseURL }) => {
  test.setTimeout(120_000)
  const game = await openLiveGame(page, { questions: wintertiere, endScreen: "private" })
  const errors: string[] = []
  try {
    const phones = await Promise.all(["Ada", "Max"].map(async (name, i) => {
      const context = await browser.newContext({
        ...playerViewports[i], isMobile: true, hasTouch: true, serviceWorkers: "block",
      })
      game.playerContexts.push(context)
      const phone = await context.newPage()
      if (i === 0) await useLegacyApp(phone, new URL(baseURL!).origin, legacyDist!)
      const statuses: string[] = []
      phone.on("pageerror", error => errors.push(error.message))
      phone.on("console", message => {
        if (message.type() === "error") errors.push(message.text())
      })
      phone.on("websocket", socket => socket.on("framereceived", ({ payload }) => {
        const frame = String(payload)
        if (!frame.startsWith("42[")) return
        const [event, body] = JSON.parse(frame.slice(2))
        if (event === "game:status") statuses.push(body.name)
        if (event === "player:successReconnect") statuses.push(body.status.name)
      }))
      if (i === 0) {
        await joinWithLegacyApp(phone, new URL(baseURL!).origin, game.pin, name)
      } else {
        await openPlayerJoin(phone, game.pin)
        await submitPlayerName(phone, name)
      }
      await expect(phone.getByTestId("waiting-room")).toBeVisible()
      await expect(game.host.getByText(name, { exact: true })).toBeVisible()
      return { phone, statuses }
    }))
    await startLiveGame(game)
    await Promise.all(phones.map(({ phone }) => answerLiveQuestion(phone, "Igel")))
    await Promise.all(phones.map(async ({ phone }) => {
      await expect(phone.getByTestId("answer-result")).toBeVisible()
      await phone.reload()
      await expect(phone.getByTestId("answer-result")).toBeVisible()
    }))
    await advanceLiveQuestion(game, true)
    for (const { phone, statuses } of phones) {
      await expect(phone.getByTestId("player-finished-new-game")).toBeVisible()
      expect(statuses.filter(name => !Object.hasOwn(STATUS, name))).toEqual([])
      expect(statuses.filter(name => ["SHOW_START", "SELECT_ANSWER", "SHOW_RESULT", "FINISHED"].includes(name)))
        .toEqual(["SHOW_START", "SELECT_ANSWER", "SHOW_RESULT", "SHOW_RESULT", "FINISHED"])
    }
    expect(errors).toEqual([])
  } finally {
    await game.cleanup()
  }
})
