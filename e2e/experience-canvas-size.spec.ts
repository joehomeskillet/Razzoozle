// Serverless presenter and paired display. Set STAGE_SHOTS_DIR to keep the frames.
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { expect, test, type Page } from "@playwright/test"

const origin = "https://experience-fixture.invalid"
const web = fileURLToPath(new URL("../packages/web", import.meta.url))
const files = new Map<string, { contentType: string; body: Buffer }>()

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const requireWeb = createRequire(resolve(web, "package.json"))
  const load = (name: string) => import(pathToFileURL(requireWeb.resolve(name)).href)
  const [{ build }, { default: tailwindcss }] = await Promise.all([load("vite"), load("@tailwindcss/vite")])
  const entry = resolve(web, "experience-fixture")
  const { output } = await build({
    root: web,
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "error",
    resolve: { alias: {
      "@razzoozle/web": resolve(web, "src"),
      "@razzoozle/common": resolve(web, "../common/src"),
    } },
    plugins: [
      tailwindcss(),
      {
        name: "experience-fixture",
        enforce: "pre",
        // No event sends a message to these worlds yet, but the HUD has a place for one.
        transform: (code: string, id: string) => /(Pyramid|DeepSea)Display\.tsx$/.test(id)
          ? code.replace('variant="overlay"', 'variant="overlay" statusBanner={globalThis.fixtureBanner}') : undefined,
        resolveId: (id: string) => id === entry ? "\0" + entry : undefined,
        load: (id: string) => id === "\0" + entry ? `
          import "@fontsource-variable/rubik/wght.css"
          import "@razzoozle/web/index.css"
          import { createElement as h } from "react"
          import { createRoot } from "react-dom/client"
          import { Application } from "pixi.js"
          import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
          import { SocketContext, socketClient } from "@razzoozle/web/features/game/contexts/socket-context"
          import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
          import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
          import Pyramid from "@razzoozle/web/experiences/pyramid/PyramidDisplay"
          import Garden from "@razzoozle/web/experiences/flower-battle/FlowerBattleDisplay"
          import Trench from "@razzoozle/web/experiences/deep-sea/DeepSeaDisplay"
          import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
          const [, mode, audience] = location.pathname.split("/")
          const host = audience === "host"
          const init = Application.prototype.init
          Application.prototype.init = function (options) {
            window.pixiApp = this
            return init.call(this, options)
          }
          const teams = ["blue", "green", "red", "yellow"]
          const first = ["DZ-Alessandra", "DZ-Ben", "DZ-Hans", "DZ-Iris"]
          const payloadOf = ({ count = 4, steps = [7, 6, 5, 4] }) => {
          const names = teams.slice(0, count)
          const players = Array.from({ length: count }, (_, i) => ({
            name: first[i] ?? "DZ-Person " + (i + 1), playerId: "p" + i, score: 3200 - i * (count > 4 ? 50 : 500),
            rank: i + 1, progress: 0.5 - i * (count > 4 ? 0.01 : 0.04), streak: 0, answered: i < 2,
          }))
          return {
            pyramid: { stepCount: 9, teamSteps: names.map((teamId, i) => ({
              teamId, name: teamId, step: steps[i], rank: i + 1, lastRatio: i ? 0.75 : 1, answeredCount: 2, memberCount: 5,
            })) },
            flowerBattle: { state: {
              teams: names.map((name, i) => ({
                name, members: [], hp: 1, shield: 0, effects: [], growthStage: 9 - i, sunPoints: 6 - i,
              })), background: { seed: 42, recipeVersion: 1 },
            } },
            deepSea: { players },
          }
          }
          const Display = { pyramid: Pyramid, flowerBattle: Garden, deepSea: Trench }[mode]
          const noop = () => {}
          useManagerStore.setState({ gameId: "fixture", inviteCode: "123456", totalPlayers: 4 })
          useQuestionStore.getState().setQuestionStates({ current: 4, total: 8 })
          await i18n.changeLanguage("de")
          await loadRouteTranslations(host ? "/party/manager/fixture" : "/display/play")
          const root = createRoot(document.getElementById("root"))
          window.show = ({ timed = true, phase = "question", banner, ...state } = {}) => {
          window.fixtureBanner = banner && { type: "info", message: banner }
          const data = { mode, phase, answered: 3, total: 8, phaseDurationMs: timed ? 20000 : undefined,
            payload: { mode, data: payloadOf(state)[mode] } }
          root.render(
            h(SocketContext.Provider, { value: { socket: socketClient, isConnected: true, clientId: "fixture" } },
              h(GameWrapper, {
                manager: true, controls: host, managerKioskFullBleed: !host,
                presenterLayout: host ? "normal" : "experience-immersive",
                fullBleedCanvas: host && mode === "flowerBattle", statusName: "SELECT_ANSWER",
                onNext: noop, onBack: noop,
              }, h(Display, { data }))))
          }
          window.show()
        ` : undefined,
      },
    ],
    build: {
      write: false, cssCodeSplit: false, target: "esnext",
      rolldownOptions: { input: entry, output: { entryFileNames: "main.js", assetFileNames: "assets/[name][extname]" } },
    },
  })
  for (const file of output) {
    const type = file.type === "chunk" ? "text/javascript" : file.fileName.endsWith(".css") ? "text/css"
      : file.fileName.endsWith(".woff2") ? "font/woff2" : "image/png"
    files.set("/" + file.fileName, { contentType: type, body: Buffer.from(file.type === "chunk" ? file.code : file.source) })
  }
})

