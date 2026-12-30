#!/usr/bin/env node
// Plays one live game on the oldest supported phones (Chrome 100, iOS 16.0) and
// fails on page errors, blank screens and controls that cannot be tapped.
// Host and beamer run in Playwright's current Chromium.
//
// Usage:
//   E2E_BASE_URL=http://... E2E_USER=... E2E_PW=... OLD_CHROMIUM=/path/to/chrome \
//     node scripts/old-browser-smoke.mjs [out-dir]
//
// OLD_CHROMIUM  Chromium 100, e.g. snapshot Linux_x64/972765 (100.0.4896.0)
// OLD_WEBKIT    optional WebKit executable that speaks Playwright's inspector pipe

import { chromium, expect, webkit } from "@playwright/test"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { loadE2eHelpers } from "./readme-screenshots.mjs"

const { E2E_BASE_URL: baseURL, E2E_USER, E2E_PW, OLD_CHROMIUM, OLD_WEBKIT } = process.env
if (!baseURL || !E2E_USER || !E2E_PW || !(OLD_CHROMIUM || OLD_WEBKIT)) {
  console.error("E2E_BASE_URL, E2E_USER, E2E_PW and OLD_CHROMIUM or OLD_WEBKIT are required")
  process.exit(2)
}
const outDir = path.resolve(process.argv[2] ?? "old-browser-smoke")
mkdirSync(outDir, { recursive: true })

const VIEWPORTS = [
  { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 },
  { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 },
]
const round = { time: 60, cooldown: 5 }
const tapAll = async (page, ids) => {
  for (const id of ids) await page.getByTestId(id).tap()
}
const tapLabels = async (page, bank, labels) => {
  for (const label of labels) await page.getByTestId(bank).filter({ hasText: label }).first().tap()
}
const ROUNDS = [
  {
    question: { type: "choice", question: "Welcher Planet heisst der Rote Planet?", answers: ["Venus", "Mars", "Jupiter", "Merkur"], solutions: [1], ...round },
    ready: "answer-btn-1",
    answer: (page) => tapAll(page, ["answer-btn-1"]),
  },
  {
    question: { type: "slider", question: "Wie viele Kontinente gibt es?", min: 1, max: 10, correct: 7, step: 1, ...round },
    ready: "slider-input",
    async answer(page) {
      // A tap on the track, two thirds along, has to move the thumb.
      const track = await page.getByTestId("slider-input").boundingBox()
      await page.touchscreen.tap(track.x + track.width * 0.66, track.y + track.height / 2)
      await expect(page.getByTestId("slider-value-display")).toContainText("7")
      await page.getByTestId("slider-submit").tap()
    },
  },
  {
    question: { type: "type-answer", question: "Wie heisst die Hauptstadt von Frankreich?", acceptedAnswers: ["Paris"], matchMode: "normalized", ...round },
    ready: "type-answer-input",
    async answer(page) {
      await page.getByTestId("type-answer-input").tap()
      await page.keyboard.type("Paris")
      await page.getByTestId("type-answer-submit").tap()
    },
  },
  {
    question: {
      type: "sequencing",
      question: "In welcher Reihenfolge kochst du Tee?",
      items: [
        { id: "a", label: "Wasser kochen" },
        { id: "b", label: "Teebeutel in die Tasse legen" },
        { id: "c", label: "Heisses Wasser eingiessen" },
        { id: "d", label: "Drei Minuten ziehen lassen" },
        { id: "e", label: "Teebeutel herausnehmen" },
      ],
      correctOrder: ["a", "b", "c", "d", "e"],
      ...round,
    },
    ready: "sequencing-item-0",
    async answer(page) {
      await tapLabels(page, /^sequencing-item-/, this.question.items.map(({ label }) => label))
      await page.getByTestId("sequencing-submit").tap()
    },
  },
  {
    question: {
      type: "drop-pin",
      question: "Tippe auf das R im Logo.",
      media: { type: "image", url: new URL("/og-image.webp", baseURL).href },
      hotspots: [{ x: 0.08, y: 0.35, w: 0.14, h: 0.16 }],
      hotspotSpace: "image",
      ...round,
    },
    ready: "hotspot-image",
    async answer(page) {
      // The picture is centred in a wider frame, and only the picture takes a pin.
      const image = page.getByTestId("hotspot-image").locator("img")
      const box = await image.boundingBox()
      const { width, height } = await image.evaluate((img) => ({ width: img.naturalWidth, height: img.naturalHeight }))
      const scale = Math.min(box.width / width, box.height / height)
      const [{ x, y, w, h }] = this.question.hotspots
      await page.touchscreen.tap(
        box.x + box.width / 2 + (x + w / 2 - 0.5) * width * scale,
        box.y + box.height / 2 + (y + h / 2 - 0.5) * height * scale,
      )
      await expect(page.getByTestId("hotspot-pin")).toBeVisible()
      await page.getByTestId("hotspot-submit").tap()
    },
  },
  {
    question: {
      type: "wortarten",
      question: "Bestimme die Wortarten im Satz.",
      sentence: "Der Hund läuft schnell",
      tokens: ["Der", "Hund", "läuft", "schnell"],
      posSet: ["Nomen", "Verb", "Adjektiv", "Artikel", "Pronomen", "Adverb", "Präposition", "Konjunktion"],
      solutions: [3, 0, 1, 5],
      ...round,
    },
    ready: "wortarten-pos-0-Nomen",
    async answer(page, shoot) {
      for (const [index, solution] of this.question.solutions.entries()) {
        const option = page.getByTestId(`wortarten-pos-${index}-${this.question.posSet[solution]}`)
        await expect(option).toBeVisible()
        await option.tap()
        // The next step takes no tap right after this one.
        await page.waitForTimeout(350)
      }
      await shoot("pruefen")
      await page.getByTestId("wortarten-submit").tap()
    },
  },
]

