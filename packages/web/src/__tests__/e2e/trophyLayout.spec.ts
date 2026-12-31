import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build, type Rollup } from "vite"
import { ANSICHTEN, type Ansicht } from "./fixtures/ansichten"
import { buildApp, open } from "./fixtures/app"

async function loadTrophies(
  page: Page,
  language: string,
) {
  const root = fileURLToPath(new URL("../../../", import.meta.url))
  const entry = "trophy-layout-fixture"
  const bundle = await build({
    root,
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": entry,
        "@tanstack/react-router": entry,
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(
          new URL("../../../../common/src", import.meta.url),
        ),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry) return `\0${entry}`
        },
        load(id) {
          if (id !== `\0${entry}`) return
          return `
          import "@razzoozle/web/index.css"
          import { createElement, useEffect } from "react"
          import { createRoot } from "react-dom/client"
          import { Toaster } from "react-hot-toast"
          import ConfigView from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/ConfigAchievements"
          import { ActionFooterHostProvider, ActionFooterHostSlot } from "@razzoozle/web/features/manager/contexts/action-footer-host-context"
          import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
          import { SelectConsoleTabProvider } from "@razzoozle/web/features/manager/contexts/select-console-tab"
          import i18n from "@razzoozle/web/i18n"

          const socket = {
            connected: true,
            emit: (...args) => window.recordSocketEmit(args),
            timeout: () => ({
              emitWithAck: (...args) => new Promise((resolve) => {
                window.addEventListener("socket-ack", ({ detail }) => resolve(detail), { once: true })
                window.recordSocketEmit(args)
              }),
            }),
            on: (event, callback) => {
              window.addEventListener(event, ({ detail }) => callback(detail))
            },
          }
          export const getClientId = () => "server-errors-fixture"
          export const useBlocker = () => ({ status: "idle" })
          export const useRouterState = ({ select }) => select({ location: { pathname: "/manager/config/achievements" } })
          export const useSocket = () => ({ socket })
          export const useEvent = (event, callback) => {
            useEffect(() => {
              const listener = ({ detail }) => callback(detail)
              window.addEventListener(event, listener)
              return () => window.removeEventListener(event, listener)
            }, [event, callback])
          }

          await i18n.changeLanguage(${JSON.stringify(language)})
          const results = [{ id: "result-1", subject: "Test quiz", date: "2026-12-24", playerCount: 1 }]
          createRoot(document.getElementById("root")).render(
            createElement(ConfigProvider, { data: { quizz: [], results, submissions: [], lowLatencyEnabled: false } },
              createElement(SelectConsoleTabProvider, { onSelect: () => {} },
                createElement(ActionFooterHostProvider, { variant: "compact" },
                  createElement(ConfigView), createElement(ActionFooterHostSlot))),
              createElement(Toaster)),
          )
        `
        },
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  const { output } = bundle as Rollup.RollupOutput
  const css = output
    .map((file) => (file.type === "asset" && file.fileName.endsWith(".css") ? String(file.source) : ""))
    .join("")

  await page.exposeFunction("recordSocketEmit", () => {})
  await page.route("https://trophy-fixture.invalid/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<meta charset="utf-8"><div id="root" style="max-width:1248px;margin:0 auto;padding:16px"></div>',
    }),
  )
  await page.goto("https://trophy-fixture.invalid/")
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: output[0].code })
}

test("trophy lines do not overlap with the longest unit at 1024 px", async ({ page }, info) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await loadTrophies(page, "it")
  const field = page.locator("#ach-thresh-climber")
  await expect(field).toBeVisible()

  const input = (await field.boundingBox())!
  const unit = (await field.locator("xpath=following-sibling::span").boundingBox())!
  const bonus = (await page.locator("#ach-bonus-climber").boundingBox())!

  expect(unit.x).toBeGreaterThanOrEqual(input.x + input.width)
  expect(unit.x + unit.width).toBeLessThanOrEqual(bonus.x)
  // Wide enough to read a threshold, not squeezed by the unit word.
  expect(input.width).toBeGreaterThanOrEqual(80)
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.screenshot({ path: info.outputPath("manager-1366x768.png") })
})

test("the manager preview follows a changed streak threshold and the enable switch", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await loadTrophies(page, "de")
  const threshold = page.locator("#ach-thresh-streak_3")
  const row = threshold.locator("xpath=ancestor::div[@role='group'][1]")
  const art = row.getByTestId("achievement-tile").locator("img")
  const original = await art.getAttribute("src")
  expect(original).toBeTruthy()

  await threshold.fill("4")
  await threshold.blur()
  await expect(art).not.toHaveAttribute("src", original!)
  const changed = await art.getAttribute("src")
  await row.getByRole("switch").click()
  await expect(art).not.toHaveAttribute("src", changed!)
  await expect(art).toHaveAttribute("src", /A3B3BC/u)
})