interface State { count?: number, steps?: number[], timed?: boolean, phase?: string, banner?: string }
interface Box { part: string, left: number, right: number, top: number, bottom: number }

/** Everything the HUD shows and every name in the scene, in CSS px of the window. */
const readParts = (page: Page) => page.evaluate(() => {
  type Node = {
    label: string, visible: boolean, children: Node[]
    getBounds: () => { minX: number, maxX: number, minY: number, maxY: number }
  }
  const hud: Box[] = []
  const names: Box[] = []
  for (const el of document.querySelectorAll([
    "hud-countdown-display", "hud-answer-counter", "hud-phase-indicator", "hud-status-banner", "pyramid-team-card-",
  ].map(id => `[data-testid^="${id}"]`).concat('[data-testid="pyramid-rank-row-slot"] > p').join())) {
    // The number of the question stands on the card of the time bar.
    if (el.parentElement!.closest('[data-testid="hud-countdown-display"]')) continue
    const { left, right, top, bottom } = el.getBoundingClientRect()
    // Only read out.
    if (right - left <= 1) continue
    hud.push({ part: el.getAttribute("data-testid") ?? "hint", left, right, top, bottom })
  }
  const canvas = document.querySelector('[data-ready="true"] canvas')!.getBoundingClientRect()
  const visit = (node: Node) => {
    if (!node.visible) return
    const standings = node.label === "presenter-hud-graphics"
    if (standings || node.label === "fishNameLabel" || node.label === "climber-label-plate") {
      const { minX, maxX, minY, maxY } = node.getBounds()
      if (maxX > minX && maxX > 0 && minX < canvas.width) {
        (standings ? hud : names).push({
          part: node.label, left: canvas.left + minX, right: canvas.left + maxX, top: canvas.top + minY, bottom: canvas.top + maxY,
        })
      }
    } else node.children.forEach(visit)
  }
  visit((window as unknown as { pixiApp: { stage: Node } }).pixiApp.stage)
  return { hud, names }
})

const covers = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1

async function show(page: Page, state: State) {
  await page.evaluate(state => (window as unknown as { show: (state: object) => void }).show(state), state)
  // The camera and the last glide.
  await page.waitForTimeout(700)
  return readParts(page)
}

/** Time, standings, hint, message, counter and the names in the scene never cover each other. */
async function expectApart(page: Page, state: State, title: string) {
  const { hud, names } = await show(page, state)
  const { width, height } = page.viewportSize()!
  const crossings = hud.flatMap((a, i) => [...hud.slice(i + 1), ...names].filter(b => covers(a, b)).map(b => `${a.part} on ${b.part}`))
  expect.soft(crossings, title).toEqual([])
  expect.soft(hud.filter(b => b.left < 0 || b.top < 0 || b.right > width || b.bottom > height).map(b => b.part), title).toEqual([])
  expect.soft(names.length, title).toBeGreaterThan(0)
  return { hud, names }
}

/** Where the parts stand that both states show. */
const places = ({ hud, names }: { hud: Box[], names: Box[] }, other: { hud: Box[] }) => [
  ...hud.filter(({ part }) => part !== "hud-countdown-display" && part !== "hud-phase-indicator" && other.hud.some(b => b.part === part)), ...names,
].map(({ part, left, top }) => [part, Math.round(left / 2), Math.round(top / 2)])

async function openWorld(page: Page, mode: string, audience: string, canvasId: string) {
  const path = "/" + mode + "/" + audience
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === path) return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="de"><link rel="stylesheet" href="/assets/style.css"><div id="root"></div><script type="module" src="/main.js"></script></html>',
    })
    const file = files.get(url.pathname)
    return file ? route.fulfill(file) : route.abort()
  })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto(origin + path)
  const canvas = page.getByTestId(canvasId + "-pixi-canvas")
  await expect(canvas.locator("..")).toHaveAttribute("data-ready", "true", { timeout: 45_000 })
  await page.evaluate(() => document.fonts.ready)
  return canvas
}

