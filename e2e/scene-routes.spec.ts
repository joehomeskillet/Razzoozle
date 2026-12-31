// Scene, surface and figures of the real routes in the built app. Only the server is a
// stand-in: a file server and a WebSocket that answers like it.
// Run after a build: E2E_BASE_URL=http://unused.invalid pnpm e2e scene-routes
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { extname } from "node:path"
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test"

const dist = new URL("../packages/web/dist/", import.meta.url)
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".woff2": "font/woff2",
}
const session = { token: "fixture-token", role: "admin", username: "fixture" }
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost")
  if (pathname === "/theme/theme.json" || pathname === "/api/login") {
    response.setHeader("Content-Type", "application/json")
    response.end(JSON.stringify(pathname === "/api/login" ? session : {}))
    return
  }
  const file = /^\/(?:$|manager|party\/|display|satellite\/)/u.test(pathname) ? "index.html" : pathname.slice(1)
  const asset = new URL(`./${file}`, dist)
  try {
    if (!asset.href.startsWith(dist.href)) throw new Error("Outside dist")
    const body = await readFile(asset)
    response.setHeader("Content-Type", contentTypes[extname(file)] ?? "application/octet-stream")
    response.end(body)
  } catch {
    response.writeHead(404).end()
  }
})
const url = (path: string) => `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`

test.use({ locale: "de-CH", serviceWorkers: "block" })
test.beforeAll(async () => {
  await readFile(new URL("index.html", dist))
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
})
test.afterAll(async () => {
  if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
})

const gameId = "scene-game"
const players = ["Ada", "Bo", "Cy"].map((username, index) => ({
  id: `p${index}`, clientId: `c${index}`, username, points: 900 - index * 100, streak: 0, rank: index + 1, connected: true,
}))
const lobby = { name: "SHOW_ROOM", data: { text: "game:waitingForPlayers", inviteCode: "123456" } }

