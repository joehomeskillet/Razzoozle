// Real-browser geometry and contrast of the pages before and after a game: PIN
// entry, trophies and the shared result page (A02, A06 to A08, G25, G26). The
// real routes run in a memory router, so no server is needed.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts joinBounds
// Set JOIN_SHOTS_DIR to keep the screenshots.
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { EVENTS } from "../../../../common/src/constants"
import deCommon from "../../locales/de/common.json" with { type: "json" }
import deGame from "../../locales/de/game.json" with { type: "json" }

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://join-fixture.invalid/"
const ENTRY = "join-bounds-fixture"
const SOCKET = "join-bounds-socket"

const fixture = { js: "", css: "" }

test.use({ contextOptions: { reducedMotion: "reduce" } })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: join(SRC, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
    define: { __APP_VERSION__: JSON.stringify("3.0.0") },
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": SOCKET,
        "@razzoozle/web": SRC.replace(/\/$/, ""),
        "@razzoozle/common": join(SRC, "../../common/src"),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: ENTRY,
        enforce: "pre",
        resolveId(id) {
          if (id === ENTRY || id === SOCKET) return `\0${id}`
        },
        load(id) {
          if (id === `\0${SOCKET}`) return `
            import { useEffect } from "react"
            const handlers = new Map()
            const noop = () => {}
            const socket = { connected: true, emit: noop, on: noop, off: noop }
            export const socketClient = socket
            export const getClientId = () => "client-0"
            export const useSocket = () => ({ socket, isConnected: true, clientId: "client-0", connect: noop })
            export function useEvent(event, callback) {
              useEffect(() => {
                const listeners = handlers.get(event) ?? new Set()
                listeners.add(callback)
                handlers.set(event, listeners)
                return () => listeners.delete(callback)
              }, [event, callback])
            }
            export const useClockSync = noop
            window.receive = (event, payload) =>
              [...(handlers.get(event) ?? [])].map((callback) => callback(payload)).length
          `
          if (id !== `\0${ENTRY}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
            import { Route as AuthLayout } from "@razzoozle/web/pages/(auth)/layout"
            import { Route as AuthIndex } from "@razzoozle/web/pages/(auth)/index"
            import { Route as DisplayPlay } from "@razzoozle/web/pages/display/play"
            import { Route as Trophies } from "@razzoozle/web/pages/trophies/index"
            import { Route as Shared } from "@razzoozle/web/pages/r/$id"
            import { applyTheme } from "@razzoozle/web/features/theme/apply"
            import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

            window.applyWhiteAnswerText = () => applyTheme({ ...DEFAULT_THEME, answerTextColor: "white" })
            const root = createRootRoute()
            const page = (route, path) => route.update({ id: path, path, getParentRoute: () => root })
            const auth = AuthLayout.update({ id: "/(auth)", getParentRoute: () => root })
            const routeTree = root.addChildren([
              auth.addChildren([AuthIndex.update({ id: "/", path: "/", getParentRoute: () => auth })]),
              page(DisplayPlay, "/display/play"),
              page(Trophies, "/trophies/"),
              page(Shared, "/r/$id"),
            ])
            window.renderPage = async (path) => {
              await i18n.changeLanguage("de")
              await loadRouteTranslations(path)
              const router = createRouter({ history: createMemoryHistory({ initialEntries: [path] }), routeTree })
              createRoot(document.getElementById("root")).render(createElement(RouterProvider, { router }))
              await document.fonts.ready
            }
          `
        },
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: ENTRY, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a single bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

const PHONES = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 440, height: 956 },
]
const VIEWPORTS = [
  ...PHONES,
  { width: 820, height: 1180 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]
const TOUCH = 44

async function openPage(
  page: Page,
  viewport: { width: number; height: number },
  path: string,
  achievements: Record<string, number> = {},
) {
  await page.setViewportSize(viewport)
  await page.route(`${FIXTURE_URL}**`, (route) =>
    route.request().url() === FIXTURE_URL
      ? route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"></head><body class="font-display touch-none overscroll-none"><div id="root"></div></body></html>',
        })
      : route.fulfill({ status: 404 }),
  )
  await page.goto(FIXTURE_URL)
  await page.evaluate(
    (counts) => localStorage.setItem("rahoot_achievements", JSON.stringify(counts)),
    achievements,
  )
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderPage" in window)
  await page.evaluate(
    (target) => (window as unknown as { renderPage: (_: string) => Promise<void> }).renderPage(target),
    path,
  )
}

