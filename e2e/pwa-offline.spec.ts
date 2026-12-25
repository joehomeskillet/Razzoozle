import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { extname } from "node:path"
import { expect, test } from "@playwright/test"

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
  const file = pathname.startsWith("/party/") ? "index.html" : pathname.slice(1)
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
  const game = `http://127.0.0.1:${(server.address() as AddressInfo).port}/party/${gameId}`
  const questionText = "Which planet has rings?"
  await page.routeWebSocket(/\/(?:socket\.io\/?|ws)\?/, (socket) => {
    socket.send('0{"sid":"offline-fixture","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}')
    socket.onMessage((packet) => {
      if (typeof packet !== "string") return
      if (packet.startsWith("40")) socket.send('40{"sid":"offline-fixture"}')
      if (!packet.startsWith('42["player:reconnect",')) return
      socket.send(`42${JSON.stringify(["player:successReconnect", {
        gameId,
        player: { username: "Player", points: 0 },
        currentQuestion: { current: 1, total: 1 },
        status: { name: "SHOW_QUESTION", data: { question: questionText, cooldown: 60 } },
      }])}`)
    })
  })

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