/** Answers one browser, except to `silent` events; `emit` sends what the server would send next. */
async function serveSocket(page: Page, silent: string[] = []) {
  let current: WebSocketRoute | undefined
  const emit = (event: string, data: unknown) => current!.send(`42${JSON.stringify([event, data])}`)
  const replies: Record<string, [string, unknown]> = {
    "player:join": ["game:successRoom", { gameId }],
    "player:login": ["game:successJoin", { gameId, playerToken: "fixture" }],
    "player:reconnect": ["player:successReconnect", {
      gameId, player: { username: "Ada", points: 0 }, currentQuestion: { current: 1, total: 2 },
      status: { name: "WAIT", data: { text: "game:waitingForPlayers" } },
    }],
    "manager:reconnect": ["manager:successReconnect", {
      gameId, hasControl: true, players, currentQuestion: { current: 1, total: 2 }, status: lobby,
    }],
    "manager:getConfig": ["manager:config", { quizz: [], results: [], submissions: [] }],
    "manager:listGames": ["manager:gamesData", [{
      gameId, inviteCode: "123456", subject: "Planeten", playerCount: 3, started: false, managerConnected: false, createdAt: 0,
    }]],
    "display:register": ["display:registered", { code: "4711" }],
  }
  await page.routeWebSocket(/\/(?:socket\.io\/?|ws)\?/, (socket) => {
    current = socket
    socket.send('0{"sid":"scene","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}')
    socket.onMessage((packet) => {
      if (typeof packet !== "string") return
      if (packet.startsWith("40")) socket.send('40{"sid":"scene"}')
      const call = /^42(\d*)(\[.*)$/u.exec(packet)
      if (!call) return
      const [event, data] = JSON.parse(call[2]!) as [string, { clientSendMonoMs?: number }]
      if (event === "clock:ping") emit("clock:pong", { clientSendMonoMs: data.clientSendMonoMs, serverNowMs: Date.now() })
      const reply = replies[event]
      if (reply && !silent.includes(event)) emit(...reply)
      if (call[1]) socket.send(`43${call[1]}[true]`)
    })
  })
  return emit
}

/** One picture on an upright phone, one in each corner everywhere else. */
const figures = (page: Page) => page.locator(".landscape svg")
async function expectScene(page: Page, scene: string, surface: string, pictures?: number) {
  await expect(page.locator(`html[data-scene="${scene}"][data-surface="${surface}"]`)).toBeAttached()
  if (pictures !== undefined) await expect(figures(page)).toHaveCount(pictures)
}
async function expectConsole(page: Page) {
  await expect(page.locator(".console-shell").first()).toBeVisible()
  await expectScene(page, "work", "console", 0)
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(245, 248, 248)")
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--landscape-h"))).toMatch(/^(0px)?$/)
}

test("Szene folgt der Ansicht: Handy", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const emit = await serveSocket(page)
  await page.goto(url("/"))
  await expect(page.getByTestId("pin-input")).toBeVisible()
  await expectScene(page, "start", "phone", 1)
  await page.getByTestId("pin-input-digit-0").pressSequentially("123456")
  const name = page.getByTestId("username-input")
  await expect(name).toBeVisible()
  await expectScene(page, "start", "phone", 1)
  await name.fill("Ada")
  await name.press("Enter")
  await expect(page.getByTestId("waiting-room")).toBeVisible()
  await expectScene(page, "lobby", "phone", 1)
  // The faces take the whole screen.
  await page.getByRole("button", { name: "Avatar ändern", exact: true }).click()
  await expectScene(page, "lobby", "phone", 0)
  await page.getByRole("button", { name: "Fertig", exact: true }).click()
  await expectScene(page, "lobby", "phone", 1)

  const answer = { question: "Welcher Planet hat Ringe?", answers: ["Mars", "Saturn"], type: "choice", time: 60, totalPlayer: 1 }
  for (const [status, data, scene, pictures] of [
    ["SHOW_QUESTION", { question: answer.question, cooldown: 60 }, "question", 0],
    ["SELECT_ANSWER", answer, "question", 0],
    ["WAIT", { text: "game:waitingForAnswers" }, "lobby", 1],
    ["PAUSED", {}, "lobby", 1],
    ["SHOW_RESULT", { correct: true, message: "Correct", points: 500, myPoints: 500, rank: 1, aheadOfMe: null, playerCount: 1 }, "reveal", 0],
  ] as const) {
    emit("game:status", { name: status, data })
    await expectScene(page, scene, "phone", pictures)
  }
})

test("Szene folgt der Ansicht: Lehrperson, Beenden, Zurück-Taste und Neuladen", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const emit = await serveSocket(page)
  await page.goto(url("/manager"))
  await expect(page.getByTestId("login-submit")).toBeVisible()
  await expectScene(page, "start", "phone", 2)
  await page.getByTestId("login-username").fill("fixture")
  await page.getByTestId("login-password").fill("fixture")
  await page.getByTestId("login-submit").click()
  await expectConsole(page)

  const openGame = async () => {
    await page.getByRole("navigation").getByText("Laufende Spiele", { exact: true }).click()
    await page.getByRole("button", { name: "Weiterführen" }).click()
    await expect(page.getByTestId("game-pin")).toBeVisible()
    await expectScene(page, "lobby", "stage", 2)
  }
  await openGame()
  emit("game:status", { name: "SHOW_LEADERBOARD", data: { leaderboard: players, oldLeaderboard: players } })
  await expect(page.getByTestId("leaderboard-table")).toBeVisible()
  await expectScene(page, "ranking", "stage", 0)
  emit("game:status", { name: "SHOW_RESPONSES", data: { question: "Frage", responses: {}, answers: ["A", "B"], correct: 0, type: "choice" } })
  await expectScene(page, "reveal", "stage", 0)
  emit("game:status", { name: "PAUSED", data: {} })
  // The break brings its own drawing.
  await expectScene(page, "lobby", "stage", 0)
  emit("game:status", { name: "FINISHED", data: { subject: "Planeten", top: players, endScreen: "full" } })
  await expect(page.getByTestId("podium")).toBeVisible()
  // The podium draws Raz and Zoo itself, behind the outer steps.
  await expectScene(page, "podium", "stage", 0)
  emit("game:experience", {
    mode: "classic", phase: "game_complete", answered: 0, total: 3, terminalView: "recap_leaderboard",
    resultsProjection: { displayResults: players },
  })
  await expect(page.getByTestId("final-standings")).toBeVisible()
  await expectScene(page, "podium", "stage", 2)

  const dialog = page.getByRole("alertdialog")
  // A finished game ends without asking.
  await page.getByRole("button", { name: "Beenden", exact: true }).click()
  await expectConsole(page)
  await expect(dialog).toHaveCount(0)

  await openGame()
  await page.goBack()
  await dialog.getByRole("button", { name: "Beenden", exact: true }).click()
  await expectConsole(page)

  await page.reload()
  await expectConsole(page)
})

