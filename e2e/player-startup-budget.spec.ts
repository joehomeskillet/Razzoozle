import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { extname } from "node:path"
import { gzipSync } from "node:zlib"
import { expect, test, type WebSocketRoute } from "@playwright/test"

const dist = new URL("../packages/web/dist/", import.meta.url)
const contentTypes: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2",
}
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost")
  if (pathname === "/theme/theme.json") {
    response.setHeader("Content-Type", "application/json")
    response.end("{}")
    return
  }
  const file = pathname === "/" || pathname === "/party/perf" ? "index.html" : pathname.slice(1)
  const asset = new URL(file, dist)
  try {
    if (!asset.href.startsWith(dist.href)) throw new Error("Outside dist")
    const body = await readFile(asset)
    response.setHeader("Content-Type", contentTypes[extname(file)] ?? "application/octet-stream")
    response.setHeader("Cache-Control", "public, max-age=3600")
    response.end(body)
  } catch {
    response.writeHead(404).end()
  }
})

test.use({ locale: "en", serviceWorkers: "block", reducedMotion: "reduce", isMobile: true, hasTouch: true })

test.beforeAll(async () => {
  await readFile(new URL(".vite/manifest.json", dist))
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
})

test.afterAll(async () => {
  if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
})

for (const [width, height, deviceScaleFactor] of [[375, 667, 2], [390, 844, 3], [440, 956, 3]]) {
  test.describe(`${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor })

    test("profiles the built player from PIN to result at 6× CPU slowdown", async ({ page, context }, testInfo) => {
      test.setTimeout(60_000)
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      const gameId = "perf"
      const player = { username: "Player", points: 0, avatar: "dicebear:people:perf" }
      const question = "Which planet has rings?"
      const answers = ["Mars", "Saturn"]
      let gameSocket: WebSocketRoute | undefined
      const emit = (socket: WebSocketRoute, event: string, data: unknown) =>
        socket.send(`42${JSON.stringify([event, data])}`)
      await page.routeWebSocket(/\/(?:socket\.io\/?|ws)\?/, (socket) => {
        socket.send('0{"sid":"perf","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}')
        socket.onMessage((packet) => {
          if (typeof packet !== "string") return
          if (packet.startsWith("40")) socket.send('40{"sid":"perf"}')
          if (!packet.startsWith("42[")) return
          const [event, data] = JSON.parse(packet.slice(2))
          if (event === "player:join") emit(socket, "game:successRoom", { gameId })
          if (event === "player:login") emit(socket, "game:successJoin", { gameId, playerToken: "fixture" })
          if (event === "player:reconnect") {
            gameSocket = socket
            emit(socket, "player:successReconnect", {
              gameId, player, currentQuestion: { current: 1, total: 1 },
              status: { name: "WAIT", data: { text: "game:waitingForPlayers" } },
            })
          }
          if (event === "clock:ping") {
            emit(socket, "clock:pong", { clientSendMonoMs: data.clientSendMonoMs, serverNowMs: Date.now() })
          }
        })
      })

      const cdp = await context.newCDPSession(page)
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 })
      await cdp.send("Performance.enable")
      await cdp.send("Profiler.enable")
      await cdp.send("Profiler.startPreciseCoverage", { callCount: true, detailed: false })
      await cdp.send("Profiler.start")
      const shipped = new Set<string>()
      const loaded = new Set<string>()
      const executed = new Set<string>()
      const rows = []
      let previousScripting = 0
      page.on("response", (response) => {
        const url = new URL(response.url())
        if (url.origin !== origin || !url.pathname.startsWith("/assets/") || !response.ok()) return
        const file = url.pathname.slice(1)
        if (/\.(?:js|css|json)$/u.test(file)) shipped.add(file)
        if (file.endsWith(".js")) loaded.add(file)
      })

      async function measure(stage: string) {
        // Include the idle prefetch and the initial paint of this stage.
        await page.waitForLoadState("networkidle")
        await page.waitForTimeout(650)
        const { metrics } = await cdp.send("Performance.getMetrics")
        const scripting = (metrics.find(({ name }) => name === "ScriptDuration")?.value ?? 0) * 1000
        const { result } = await cdp.send("Profiler.takePreciseCoverage")
        const newExecutions = result.flatMap(({ url, functions }) =>
          url.startsWith(`${origin}/assets/`) && functions.some(({ ranges }) => ranges.some(({ count }) => count > 0))
            ? [url.slice(origin.length + 1)] : [],
        ).sort()
        newExecutions.forEach((file) => executed.add(file))
        const gzip = await Promise.all([...shipped].map(async (file) => gzipSync(await readFile(new URL(file, dist))).length))
        const row = {
          stage, gzipBytes: gzip.reduce((sum, bytes) => sum + bytes, 0),
          scriptingMs: Math.round(scripting - previousScripting),
          loaded: [...loaded].sort(), executed: [...executed].sort(), executedThisStage: newExecutions,
        }
        rows.push(row)
        previousScripting = scripting
        console.log(`${width}px ${stage}: ${(row.gzipBytes / 1024).toFixed(2)} KiB, ${loaded.size} loaded, ${executed.size} executed, ${row.scriptingMs} ms scripting`)
      }

      await page.goto(origin)
      await expect(page.getByTestId("pin-input")).toBeVisible()
      await measure("PIN")
      await page.getByTestId("pin-input-digit-0").pressSequentially("123456")
      const name = page.getByTestId("username-input")
      await expect(name).toBeVisible()
      await measure("name")
      await name.fill(player.username)
      await name.press("Enter")
      await expect(page.getByTestId("waiting-room")).toBeVisible()
      // The faces open on a tap only.
      await expect(page.getByRole("button", { name: "Done", exact: true })).toHaveCount(0)
      await measure("lobby")
      expect(gameSocket).toBeDefined()
      emit(gameSocket!, "game:status", { name: "SHOW_QUESTION", data: { question, cooldown: 5 } })
      await expect(page.getByText(question, { exact: true })).toBeVisible()
      emit(gameSocket!, "game:status", { name: "SELECT_ANSWER", data: { question, answers, type: "choice", time: 60, totalPlayer: 1 } })
      await expect(page.getByRole("button", { name: /Saturn/u })).toBeVisible()
      await measure("first choice")
      await page.getByRole("button", { name: /Saturn/u }).click()
      await measure("first answer")
      // player_loads_only_phone_views: the frame and the views of the stage stay off the phone.
      const { presenterFiles } = JSON.parse(await readFile(new URL(".vite/join-vendors.json", dist), "utf8")) as { presenterFiles: string[] }
      expect(presenterFiles.length, "The build names the files with the stage views").toBeGreaterThan(0)
      expect([...executed].filter((file) => presenterFiles.includes(file)), "Stage views that ran on the phone").toEqual([])
      emit(gameSocket!, "game:status", { name: "SHOW_RESULT", data: {
        correct: true, message: "Correct", points: 500, myPoints: 500, rank: 1, aheadOfMe: null, playerCount: 1,
      } })
      await expect(page.getByTestId("answer-result")).toBeVisible()
      await measure("result")

      const { profile } = await cdp.send("Profiler.stop")
      const times = new Map<string, number>()
      const nodes = new Map(profile.nodes.map(({ id, callFrame }) => [id, callFrame.url]))
      profile.samples?.forEach((id, index) => {
        const url = nodes.get(id)
        if (url?.startsWith(`${origin}/assets/`)) {
          const file = url.slice(origin.length + 1)
          times.set(file, (times.get(file) ?? 0) + (profile.timeDeltas?.[index] ?? 0) / 1000)
        }
      })
      const sampledMsByChunk = Object.fromEntries([...times].sort((a, b) => b[1] - a[1]))
      await testInfo.attach("player-startup-profile", {
        body: JSON.stringify({ rows, sampledMsByChunk }, null, 2), contentType: "application/json",
      })
    })
  })
}
