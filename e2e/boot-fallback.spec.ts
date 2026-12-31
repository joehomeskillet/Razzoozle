import { readFile } from "node:fs/promises"
import { extname } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import de from "../packages/web/src/locales/de/common.json" with { type: "json" }

const origin = "https://boot-fixture.invalid"
const dist = new URL("../packages/web/dist/", import.meta.url)
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webmanifest": "application/manifest+json",
}
const german = "Razzoozle lädt nicht. Lade die Seite neu."
const english = "Razzoozle does not load. Reload the page."
let main: string

test.use({ serviceWorkers: "block", locale: "de-CH" })

test.beforeAll(async () => {
  const manifest = JSON.parse(await readFile(new URL(".vite/manifest.json", dist), "utf8"))
  main = manifest["index.html"].file
})

test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const filename = url.pathname === "/" ? "index.html" : url.pathname.slice(1)
    const file = new URL(`./${filename}`, dist)
    if (!file.href.startsWith(dist.href)) return route.abort()
    await route.fulfill({
      status: 200,
      path: fileURLToPath(file),
      contentType: contentTypes[extname(file.pathname)],
    }).catch(() => route.fulfill({ status: 404 }))
  })
})

test("ohne Programmteil erscheint ein Text", async ({ page }) => {
  await page.route(`${origin}/${main}`, (route) => route.abort())
  await page.goto(origin)
  const fallback = page.locator("#root #boot-fallback")
  const message = fallback.getByText(german, { exact: true })
  const translation = fallback.getByText(english, { exact: true })
  await expect(fallback).toHaveCSS("visibility", "hidden", { timeout: 2_000 })
  await expect(fallback).toHaveCSS("visibility", "visible", { timeout: 6_000 })
  await expect(message).toBeVisible()
  await expect(translation).toBeVisible()
  expect((await translation.boundingBox())!.y).toBeGreaterThan((await message.boundingBox())!.y)
})

test("normaler Start zeigt bei reduzierter Bewegung keinen Notfalltext", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const mainUrl = `${origin}/${main}`
  // Finish loading the document before starting React so WebKit can paint the fallback state.
  await page.route(mainUrl, (route) => route.fulfill({ contentType: "text/javascript", body: "" }), { times: 1 })
  await page.routeWebSocket(/\/(?:socket\.io\/?|ws)\?/, (socket) => {
    socket.send('0{"sid":"boot-fixture","upgrades":[],"pingInterval":25000,"pingTimeout":20000}')
    socket.onMessage((packet) => {
      if (typeof packet === "string" && packet.startsWith("40")) socket.send('40{"sid":"boot-fixture"}')
    })
  })
  await page.goto(origin)
  const visibility = await page.locator("#boot-fallback").evaluate(async (fallback) => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    return getComputedStyle(fallback).visibility
  })
  expect(visibility).toBe("hidden")
  await page.addScriptTag({ type: "module", url: `${mainUrl}?resume` })
  await expect(page.getByTestId("pin-input-digit-0")).toBeVisible()
  const loaded = await page.evaluate(() => performance.getEntriesByType("resource").map(entry => new URL(entry.name).pathname))
  expect(loaded.filter(path => /\/(?:_?Board|PhoneNotice)-/.test(path))).toEqual([])
  await expect(page.getByText(german, { exact: true })).toHaveCount(0)
  await expect(page.getByText(english, { exact: true })).toHaveCount(0)
})

test("der Notfalltext übernimmt die gespeicherte Sprache", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "fr-CH"))
  await page.route(`${origin}/${main}`, (route) => route.abort())
  await page.goto(origin)
  await expect(page.locator("#root p").first()).toHaveText("Razzoozle ne se charge pas. Recharge la page.")
  await expect(page.locator("#root p[lang=fr]")).toBeVisible({ timeout: 10_000 })
})

test("die Startseite und das Manifest versionieren alle acht Marken-URLs", async ({ page }) => {
  await page.route(`${origin}/${main}`, (route) => route.abort())
  await page.goto(origin)
  const head = page.locator("head")
  await expect(head.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0C3149")
  for (const [selector, attribute, filename, version = "zurpin"] of [
    ['link[rel="icon"][type="image/png"]', "href", "favicon-64.png"],
    ['link[rel="apple-touch-icon"]', "href", "apple-touch-icon.png"],
    ['link[rel="icon"][type="image/svg+xml"]', "href", "icon.svg"],
    ['meta[property="og:image"]', "content", "og-image.webp", "razzoo"],
    ['meta[name="twitter:image"]', "content", "og-image.webp", "razzoo"],
  ]) {
    await expect(head.locator(selector)).toHaveAttribute(attribute, `/${filename}?v=${version}`)
  }
  const manifestUrl = await head.locator('link[rel="manifest"]').getAttribute("href")
  const manifest = await page.evaluate(async (url) => (await fetch(url!)).json(), manifestUrl)
  expect(manifest.theme_color).toBe("#0C3149")
  expect(manifest.background_color).toBe("#18445F")
  expect(manifest.icons.map(({ src }: { src: string }) => src)).toEqual([
    "/pwa-192.png?v=zurpin", "/pwa-512.png?v=zurpin", "/pwa-maskable-512.png?v=zurpin",
  ])
})

test("die Offline-Seite zeigt das Logo auf der dunklen Tafel", async ({ page }) => {
  await page.goto(`${origin}/offline.html`)
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(12, 49, 73)")
  await expect(page.locator("svg .pupil")).toHaveCount(2)
  await expect(page.locator("svg .wort")).toHaveCount(1)
  await expect(page.getByRole("button", { name: de.offlinePage.action })).toBeVisible()
})
