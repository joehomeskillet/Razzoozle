import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { extname } from "node:path"
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test"
import de from "../packages/web/src/locales/de/common.json" with { type: "json" }
import fr from "../packages/web/src/locales/fr/common.json" with { type: "json" }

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
  const file = /^\/(?:$|display(?:\/play)?$|party\/)/u.test(pathname) ? "index.html" : pathname.slice(1)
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
const hudLocale = /^src\/locales\/(?:fr|en)\/experience_hud\.json$/u

async function hudFiles() {
  const manifest = JSON.parse(await readFile(new URL(".vite/manifest.json", dist), "utf8")) as Record<string, { file: string }>
  const files = Object.keys(manifest).filter((key) => hudLocale.test(key)).map((key) => `/${manifest[key].file}`)
  expect(files).toHaveLength(2)
  return files
}

/** Answers like the server for one player and one display that is paired by code. */
async function serveGame(page: Page, gameId: string) {
  const emit = (socket: WebSocketRoute, event: string, data: unknown) =>
    socket.send(`42${JSON.stringify([event, data])}`)
  // Like the server: the pairing belongs to this one connection.
  let display: WebSocketRoute | undefined
  let paired: WebSocketRoute | undefined
  const race = (answered: number) => ({
    mode: "deepSeaEscape",
    phase: "question",
    answered,
    total: 5,
    payload: { mode: "deepSea", data: { players: [], background: { seed: "1", recipeVersion: 1 } } },
  })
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
      const event = /^42\["([^"]+)"/u.exec(packet)?.[1] ?? ""
      if (event === "clock:ping") {
        const [, { clientSendMonoMs }] = JSON.parse(packet.slice(2)) as [string, { clientSendMonoMs: number }]
        emit(socket, "clock:pong", { clientSendMonoMs, serverNowMs: Date.now() })
      }
      if (event === "display:register") display = socket
      if (event === "manager:reconnect") {
        if (socket === paired) emit(socket, "game:experience", race(1))
        else emit(socket, "manager:unauthorized", [])
      }
      const reply = replies[event]
      if (reply) emit(socket, ...reply)
    })
  })
  return {
    /** The host enters the code that the display shows. */
    pairDisplay() {
      if (!display) throw new Error("No display has registered")
      paired = display
      emit(display, "display:pairSuccess", { gameId })
    },
    answer(answered: number) {
      if (!paired) throw new Error("No display is paired")
      emit(paired, "game:experience", race(answered))
    },
  }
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

  // The handset never opened a presenter route. Both HUD locales are still in the worker cache.
  const files = await hudFiles()
  const responses = files.map((file) => page.waitForResponse(`${origin()}${file}`))
  expect(await page.evaluate((paths) => Promise.all(paths.map(async (path) => (await fetch(path)).ok)), files))
    .toEqual([true, true])
  for (const response of await Promise.all(responses)) expect(response.fromServiceWorker()).toBe(true)

  // Keep a previous worker's shell while the current build has no cached HTML for this URL.
  await page.evaluate(async (url) => {
    localStorage.setItem("i18nextLng", "de-CH")
    const current = (await caches.keys()).find((name) => name.startsWith("html-shell-"))
    if (current) await caches.delete(current)
    const legacy = await caches.open("html-shell")
    await legacy.put(url, new Response('<script type="module" src="/assets/removed-build.js"></script>', {
      headers: { "Content-Type": "text/html" },
    }))
  }, game)
  await page.reload()
  await expect(page.getByRole("heading", { name: de.offlinePage.title })).toBeVisible()
  await expect(page).toHaveURL(game)

  const retryButton = page.getByRole("button", { name: de.offlinePage.action })
  for (const [width, height] of [[375, 667], [390, 844], [440, 956]]) {
    await page.setViewportSize({ width, height })
    await expect(retryButton).toBeInViewport()
  }
  await page.evaluate(() => localStorage.removeItem("i18nextLng"))
  const retry = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame())
  await retryButton.click()
  await retry
  await expect(page.getByRole("heading", { name: fr.offlinePage.title })).toBeVisible()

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
    const file = ({ pathname }: URL) => pathname === `/${manifest[key].file}`
    const probe = `${origin()}/`
    let dropped = 0
    await page.route(probe, (route) => route.abort())
    await page.route(file, (route) => {
      dropped += 1
      return route.abort()
    })
    return { requests: () => dropped, restore: () => Promise.all([page.unroute(file), page.unroute(probe)]) }
  }
  /** Counts how often the page is loaded again from now on. */
  function countDocuments(page: Page) {
    let documents = 0
    page.on("request", (request) => {
      if (request.isNavigationRequest()) documents += 1
    })
    return () => documents
  }
  async function pauseLocale(page: Page, namespace: "errors" | "game" | "join") {
    const manifest = JSON.parse(await readFile(new URL(".vite/manifest.json", dist), "utf8")) as Record<string, { file: string }>
    const chunks = ["fr", "en"].map((lang) => `/${manifest[`src/locales/${lang}/${namespace}.json`].file}`)
    let requests = 0
    let restored = false
    await page.route(({ pathname }) => chunks.includes(pathname) ||
      (pathname.startsWith(`/assets/${namespace}-`) && pathname.endsWith(".json")), (route) => {
      if (restored) return route.continue()
      requests += 1
      return route.abort()
    })
    return { requests: () => requests, restore: () => { restored = true } }
  }
  const playRoute = /^src\/pages\/party\/\$gameId\.tsx\?/u

  test("waits for presenter translations before showing a paired scene", async ({ page }) => {
    const game = await serveGame(page, "slow-hud")
    const files = await hudFiles()
    let release!: () => void
    const slow = new Promise<void>((resolve) => { release = resolve })
    let requested = 0
    await page.route(({ pathname }) => files.includes(pathname), async (route) => {
      requested += 1
      await slow
      await route.continue()
    })

    try {
      await page.goto(`${origin()}/display`, { waitUntil: "commit" })
      await expect(page.getByText("4711", { exact: true })).toBeVisible()
      expect(requested).toBe(0)
      game.pairDisplay()
      await expect.poll(() => requested).toBe(2)
      await expect(page.getByTestId("deep-sea-static-fallback")).toHaveCount(0)
      await expect(page.getByLabel("Scène de fosse abyssale")).toHaveCount(0)
    } finally {
      release()
    }
    await expect(page.getByLabel("Scène de fosse abyssale").first()).toBeVisible()
  })

  test("joins in the same document after the prefetch of the game failed", async ({ page }) => {
    await serveGame(page, "prefetch-regression")
    const outage = await dropAsset(page, playRoute)
    await page.goto(`${origin()}/?pin=123456`)
    const name = page.getByTestId("username-input")
    await expect.poll(outage.requests).toBeGreaterThan(0)
    const documents = countDocuments(page)

    await outage.restore()
    await name.fill("Player")
    await name.press("Enter")
    await expect(page.getByText(questionText, { exact: true })).toBeVisible()
    await expect(page).toHaveURL(`${origin()}/party/prefetch-regression`)
    expect(documents()).toBe(0)
  })

  test("opens the game directly when only a language file is missing", async ({ page }) => {
    await serveGame(page, "language-regression")
    const outage = await dropAsset(page, /^src\/locales\/fr\/quizz\.json$/u)
    await page.goto(`${origin()}/?pin=123456`)
    const name = page.getByTestId("username-input")
    await expect(name).toBeVisible()
    const documents = countDocuments(page)
    await name.fill("Player")
    await name.press("Enter")
    await expect(page.getByText(questionText, { exact: true })).toBeVisible()
    expect(outage.requests()).toBeGreaterThan(0)
    expect(documents()).toBe(0)
  })

  test("shows the first question while both error locales are unreachable", async ({ page }) => {
    await serveGame(page, "error-copy")
    const outage = await pauseLocale(page, "errors")
    await page.goto(`${origin()}/?pin=123456`)
    const name = page.getByTestId("username-input")
    await name.fill("Player")
    await name.press("Enter")
    await expect(page.getByText(questionText, { exact: true })).toBeVisible()
    expect(outage.requests()).toBeGreaterThanOrEqual(2)
  })

  test("continues waiting for required game copy in the same document", async ({ page }) => {
    await serveGame(page, "game-copy")
    const outage = await pauseLocale(page, "game")
    await page.goto(`${origin()}/?pin=123456`)
    const name = page.getByTestId("username-input")
    await name.fill("Player")
    const documents = countDocuments(page)
    await name.press("Enter")
    await expect.poll(outage.requests).toBeGreaterThanOrEqual(6)
    const question = page.getByText(questionText, { exact: true })
    await expect(question).toHaveCount(0)
    outage.restore()
    await expect(question).toBeVisible()
    expect(documents()).toBe(0)
  })

  for (const recovery of ["button", "timer"] as const) {
    test(`recovers the PIN translations via ${recovery} without an online event`, async ({ page }) => {
      await serveGame(page, "join-copy")
      const outage = await pauseLocale(page, "join")
      await page.goto(origin())
      const retry = page.getByRole("button", { name: "Réessayer" })
      await expect(retry).toBeVisible()
      expect(outage.requests()).toBeGreaterThan(0)
      const pin = page.getByTestId("pin-input")
      await expect(pin).toHaveCount(0)
      if (recovery === "button") {
        for (const [width, height] of [[375, 667], [390, 844], [440, 956]]) {
          await page.setViewportSize({ width, height })
          await expect(retry).toBeInViewport()
        }
        outage.restore()
        await retry.click()
      } else {
        outage.restore()
      }
      await expect(pin).toBeVisible()
    })
  }

  for (const [part, source, substitute] of [
    ["renderer", /\/pixi\.js\/lib\/index\.mjs$/u, "[data-testid='deep-sea-static-fallback']"],
    ["stage", /^src\/experiences\/deep-sea\/DeepSeaDisplay\.tsx$/u, ".display-stage .display-stage"],
    ["route", /^src\/pages\/display\/play\.tsx\?/u, "text=Une erreur est survenue"],
  ] as const) {
    test(`keeps a display paired by code when its ${part} fails to load`, async ({ page }) => {
      const game = await serveGame(page, "display-regression")
      const outage = await dropAsset(page, source)
      await page.goto(`${origin()}/display`)
      await expect(page.getByText("4711", { exact: true })).toBeVisible()
      // From here on, a new document would end the pairing.
      const documents = countDocuments(page)
      game.pairDisplay()
      const stage = page.locator(substitute)
      await expect(stage).toBeVisible()
      await expect(page).toHaveURL(`${origin()}/display/play?gameId=display-regression`)
      expect(outage.requests()).toBeGreaterThan(0)

      await outage.restore()
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      // Longer than the wait between two attempts to reach the server.
      await page.waitForTimeout(4_000)
      expect(documents()).toBe(0)

      game.answer(3)
      if (part === "stage") await expect(stage).toContainText("60 %")
      await expect(stage).toBeVisible()
    })
  }

  test("brings the game back when the route itself fails to load", async ({ page }) => {
    await serveGame(page, "route-regression")
    const outage = await dropAsset(page, playRoute)
    await page.goto(`${origin()}/party/route-regression`)
    const { lead, word } = fr.phone.notices.crash
    await expect(page.getByRole("heading", { name: `${lead} ${word}` })).toBeVisible()
    await outage.restore()
    await expect(page.getByText(questionText, { exact: true })).toBeVisible({ timeout: 15_000 })
  })

  test("keeps the reload action if both the game route and the phone notice fail to load", async ({ page }) => {
    await serveGame(page, "route-regression")
    const route = await dropAsset(page, playRoute)
    const notice = await dropAsset(page, /^src\/features\/game\/phone\/PhoneNotice\.tsx$/u)
    await page.goto(`${origin()}/party/route-regression`)
    const { lead, word } = fr.phone.notices.crash
    const alert = page.getByRole("alert")
    await expect(alert.getByRole("heading", { name: `${lead} ${word}` })).toBeVisible()
    await expect(alert.getByRole("button", { name: fr.phone.notices.actions.reload })).toBeVisible()
    expect(route.requests()).toBeGreaterThan(0)
    await expect.poll(notice.requests).toBeGreaterThan(0)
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

  test("renews a request for the QR code that hangs", async ({ page }) => {
    await serveGame(page, "qr-regression")
    let hanging = 0
    await page.route(/\/assets\/qr-code-styling[^/]*\.js$/u, () => {
      hanging += 1
    })
    await page.goto(`${origin()}/display`)
    await expect.poll(() => hanging).toBe(1)
    await expect(page.getByText(`${origin()}/manager`, { exact: true })).toHaveCount(2)
    await expect(page.locator("svg[width='320']")).toBeVisible({ timeout: 15_000 })
  })
})
