// Real-browser check of the backdrop behind the host lobby: few animations, transform
// and opacity only, one gaze without a stop or a jump, and a still picture on request.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts lobbyBackdrop
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://lobby-backdrop.invalid/"
const ENTRY = "lobby-backdrop-fixture"
const SOCKET = "lobby-backdrop-socket"

const fixture = { js: "", css: "" }

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: join(SRC, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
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
            const noop = () => {}
            const socket = { id: "socket-0", connected: true, emit: noop, on: noop, off: noop }
            export const socketClient = socket
            export const SocketProvider = ({ children }) => children
            export const getClientId = () => "client-0"
            export const useSocket = () => ({ socket, isConnected: true, clientId: "client-0", connect: noop })
            export const useEvent = noop
            export const useClockSync = noop
          `
          if (id !== `\0${ENTRY}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement as h } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { applyTheme } from "@razzoozle/web/features/theme/apply"
            import { useThemeStore } from "@razzoozle/web/features/theme/store"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
            import { ThemedBackdrop } from "@razzoozle/web/pages/__root"
            import { Route as ManagerGame } from "@razzoozle/web/pages/party/manager/$gameId"

            const root = createRootRoute({ component: () => h("main", null, h(ThemedBackdrop), h(Outlet)) })
            const routeTree = root.addChildren([
              ManagerGame.update({ id: "/party/manager/$gameId", path: "/party/manager/$gameId", getParentRoute: () => root }),
            ])
            window.renderLobby = async ({ players, theme, managerGame }) => {
              await i18n.changeLanguage("de")
              await loadRouteTranslations("/party/manager")
              const saved = useThemeStore.getState().theme
              const { backgrounds } = saved
              const next = { ...saved, ...theme, backgrounds: { ...backgrounds, animated: {
                ...backgrounds.animated, managerGame: { ...backgrounds.animated.managerGame, ...managerGame },
              } } }
              useThemeStore.getState().setTheme(next)
              applyTheme(next)
              useManagerStore.setState({
                gameId: "game-1", inviteCode: "123450", players,
                status: { name: "SHOW_ROOM", data: { text: "game:waitingForPlayers", inviteCode: "123450" } },
              })
              createRoot(document.getElementById("root")).render(h(RouterProvider, {
                router: createRouter({ history: createMemoryHistory({ initialEntries: ["/party/manager/game-1"] }), routeTree }),
              }))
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

interface LobbyOptions {
  theme?: { colorPrimary?: string; accentColor?: string }
  managerGame?: { speed?: number; intensity?: number; color?: string }
}

async function openLobby(page: Page, count: number, options: LobbyOptions = {}) {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.route(`${FIXTURE_URL}**`, (route) =>
    route.request().url() === FIXTURE_URL
      ? route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="de"><body class="font-display"><div id="root"></div></body></html>',
        })
      : route.fulfill({ status: 404 }),
  )
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderLobby" in window)
  const players = Array.from({ length: count }, (_, i) => ({
    id: `player-${i}`, clientId: `client-${i}`, username: `Kind ${i + 1}`, points: 0, streak: 0, connected: true,
  }))
  await page.evaluate(
    (target) => (window as unknown as { renderLobby: (_: unknown) => Promise<void> }).renderLobby(target),
    { ...options, players },
  )
  await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(count)
  await expect(page.getByTestId("cream-backdrop-brand")).toBeAttached()
}

/** Everything that moves on the page, as the CSS properties it changes. */
const runningAnimations = (page: Page) =>
  page.evaluate(() =>
    document.getAnimations()
      .filter((animation) => animation.playState === "running")
      .map((animation) => {
        const effect = animation.effect as KeyframeEffect
        const known = new Set(["offset", "computedOffset", "easing", "composite"])
        return [...new Set(effect.getKeyframes().flatMap((frame) => Object.keys(frame).filter((key) => !known.has(key))))]
      }),
  )

for (const count of [0, 6, 20, 28]) {
  test(`the lobby with ${count} children runs at most six animations on transform and opacity`, async ({ page }) => {
    await openLobby(page, count)
    // The entrance of the page may still fade; only the backdrop goes on.
    await expect.poll(async () => (await runningAnimations(page)).length).toBeLessThanOrEqual(6)
    const running = await runningAnimations(page)
    expect(running.length).toBeGreaterThan(0)
    for (const properties of running) {
      expect(["transform", "opacity"]).toEqual(expect.arrayContaining(properties))
    }
  })
}

