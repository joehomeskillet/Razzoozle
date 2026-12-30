import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test"
import { EVENTS } from "../packages/common/src/constants"
import { ANSICHTEN, GAME_ID, INVITE_CODE, roster } from "../packages/web/src/__tests__/e2e/fixtures/ansichten"

// The production build with its real socket client. The test plays the server, so the
// network can really go away without touching a running instance.
// Build it first with pnpm --filter @razzoozle/web run build.
const dist = new URL("../packages/web/dist/", import.meta.url)
const origin = "https://stage-frame.test"
const RECONNECTING = "Verbindung wird wiederhergestellt …"
const LOST = "Verbindung verloren — versuche neu zu verbinden"

const HOST = `/party/manager/${GAME_ID}`
const DISPLAY = `/display/play?gameId=${GAME_ID}`
const SATELLITE = `/satellite/${GAME_ID}#pin=${INVITE_CODE}`

const LOBBY = "2", QUESTION = "16", RANKING = "44", PODIUM = "52", WORLD = "63"
const CANVAS = '[data-ready="true"] canvas'

test.use({
  locale: "de-CH",
  viewport: { width: 1366, height: 768 },
  serviceWorkers: "block",
  trace: "off",
})
test.setTimeout(120_000)

/** Opens a view of the inventory. A display of a world never gets the classic status. */
async function open(page: Page, path: string, id: string, more: { status?: string, data?: object } = {}) {
  const view = ANSICHTEN.find((candidate) => candidate.id === id)!
  const { status = view.status, data = view.data } = more
  const players = roster(view.players ?? [], view.teams)
  const currentQuestion = { current: 2, total: 6 }
  const sent: string[] = []
  let socket: WebSocketRoute | undefined
  let online = true
  let attempts = 0

  await page.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin || !online) return route.abort()
    const file = fileURLToPath(new URL(`.${url.pathname}`, dist))
    if (route.request().resourceType() === "document") {
      return route.fulfill({ path: fileURLToPath(new URL("index.html", dist)) })
    }
    return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: "" })
  })
  await page.routeWebSocket(/\/(?:socket\.io\/?|ws)\?/, (route) => {
    attempts += 1
    if (!online) return void route.close()
    socket = route
    const send = (event: string, payload: unknown) => route.send(`42${JSON.stringify([event, payload])}`)
    route.onMessage((message) => {
      if (typeof message !== "string") return
      if (message.startsWith("40")) return route.send(`40{"sid":"stage-${attempts}"}`)
      if (!message.startsWith("42")) return
      sent.push(message)
      const event = /"([^"]+)"/.exec(message)![1]
      if (event === EVENTS.PLAYER.RECONNECT) {
        send(EVENTS.PLAYER.SUCCESS_RECONNECT, { gameId: GAME_ID, status: { name: status, data }, player: { username: "Lena", points: 1200 }, currentQuestion })
      } else if (event === EVENTS.MANAGER.RECONNECT && path === HOST) {
        send(EVENTS.MANAGER.SUCCESS_RECONNECT, { gameId: GAME_ID, hasControl: true, status: { name: status, data }, players, currentQuestion })
        if (view.experience) send(EVENTS.EXPERIENCE.TRANSITION, view.experience)
      } else if (event === EVENTS.MANAGER.RECONNECT || event === EVENTS.DISPLAY.PIN_JOIN) {
        send(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: GAME_ID })
        send(EVENTS.GAME.UPDATE_QUESTION, currentQuestion)
        if (view.experience) send(EVENTS.EXPERIENCE.TRANSITION, view.experience)
        else send(EVENTS.GAME.STATUS, { name: status, data: status === "SHOW_ROOM" ? { ...data, lobbyPlayers: players, totalPlayers: players.length } : data })
      }
    })
    route.send('0{"sid":"stage-frame","upgrades":[],"pingInterval":25000,"pingTimeout":60000,"maxPayload":1000000}')
  })
  await page.goto(origin + path)
  await expect(page.locator("[data-content-transition-key]")).toBeVisible({ timeout: 30_000 })
  await page.locator(view.experience ? CANVAS : view.shows).first().waitFor({ timeout: 60_000 })

  return {
    sent,
    send: (event: string, payload: unknown) => socket!.send(`42${JSON.stringify([event, payload])}`),
    async drop() {
      online = false
      attempts = 0
      await socket!.close()
    },
    /** From the third failed attempt on the app would show its own message. */
    failThreeTimes: () => expect.poll(() => attempts, { timeout: 40_000 }).toBeGreaterThan(3),
    restore() {
      online = true
    },
  }
}

const cover = (page: Page) => page.getByTestId("offline-cover")
const content = (page: Page) => page.locator("[data-content-transition-key]")
const bottom = async (page: Page, selector: string) => {
  const box = (await page.locator(selector).first().boundingBox())!
  return box.y + box.height
}

