// Serverless presenter and paired display. Set STAGE_SHOTS_DIR to keep the frames.
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { expect, test } from "@playwright/test"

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
        resolveId: (id: string) => id === entry ? "\0" + entry : undefined,
        load: (id: string) => id === "\0" + entry ? `
          import "@fontsource-variable/rubik/wght.css"
          import "@razzoozle/web/index.css"
          import { createElement as h } from "react"
          import { createRoot } from "react-dom/client"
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
          const names = ["blue", "green", "red", "yellow"]
          const players = ["DZ-Alessandra", "DZ-Ben", "DZ-Hans", "DZ-Iris"].map((name, i) => ({
            name, playerId: "p" + i, score: 3200 - i * 500, rank: i + 1, progress: 0.5 - i * 0.04,
            streak: 0, answered: i < 2,
          }))
          const payload = {
            pyramid: { stepCount: 9, teamSteps: names.map((teamId, i) => ({
              teamId, name: teamId, step: 7 - i, rank: i + 1, lastRatio: i ? 0.75 : 1,
            })) },
            flowerBattle: { state: {
              teams: names.map((name, i) => ({
                name, members: [], hp: 1, shield: 0, effects: [], growthStage: 9 - i, sunPoints: 6 - i,
              })), background: { seed: 42, recipeVersion: 1 },
            } },
            deepSea: { players },
          }
          const data = { mode, phase: "question", answered: 3, total: 8, phaseDurationMs: 20000,
            payload: { mode, data: payload[mode] } }
          const Display = { pyramid: Pyramid, flowerBattle: Garden, deepSea: Trench }[mode]
          const noop = () => {}
          useManagerStore.setState({ gameId: "fixture", inviteCode: "123456", totalPlayers: 4 })
          useQuestionStore.getState().setQuestionStates({ current: 4, total: 8 })
          await i18n.changeLanguage("de")
          await loadRouteTranslations(host ? "/party/manager/fixture" : "/display/play")
          createRoot(document.getElementById("root")).render(
            h(SocketContext.Provider, { value: { socket: socketClient, isConnected: true, clientId: "fixture" } },
              h(GameWrapper, {
                manager: true, controls: host, managerKioskFullBleed: !host,
                presenterLayout: host ? "normal" : "experience-immersive",
                fullBleedCanvas: host && mode === "flowerBattle", statusName: "SELECT_ANSWER",
                onNext: noop, onBack: noop,
              }, h(Display, { data }))))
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

const sizes = [[1366, 768], [1920, 1080], [1366, 768], [375, 667], [390, 844], [440, 956], [820, 1180]]

for (const [mode, canvasId] of [["pyramid", "pyramid"], ["flowerBattle", "garden"], ["deepSea", "deep-sea"]]) {
  for (const audience of ["host", "display"]) {
    test(`${mode} fits the ${audience} after resizing`, async ({ page }) => {
      test.setTimeout(120_000)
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
          // The host counts the questions in its toolbar, only the paired screen in the scene.
          const progress = page.getByTestId("hud-phase-indicator")
          if (audience === "display") await expect(progress).toBeInViewport({ ratio: 1 })
          else {
            await expect(progress).toHaveCount(0)
            await expect(page.getByTestId("presenter-toolbar").getByText("4 / 8", { exact: true })).toBeInViewport({ ratio: 1 })
          }
          const timer = (await page.getByTestId("deep-sea-timer-slot").locator("> *").boundingBox())!
          const count = (await page.getByTestId("hud-answer-counter").boundingBox())!
          expect(timer.x + timer.width).toBeLessThanOrEqual(count.x)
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