const sizes = [[1366, 768], [1920, 1080], [1366, 768], [375, 667], [390, 844], [440, 956], [820, 1180]]

for (const [mode, canvasId] of [["pyramid", "pyramid"], ["flowerBattle", "garden"], ["deepSea", "deep-sea"]]) {
  for (const audience of ["host", "display"]) {
    test(`${mode} fits the ${audience} after resizing`, async ({ page }) => {
      test.setTimeout(120_000)
      const canvas = await openWorld(page, mode, audience, canvasId)
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height })
        await expect.poll(() => canvas.evaluate((el) => {
          const host = el.parentElement!.getBoundingClientRect()
          const box = el.getBoundingClientRect()
          return Math.max(Math.abs(host.width - box.width), Math.abs(host.height - box.height))
        })).toBeLessThanOrEqual(1)
        if (mode === "deepSea") {
          for (const item of ["deep-sea-bottom-hud", "deep-sea-timer-slot", "deep-sea-answer-counter-slot"]) {
            await expect(page.getByTestId(item)).toBeInViewport({ ratio: 1 })
          }
          // The number of the question stands at the time bar, for the host also in the toolbar.
          await expect(page.getByTestId("hud-phase-indicator")).toBeInViewport({ ratio: 1 })
          if (audience === "host") {
            await expect(page.getByTestId("presenter-toolbar").getByText("4 / 8", { exact: true })).toBeInViewport({ ratio: 1 })
          }
          const timer = (await page.getByTestId("deep-sea-timer-slot").locator("> *").boundingBox())!
          const count = (await page.getByTestId("hud-answer-counter").boundingBox())!
          expect(timer.x + timer.width <= count.x || timer.y + timer.height <= count.y || count.y + count.height <= timer.y).toBe(true)
        }
        if (mode === "pyramid") {
          const row = (await page.getByTestId("pyramid-rank-row-slot").boundingBox())!
          const stage = (await page.getByTestId("pyramid-display").boundingBox())!
          expect(row.y - stage.y).toBeLessThanOrEqual(16)
          const cards = page.locator('[data-testid^="pyramid-team-card-"]')
          await expect(cards).toHaveCount(4)
          const rows = await cards.evaluateAll(nodes => new Set(nodes.map(el => el.getBoundingClientRect().top)).size)
          expect(rows).toBeLessThanOrEqual(width < 820 ? 2 : 1)
        }
        if (process.env.STAGE_SHOTS_DIR) {
          await page.screenshot({ path: resolve(process.env.STAGE_SHOTS_DIR, `${mode}-${audience}-${width}x${height}.png`) })
        }
      }
      expect(await page.pageErrors()).toEqual([])
    })
  }
}

for (const [mode, canvasId] of [["pyramid", "pyramid"], ["deepSea", "deep-sea"]] as const) {
  for (const audience of ["host", "display"]) {
    test(`${mode} keeps time, standings and names apart for the ${audience}`, async ({ page }) => {
      test.setTimeout(300_000)
      await openWorld(page, mode, audience, canvasId)
      const banner = "Runde gestartet"
      const states: Record<string, State> = mode === "pyramid" ? {
        "two teams": { count: 2 }, "three teams": { count: 3 }, start: { steps: [0, 0, 0, 0] }, top: { steps: [9, 9, 9, 9] },
        middle: { steps: [5, 4, 3, 2] }, message: { banner },
      } : { one: { count: 1 }, twelve: { count: 12 }, forty: { count: 40 }, message: { banner } }
      for (const [width, height] of [...sizes.slice(0, 2), ...sizes.slice(3), [640, 900], [768, 1024], [1024, 768], [1080, 1920]]) {
        await page.setViewportSize({ width, height })
        for (const [name, state] of Object.entries({ four: {}, ...states })) {
          const title = `${name} at ${width}x${height}`
          const timed = await expectApart(page, state, title)
          if (process.env.STAGE_SHOTS_DIR) {
            await page.screenshot({ path: resolve(process.env.STAGE_SHOTS_DIR, `${mode}-${audience}-${name.replace(" ", "-")}-${width}x${height}.png`) })
          }
          const seconds = await page.getByTestId("time-bar-seconds").evaluate(el => parseFloat(getComputedStyle(el).fontSize))
          expect.soft(seconds, title).toBeGreaterThanOrEqual(26)
          expect.soft(seconds, title).toBeLessThan(height * 0.07)
          // Nothing moves when the time comes or goes.
          const untimed = await expectApart(page, { ...state, timed: false }, title + ", no time")
          expect.soft(places(timed, untimed), title).toEqual(places(untimed, timed))
          const locked = await expectApart(page, { ...state, timed: false, phase: "answers_locked" }, title + ", locked")
          expect.soft(places(timed, locked), title).toEqual(places(locked, timed))
        }
      }
    })
  }
}