/** A control inside the content, so that every view has one to press. It has the focus. */
async function addProbe(page: Page) {
  await content(page).evaluate((shell) => {
    const button = Object.assign(document.createElement("button"), { textContent: "Probe" })
    button.addEventListener("click", () => { button.dataset.clicks = String(Number(button.dataset.clicks ?? 0) + 1) })
    button.style.cssText = "position:absolute;left:40px;top:300px;width:120px;height:44px"
    shell.append(button)
    button.focus()
  })
  return page.locator("button", { hasText: "Probe" })
}

for (const [name, path, id] of [
  ["Lehrperson", HOST, LOBBY],
  ["gekoppelte Anzeige, klassisch", DISPLAY, QUESTION],
  ["gekoppelte Anzeige, Spielwelt", DISPLAY, WORLD],
] as const) {
  for (const inert of [true, false]) {
    test(`Verbindung weg: ${name}${inert ? "" : ", Browser ohne inert"}`, async ({ page }) => {
      const server = await open(page, path, id)
      const probe = await addProbe(page)
      const { x, y, width, height } = (await probe.boundingBox())!
      const press = () => page.mouse.click(x + width / 2, y + height / 2)
      await page.keyboard.press("Enter")
      await press()
      await expect(probe).toHaveAttribute("data-clicks", "2")

      await server.drop()
      await expect(cover(page)).toBeVisible()
      // Inert content is not announced, and the loader is decoration.
      const notice = page.locator('[role="status"]:not([inert] *, [aria-hidden] *)')
      await expect(notice).toHaveText(RECONNECTING)
      await server.failThreeTimes()
      await expect(notice).toHaveText(RECONNECTING)
      await expect(page.getByText(LOST)).toHaveCount(0)
      // The scene stays mounted and opaque: nothing of the ground shines through.
      await expect(probe).toHaveCount(1)
      expect(await probe.evaluate((element) => {
        let opacity = 1
        for (let node: Element | null = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity)
        return opacity
      })).toBe(1)
      const stage = page.viewportSize()!
      const [veil, shell] = [(await cover(page).boundingBox())!, (await content(page).boundingBox())!]
      expect([veil.x, veil.width, veil.y + veil.height]).toEqual([0, stage.width, stage.height])
      expect(veil.y).toBeLessThanOrEqual(shell.y)
      // The notice leaves the toolbar alone.
      if (path === HOST) {
        const toolbar = (await page.getByTestId("presenter-toolbar").boundingBox())!
        expect((await notice.boundingBox())!.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height)
      }

      if (!inert) await page.locator("[inert]").evaluate((element) => element.removeAttribute("inert"))
      await probe.evaluate((element: HTMLElement) => element.focus())
      if (inert) await expect(probe).not.toBeFocused()
      for (const key of ["Enter", "Space"]) await page.keyboard.press(key)
      await press()
      await expect(probe).toHaveAttribute("data-clicks", "2")

      server.restore()
      await expect(cover(page)).toHaveCount(0, { timeout: 20_000 })
      await expect(page.getByText(RECONNECTING)).toHaveCount(0)
      await probe.focus()
      await page.keyboard.press("Space")
      await expect(probe).toHaveAttribute("data-clicks", "3")
      await press()
      await expect(probe).toHaveAttribute("data-clicks", "4")
    })
  }
}

test("Verbindung weg: ein offenes Fenster und «Beenden» bleiben bedienbar", async ({ page }) => {
  const server = await open(page, HOST, LOBBY)
  await content(page).locator('[aria-haspopup="dialog"]').first().click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toBeVisible()
  await server.drop()
  await expect(cover(page)).toBeVisible()
  await dialog.getByRole("button").first().click()
  await expect(dialog).toHaveCount(0)

  await page.getByRole("button", { name: "Beenden", exact: true }).click()
  await expect(page.getByRole("alertdialog", { name: "Spiel wirklich beenden?" })).toBeVisible()
})

for (const [type, draft, rest] of [
  ["type-answer", "Dufour", "spitze"], ["word-cloud", "Dufour", "spitze"], ["brainstorm", "Dufour", "spitze"], ["mathematik", "46", "34"],
] as const) test(`Verbindung weg: das Antwortfeld am Handy behält Fokus und Entwurf, nur die Abgabe ist gesperrt (${type})`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const server = await open(page, `/party/${GAME_ID}`, QUESTION, {
    status: "SELECT_ANSWER",
    data: { type, question: "Wie heisst der höchste Berg der Schweiz?", time: 60, totalPlayer: 24 },
  })
  const input = page.getByRole("textbox")
  const submit = page.getByTestId(`${type}-submit`)
  const answers = () => server.sent.filter((message) => message.includes(EVENTS.PLAYER.SELECTED_ANSWER))
  await input.fill(draft)
  await expect(submit).toBeEnabled()
  await server.drop()
  await expect(cover(page)).toBeVisible()
  await expect(page.getByText(RECONNECTING)).toHaveCount(1)
  await expect(page.locator("[inert]")).toHaveCount(0)
  await expect(input).toBeFocused()
  await page.keyboard.type(rest)
  await expect(input).toHaveValue(draft + rest)
  // A tap on the cover must not take the keyboard away.
  await page.mouse.click(195, 300)
  await expect(input).toBeFocused()
  await expect(submit).toBeDisabled()
  await page.keyboard.press("Enter")
  const [veil, bar] = [(await cover(page).boundingBox())!, (await page.getByTestId("player-footer").boundingBox())!]
  expect(veil.y + veil.height).toBeLessThanOrEqual(bar.y)
  server.restore()
  await expect(submit).toBeEnabled({ timeout: 20_000 })
  await expect(cover(page)).toHaveCount(0)
  expect(answers()).toEqual([])
  await expect(input).toBeFocused()
  await expect(input).toHaveValue(draft + rest)
  await page.keyboard.press("Enter")
  await expect.poll(answers).toHaveLength(1)
  expect(answers()[0]).toContain(`"answerText":"${draft + rest}"`)
})