test("both eyes wander together without a stop, a beat or a jump", async ({ page }) => {
  await openLobby(page, 6)
  const path = await page.evaluate(() => {
    const animations = document.querySelector(".cream-backdrop")!.getAnimations({ subtree: true })
    const irises = [...document.querySelectorAll(".cb-iris")]
    for (const animation of animations) animation.pause()
    // Five minutes, second by second: every loop starts over several times.
    return Array.from({ length: 300 }, (_, second) => {
      for (const animation of animations) animation.currentTime = second * 1000
      return irises.map((iris) => {
        const { x, y, width, height } = iris.getBoundingClientRect()
        return { x: x + width / 2, y: y + height / 2 }
      })
    })
  })
  expect(path[0]).toHaveLength(2)
  let lastHeading = 0
  for (let second = 1; second < path.length; second += 1) {
    const [left, right] = path[second]!.map((point, eye) => {
      const before = path[second - 1]![eye]!
      return { x: point.x - before.x, y: point.y - before.y }
    })
    const step = Math.hypot(left!.x, left!.y)
    expect(step, `second ${second}`).toBeGreaterThan(1)
    expect(step, `second ${second}`).toBeLessThan(4)
    // A curve, never a way back: the direction changes by a few degrees per second.
    const heading = Math.atan2(left!.y, left!.x)
    const turn = Math.abs(Math.atan2(Math.sin(heading - lastHeading), Math.cos(heading - lastHeading)))
    if (second > 1) expect(turn, `second ${second}`).toBeLessThan(Math.PI / 9)
    lastHeading = heading
    expect(right!.x).toBeCloseTo(left!.x, 1)
    expect(right!.y).toBeCloseTo(left!.y, 1)
  }
})

test("reduced motion shows a still picture with both eyes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openLobby(page, 6)
  await expect.poll(async () => (await runningAnimations(page)).length).toBe(0)
  await expect(page.locator(".cb-iris")).toHaveCount(2)
  const first = await page.screenshot()
  await page.waitForTimeout(1500)
  expect(first.equals(await page.screenshot())).toBe(true)
})

test("a running scene, a hidden preview and a still console stop the backdrop", async ({ page }) => {
  await openLobby(page, 0)
  const states = () => page.evaluate(() =>
    document.querySelector(".cream-backdrop")!.getAnimations({ subtree: true }).map((animation) => animation.playState))
  const all = async () => [...new Set(await states())]
  expect(await all()).toEqual(["running"])
  await page.evaluate(() => document.body.setAttribute("data-scene-running", ""))
  expect(await all()).toEqual(["paused"])
  await page.evaluate(() => document.body.removeAttribute("data-scene-running"))
  expect(await all()).toEqual(["running"])
  await page.evaluate(() => {
    document.body.classList.add("backdrop-preview")
    document.body.setAttribute("data-paused", "")
  })
  expect(await all()).toEqual(["paused"])
  await page.evaluate(() => {
    document.body.classList.remove("backdrop-preview")
    document.querySelector(".cream-backdrop")!.setAttribute("data-still", "true")
  })
  expect(await states()).toEqual([])
})

test("the design settings for pace, opacity and colour reach the lobby", async ({ page }) => {
  const irisColors = () => page.locator(".cb-iris").evaluateAll((irises) =>
    irises.map((iris) => getComputedStyle(iris).backgroundColor))
  const durations = () => page.getByTestId("cream-backdrop-brand").evaluate((backdrop) =>
    backdrop.getAnimations({ subtree: true }).map((animation) => Number(animation.effect!.getTiming().duration)))
  await openLobby(page, 0, { theme: { colorPrimary: "#0f766e", accentColor: "#be123c" } })
  expect(await irisColors()).toEqual(["rgb(15, 118, 110)", "rgb(190, 18, 60)"])
  const normal = await durations()

  await openLobby(page, 0, { managerGame: { speed: 2, intensity: 0.4, color: "#2563eb" } })
  expect(await irisColors()).toEqual(["rgb(37, 99, 235)", "rgb(37, 99, 235)"])
  expect(await durations()).toEqual(normal.map((ms) => ms / 2))
  await expect(page.getByTestId("cream-backdrop-brand")).toHaveCSS("opacity", "0.4")
})