const findings = []
const report = (who, text) => {
  findings.push(`${who}: ${text}`)
  console.log(`  FUND ${who}: ${text}`)
}

function watch(page, who) {
  page.on("pageerror", (error) => report(who, `Seitenfehler ${error.message.slice(0, 300)}`))
  page.on("console", (message) => {
    // Failed requests are reported with their address below.
    if (message.type() !== "error" || message.text().startsWith("Failed to load resource")) return
    report(who, `Konsole ${message.text().slice(0, 300)}`)
  })
  page.on("response", (response) => {
    const { pathname } = new URL(response.url())
    // /media/ holds the uploads of the test server, not files of the app.
    if (response.status() >= 400 && !pathname.startsWith("/media/")) report(who, `HTTP ${response.status()} ${pathname}`)
  })
}

/** Runs in the page: what a child could not see or tap on this screen. */
async function inspectScreen() {
  const problems = []
  const running = document.getAnimations().filter(({ playState }) => playState === "running")
  const before = running.map(({ currentTime }) => currentTime)
  await new Promise((resolve) => setTimeout(resolve, 250))
  for (const [index, animation] of running.entries()) {
    if (animation.playState === "running" && animation.currentTime === before[index]) {
      problems.push(`Animation ${animation.animationName ?? animation.transitionProperty ?? ""} steht`)
    }
  }
  const name = (element) => (element.getAttribute("aria-label") || element.textContent || element.getAttribute("data-testid") || element.tagName).trim().slice(0, 40)
  if (!document.body.innerText.trim()) problems.push("Seite ohne Text")
  if (document.documentElement.scrollWidth > innerWidth + 1) problems.push(`Seite ${document.documentElement.scrollWidth} px breit`)
  // An open dialog or list covers the rest of the page on purpose.
  const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="listbox"]')
  const root = dialogs[dialogs.length - 1] ?? document.body
  for (const element of root.querySelectorAll("button, a[href], input, select, textarea, [role=button]")) {
    if (element.disabled || element.closest("[aria-hidden=true], [inert]")) continue
    const style = getComputedStyle(element)
    const box = element.getBoundingClientRect()
    if (style.visibility === "hidden" || style.pointerEvents === "none" || box.width < 2 || box.height < 2) continue
    // The skip link stays above the screen until it gets the focus.
    if (box.bottom <= 0 || element.matches('a[href="#main"]')) continue
    const blocker = () => {
      const { left, right, top, width, height } = element.getBoundingClientRect()
      if (left < -1 || right > innerWidth + 1) return "seitlich abgeschnitten"
      const hit = document.elementFromPoint(left + width / 2, top + height / 2)
      if (!hit) return "ausserhalb des Bildschirms"
      const reached = element.contains(hit) || hit.contains(element) || hit.closest("label")?.contains(element)
      return reached ? null : `verdeckt von «${name(hit)}» (${hit.tagName.toLowerCase()})`
    }
    if (!blocker()) continue
    // Beside or below the screen or under a sticky button is fine as long as scrolling helps.
    const scrolled = []
    for (let parent = element.parentElement; parent; parent = parent.parentElement) scrolled.push([parent, parent.scrollTop, parent.scrollLeft])
    element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
    const reason = blocker()
    for (const [parent, top, left] of scrolled) {
      parent.scrollTop = top
      parent.scrollLeft = left
    }
    if (reason) problems.push(`«${name(element)}» ${reason}`)
  }
  return problems
}