for (const [name, path] of [["/display/play", DISPLAY], ["/satellite", SATELLITE]] as const) {
  test(`Innenabstand der klassischen Bühne: ${name}`, async ({ page, context }) => {
    await open(page, path, QUESTION)
    await expect(page.getByTestId("presenter-toolbar")).toHaveCount(0)
    expect(await content(page).boundingBox()).toEqual({ x: 16, y: 8, width: 1366 - 32, height: 768 - 24 })
    const world = await context.newPage()
    await open(world, path, WORLD)
    await expect(world.getByTestId("presenter-toolbar")).toHaveCount(0)
    expect(await content(world).boundingBox()).toEqual({ x: 0, y: 0, width: 1366, height: 768 })
  })
}

for (const [name, path] of [["/display/play", DISPLAY], ["/satellite", SATELLITE], ["Lehrperson", HOST]] as const) {
  test(`Platz für die Landschaft: ${name}`, async ({ page, context }) => {
    for (const [id, height] of [[LOBBY, 120], [RANKING, 120], [PODIUM, 120], [WORLD, 0]] as const) {
      await test.step(ANSICHTEN.find((view) => view.id === id)!.name, async () => {
        const view = await context.newPage()
        await view.addInitScript(() => document.addEventListener("DOMContentLoaded", () =>
          document.head.append(Object.assign(document.createElement("style"), { textContent: ":root { --landscape-h: 120px !important }" }))))
        await open(view, path, id)
        expect(await bottom(view, ":has(> [data-content-transition-key])")).toBeCloseTo(768 - height, 0)
        await view.close()
      })
    }
    await page.close()
  })
}

test("Platz für die Landschaft: der Zähler der Automatik steht darüber", async ({ page }) => {
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () =>
    document.head.append(Object.assign(document.createElement("style"), { textContent: ":root { --landscape-h: 120px !important }" }))))
  const ranking = ANSICHTEN.find((view) => view.id === "48")!
  const server = await open(page, HOST, RANKING, { data: ranking.data })
  server.send(EVENTS.MANAGER.AUTO_ADVANCE_STATUS, {
    gameId: GAME_ID, screen: "SHOW_LEADERBOARD", remainingMs: 20_000, deadlineAtServerMs: Date.now() + 20_000,
  })
  await expect(page.getByRole("progressbar")).toBeVisible()
  expect(await bottom(page, '[role="progressbar"]')).toBeLessThanOrEqual(768 - 120)
})

for (const mode of [WORLD, "65"]) {
  test(`Spielwelt ohne Rand: ${ANSICHTEN.find((view) => view.id === mode)!.name}`, async ({ page }) => {
    await open(page, HOST, mode)
    const toolbar = (await page.getByTestId("presenter-toolbar").boundingBox())!
    const scene = (await content(page).boundingBox())!
    expect(scene).toEqual({ x: 0, y: toolbar.height, width: 1366, height: 768 - toolbar.height })
  })
}

test("Beenden öffnet auch in der Leiste über dem Blüten-Battle die Rückfrage", async ({ page }) => {
  await open(page, HOST, "59")
  await expect(page.getByTestId("presenter-toolbar")).toHaveCSS("position", "absolute")
  await page.getByRole("button", { name: "Beenden", exact: true }).click()
  await expect(page.getByRole("alertdialog", { name: "Spiel wirklich beenden?" })).toBeVisible()
})

for (const [id, action] of [[LOBBY, "Spiel starten"], [QUESTION, "Auflösen"]] as const) {
  test(`Beenden steht neben der Hauptaktion: ${action}`, async ({ page }) => {
    await open(page, HOST, id)
    const main = page.getByRole("button", { name: action, exact: true })
    const exit = page.getByRole("button", { name: "Beenden", exact: true })
    const group = main.locator("..")
    await expect(group.getByRole("button", { name: "Beenden", exact: true })).toHaveCount(1)
    const [mainBox, exitBox] = [(await main.boundingBox())!, (await exit.boundingBox())!]
    expect(exitBox.y).toBeCloseTo(mainBox.y, 0)
    // Close by, but not within a slip of the hand.
    const gap = exitBox.x - (mainBox.x + mainBox.width)
    expect(gap).toBeGreaterThanOrEqual(16)
    expect(gap).toBeLessThanOrEqual(32)
    await exit.click()
    await expect(page.getByRole("alertdialog", { name: "Spiel wirklich beenden?" })).toBeVisible()
  })
}