async function hideArt(page: Page) {
  const style = await page.addStyleTag({
    content: '.phone-board-below [aria-hidden="true"]:has(img), .phone-board-below > img { display: none !important; }',
  })
  return () => style.evaluate(tag => { tag.parentNode?.removeChild(tag) })
}

/** The rows at the end stand and break as they do without tiles. A tile is there only beside its name. */
async function expectNameLayout(page: Page, rows: Locator) {
  const lines = () => rows.evaluateAll(elements => elements.map(row => {
    const name = row.querySelector(":scope > span:not([aria-hidden])")!
    const text = [...name.childNodes].find(node => node.nodeType === Node.TEXT_NODE)!
    const range = document.createRange()
    range.selectNodeContents(text)
    return [...range.getClientRects()].map(({ x, y, width }) => ({ x, y, width, row: row.getBoundingClientRect().height }))
  }))
  const withTiles = await lines()
  const restoreArt = await hideArt(page)
  const withoutTiles = await lines()
  await restoreArt()
  expect(withTiles).toEqual(withoutTiles)
  for (const row of withTiles) {
    expect(row.length).toBeGreaterThan(0)
    expect(row.every(line => line.x === 20)).toBe(true)
  }
  let shown = 0
  for (const row of await rows.all()) {
    const bounds = (await row.boundingBox())!
    const name = (await row.locator(":scope > span").first().boundingBox())!
    const place = (await row.getByTestId("row-tile").boundingBox())!
    const fits = name.width + 12 + 44 <= bounds.width - 40
    // Without room beside the name its line has no height, and the tile none either.
    expect(place.height > 0).toBe(fits)
    if (!fits) continue
    shown += 1
    const image = (await row.locator('img[alt=""]').boundingBox())!
    expect(image.width).toBe(44)
    expect(image.x + image.width).toBe(bounds.x + bounds.width - 20)
    expect(image.y).toBeGreaterThanOrEqual(bounds.y)
    expect(image.y + image.height).toBeLessThanOrEqual(bounds.y + bounds.height)
  }
  return shown
}