const shoot = async (page, who, screen) => {
  await page.waitForTimeout(900)
  for (const problem of await page.evaluate(inspectScreen)) report(`${who}/${screen}`, problem)
  await page.screenshot({ path: path.join(outDir, `${who}-${screen}.png`) })
}

async function openPhone(engine, options) {
  const context = await engine.browser.newContext({ ...options, isMobile: true, hasTouch: true, locale: "de-CH", baseURL })
  const page = await context.newPage()
  const who = `${engine.name}-${options.viewport.width}`
  page.setDefaultTimeout(15_000)
  watch(page, who)
  return { page, who, context }
}

async function joinGame({ page, who }, pin, name) {
  await page.goto("/")
  await expect(page.getByTestId("pin-input-digit-0")).toBeVisible({ timeout: 20_000 })
  await shoot(page, who, "01-start")
  await page.getByTestId("pin-input-digit-0").tap()
  await page.keyboard.type(pin)
  await shoot(page, who, "02-pin")
  // A complete PIN may already have moved on to the name step.
  if (!(await page.getByTestId("username-input").isVisible())) await page.getByTestId("join-submit").tap()
  await page.getByTestId("username-input").tap()
  await page.keyboard.type(name)
  await shoot(page, who, "03-name")
  await page.getByTestId("join-submit").tap()
  await expect(page.getByTestId("waiting-room")).toBeVisible({ timeout: 20_000 })
  await shoot(page, who, "04-warteraum")
  await page.getByRole("button", { name: "Avatar ändern", exact: true }).tap()
  await shoot(page, who, "05-avatar")
  await page.getByRole("button", { name: "Fertig", exact: true }).tap()
}

/** Host: from the running question to the leaderboard, or to the podium after the last one. */
async function advance(host, last) {
  const target = last ? host.getByTestId("podium") : host.getByTestId("leaderboard-table")
  await expect(host.getByTestId("responses-view")).toBeVisible({ timeout: 30_000 })
  await host.getByTestId("next-btn").click()
  await expect(async () => {
    const recap = host.getByTestId("recap-final-advance")
    if (await recap.isVisible()) await recap.click({ timeout: 1_000 })
    await expect(target).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 40_000 })
}