test("Szene folgt der Ansicht: gekoppelte Anzeige einer Spielwelt ohne klassischen Status", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const emit = await serveSocket(page, ["manager:reconnect"])
  await page.goto(url("/display"))
  await expect(page.getByText("4711", { exact: true })).toBeVisible()
  await expectScene(page, "work", "stage", 0)
  emit("display:pairSuccess", { gameId })
  await expect(page).toHaveURL(/\/display\/play/u)
  // The idle board brings its own drawing.
  await expect(page.getByTestId("stage-waiting-figure")).toBeVisible()
  await expectScene(page, "lobby", "stage", 0)
  for (const [phase, scene] of [
    ["intro", "lobby"], ["question", "question"], ["resolution", "reveal"], ["world_transition", "ranking"],
  ]) {
    emit("game:experience", {
      mode: "deepSeaEscape", phase, answered: 0, total: 3,
      payload: { mode: "deepSea", data: { players: [], background: { seed: "1", recipeVersion: 1 } } },
    })
    await expectScene(page, scene!, "stage")
  }
})

test("Raz und Zoo tauchen bei jedem Spiel einer gekoppelten Anzeige einmal auf", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.addInitScript(() => {
    const view = window as unknown as { rises: number }
    view.rises = 0
    document.addEventListener("animationstart", ({ animationName }) => { if (animationName === "figure-rise") view.rises += 1 })
  })
  const rises = () => page.evaluate(() => (window as unknown as { rises: number }).rises)
  const emit = await serveSocket(page, ["manager:reconnect"])
  await page.goto(url("/display"))
  for (const [index, id] of ["first-game", "second-game"].entries()) {
    await expect(page.getByText("4711", { exact: true })).toBeVisible()
    emit("display:pairSuccess", { gameId: id })
    await expect(page.getByTestId("stage-waiting-figure")).toBeVisible()
    await expectScene(page, "lobby", "stage", 0)
    const show = (status: object) => emit("manager:successReconnect", {
      gameId: id, hasControl: false, players, currentQuestion: { current: 1, total: 2 }, status,
    })
    show(lobby)
    await expect(page.getByTestId("game-pin")).toBeVisible()
    await expectScene(page, "lobby", "stage", 2)
    await expect.poll(rises).toBe(2 * (index + 1))
    // The same waiting room after a question: they are simply back.
    show({ name: "SHOW_QUESTION", data: { question: "Frage", cooldown: 60 } })
    await expectScene(page, "question", "stage", 0)
    show(lobby)
    await expectScene(page, "lobby", "stage", 2)
    await expect(page.locator(".landscape")).not.toHaveAttribute("data-rise", /.*/)
    expect(await rises()).toBe(2 * (index + 1))
    emit("game:reset", "errors:game.managerDisconnected")
  }
})
