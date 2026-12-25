import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { extname } from "node:path"
import { expect, test, type Page } from "@playwright/test"

const dist = new URL("../packages/web/dist/", import.meta.url)
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
}
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost")
  const file = /^\/(?:$|display$|party\/)/u.test(pathname) ? "index.html" : pathname.slice(1)
  const asset = new URL(`./${file}`, dist)
  if (!asset.href.startsWith(dist.href)) {
    response.writeHead(404).end()
    return
  }
  try {
    const body = await readFile(asset)
    response.setHeader("Content-Type", contentTypes[extname(file)] ?? "application/octet-stream")
    response.end(body)
  } catch {
    response.writeHead(404).end()
  }
})

const origin = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`
const questionText = "Which planet has rings?"

/** Answers like the server for one player and one display. */
async function serveGame(page: Page, gameId: string) {
  const replies: Record<string, [string, unknown]> = {
    "player:join": ["game:successRoom", { gameId }],
    "player:login": ["game:successJoin", { gameId, playerToken: "fixture-player" }],
    "player:reconnect": ["player:successReconnect", {
      gameId,
      player: { username: "Player", points: 0 },
      currentQuestion: { current: 1, total: 1 },
      status: { name: "SHOW_QUESTION", data: { question: questionText, cooldown: 60 } },
    }],
    "display:register": ["display:registered", { code: "4711" }],
  }
  await page.routeWebSocket(/\/(?:socket\.io\/?|ws)\?/, (socket) => {
    socket.send('0{"sid":"offline-fixture","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}')
    socket.onMessage((packet) => {
      if (typeof packet !== "string") return
      if (packet.startsWith("40")) socket.send('40{"sid":"offline-fixture"}')
      const reply = replies[/^42\["([^"]+)"/u.exec(packet)?.[1] ?? ""]
      if (reply) socket.send(`42${JSON.stringify(reply)}`)
    })
  })
}

test.use({ locale: "fr-CH" })

test.beforeAll(async () => {
  await readFile(new URL("sw.js", dist))
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
})

test.afterAll(async () => {
  if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
})

test("keeps the game open offline and retries a navigation without a cached shell", async ({ page, context }) => {
  const gameId = "offline-regression"
  const game = `${origin()}/party/${gameId}`
  await serveGame(page, gameId)

  await page.goto(game)
  const question = page.getByText(questionText, { exact: true })
  await expect(question).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.reload() // Warm the NetworkFirst HTML cache while the worker controls the page.
  await expect(question).toBeVisible()

  await context.setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  await expect(question).toBeVisible()
  const cached = await page.reload()
  expect(cached?.fromServiceWorker()).toBe(true)
  await expect(page.locator("#root")).not.toBeEmpty()

  // Simulate an evicted HTML shell while the precache remains installed.
  await page.evaluate(async () => {
    localStorage.setItem("i18nextLng", "de-CH")
    await caches.delete("html-shell")
  })
  await page.reload()
  await expect(page.getByRole("heading", { name: "Verbindung unterbrochen" })).toBeVisible()
  await expect(page).toHaveURL(game)

  const retryButton = page.getByRole("button", { name: "Erneut versuchen" })
  for (const [width, height] of [[375, 667], [390, 844], [440, 956]]) {
    await page.setViewportSize({ width, height })
    await expect(retryButton).toBeInViewport()
  }
  await page.evaluate(() => localStorage.removeItem("i18nextLng"))
  const retry = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame())
  await retryButton.click()
  await retry
  await expect(page.getByRole("heading", { name: "Connexion interrompue" })).toBeVisible()

  await context.setOffline(false)
  await expect(question).toBeVisible()
  await expect(page).toHaveURL(game)
})

test.describe("a short outage while a chunk loads", () => {
  // The first visit has no worker yet, so nothing is precached.
  test.use({ serviceWorkers: "block" })

  /** Drops the built file and the reachability probe until `restore` is called. */
  async function dropAsset(page: Page, source: RegExp) {
    const manifest = JSON.parse(await readFile(new URL(".vite/manifest.json", dist), "utf8")) as Record<string, { file: string }>
    const key = Object.keys(manifest).find((candidate) => source.test(candidate))
    if (!key) throw new Error(`No built file for ${source}`)
    const url = `${origin()}/${manifest[key].file}`
    const probe = `${origin()}/`
    let dropped = 0
    await page.route(probe, (route) => route.abort())
    await page.route(url, (route) => {
      dropped += 1
      return route.abort()
    })
    // The router reloads the page once per tab and chunk. Start after that.
    await page.addInitScript((message) => sessionStorage.setItem(message, "1"),
      `tanstack_router_reload:Failed to fetch dynamically imported module: ${url}`)
    return { requests: () => dropped, restore: () => Promise.all([page.unroute(url), page.unroute(probe)]) }
  }
  const playRoute = /^src\/pages\/party\/\$gameId\.tsx\?/u

  test("does not cost the game when the preload fails", async ({ page }) => {
    await serveGame(page, "preload-regression")
    const outage = await dropAsset(page, playRoute)
    await page.goto(`${origin()}/?pin=123456`)
    const name = page.getByTestId("username-input")
    await expect(name).toBeVisible()
    await expect.poll(outage.requests).toBeGreaterThan(0)
    await expect(name).toBeVisible()

    await outage.restore()
    await name.fill("Player")
    await name.press("Enter")
    await expect(page.getByText(questionText, { exact: true })).toBeVisible()
    await expect(page).toHaveURL(`${origin()}/party/preload-regression`)
  })

  test("brings the game back when the route itself fails to load", async ({ page }) => {
    await serveGame(page, "route-regression")
    const outage = await dropAsset(page, playRoute)
    await page.goto(`${origin()}/party/route-regression`)
    await expect(page.getByRole("heading", { name: "Une erreur est survenue" })).toBeVisible()
    await outage.restore()
    await expect(page.getByText(questionText, { exact: true })).toBeVisible({ timeout: 15_000 })
  })

  test("shows the address until the QR code can load", async ({ page }) => {
    await serveGame(page, "qr-regression")
    const outage = await dropAsset(page, /\/qr-code-styling\//u)
    await page.goto(`${origin()}/display`)
    const address = page.getByText(`${origin()}/manager`, { exact: true })
    await expect(address).toHaveCount(2)
    await outage.restore()
    await expect(page.locator("svg[width='320']")).toBeVisible({ timeout: 15_000 })
    await expect(address).toHaveCount(1)
  })
})