async function openConsole({ page, who }) {
  await page.goto("/manager")
  await expect(page.getByTestId("login-username")).toBeVisible({ timeout: 20_000 })
  await shoot(page, who, "80-anmeldung")
  await page.getByTestId("login-username").fill(E2E_USER)
  await page.getByTestId("login-password").fill(E2E_PW)
  await page.getByTestId("login-submit").tap()
  await expect(page).toHaveURL(/\/manager\/config/, { timeout: 20_000 })
  await shoot(page, who, "81-konsole")
  await page.goto("/manager/quizz")
  await expect(page.getByTestId("question-type-trigger")).toBeVisible({ timeout: 20_000 })
  await shoot(page, who, "82-editor")
  await page.getByTestId("question-type-trigger").tap()
  await expect(page.getByRole("listbox")).toBeVisible()
  await shoot(page, who, "83-fragetyp")
}

const { liveGame } = await loadE2eHelpers()
const desktop = await chromium.launch()
const engines = []
let game
try {
  if (OLD_CHROMIUM) engines.push({ name: "chromium", browser: await chromium.launch({ executablePath: OLD_CHROMIUM }) })
  if (OLD_WEBKIT) engines.push({ name: "webkit", browser: await webkit.launch({ executablePath: OLD_WEBKIT }) })
  // For WebKit this is the version Playwright's client expects, not the one of the executable.
  for (const { name, browser } of [{ name: "leitung", browser: desktop }, ...engines]) console.log(`${name}: ${browser.version()}`)

  const hostContext = await desktop.newContext({ locale: "de-CH", viewport: { width: 1366, height: 768 }, baseURL })
  const host = await hostContext.newPage()
  watch(host, "leitung")
  game = await liveGame.openLiveGame(host, { questions: ROUNDS.map(({ question }) => question), endScreen: "full" })
  const beamer = await liveGame.openBeamer(desktop, game, (page) => watch(page, "beamer"))

  const phones = []
  for (const engine of engines) for (const options of VIEWPORTS) phones.push(await openPhone(engine, options))
  await Promise.all(phones.map((phone, index) => joinGame(phone, game.pin, `Kind ${index + 1}`)))
  await liveGame.startLiveGame(game)

  for (const [index, current] of ROUNDS.entries()) {
    const { type } = current.question
    const step = `${index + 1}`.padStart(2, "1") + `-${type}`
    console.log(`Frage ${index + 1}: ${type}`)
    await Promise.all(phones.map(async ({ page, who }) => {
      await expect(page.getByText(current.question.question).first()).toBeVisible({ timeout: 20_000 })
      await shoot(page, who, `${step}-0-lesen`)
      await expect(page.getByTestId(current.ready)).toBeVisible({ timeout: 45_000 })
      await shoot(page, who, `${step}-a-frage`)
    }))
    // The last answer ends the question, so every phone is photographed before that.
    await Promise.all(phones.map(({ page, who }) => current.answer(page, (part) => shoot(page, who, `${step}-b-${part}`))))
    await Promise.all(phones.map(async ({ page, who }) => {
      await expect(page.getByTestId("answer-result")).toBeVisible({ timeout: 30_000 })
      await shoot(page, who, `${step}-c-ergebnis`)
    }))
    await shoot(beamer, "beamer", `${step}-c-ergebnis`)
    const last = index === ROUNDS.length - 1
    if (last) game.finalAdvanceSent = true
    await advance(host, last)
    if (!last) {
      await Promise.all(phones.map(({ page, who }) => shoot(page, who, `${step}-d-rangliste`)))
      await host.getByTestId("next-btn").click()
    }
  }

  await Promise.all(phones.map(async ({ page, who }) => {
    await expect(page.getByTestId("player-finished-new-game")).toBeVisible({ timeout: 60_000 })
    await shoot(page, who, "70-schluss")
  }))
  await Promise.all(phones.map(({ context }) => context.close()))
  for (const engine of engines) {
    for (const options of VIEWPORTS) {
      const phone = await openPhone(engine, options)
      await openConsole(phone)
      await phone.context.close()
    }
  }
} finally {
  await game?.cleanup()
  await Promise.all([desktop, ...engines.map(({ browser }) => browser)].map((browser) => browser.close()))
}

console.log(findings.length ? `${findings.length} Funde` : "Keine Funde")
console.log(`Bilder: ${outDir}`)
process.exitCode = findings.length ? 1 : 0