async function expectGalleryRows(rows: Locator) {
  // A line of 2px above every row and below the last. A row starts 1px further up, so that no text moves for it.
  let next: number | undefined
  for (const row of await rows.all()) {
    const tile = row.getByTestId("achievement-tile")
    const name = (await row.locator(".phone-row").boundingBox())!
    const art = (await tile.boundingBox())!
    const bounds = (await row.boundingBox())!
    expect(name.x).toBe(bounds.x + 20)
    expect(art.x + art.width).toBe(bounds.x + bounds.width)
    await expect(row).toHaveCSS("border-top-width", "2px")
    expect(art.y).toBe(bounds.y + 2)
    expect(art.y).toBe(next ?? art.y)
    next = art.y + art.height + 1
    const count = row.locator("b")
    if (await count.count()) {
      const box = (await count.boundingBox())!
      expect(name.x + name.width).toBeLessThan(box.x)
      expect(box.x + box.width).toBeLessThan(art.x)
    }
    await expect.poll(() => tile.locator("img").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  }
}

test.describe("game trophy medals", () => {
  test.beforeAll(async () => buildApp())
  const board: Ansicht = { id: "trophies", name: "Trophies", audience: "player", shows: "[data-phone-board]", content: [], settle: 0 }
  const viewports = [{ width: 360, height: 640 }, { width: 375, height: 667 }, { width: 390, height: 844 }, { width: 440, height: 956 }]

  for (const language of ["de", "fr"]) {
    test(`the collected and open lists preserve name layout in ${language}`, async ({ page }, info) => {
      await open(page, {
        ...board, path: "/trophies",
        beforeOpen: async (page) => {
          await page.addInitScript(() => localStorage.setItem("rahoot_achievements", JSON.stringify({
            first_correct: 1_234_567, speed_demon: 3, streak_5: 2, climber: 1, underdog: 1, perfect_round: 4,
          })))
        },
      }, "", viewports[0], language)
      const rows = page.getByTestId("trophy-row")
      await expect(rows).toHaveCount(5)
      for (const viewport of viewports) {
        await page.setViewportSize(viewport)
        await expectGalleryRows(rows)
        if (viewport.width === 360 || viewport.width === 390) {
          await page.screenshot({ path: info.outputPath(`trophaeen-${language}-${viewport.width}x${viewport.height}.png`) })
        }
      }
      if (language === "de") await expect(rows.getByText("1’234’567-mal")).toBeVisible()
      await page.getByTestId("trophies-open").click()
      await expect(rows).toHaveCount(8)
      const locked = rows.first().locator("img")
      await expect(locked).toHaveCSS("filter", "none")
      await expect(locked).toHaveCSS("opacity", "1")
      // Inline fixture assets carry the greys of the approved open artwork.
      await expect(locked).toHaveAttribute("src", /C9D4D9|A3B3BC/u)
      for (const viewport of viewports) {
        await page.setViewportSize(viewport)
        await expectGalleryRows(rows)
      }
      await page.screenshot({ path: info.outputPath(`trophaeen-offen-${language}-440x956.png`) })
      await page.setViewportSize({ width: 320, height: 640 })
      await expectGalleryRows(rows)
    })

    test(`finish preserves name layout in ${language} with an older recap`, async ({ page }, info) => {
      await open(page, {
        ...board, status: "FINISHED",
        data: { recap: { myRecap: { correct: 3, wrong: 1, achievements: ["perfect_round", "streak_3", "underdog"] } } },
      }, "", viewports[0], language)
      await page.locator("#finish-trophies").click()
      const rows = page.locator(".phone-board-below li")
      await expect(rows).toHaveCount(2)
      for (const viewport of viewports) {
        await page.setViewportSize(viewport)
        const shown = await expectNameLayout(page, rows)
        // The French names leave no room.
        if (language === "de") expect(shown).toBeGreaterThan(0)
        if (viewport.width === 360 || viewport.width === 390) {
          await page.screenshot({ path: info.outputPath(`schluss-trophaeen-${language}-${viewport.width}x${viewport.height}.png`) })
        }
      }
    })
  }

  test("the empty gallery draws Zoo only when the lower field has room", async ({ page }) => {
    await open(page, { ...board, path: "/trophies" }, "", { width: 390, height: 479 })
    const figure = page.getByTestId("phone-figure")
    await expect(page.locator(".phone-board-below")).toBeVisible()
    await expect(figure).toHaveCount(0)
    for (const viewport of viewports) {
      await page.setViewportSize(viewport)
      await expect(figure).toBeVisible()
      // It stands on the last row, below the sentence.
      const words = (await page.locator(".phone-board-above p").first().boundingBox())!
      expect((await figure.boundingBox())!.y).toBeGreaterThan(words.y + words.height)
    }
  })

  test("the result medal fits without shifting the rank or trophy text", async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, {
      ...board, status: "SHOW_RESULT", shows: '[data-testid="answer-result"]',
      data: { correct: true, message: "game:right", points: 977, myPoints: 2140, rank: 6, playerCount: 24, achievements: ["streak_3"] },
    }, "", viewports[3])
    const medal = page.locator('.phone-board-below img[alt=""]')
    const rank = page.getByRole("paragraph").filter({ hasText: "Platz 6" })
    await expect(medal).toHaveCSS("width", "80px")
    await expect(rank).toBeVisible()
    const detail = page.getByText("3 richtig in Folge · Neue Trophäe")
    const withArt = [await rank.boundingBox(), await detail.boundingBox()]
    const restoreArt = await hideArt(page)
    expect([await rank.boundingBox(), await detail.boundingBox()]).toEqual(withArt)
    await restoreArt()
    for (const viewport of [viewports[0], viewports[2]]) {
      await page.setViewportSize(viewport)
      await expect(medal).toBeVisible()
      await page.screenshot({ path: info.outputPath(`resultat-trophaee-${viewport.width}x${viewport.height}.png`) })
    }

    for (const viewport of [{ width: 375, height: 500 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(viewport)
      await expect(medal).toHaveCount(0)
      await expect(page.getByText("3 richtig in Folge · Neue Trophäe")).toBeVisible()
    }
  })

  test("the projector shows the trophy of the round in the head of the ranking", async ({ page }, info) => {
    const view = ANSICHTEN.find(({ id }) => id === "45")!
    await open(page, { ...view, audience: "display" }, "", { width: 1366, height: 768 })
    const line = page.getByTestId("leaderboard-banner-slot")
    const medal = line.locator('img[alt=""]')
    // The head of the board keeps this place, so no row moves when the trophy comes.
    await expect(medal).toHaveCSS("width", "44px")
    expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await expect(line.getByText("Erste richtige Antwort", { exact: false })).toBeVisible()
    await page.screenshot({ path: info.outputPath("beamer-trophaee-1366x768.png") })

    await page.setViewportSize({ width: 960, height: 540 })
    await expect(medal).toHaveCSS("width", "44px")
  })
})