const shoot = async (page: Page, name: string) => {
  const dir = process.env.JOIN_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`) })
}

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox()
  if (!rect) throw new Error(`Not rendered: ${locator}`)
  return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height }
}

/** Contrast as painted: every ancestor's background and opacity takes part. */
const contrast = (locator: Locator) =>
  locator.evaluate((el) => {
    type Rgba = [number, number, number, number]
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) throw new Error("No canvas")
    const parse = (color: string): Rgba => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const over = (top: Rgba, below: Rgba, opacity = 1): Rgba => {
      const a = top[3] * opacity
      return [0, 1, 2].map((i) => top[i] * a + below[i] * (1 - a)).concat(1) as Rgba
    }
    const chain: Element[] = []
    for (let node: Element | null = el; node; node = node.parentElement) chain.unshift(node)
    const paint = (index: number, below: Rgba): { fill: Rgba; text: Rgba } => {
      const style = getComputedStyle(chain[index])
      const fill = over(parse(style.backgroundColor), below)
      const inner = index === chain.length - 1
        ? { fill, text: over(parse(style.color), fill) }
        : paint(index + 1, fill)
      const opacity = Number(style.opacity)
      return { fill: over(inner.fill, below, opacity), text: over(inner.text, below, opacity) }
    }
    const field = getComputedStyle(document.documentElement).getPropertyValue("--color-field-cream")
    const { fill, text } = paint(0, parse(field))
    const luminance = (color: Rgba) =>
      [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const c = color[i] / 255
        return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      }, 0)
    const [light, dark] = [luminance(fill), luminance(text)].sort((a, b) => b - a)
    return (light + 0.05) / (dark + 0.05)
  })

const versionLink = (page: Page) => page.getByRole("link", { name: /Razzoozle - v/ })

/** The version link stays below the scroll area, at the top and at the end. */
async function expectFreeVersionLink(page: Page) {
  const link = versionLink(page)
  const scroller = link.locator("xpath=preceding-sibling::*[1]")
  await expect(scroller).toHaveCSS("overflow-y", "auto")
  for (const place of ["top", "end"]) {
    await scroller.evaluate((el, end) => el.scrollTo(0, end ? el.scrollHeight : 0), place === "end")
    const area = await box(scroller)
    const rect = await box(link)
    expect(rect.y, `link at the ${place}`).toBeGreaterThanOrEqual(area.bottom)
    expect(rect.height).toBeGreaterThanOrEqual(TOUCH)
    expect(rect.bottom).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0)
  }
  await scroller.evaluate((el) => el.scrollTo(0, 0))
  return scroller
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`PIN fields and links are touch targets at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/")
    const digits = page.getByTestId("pin-input").getByRole("textbox")
    await expect(digits).toHaveCount(6)
    await shoot(page, `start-${size}`)
    const targets = [
      ...(await digits.all()),
      page.getByRole("link", { name: deGame.achievements.gallery.title }),
      versionLink(page),
    ]
    for (const target of targets) {
      const rect = await box(target)
      expect(rect.width).toBeGreaterThanOrEqual(TOUCH)
      expect(rect.height).toBeGreaterThanOrEqual(TOUCH)
    }
    await expect(digits.first()).toHaveCSS("font-variant-numeric", "tabular-nums slashed-zero")
  })

  test(`trophies are readable and free of the version link at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/trophies")
    const back = page.getByRole("link", { name: deCommon.back })
    const heading = page.getByRole("heading", { name: deGame.achievements.gallery.title, level: 2 })
    await expect(heading).toBeVisible()
    await shoot(page, `trophaeen-gesperrt-${size}`)
    expect((await box(back)).height).toBeGreaterThanOrEqual(TOUCH)
    expect((await box(heading)).x).toBe((await box(back)).x)

    const { name, desc } = deGame.achievements.first_correct
    const cards = page.getByLabel(`, ${deGame.locked}`)
    await expect(cards).toHaveCount(14)
    await expect(cards.first()).toContainText(name)
    await expect(cards.first()).toContainText(desc)
    for (const text of await cards.locator("p").all()) {
      expect(await contrast(text), (await text.textContent()) ?? "").toBeGreaterThanOrEqual(4.5)
      expect(await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12)
      expect(await text.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
    }
    await expectFreeVersionLink(page)
  })
}

test("PIN row stays inside the card on a 320 px phone", async ({ page }) => {
  await openPage(page, { width: 320, height: 568 }, "/")
  const row = page.getByTestId("pin-input")
  const card = await box(row.locator(".."))
  const last = await box(row.getByRole("textbox").last())
  expect(last.right).toBeLessThan(card.right)
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test("display PIN fields keep their size while filling", async ({ page }) => {
  await openPage(page, { width: 1366, height: 768 }, "/display/play")
  const digits = page.getByTestId("display-pin-input").getByRole("textbox")
  await expect(digits).toHaveCount(6)
  for (const state of ["empty", "filled"]) {
    if (state === "filled") {
      await digits.first().click()
      await page.keyboard.type("100200")
      await expect(digits.last()).toHaveValue("0")
    }
    for (const digit of await digits.all()) {
      const rect = await box(digit)
      expect(rect.width, state).toBeGreaterThanOrEqual(TOUCH)
      expect(rect.height, state).toBeGreaterThanOrEqual(TOUCH)
    }
  }
})

test("the unlock count is readable on every tier with white answer text", async ({ page }) => {
  await openPage(page, PHONES[1], "/trophies", {
    first_correct: 1,
    speed_demon: 2,
    first_responder: 3,
    perfect_game: 10,
  })
  await page.evaluate(() =>
    (window as unknown as { applyWhiteAnswerText: () => void }).applyWhiteAnswerText(),
  )
  for (const count of ["×1", "×2", "×3", "×10"]) {
    const badge = page.getByText(count, { exact: true })
    expect(await contrast(badge), count).toBeGreaterThanOrEqual(4.5)
  }
  await shoot(page, "trophaeen-erreicht-390x844")
})

const names = [
  "Maximiliane Schnyder",
  "Weihnachtswichtelina",
  "Jo",
  ...Array.from({ length: 7 }, (_, i) => `Spielerin ${i + 4}`),
]
const sharedResult = {
  id: "share-1",
  subject: "Winterlandschaften und Berufsbildungszusammenarbeit",
  date: "2026-12-25T10:00:00.000Z",
  players: names.map((username, i) => ({ username, points: 12_580 - i * 488, rank: i + 1 })),
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`shared result shows title, winners and rows at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/r/share-1")
    await expect
      .poll(() =>
        page.evaluate(
          ([event, data]) =>
            (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, data),
          [EVENTS.RESULTS.SHARED_DATA, sharedResult] as const,
        ),
      )
      .toBe(1)
    const title = page.getByRole("heading", { name: sharedResult.subject })
    await expect(title).toBeVisible()
    await expect.soft(page.getByText("10.", { exact: true })).toHaveCSS(
      "font-variant-numeric",
      "tabular-nums slashed-zero",
    )
    await expect.soft(page.getByText("10140", { exact: true })).toHaveCSS(
      "font-variant-numeric",
      "tabular-nums slashed-zero",
    )
    await shoot(page, `ergebnis-${size}`)

    // Range rects are the painted lines; a box alone hides overflowing words.
    const lines = await title.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return [...range.getClientRects()].map(({ left, right }) => ({ left, right }))
    })
    for (const line of lines) {
      expect(line.left).toBeGreaterThanOrEqual(0)
      expect(line.right).toBeLessThanOrEqual(viewport.width)
    }

    const winners = names.slice(0, 3).map((name) => page.locator("p").getByText(name, { exact: true }).first())
    for (const winner of winners) {
      const lineHeight = await winner.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight))
      const rect = await box(winner)
      expect(rect.height).toBeGreaterThanOrEqual(lineHeight)
      expect(await winner.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
      expect(rect.bottom).toBeLessThanOrEqual((await box(winner.locator("xpath=following-sibling::*[1]"))).y)
    }
    expect((await box(winners[0].locator("../.."))).height).toBeGreaterThanOrEqual(288)

    const row = page.getByText(names[3], { exact: true }).locator("xpath=ancestor::*[contains(., '11116')][1]")
    const style = (locator: Locator) =>
      locator.evaluate((el) => {
        const { backgroundColor, boxShadow } = getComputedStyle(el)
        return { backgroundColor, boxShadow }
      })
    expect(await style(row)).toEqual({ backgroundColor: "rgb(255, 255, 255)", boxShadow: "none" })
    expect((await style(winners[0].locator("xpath=following-sibling::*[1]"))).backgroundColor).not.toBe("rgb(255, 255, 255)")

    const scroller = await expectFreeVersionLink(page)
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight / 3))
    await shoot(page, `ergebnis-gescrollt-${size}`)
  })
}
