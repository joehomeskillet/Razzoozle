// Real-browser geometry of everything before the first question: the lobby on the
// host's device and on the beamer, avatar choice, display pairing and the host's
// dialogs (G02, G03, G05, G06, G09). The real routes run in a memory router, so no
// server is needed.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts lobbyBounds
// Set LOBBY_SHOTS_DIR to keep the screenshots.
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { EVENTS, TEAMS } from "../../../../common/src/constants"
import { contrastRatio } from "../../features/manager/components/console/contrast"
import deCommon from "../../locales/de/common.json" with { type: "json" }
import deDisplay from "../../locales/de/display.json" with { type: "json" }
import deGame from "../../locales/de/game.json" with { type: "json" }
import deManager from "../../locales/de/manager.json" with { type: "json" }
import frGame from "../../locales/fr/game.json" with { type: "json" }

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://lobby-fixture.invalid/"
const ENTRY = "lobby-bounds-fixture"
const SOCKET = "lobby-bounds-socket"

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
            const socket = { id: "socket-0", connected: true, emit: noop, on: noop, off: noop }
            export const socketClient = socket
            export const SocketProvider = ({ children }) => children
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
            import { createElement, Fragment } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router"
            import AlertDialog from "@razzoozle/web/components/AlertDialog"
            import { FlowerGardenScene } from "@razzoozle/web/experiences/flower-battle/FlowerGardenScene"
            import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
            import { useDisplayTypeScale } from "@razzoozle/web/features/game/hooks/useDisplayTypeScale"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
            import { applyTheme } from "@razzoozle/web/features/theme/apply"
            import { useThemeStore } from "@razzoozle/web/features/theme/store"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
            import { ThemedBackdrop } from "@razzoozle/web/pages/__root"
            import { Route as DisplayLayout } from "@razzoozle/web/pages/display/layout"
            import { Route as DisplayIndex } from "@razzoozle/web/pages/display/index"
            import { Route as DisplayPlay } from "@razzoozle/web/pages/display/play"
            import { Route as ManagerGame } from "@razzoozle/web/pages/party/manager/$gameId"

            const root = createRootRoute({
              component: () => createElement(Fragment, null, createElement(ThemedBackdrop), createElement(Outlet)),
            })
            const display = DisplayLayout.update({ id: "/display", path: "/display", getParentRoute: () => root })
            const routeTree = root.addChildren([
              display.addChildren([
                DisplayIndex.update({ id: "/", path: "/", getParentRoute: () => display }),
                DisplayPlay.update({ id: "/play", path: "/play", getParentRoute: () => display }),
              ]),
              ManagerGame.update({
                id: "/party/manager/$gameId", path: "/party/manager/$gameId", getParentRoute: () => root,
              }),
            ])
            // The garden a display shows when its canvas cannot start.
            const StaticGarden = ({ teams }) => {
              useDisplayTypeScale()
              return createElement("div", { className: "h-dvh" },
                createElement(FlowerGardenScene, { staticMode: true, seed: "1", recipeVersion: 1, teams }))
            }
            const components = {
              garden: (teams) => createElement(StaticGarden, { teams }),
              leave: () => createElement(AlertDialog, {
                open: true, gameTheme: true, title: "Spiel verlassen?", description: "Du bist mitten im Spiel.",
                onConfirm: () => {},
              }),
            }
            let activeRoot = null
            window.renderPage = async ({ path, component, players = [], avatar, appTitle, colorPrimary, logo, lang = "de", teams }) => {
              if (activeRoot) {
                activeRoot.unmount()
                activeRoot = null
                useManagerStore.getState().reset()
              }
              await i18n.changeLanguage(lang)
              await loadRouteTranslations("/party/manager")
              await loadRouteTranslations("/display/")
              if (appTitle || colorPrimary || logo) {
                const theme = { ...useThemeStore.getState().theme, ...(appTitle && { appTitle }), ...(colorPrimary && { colorPrimary }), ...(logo && { logo }) }
                useThemeStore.getState().setTheme(theme)
                applyTheme(theme)
              }
              useManagerStore.setState({
                gameId: "game-1", inviteCode: "123450", players,
                status: { name: "SHOW_ROOM", data: { text: "game:waitingForPlayers", inviteCode: "123450" } },
              })
              usePlayerStore.setState({ gameId: "game-1", player: { username: "Lena", points: 0, avatar } })
              activeRoot = createRoot(document.getElementById("root"))
              activeRoot.render(component
                ? components[component](teams)
                : createElement(RouterProvider, {
                    router: createRouter({ history: createMemoryHistory({ initialEntries: [path] }), routeTree }),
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

interface Viewport {
  width: number
  height: number
}

const HOST = "/party/manager/game-1"
const BEAMER = "/display/play?gameId=game-1"
const PHONE = { width: 375, height: 667 }
const PHONES = [PHONE, { width: 390, height: 844 }, { width: 440, height: 956 }]
const TABLET = { width: 820, height: 1180 }
const SHORT_DISPLAY = { width: 1024, height: 500 }
const LAPTOP = { width: 1366, height: 768 }
const FULL_HD = { width: 1920, height: 1080 }
const UHD = { width: 3840, height: 2160 }
const CLASS_VIEWPORTS: Viewport[] = [
  { width: 1280, height: 720 },
  LAPTOP,
  { width: 1280, height: 800 },
  FULL_HD,
]
const sizeOf = ({ width, height }: Viewport) => `${width}x${height}`

type PageOptions = {
  path?: string
  component?: "wait" | "teams" | "leave" | "garden"
  players?: unknown[]
  avatar?: string
  appTitle?: string
  colorPrimary?: string
  lang?: string
  logo?: string
  teams?: unknown[]
}

async function openPage(
  page: Page,
  viewport: Viewport,
  options: PageOptions,
) {
  await page.setViewportSize(viewport)
  await page.route(`${FIXTURE_URL}**`, (route) =>
    route.request().url() === FIXTURE_URL
      ? route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"></head><body class="font-display"><div id="root"></div></body></html>',
        })
      : route.fulfill({ status: 404 }),
  )
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderPage" in window)
  await page.evaluate(
    (target) => (window as unknown as { renderPage: (_: unknown) => Promise<void> }).renderPage(target),
    options,
  )
}

async function remountPage(page: Page, options: PageOptions) {
  await page.evaluate(
    (target) => (window as unknown as { renderPage: (_: unknown) => Promise<void> }).renderPage(target),
    options,
  )
}

const shoot = async (page: Page, name: string) => {
  const dir = process.env.LOBBY_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`) })
}

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox()
  if (!rect) throw new Error(`Not rendered: ${locator}`)
  return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height }
}
type Box = Awaited<ReturnType<typeof box>>

const overlaps = (a: Box, b: Box) =>
  a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom

const names = [
  "Maximiliane", "Jo", "Weihnachtswichtelina", "Béatrice", "Harald",
  "Irène", "Basil", "Carlotta", "Kilian", "René",
]
const players = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `player-${i}`,
    clientId: `client-${i}`,
    username: names[i % names.length],
    points: 0,
    streak: 0,
    connected: true,
  }))

/** The landscape stands below this line; the bottom of the screen where it has no room. */
const landscapeTop = async (page: Page, viewport: Viewport) => {
  const picture = page.locator(".landscape")
  return await picture.count() ? (await box(picture)).y : viewport.height
}

const lobbyParts = (page: Page, count: number) => ({
  pin: page.getByTestId("game-pin").locator("xpath=../.."),
  counter: page.getByText(`${deGame.playersJoined}${count}`),
  qr: page.getByTestId("join-qr"),
  avatars: page.locator('[data-testid^="roster-card-"]'),
})

for (const viewport of [...PHONES, TABLET, SHORT_DISPLAY]) {
  test(`paired display roster is reachable at ${sizeOf(viewport)}`, async ({ page }) => {
    const count = viewport === SHORT_DISPLAY ? 20 : 10
    await openPage(page, viewport, { path: BEAMER, players: players(count) })
    const { avatars, qr } = lobbyParts(page, count)
    const last = avatars.last()
    await expect(avatars).toHaveCount(count)
    await expect(qr.locator("svg:not([aria-hidden])")).toBeInViewport({ ratio: 1 })
    const scroller = qr.locator("xpath=ancestor::section[1]")
    await expect(scroller).toHaveCSS("scrollbar-width", "thin")
    await shoot(page, `lobby-beamer-${sizeOf(viewport)}`)
    if (viewport === PHONE) await expect(last).not.toBeInViewport()
    if (viewport === SHORT_DISPLAY) {
      await expect(scroller).toHaveCSS("overflow-y", "auto")
      await expect(avatars.nth(11)).not.toBeInViewport({ ratio: 1 })
    }
    await qr.hover()
    await page.mouse.wheel(0, viewport.height)
    await expect(last).toBeInViewport({ ratio: 1 })
    if (viewport === SHORT_DISPLAY) await expect(avatars.nth(11)).toBeInViewport({ ratio: 1 })
    await shoot(page, `lobby-beamer-ende-${sizeOf(viewport)}`)
    if (viewport === SHORT_DISPLAY) {
      await page.evaluate(async () => {
        if (document.fullscreenElement) await document.exitFullscreen()
      })
      await page.setViewportSize({ ...viewport, height: 720 })
      await expect(scroller).toHaveCSS("overflow-y", "visible")
      await page.setViewportSize(viewport)
      await expect(scroller).toHaveCSS("overflow-y", "auto")
    }
  })
}

test("phone lobby uses a slashed zero in its PIN", async ({ page }) => {
  await openPage(page, PHONE, { path: HOST })
  const pin = page.getByTestId("game-pin")
  await expect(pin).toHaveText("123450")
  await expect(pin).toHaveCSS("font-variant-numeric", "tabular-nums slashed-zero")
})

test("phone roster shows both parts of similar names before removal", async ({ page }) => {
  const similarNames = ["Spielerin Nord", "Spielerin Süd"]
  const roster = players(2).map((player, index) => ({ ...player, username: similarNames[index] }))
  await openPage(page, PHONE, { path: HOST, players: roster })
  for (const name of similarNames) {
    const label = page.getByRole("button", { name: deManager.kickPlayer.aria.replace("{{name}}", name) })
      .getByText(name, { exact: true })
    await label.scrollIntoViewIfNeeded()
    await expect(label).toBeInViewport({ ratio: 1 })
    const lines = await label.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const label = el.getBoundingClientRect()
      return Array.from(range.getClientRects(), (line) =>
        line.left >= label.left && line.right <= label.right && line.top >= label.top && line.bottom <= label.bottom,
      )
    })
    expect(lines).toEqual([true, true])
  }
  await shoot(page, "lobby-namenszeilen-375x667")
})

for (const legacy of [false, true]) {
  test(`landscape QR dialog fits at 800x360 ${legacy ? "without" : "with"} dvh`, async ({ page }) => {
    await openPage(page, { width: 800, height: 360 }, { path: HOST })
    if (legacy) {
      // Chrome 100 discards width declarations with dvh. Leave the shipped vh rules intact.
      await page.evaluate(() => {
        function discardDvhWidth(rules: CSSRuleList) {
          for (const rule of rules) {
            if (rule instanceof CSSStyleRule && rule.style.width.includes("dvh")) {
              rule.style.removeProperty("width")
            }
            if (rule instanceof CSSGroupingRule) discardDvhWidth(rule.cssRules)
          }
        }
        for (const sheet of document.styleSheets) discardDvhWidth(sheet.cssRules)
      })
    }
    await page.getByRole("button", { name: deGame.enlargeQr }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.locator("svg:not([aria-hidden])")).toBeInViewport({ ratio: 1 })
    await expect(dialog).toBeInViewport({ ratio: 1 })
    await shoot(page, `lobby-qr-800x360-${legacy ? "vh" : "dvh"}`)
  })
}

for (const lang of ["de", "fr"] as const) {
  test(`the enlarged QR code names address and PIN for the last row (${lang})`, async ({ page }) => {
    const game = lang === "fr" ? frGame : deGame
    await openPage(page, LAPTOP, { path: HOST, lang })
    await page.getByRole("button", { name: game.enlargeQr }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.locator("svg:not([aria-hidden])")).toBeVisible()
    await shoot(page, `qr-gross-${lang}-1366x768`)
    await expect(dialog).toBeInViewport({ ratio: 1 })
    for (const line of [dialog.getByText("lobby-fixture.invalid", { exact: true }), dialog.getByText(game.gamePinLabel)]) {
      await expect(line).toBeInViewport({ ratio: 1 })
      expect(await line.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(26)
    }
  })
}

for (const viewport of [...PHONES, TABLET]) {
  test(`lobby players follow PIN and QR at ${sizeOf(viewport)}`, async ({ page }) => {
    await openPage(page, viewport, { path: HOST, players: players(10) })
    const { avatars, ...parts } = lobbyParts(page, 10)
    await expect(avatars).toHaveCount(10)
    await expect(parts.qr.locator("svg:not([aria-hidden])")).toBeVisible()
    await shoot(page, `lobby-${sizeOf(viewport)}`)

    // Unscrolled, a lobby taller than the screen starts below the toolbar.
    const toolbar = await box(page.getByTestId("presenter-toolbar"))
    expect((await box(page.getByRole("img", { name: "Razzoozle" }))).y).toBeGreaterThanOrEqual(toolbar.bottom)

    // PIN and QR code come first: both are on screen before scrolling.
    const label = parts.qr.getByText(deGame.enlargeQr, { exact: true })
    await expect(label).toBeInViewport({ ratio: 1 })

    const taken = [await box(parts.pin), await box(parts.counter), await box(parts.qr)]
    // The first row keeps its distance from the card of the QR code.
    expect((await box(avatars.first())).y - taken[2]!.bottom).toBeGreaterThanOrEqual(12)
    for (const avatar of await avatars.all()) {
      const rect = await box(avatar)
      const name = await avatar.getAttribute("data-username")
      expect(taken.filter((other) => overlaps(rect, other)), name ?? "").toEqual([])
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.right).toBeLessThanOrEqual(viewport.width)
      taken.push(rect)
    }

    await avatars.last().scrollIntoViewIfNeeded()
    expect((await box(avatars.last())).bottom).toBeLessThanOrEqual(viewport.height)
    await shoot(page, `lobby-ende-${sizeOf(viewport)}`)
  })
}

for (const viewport of [{ width: 1280, height: 720 }, LAPTOP, FULL_HD]) {
  for (const [screen, path] of [["host", HOST], ["beamer", BEAMER]] as const) {
    test(`${screen} lobby fills ${sizeOf(viewport)} without scrolling`, async ({ page }) => {
      if (screen === "host") await page.emulateMedia({ reducedMotion: "no-preference" })
      await openPage(page, viewport, { path, players: players(20) })
      const { avatars, ...parts } = lobbyParts(page, 20)
      await expect(avatars).toHaveCount(20)
      const code = parts.qr.locator("svg:not([aria-hidden])")
      await expect(code).toBeVisible()
      const toolbar = screen === "host" ? await box(page.getByTestId("presenter-toolbar")) : null
      const logo = page.getByRole("img", { name: "Razzoozle", exact: true })
      const content = [await box(parts.pin), await box(parts.counter), await box(parts.qr), await box(logo)]
      const floor = await landscapeTop(page, viewport)
      expect(floor).toBeLessThan(viewport.height)
      expect(content[2]!.bottom).toBeLessThanOrEqual(viewport.height)
      const scroller = page.locator("div[aria-disabled=false]")
      expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
      const cards: Box[] = []
      for (const avatar of await avatars.all()) {
        const rect = await box(avatar)
        const name = (await avatar.textContent()) ?? ""
        // Card margins may touch, names and pictures may not.
        const inner = { ...rect, y: rect.y + 12, bottom: rect.bottom - 12 }
        expect(cards.filter((card) => overlaps(inner, card)), name).toEqual([])
        cards.push(inner)
        if (toolbar) expect(rect.y, name).toBeGreaterThanOrEqual(toolbar.bottom)
        expect(rect.bottom, name).toBeLessThanOrEqual(floor)
        expect(content.filter((part) => overlaps(rect, part)), name).toEqual([])
      }
      if (viewport === FULL_HD) {
        expect((await box(code)).width).toBeGreaterThanOrEqual(340)
        const size = await page.getByText(deGame.joinInstruction).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
        expect(size).toBeGreaterThanOrEqual(32)
      }
    })
  }
}

for (const path of [HOST, BEAMER]) {
  test(`one white join field from toolbar to bottom on ${path}`, async ({ page }) => {
    await openPage(page, LAPTOP, { path })
    for (const [count, teams] of [[0, false], [12, false], [24, false], [40, false], [24, true]] as const) {
      const roster = players(count).map((p, i) => teams ? { ...p, teamId: TEAMS[i % 4] } : p)
      if (count) await remountPage(page, { path, players: roster })
      await lobbyReady(page, count)
      const field = page.getByTestId("join-field")
      await expect(field).toHaveCSS("background-color", "rgb(255, 255, 255)")
      const rect = await box(field)
      expect(rect.width).toBeCloseTo(LAPTOP.width * (teams || count > 20 ? .255 : .30), 0)
      expect(rect.y).toBeCloseTo(path === HOST ? (await box(page.getByTestId("presenter-toolbar"))).bottom : 0, 0)
      expect(rect.bottom).toBeCloseTo(LAPTOP.height, 0)
      const pin = await box(field.getByTestId("game-pin"))
      const qr = await box(field.getByTestId("join-qr").locator("svg:not([aria-hidden])"))
      expect(pin.x).toBeCloseTo((await box(field.getByText("lobby-fixture.invalid"))).x, 0)
      expect(qr.width).toBeGreaterThanOrEqual(teams ? 240 : 300)
      expect(qr.height).toBeCloseTo(qr.width, 0)
      expect(qr.bottom).toBeLessThanOrEqual((await box(field.getByTestId("player-count"))).y)
      for (const card of await page.locator('[data-testid^="roster-card-"]').all()) {
        expect(overlaps(await box(card), rect)).toBe(false)
      }
      if (teams && path === HOST) {
        await expect(field.getByRole("button", { name: deGame.enlargeQr })).toHaveCount(1)
        await field.getByText(deGame.enlargeQr, { exact: true }).click()
        await expect(page.getByRole("alertdialog")).toBeVisible()
      }
    }
  })
}

test("the empty host lobby fits a laptop without scrolling", async ({ page }) => {
  await openPage(page, LAPTOP, { path: HOST })
  await expect(page.getByRole("heading", { name: deGame.waitingForPlayers })).toBeVisible()
  await shoot(page, "lobby-leer-1366x768")
  const scroller = page.locator("div[aria-disabled=false]")
  expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
})

for (const viewport of [{ width: 1280, height: 720 }, LAPTOP]) {
  test(`host lobby shows two unobstructed name lines in every floating slot at ${sizeOf(viewport)}`, async ({ page }) => {
    const roster = players(20).map((player, i) => ({ ...player, username: `Elisabeth ${i + 1} Schmidt` }))
    await openPage(page, viewport, { path: HOST, players: roster })
    const { avatars } = lobbyParts(page, roster.length)
    await expect(avatars).toHaveCount(roster.length)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await shoot(page, `lobby-long-names-${sizeOf(viewport)}`)

    const pictures = await Promise.all(
      roster.map(({ id }) => box(page.getByTestId(`kick-btn-${id}`).locator(":scope > :first-child"))),
    )
    for (const [i, { id, username }] of roster.entries()) {
      const label = page.getByTestId(`kick-btn-${id}`).getByText(username, { exact: true })
      const { lines, bounds } = await label.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return {
          lines: Array.from(range.getClientRects(), (rect) => rect.toJSON() as Box),
          bounds: el.getBoundingClientRect().toJSON() as Box,
        }
      })
      expect.soft(lines, username).toHaveLength(2)
      for (const line of lines) {
        expect.soft(line.x, username).toBeGreaterThanOrEqual(Math.max(0, bounds.x) - 1)
        expect.soft(line.right, username).toBeLessThanOrEqual(Math.min(viewport.width, bounds.right) + 1)
        expect.soft(line.bottom, username).toBeLessThanOrEqual(bounds.bottom + 1)
        const covering = pictures.flatMap((picture, j) =>
          i !== j && overlaps(line, picture) ? [roster[j]!.username] : [],
        )
        expect.soft(covering, username).toEqual([])
      }
    }
  })

  test(`beamer lobby fits 20 players and the balanced team counts at ${sizeOf(viewport)}`, async ({ page }) => {
    const roster = players(20).map((player, i) => ({ ...player, teamId: TEAMS[i % TEAMS.length] }))
    await openPage(page, viewport, { path: BEAMER, players: roster })
    const { avatars, pin, counter, qr } = lobbyParts(page, roster.length)
    const counts = page.getByTestId("team-roster-counts")
    await expect(avatars).toHaveCount(roster.length)
    await expect(counts.locator(":scope > span")).toHaveText(TEAMS.map((team) => `${deGame.teams[team]} 5`))
    await shoot(page, `lobby-balanced-teams-${sizeOf(viewport)}`)
    await expect(page.getByTestId("teams-unbalanced-badge")).toHaveCount(0)
    await expect(counts).toBeInViewport({ ratio: 1 })
    await expect(qr).toBeInViewport({ ratio: 1 })

    const content = await Promise.all([pin, counter, counts, qr].map(box))
    for (const avatar of await avatars.all()) {
      await expect(avatar).toBeInViewport({ ratio: 1, timeout: 1_000 })
      const rect = await box(avatar)
      expect(content.filter((part) => overlaps(rect, part)), await avatar.getAttribute("data-username") ?? "").toEqual([])
    }
  })
}

// Up to 20 letters, the longest name the server accepts.
const readableNames = [
  "Maximiliane", "Jo", "Nico Baumgartner", "Béatrice", "Elif Yıldız", "Weihnachtswichtelina", "Lena-Sophie Meier",
  "Spielerin Nord", "Valentina Imhof", "Zoé",
]

/** What is wrong with the picture of a lobby: small, cut or covered names, a small QR code. */
const measureLobby = () => {
  type Area = Pick<DOMRect, "left" | "right" | "top" | "bottom">
  // Sizes count as on a picture of 1366 x 768.
  const unit = 1 / Math.min(innerWidth / 1366, innerHeight / 768)
  const faults: string[] = []
  const cuts = (a: Area, b: Area) =>
    a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
  const find = (id: string) => document.querySelector(`[data-testid="${id}"]`)
  const part = (name: string, el: Element | null | undefined) => el ? [{ name, area: el.getBoundingClientRect() as Area }] : []

  const landscape = document.querySelector(".landscape")?.getBoundingClientRect()
  const stage: Area = {
    left: 0, right: innerWidth, top: find("presenter-toolbar")?.getBoundingClientRect().bottom ?? 0,
    bottom: landscape?.top ?? innerHeight,
  }
  const parts = [
    ...part("logo", document.querySelector("section h1 svg")),
    ...part("PIN", find("game-pin")?.parentElement?.parentElement),
    ...part("counter", find("player-count")),
    ...part("QR code", find("join-qr")),
    ...part("team counts", find("team-roster-counts")),
    ...part("uneven teams", find("teams-unbalanced-badge")),
    ...part("balance", find("balance-teams-btn")),
    ...part("waiting", document.querySelector("section h2")),
  ]
  const names = [...document.querySelectorAll<HTMLElement>('[data-testid^="roster-card-"]')].map((card) => {
    const label = card.querySelector<HTMLElement>(":scope > * > span:last-child")!
    const range = document.createRange()
    range.selectNodeContents(label)
    const frame = label.getBoundingClientRect()
    const size = parseFloat(getComputedStyle(label).fontSize)
    if (size * unit < 26) faults.push(`${label.textContent}: small`)

    // The letters the reader sees, line by line. A cut name ends with "…" on its last line.
    const cut = label.scrollHeight > label.clientHeight + 1
    const text = label.firstChild as Text
    const letters = [...text.data.matchAll(/[^\s\u00AD]/gu)].map(({ index, 0: letter }) => {
      range.setStart(text, index)
      range.setEnd(text, index + letter.length)
      // The first letter of a line also has an empty box at the end of the line before.
      const { top, bottom, right } = [...range.getClientRects()].pop()!
      return { middle: Math.round((top + bottom) / 2), right }
    })
    range.selectNodeContents(label)
    const shown = letters.filter(({ middle }) => middle < frame.bottom)
    const last = Math.max(...shown.map(({ middle }) => middle))
    const seen = cut ? shown.filter(({ middle, right }) => middle < last || right < frame.right - size * 0.75) : shown
    if (seen.filter(({ middle }) => middle === last).length === 1) faults.push(`${label.textContent}: a single letter in the last line`)
    if (cut && !card.dataset.side) faults.push(`${label.textContent}: cut`)
    if (seen.length < Math.min(10, letters.length)) faults.push(`${label.textContent}: only ${seen.length} letters`)
    return {
      name: label.textContent!,
      picture: label.previousElementSibling!.getBoundingClientRect() as Area,
      // The lines the reader sees, without those the label hides.
      lines: [...range.getClientRects()].filter(({ top, bottom }) => (top + bottom) / 2 < frame.bottom) as Area[],
    }
  })

  // The white field reaches between the two figures. Names still stop above them.
  const field = find("join-field")?.getBoundingClientRect() ?? stage
  for (const { name, area } of parts) {
    if (area.left < field.left - 0.5 || area.right > field.right + 0.5 || area.top < stage.top - 0.5 || area.bottom > field.bottom + 0.5) faults.push(`${name}: off the stage`)
  }
  for (const [i, { name, picture, lines }] of names.entries()) {
    for (const area of [picture, ...lines]) {
      if (area.left < 0 || area.right > innerWidth || area.top < stage.top - 0.5 || area.bottom > stage.bottom + 0.5) faults.push(`${name}: off the stage`)
      for (const other of parts) if (cuts(area, other.area)) faults.push(`${name}: on ${other.name}`)
      for (const [j, other] of names.entries()) {
        if (i !== j && [other.picture, ...other.lines].some((theirs) => cuts(area, theirs))) faults.push(`${name}: on ${other.name}`)
      }
    }
  }
  const code = find("join-qr")!.querySelector("svg:not([aria-hidden])")
  if (!code || code.getBoundingClientRect().width * unit < 240) faults.push("QR code: small")
  for (const el of [find("player-count"), ...(find("team-roster-counts")?.children ?? []), find("teams-unbalanced-badge")]) {
    if (el && parseFloat(getComputedStyle(el).fontSize) * unit < 26) faults.push(`${el.textContent}: small`)
  }
  return [...new Set(faults)]
}
const lobbyFaults = (page: Page) => page.evaluate(measureLobby)

const joinLobby = (page: Page, player: unknown) => page.evaluate(
  ([event, payload]) => (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, payload),
  [EVENTS.MANAGER.NEW_PLAYER, player] as const,
)

/** Every frame of a join, from the message until the card stands still. */
async function framesOfJoin(page: Page, player: { id: string }) {
  await page.evaluate(`window.measureLobby = ${measureLobby}`)
  return page.evaluate(async ([event, payload]) => {
    const lobby = window as unknown as { receive: (_: string, __: unknown) => number, measureLobby: () => string[] }
    const faults = new Set<string>()
    let moving = 0
    lobby.receive(event, payload)
    const start = performance.now()
    do {
      await new Promise(requestAnimationFrame)
      const card = document.querySelector(`[data-testid="roster-card-${payload.id}"]`)?.parentElement
      if (card && parseFloat(getComputedStyle(card).opacity) < 1) moving += 1
      for (const fault of lobby.measureLobby()) faults.add(fault)
    } while (performance.now() - start < 800)
    return { moving, faults: [...faults] }
  }, [EVENTS.MANAGER.NEW_PLAYER, player] as const)
}

const lobbyReady = async (page: Page, count: number) => {
  await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(count)
  await expect(page.getByTestId("join-qr").locator("svg:not([aria-hidden])")).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
}

for (const [screen, path, viewport] of [["host", HOST, LAPTOP], ["beamer", BEAMER, FULL_HD]] as const) {
  test(`every frame of a join keeps names and centre apart at ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.emulateMedia({ reducedMotion: "no-preference" })
    let first = true
    for (const withTeams of [false, true]) {
      // The 21st opens the side columns, the 37th their last row.
      for (const count of [3, 16, 17, 20, 21, 37]) {
        const roster = players(count).map((player, i) => ({
          ...player, username: readableNames[i % readableNames.length]!, ...(withTeams && { teamId: TEAMS[i % TEAMS.length] }),
        }))
        const options: PageOptions = { path, players: roster.slice(0, -1) }
        await (first ? openPage(page, viewport, options) : remountPage(page, options))
        first = false
        await lobbyReady(page, count - 1)
        await expect.poll(() => lobbyFaults(page)).toEqual([])
        const { moving, faults } = await framesOfJoin(page, roster.at(-1)!)
        expect(faults, `${count} players${withTeams ? " in teams" : ""}`).toEqual([])
        // The side columns appear with everyone at once, all others join one by one.
        if (count !== 21) expect(moving, `${count} players: frames in motion`).toBeGreaterThan(1)
      }
    }
  })

  test(`names of 20 wide letters are whole up to 20 players and legible beyond at ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
    const wide = (count: number) => players(count).map((player) => ({ ...player, username: "W".repeat(20) }))
    await openPage(page, viewport, { path, players: wide(20) })
    for (const count of [20, 24, 40]) {
      if (count > 20) await remountPage(page, { path, players: wide(count) })
      await lobbyReady(page, count)
      await shoot(page, `warteraum-breit-${count}-${screen}-${sizeOf(viewport)}`)
      expect(await lobbyFaults(page), `${count} players`).toEqual([])
    }
  })

  test(`the lobby fills from the QR code outwards and nobody moves at ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
    test.setTimeout(60_000)
    const everyone = players(20)
    await openPage(page, viewport, { path, players: everyone.slice(0, 3) })
    await lobbyReady(page, 3)
    const spot = async (i: number) => {
      const { x, y, width } = await box(page.getByTestId(`roster-card-player-${i}`))
      return { x: x + width / 2, y }
    }
    const qr = await box(page.getByTestId("join-qr"))
    const start = await Promise.all([0, 1, 2].map(spot))
    for (const { x, y } of start) {
      expect(y).toBeLessThan(qr.bottom)
      expect(Math.abs(x - viewport.width / 2)).toBeLessThan(viewport.width * 0.3)
    }
    for (const player of everyone.slice(3)) await joinLobby(page, player)
    await lobbyReady(page, 20)
    const spots = await Promise.all(everyone.map((_, i) => spot(i)))
    for (const [i, { x, y }] of start.entries()) {
      expect(spots[i]!.x, `player ${i} x`).toBeCloseTo(x, 0)
      expect(spots[i]!.y, `player ${i} y`).toBeCloseTo(y, 0)
    }
    // Beside the QR code the inner places come before the outer ones.
    const distance = spots.map(({ x }) => Math.abs(x - viewport.width / 2))
    expect(Math.max(...distance.slice(0, 6))).toBeLessThan(Math.min(...distance.slice(6, 12)))
  })

  test(`the logo of a school stands in the white field at ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
    const logo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 80" width="300" height="80"><path fill="#0b1b2b" d="M0 0h300v80H0z"/></svg>')}`
    await openPage(page, viewport, { path, logo, appTitle: "Schule West", players: players(3) })
    await lobbyReady(page, 3)
    const plate = page.getByRole("img", { name: "Schule West" })
    await expect.poll(() => plate.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    await shoot(page, `warteraum-schullogo-${screen}-${sizeOf(viewport)}`)
    const field = page.getByTestId("join-field")
    await expect(field).toHaveCSS("background-color", "rgb(255, 255, 255)")
    const area = await box(plate)
    const white = await box(field)
    expect(Math.min(area.x - white.x, white.right - area.right, area.y - white.y)).toBeGreaterThanOrEqual(4)
    expect(area.y).toBeGreaterThanOrEqual(screen === "host" ? (await box(page.getByTestId("presenter-toolbar"))).bottom : 0)
    expect(overlaps(area, await box(page.getByTestId("game-pin").locator("xpath=../..")))).toBe(false)
  })
}

for (const [screen, path, viewport] of [
  ["host", HOST, LAPTOP], ["beamer", BEAMER, FULL_HD], ["beamer", BEAMER, { width: 2560, height: 1080 }], ["host", HOST, { width: 1024, height: 768 }],
] as const) {
  for (const [count, withTeams] of [
    [0, false], [3, false], [8, false], [20, false], [24, false], [36, false], [40, false], [12, true], [24, true], [40, true],
  ] as const) {
    test(`${screen} lobby shows ${count} players${withTeams ? " in teams" : ""} readable and apart at ${sizeOf(viewport)}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" })
      const roster = players(count).map((player, i) => ({
        ...player,
        username: readableNames[i % readableNames.length]!,
        ...(withTeams && { teamId: TEAMS[i % TEAMS.length] }),
      }))
      // The last one joins the open lobby, so the picture is measured with its motion.
      await openPage(page, viewport, { path, players: roster.slice(0, -1) })
      if (count) await joinLobby(page, roster.at(-1))
      await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(count)
      await expect(page.getByTestId("join-qr").locator("svg:not([aria-hidden])")).toBeVisible()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      await shoot(page, `warteraum-${count}${withTeams ? "-teams" : ""}-${screen}-${sizeOf(viewport)}`)
      await expect.poll(() => lobbyFaults(page)).toEqual([])
      // Up to six rows of names leave room for Raz and Zoo, teams and a seventh row do not.
      const share = withTeams || count > 36 || viewport.width / viewport.height >= 2 ? 0 : count > 20 ? 0.54 : 0.7
      expect(viewport.height - await landscapeTop(page, viewport)).toBeCloseTo(viewport.width * 0.1289 * share, 0)
      const scroller = page.locator("div[aria-disabled=false]")
      expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
      await shoot(page, `warteraum-${count}${withTeams ? "-teams" : ""}-${screen}-${sizeOf(viewport)}`)
    })
  }
}

test("Teams schalten nicht auf das Raster", async ({ page }) => {
  const uneven = (count: number) => players(count).map((player, i) => ({ ...player, teamId: i < count / 2 + 2 ? "red" : "blue" }))
  const warning = page.getByTestId("teams-unbalanced-badge")
  const balance = page.getByTestId("balance-teams-btn")
  const qr = page.getByTestId("join-qr")
  const enlarge = qr.getByTestId("join-qr-enlarge-icon")
  const cards = page.locator('[data-testid^="roster-card-"]')
  /** The grid stands below the QR code, the cards of the stage beside it. */
  const inGrid = async () => (await box(cards.first())).y >= (await box(qr)).bottom
  await openPage(page, LAPTOP, { path: HOST, players: uneven(6) })
  for (const count of [6, 12, 24, 45]) {
    await remountPage(page, { path: HOST, players: uneven(count) })
    await expect(cards).toHaveCount(Math.min(count, 41))
    expect(await inGrid(), `${count} players`).toBe(false)
    await expect(enlarge).toBeInViewport({ ratio: 1 })
    for (const part of [warning, balance, ...await cards.all()]) await expect(part).toBeInViewport({ ratio: 1 })
    expect(await lobbyFaults(page), `${count} players`).toEqual([])
    expect(overlaps(await box(enlarge), await box(qr.locator("svg:not([aria-hidden])")))).toBe(false)
    // Warning and way out stand in one row.
    const [text, button] = [await box(warning), await box(balance)]
    expect(text.right).toBeLessThanOrEqual(button.x)
    expect(Math.abs((text.y + text.bottom) / 2 - (button.y + button.bottom) / 2)).toBeLessThanOrEqual(1)
    await shoot(page, `warteraum-ungleich-${count}-host-1366x768`)
  }
  await page.getByTestId("roster-overflow-btn").click()
  await expect(cards).toHaveCount(45)
  expect(await inGrid(), "show all").toBe(true)

  await remountPage(page, { path: HOST, players: uneven(24) })
  expect(await inGrid(), "768 high").toBe(false)
  await page.setViewportSize({ width: 1366, height: 719 })
  await expect.poll(inGrid, "719 high").toBe(true)
  await page.setViewportSize({ width: 1023, height: 768 })
  await expect.poll(inGrid, "1023 wide").toBe(true)
})

/** The team animals with their width in rem, and what they stand on. */
const teamAnimals = (page: Page) => page.getByTestId("team-roster-counts").evaluate((counts) => {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  // The drawings leave a clear edge.
  const ink = ({ left, right, top, bottom, width }: DOMRect) =>
    ({ left: left + width * 0.03, right: right - width * 0.03, top: top + width * 0.03, bottom: bottom - width * 0.03 })
  const animals = [...counts.querySelectorAll("img")].filter((img) => img.checkVisibility()).map((img) => ({ img, area: ink(img.getBoundingClientRect()) }))
  const range = document.createRange()
  const others = [
    ...["player-count", "join-qr", "teams-unbalanced-badge", "balance-teams-btn"].flatMap((id) => [...document.querySelectorAll(`[data-testid="${id}"]`)])
      .map((el) => ({ name: el.getAttribute("data-testid")!, area: el.getBoundingClientRect() })),
    ...[...counts.children].map((pill) => {
      range.selectNodeContents(pill)
      const img = pill.querySelector("img")
      if (img) range.setStartAfter(img)
      return { name: pill.textContent!, area: range.getBoundingClientRect() }
    }),
  ]
  return animals.map(({ img, area }, i) => ({
    width: img.getBoundingClientRect().width / rem,
    loaded: img.complete && img.naturalWidth > 0,
    on: [...others, ...animals.flatMap((other, j) => i === j ? [] : [{ name: "animal", area: other.area }])]
      .filter((other) => area.left < other.area.right && area.right > other.area.left && area.top < other.area.bottom && area.bottom > other.area.top)
      .map(({ name }) => name),
  }))
})

for (const [screen, path, viewport] of [["host", HOST, LAPTOP], ["host", HOST, FULL_HD], ["beamer", BEAMER, LAPTOP], ["beamer", BEAMER, FULL_HD]] as const) {
  test(`team animals stand before the counts at ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
    test.setTimeout(120_000)
    const inTeams = (count: number) => players(count).map((player, i) => ({ ...player, teamId: TEAMS[i % 12 < 9 ? i % 3 : 3] }))
    await openPage(page, viewport, { path, players: inTeams(12) })
    for (const lang of ["de", "en", "es", "fr", "it", "zh"]) for (const count of [12, 40]) {
      await remountPage(page, { path, players: inTeams(count), lang })
      await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(count)
      const animals = await teamAnimals(page)
      expect(animals.map(({ loaded, on }) => ({ loaded, on })), `${lang}, ${count}`).toEqual(animals.map(() => ({ loaded: true, on: [] })))
      for (const { width } of animals) expect(width).toBeGreaterThanOrEqual(2.99)
      // Translations and double-digit counts can use all of a half-column.
      if (lang === "de" && viewport.width === FULL_HD.width) expect(animals).toHaveLength(4)
      else expect([0, 4], `${lang}, ${count}`).toContain(animals.length)
      await expect.poll(() => lobbyFaults(page), `${lang}, ${count}`).toEqual([])
      if (count === 40) await shoot(page, `tiere-${lang}-${screen}-${sizeOf(viewport)}`)
    }
  })
}

test("team counts stay as they were without room for animals or with the logo of a school", async ({ page }) => {
  const roster = players(12).map((player, i) => ({ ...player, teamId: TEAMS[i % 4] }))
  await openPage(page, { width: 1280, height: 720 }, { path: HOST, players: roster })
  await expect(page.getByTestId("team-roster-counts").locator(":scope > span")).toHaveCount(4)
  expect(await teamAnimals(page)).toEqual([])
  await page.setViewportSize(LAPTOP)
  await expect.poll(async () => (await teamAnimals(page)).length).toBe(4)
  await page.setViewportSize({ width: 1279, height: 768 })
  await expect.poll(async () => (await teamAnimals(page)).length).toBe(0)
  // Without the head the pill has its own room on the left again.
  await expect(page.getByTestId("team-roster-counts").locator(":scope > span").first()).toHaveCSS("padding-left", "12px")
  await page.setViewportSize(LAPTOP)
  await remountPage(page, { path: HOST, players: roster, logo: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='90' height='30'/>" })
  await expect(page.getByTestId("team-roster-counts").locator(":scope > span")).toHaveCount(4)
  expect(await teamAnimals(page)).toEqual([])
})

for (const [screen, path] of [["host", HOST], ["beamer", BEAMER]] as const) {
  test(`${screen} lobby keeps the PIN clear with uneven teams at 1366x768`, async ({ page }) => {
    const roster = players(20).map((player, i) => ({ ...player, teamId: i < 12 ? "red" : "blue" }))
    await openPage(page, LAPTOP, { path, players: roster })
    const { avatars, pin, counter, qr } = lobbyParts(page, roster.length)
    const warning = page.getByTestId("teams-unbalanced-badge")
    const balance = page.getByTestId("balance-teams-btn")
    await expect(warning).toBeInViewport({ ratio: 1 })
    await expect(balance).toHaveCount(screen === "host" ? 1 : 0)
    await expect(avatars).toHaveCount(roster.length)
    const parts = await Promise.all([pin, counter, qr, warning, ...await balance.all()].map(box))
    for (const avatar of await avatars.all()) {
      const rect = await box(avatar)
      expect(parts.some((part) => overlaps(rect, part)), await avatar.textContent() ?? "").toBe(false)
    }
    await shoot(page, `lobby-teams-${screen}-1366x768`)
    await qr.hover()
    await page.mouse.wheel(0, LAPTOP.height)
    await expect(avatars.last()).toBeInViewport({ ratio: 1 })
    await shoot(page, `lobby-teams-ende-${screen}-1366x768`)
  })
}

for (const viewport of [PHONE, PHONES[1]!, LAPTOP]) {
  test(`display panels stay on screen at ${sizeOf(viewport)}`, async ({ page }) => {
    await openPage(page, viewport, { path: HOST, players: players(3) })
    await page.getByRole("button", { name: deManager.satellite.title, exact: true }).click()
    const panel = page.locator("#display-control-popover")
    const pair = panel.getByRole("button", { name: deManager.satellite.pair })
    await expect(pair).toBeVisible()
    await shoot(page, `koppeln-${sizeOf(viewport)}`)
    const outer = await box(panel)
    const button = await box(pair)
    expect(button.height).toBeGreaterThanOrEqual(44)
    expect(button.x).toBeGreaterThanOrEqual(outer.x)
    expect(button.right).toBeLessThanOrEqual(outer.right)

    await page.keyboard.press("Escape")
    if (viewport === PHONE) {
      const displays = Array.from({ length: 15 }, (_, i) => ({
        socketId: `display-${i}`,
        name: `Anzeige ${i + 1}`,
        lastPingAt: Math.floor(Date.now() / 1000),
      }))
      await page.evaluate(
        ([event, data]) =>
          (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, data),
        [EVENTS.DISPLAY.STATUS, { displays }] as const,
      )
    }
    await page.getByRole("button", { name: deManager.display.status.title }).click()
    const statusPanel = page.locator("#display-status-popover")
    const status = await box(statusPanel)
    await shoot(page, `anzeigen-${sizeOf(viewport)}`)
    for (const rect of [outer, status]) {
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.right).toBeLessThanOrEqual(viewport.width)
      expect(rect.bottom).toBeLessThanOrEqual(viewport.height)
    }
    if (viewport === PHONE) {
      await expect(statusPanel).toHaveCSS("scrollbar-width", "thin")
      const rows = statusPanel.getByRole("listitem")
      await expect(rows).toHaveCount(15)
      await expect(rows.last()).toContainText("Anzeige 15")
      await expect(rows.last()).not.toBeInViewport()
      await statusPanel.focus()
      await page.keyboard.press("End")
      await expect(rows.last()).toBeInViewport({ ratio: 1 })
      await shoot(page, "anzeigen-liste-ende-375x667")
    }
  })
}


test("the paired display looks the same in 4K as in Full HD, only larger", async ({ page }) => {
  await openPage(page, FULL_HD, { path: BEAMER, players: players(6) })
  const { avatars, pin, qr } = lobbyParts(page, 6)
  await expect(avatars).toHaveCount(6)
  const measure = async () => {
    const sizes = []
    for (const part of [avatars.first(), pin, qr]) {
      const { width, height } = await box(part)
      const font = await part.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      sizes.push(width, height, font)
    }
    return sizes
  }
  const small = await measure()
  await shoot(page, "lobby-beamer-1920x1080")
  await page.evaluate(async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
  })
  await page.setViewportSize(UHD)
  await expect.poll(async () =>
    (await measure()).map((size, i) => Math.round((size / small[i]!) * 10) / 10),
  ).toEqual(small.map(() => 2))
  await shoot(page, "lobby-beamer-3840x2160")
})

const gardenTeams = ["red", "blue", "green", "yellow"].map((name) => ({
  name, members: ["a", "b", "c"], hp: 0, shield: 0, effects: ["sunbeam"], growthStage: 10, sunPoints: 3,
}))

async function expectWholeCards(cards: Locator, textCount = 4) {
  await expect(cards).toHaveCount(4)
  for (const card of await cards.all()) {
    await expect(card).toBeInViewport({ ratio: 1 })
    const texts = await card.locator("span:not(.sr-only)").filter({ hasText: /./ }).evaluateAll((spans) =>
      spans.map((el) => ({
        text: el.textContent,
        cut: el.scrollWidth > el.clientWidth,
        share: (parseFloat(getComputedStyle(el).fontSize) / innerHeight) * 100,
      })))
    expect(texts).toHaveLength(textCount)
    expect(texts.filter(({ cut }) => cut)).toEqual([])
    // Share of the screen height: every projector shows the cards equally large.
    expect(Math.min(...texts.map(({ share }) => share))).toBeGreaterThan(1.6)
  }
  const boxes = await Promise.all((await cards.all()).map(box))
  expect(boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => overlaps(a, b)))).toEqual([])
}

for (const viewport of [{ width: 1280, height: 720 }, LAPTOP, FULL_HD, UHD]) {
  for (const lang of ["de", "fr", "es"]) {
    test(`garden team cards are large and whole at ${sizeOf(viewport)} (${lang})`, async ({ page }) => {
      await openPage(page, viewport, { path: BEAMER, lang })
      await expect(page.getByTestId("game-pin")).toBeVisible()
      await page.evaluate(
        ([event, data]) =>
          (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, data),
        [EVENTS.EXPERIENCE.TRANSITION, {
          mode: "flowerBattle", phase: "question", answered: 4, total: 12, phaseDurationMs: 60_000,
          payload: { mode: "flowerBattle", data: { state: {
            phase: "round1", teams: gardenTeams, background: { seed: "1", recipeVersion: 1 }, powerups: [],
          } } },
        }] as const,
      )
      const overlay = page.getByTestId("garden-team-overlay")
      const cards = overlay.getByTestId("plant-team-card")
      await expectWholeCards(cards)
      await page.locator("[data-scene-running]").waitFor()
      await shoot(page, `garten-${lang}-${sizeOf(viewport)}`)

      // Question, timer and answer count stand in the sky, the cards stay below them.
      const chips = page.getByTestId("flower-battle-top-row").getByTestId(/^hud-(phase|countdown|answer)/)
      await expect(chips).toHaveCount(3)
      for (const chip of await chips.all()) {
        await expect(chip).toBeInViewport({ ratio: 1 })
        const { bottom } = await box(chip)
        expect(bottom).toBeLessThan(viewport.height / 4)
        for (const card of await cards.all()) expect((await box(card)).y).toBeGreaterThan(bottom)
      }
    })
  }

  test(`static garden team cards show large, uncut text at ${sizeOf(viewport)}`, async ({ page }) => {
    await openPage(page, viewport, { component: "garden", lang: "fr", teams: gardenTeams })
    const cards = page.getByTestId("plant-team-card")
    await expect(cards).toHaveCount(4)
    await shoot(page, `garten-statisch-${sizeOf(viewport)}`)
    await expectWholeCards(cards)
  })
}

test("garden team cards use the live threshold and hide sun progress when disabled", async ({ page }) => {
  await openPage(page, LAPTOP, { path: BEAMER, lang: "de" })
  await expect(page.getByTestId("game-pin")).toBeVisible()
  const cards = page.getByTestId("garden-team-overlay").getByTestId("plant-team-card")
  for (const target of [5, 0]) {
    await page.evaluate(
      ([event, data]) =>
        (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, data),
      [EVENTS.EXPERIENCE.TRANSITION, {
        mode: "flowerBattle", phase: "question",
        payload: { mode: "flowerBattle", data: { state: {
          phase: "round1", teams: gardenTeams.map((team) => ({ ...team, sunPointsTarget: target })),
          background: { seed: "1", recipeVersion: 1 }, powerups: [],
        } } },
      }] as const,
    )
    await expect(cards.getByText("60 %", { exact: true })).toHaveCount(target === 0 ? 0 : 4)
    await expectWholeCards(cards, target === 0 ? 2 : 4)
  }
})

const LONG_APP_TITLE = "Ａ".repeat(40)

for (const viewport of [...PHONES, TABLET, { width: 1280, height: 720 }, LAPTOP, FULL_HD, UHD]) {
  test(`pairing code fits the display at ${sizeOf(viewport)}`, async ({ page }) => {
    await openPage(page, viewport, {
      path: "/display/",
      appTitle: viewport.width < viewport.height ? LONG_APP_TITLE : undefined,
    })
    const fullscreen = page.getByRole("button", { name: deDisplay.fullscreen })
    await expect(fullscreen).toBeVisible()
    await page.evaluate(
      ([event, data]) =>
        (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, data),
      [EVENTS.DISPLAY.REGISTERED, { code: "WWWWWW" }] as const,
    )
    const code = page.getByText("WWWWWW", { exact: true })
    await expect(code).toBeInViewport({ ratio: 1 })
    const qr = page.locator("svg[viewBox^='0 0 320']")
    await expect(qr).toBeVisible()
    const frame = await box(qr.locator("xpath=ancestor::div[contains(@class, 'bg-surface')][1]"))
    const drawn = await box(qr)
    // The same white margin on both sides, on every screen.
    expect(Math.abs(drawn.x - frame.x - (frame.right - drawn.right))).toBeLessThan(2)
    await shoot(page, `anzeige-code-${sizeOf(viewport)}`)

    const card = await box(code.locator(".."))
    const text = await box(code)
    expect(card.x).toBeGreaterThanOrEqual(0)
    expect(card.right).toBeLessThanOrEqual(viewport.width)
    expect(text.x).toBeGreaterThanOrEqual(card.x)
    expect(text.right).toBeLessThanOrEqual(card.right)
    // The code starts where the sentence above it and the address below it start.
    for (const line of await code.locator("xpath=../p").all()) expect(Math.abs((await box(line)).x - text.x)).toBeLessThan(1)

    const title = page.getByRole("heading", { level: 1 })
    if (viewport.width < viewport.height) await expect(title).toHaveText(LONG_APP_TITLE)
    await expect(title).toBeInViewport({ ratio: 1 })
    const button = await box(fullscreen)
    expect((await box(title)).y).toBeGreaterThanOrEqual(0)
    expect(button.width).toBeGreaterThanOrEqual(44)
    expect(button.height).toBeGreaterThanOrEqual(44)
    const words = await title.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return [...range.getClientRects()].map(({ x, y, width, height, right, bottom }) =>
        ({ x, y, width, height, right, bottom }))
    })
    if (viewport === PHONE) expect(words.length).toBeGreaterThan(1)
    for (const line of words) {
      expect(line.x).toBeGreaterThanOrEqual(0)
      expect(line.right).toBeLessThanOrEqual(viewport.width)
      expect(overlaps(line, button)).toBe(false)
    }
    const waiting = page.getByText(deDisplay.waitingForManager)
    await expect(waiting).toBeInViewport({ ratio: 1 })
    const address = page.getByText(`${new URL(FIXTURE_URL).origin}/manager`, { exact: true })
    // Readable from the last row (design.md 4).
    for (const line of [address, waiting]) {
      const size = await line.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      expect(size).toBeGreaterThanOrEqual(Math.floor(viewport.height * 0.022))
    }
    if (viewport === PHONE) {
      const scroller = page.getByRole("region", { name: LONG_APP_TITLE })
      // What to type is there at once. Only the QR code below it needs scrolling.
      await expect(address).toBeInViewport({ ratio: 1 })
      await scroller.focus()
      await page.keyboard.press("End")
      await expect(qr).toBeInViewport({ ratio: 1 })
      await expect(title).toBeInViewport({ ratio: 1 })
      await expect(waiting).toBeInViewport({ ratio: 1 })
      await shoot(page, "anzeige-code-ende-375x667")
    }

    const paint = await code.evaluate((el) => {
      const probe = document.createElement("i")
      probe.style.color = "var(--color-field-ink)"
      el.append(probe)
      const ink = getComputedStyle(probe).color
      probe.remove()
      const { color, fontFamily, fontVariantNumeric } = getComputedStyle(el)
      return { matchesInk: color === ink, fontFamily, fontVariantNumeric }
    })
    expect(paint.matchesInk).toBe(true)
    expect(paint.fontFamily).toContain("Rubik")
    expect(paint.fontVariantNumeric).toBe("tabular-nums slashed-zero")
  })
}

for (const [viewport, colorPrimary] of [
  [PHONES[1]!, undefined], [LAPTOP, "#767676"], [LAPTOP, "#757575"], [LAPTOP, "#fff"], [LAPTOP, "#000"],
] as const) {
  const name = `${sizeOf(viewport)}${colorPrimary ? `-${colorPrimary.slice(1)}` : ""}`
  test(`a lost pairing offers a button to pair again at ${name}`, async ({ page }) => {
    await openPage(page, viewport, { path: BEAMER, colorPrimary })
    await expect(page.getByTestId("game-pin")).toBeVisible()
    await page.evaluate(
      (event) => (window as unknown as { receive: (_: string) => number }).receive(event),
      EVENTS.MANAGER.UNAUTHORIZED,
    )
    await expect(page.getByRole("alert")).toHaveText(deDisplay.pairingLost)
    const again = page.getByRole("link", { name: deDisplay.pairAgain, exact: true })
    await expect(again).toHaveAttribute("href", "/display")
    await shoot(page, `anzeige-getrennt-${name}`)
    expect((await box(again)).height).toBeGreaterThanOrEqual(44)
    if (viewport === LAPTOP) {
      const colors = () => again.evaluate((el) => {
        const canvas = document.createElement("canvas")
        const context = canvas.getContext("2d")!
        const toHex = (color: string) => {
          context.fillStyle = color
          context.fillRect(0, 0, 1, 1)
          const pixel = context.getImageData(0, 0, 1, 1).data
          return Array.from(pixel.slice(0, 3), (channel) => channel.toString(16).padStart(2, "0")).join("")
        }
        const { color, backgroundColor } = getComputedStyle(el)
        return { text: toHex(color), background: toHex(backgroundColor) }
      })
      const rest = await colors()
      expect(contrastRatio(rest.text, rest.background)).toBeGreaterThanOrEqual(4.5)
      await again.hover()
      await expect.poll(async () => (await colors()).background).not.toBe(rest.background)
      await again.evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((animation) => animation.finished))
      })
      const hover = await colors()
      expect(hover.text).toBe(rest.text)
      expect(hover.background).not.toBe(rest.background)
      expect(contrastRatio(hover.text, hover.background)).toBeGreaterThanOrEqual(4.5)
      await shoot(page, `anzeige-getrennt-hover-${name}`)
    }
  })
}

const surface = (locator: Locator) =>
  locator.evaluate((el) => {
    const { backgroundColor, borderRadius, borderTopWidth, boxShadow, color } = getComputedStyle(el)
    return { backgroundColor, borderRadius, borderTopWidth, boxShadow, color }
  })

for (const viewport of [PHONE, LAPTOP]) {
  test(`host dialogs share scrim, card and buttons at ${sizeOf(viewport)}`, async ({ page }) => {
    await openPage(page, viewport, { path: HOST, players: players(1) })
    const dialog = page.getByRole("alertdialog")
    const cancel = dialog.getByRole("button", { name: deCommon.cancel })
    const open = {
      qr: page.getByTestId("join-qr"),
      entfernen: page.getByTestId("kick-btn-player-0"),
      beenden: page.getByTestId("presenter-toolbar").getByRole("button").last(),
    }
    const seen: { scrim: string; card: object }[] = []
    const buttons: object[] = []
    for (const [name, trigger] of Object.entries(open)) {
      await trigger.click()
      await expect(dialog).toBeVisible()
      await page.mouse.move(0, 0)
      await page.waitForTimeout(200)
      await shoot(page, `dialog-${name}-${sizeOf(viewport)}`)
      seen.push({
        scrim: (await surface(dialog.locator("xpath=preceding-sibling::*[1]"))).backgroundColor,
        card: await surface(dialog),
      })
      if (name !== "qr") {
        buttons.push([
          await surface(cancel),
          await surface(dialog.getByRole("button").last()),
          await surface(dialog.getByRole("heading")),
        ])
      }
      if (name === "beenden") {
        const boxes = await dialog.getByRole("button").evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect()),
        )
        expect(boxes).toHaveLength(3)
        if (viewport === PHONE) {
          expect(boxes[0]!.width).toBeCloseTo(boxes[1]!.width, 1)
          expect(boxes[1]!.width).toBeCloseTo(boxes[2]!.width, 1)
          expect(boxes[1]!.top).toBeGreaterThanOrEqual(boxes[0]!.bottom)
          expect(boxes[2]!.top).toBeGreaterThanOrEqual(boxes[1]!.bottom)
        } else {
          expect(boxes[1]!.top).toBeCloseTo(boxes[0]!.top, 1)
          expect(boxes[2]!.top).toBeCloseTo(boxes[0]!.top, 1)
          expect(boxes[0]!.right).toBeLessThanOrEqual(boxes[1]!.left)
          expect(boxes[1]!.right).toBeLessThanOrEqual(boxes[2]!.left)
        }
      }
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
    }
    expect(seen[0]!.scrim).toMatch(/\/ 0\.6\)|, 0\.6\)/)
    expect(seen[1]).toEqual(seen[0])
    expect(seen[2]).toEqual(seen[0])
    expect(buttons[1]).toEqual(buttons[0])
  })
}

test("a confirmation keeps its distance from the screen edges", async ({ page }) => {
  await openPage(page, PHONE, { component: "leave" })
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toBeVisible()
  await shoot(page, "dialog-verlassen-375x667")
  const rect = await box(dialog)
  expect(rect.x).toBeGreaterThanOrEqual(16)
  expect(PHONE.width - rect.right).toBeGreaterThanOrEqual(16)
})


// Up to 19 of the 20 letters the server accepts.
const classPlayers = (count: number, withTeams = false, prefix = "Spielerin") =>
  Array.from({ length: count }, (_, i) => ({
    id: `player-${i}`,
    clientId: `client-${i}`,
    username: `${prefix} ${i + 1} Lorena`,
    points: 0,
    streak: 0,
    connected: true,
    ...(withTeams ? { teamId: TEAMS[i % TEAMS.length] } : {}),
  }))

async function assertClassSideColumns(
  page: Page,
  viewport: Viewport,
  screen: "host" | "beamer",
  count: number,
  withTeams: boolean,
  lang = "de",
) {
  const game = lang === "fr" ? frGame : deGame
  const visibleCount = count > 42 ? 41 : count
  const avatars = page.locator('[data-testid^="roster-card-"]')
  await expect(avatars).toHaveCount(visibleCount)

  const qr = page.getByTestId("join-qr")
  const counter = page.getByText(`${game.playersJoined}${count}`)
  const pin = page.getByTestId("game-pin").locator("xpath=../..")
  const logo = page.getByRole("img", { name: "Razzoozle", exact: true })
  await expect(qr.locator("svg:not([aria-hidden])")).toBeVisible()

  const scroller = page.locator("div[aria-disabled=false]")
  expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
  const sectionScroll = await qr.locator("xpath=ancestor::section[1]").evaluate(
    (el) => el.scrollHeight - el.clientHeight,
  )
  expect(sectionScroll).toBe(0)

  const toolbar = screen === "host" ? await box(page.getByTestId("presenter-toolbar")) : null
  const topFloor = toolbar ? toolbar.bottom : 0
  const bottom = await landscapeTop(page, viewport)

  const centerLocators = [logo, pin, counter, qr]
  if (withTeams) {
    const counts = page.getByTestId("team-roster-counts")
    await expect(counts).toBeVisible()
    centerLocators.push(counts)
    if (screen === "host") {
      const balanceBtn = page.getByTestId("balance-teams-btn")
      await expect(balanceBtn).toBeVisible()
      centerLocators.push(balanceBtn)
    }
  }
  const centerBoxes = await Promise.all(centerLocators.map(box))
  for (const part of centerBoxes) {
    expect(part.x).toBeGreaterThanOrEqual(0)
    expect(part.right).toBeLessThanOrEqual(viewport.width)
    expect(part.y).toBeGreaterThanOrEqual(topFloor)
    expect(part.bottom).toBeLessThanOrEqual(viewport.height)
  }

  const tileLocators = await avatars.all()
  const overflowTile = page.getByTestId("roster-overflow-tile")
  if (count > 42) {
    await expect(overflowTile).toBeVisible()
    await expect(overflowTile).toContainText(`+ ${count - 41}`)
    tileLocators.push(overflowTile)
    // The number stands level with the pictures of its row.
    const picture = await box(page.getByTestId("roster-card-player-39").locator(":scope > * > :first-child"))
    expect((await box(overflowTile.getByText(`+ ${count - 41}`))).y).toBeCloseTo(picture.y, 0)
    if (screen === "host") {
      const btn = page.getByTestId("roster-overflow-btn")
      const btnBox = await box(btn)
      expect(btnBox.width).toBeGreaterThanOrEqual(44)
      expect(btnBox.height).toBeGreaterThanOrEqual(44)
    }
  } else {
    await expect(overflowTile).toHaveCount(0)
  }

  const tileBoxes: Box[] = []
  for (const tile of tileLocators) {
    const rect = await box(tile)
    const label = (await tile.getAttribute("data-username")) ?? (await tile.textContent()) ?? ""
    expect(rect.x, label).toBeGreaterThanOrEqual(0)
    expect(rect.right, label).toBeLessThanOrEqual(viewport.width)
    expect(rect.y, label).toBeGreaterThanOrEqual(topFloor)
    expect(rect.bottom, label).toBeLessThanOrEqual(bottom)
    expect(centerBoxes.filter((part) => overlaps(rect, part)), `${label} vs center`).toEqual([])
    expect(tileBoxes.filter((other) => overlaps(rect, other)), `${label} vs card`).toEqual([])
    tileBoxes.push(rect)
  }

  const metrics = await avatars.evaluateAll((cards) =>
    cards.map((card) => {
      const avatar = card.querySelector("span > div")
      const avatarRect = avatar?.getBoundingClientRect()
      const name = card.querySelector(":scope > * > span:last-child") as HTMLElement | null
      const nameStyle = name ? getComputedStyle(name) : null
      const range = document.createRange()
      if (name) range.selectNodeContents(name)
      const rects = name ? Array.from(range.getClientRects()) : []
      // Group text rects into visual lines by vertical midpoint.
      const lines: number[] = []
      for (const r of rects) {
        const mid = (r.top + r.bottom) / 2
        if (!lines.some((y) => Math.abs(y - mid) < 4)) lines.push(mid)
      }
      return {
        name: card.getAttribute("data-username") ?? "",
        moves: card.getAnimations().length > 0,
        avatarW: avatarRect?.width ?? 0,
        avatarH: avatarRect?.height ?? 0,
        fontSize: nameStyle ? parseFloat(nameStyle.fontSize) : 0,
        lineCount: lines.length,
        horizOverflow: name ? name.scrollWidth - name.clientWidth : 0,
      }
    }),
  )
  // Sizes of a picture of 1366 x 768.
  const scale = Math.min(viewport.width / 1366, viewport.height / 768)
  for (const m of metrics) {
    expect(m.moves, m.name).toBe(false)
    expect(m.avatarW / scale, m.name).toBeCloseTo(36, 0)
    expect(m.avatarH, m.name).toBeCloseTo(m.avatarW, 0)
    expect(m.fontSize / scale, m.name).toBeGreaterThanOrEqual(26)
    expect(m.lineCount, m.name).toBeLessThanOrEqual(2)
    expect(m.horizOverflow, m.name).toBeLessThanOrEqual(1)
  }

  if (screen === "host") {
    const kickButtons = await page.locator('[data-testid^="kick-btn-"]').all()
    expect(kickButtons).toHaveLength(visibleCount)
    for (const btn of kickButtons) {
      const rect = await box(btn)
      expect(rect.width).toBeGreaterThanOrEqual(44)
      expect(rect.height).toBeGreaterThanOrEqual(44)
    }
  }
}

for (const viewport of CLASS_VIEWPORTS) {
  for (const [screen, path] of [["host", HOST], ["beamer", BEAMER]] as const) {
    test(`class lobby (24, 30, 36, 42, 45) with and without teams fits ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
      test.setTimeout(120_000)
      if (screen === "host") await page.emulateMedia({ reducedMotion: "no-preference" })
      let first = true
      for (const withTeams of [false, true]) {
        for (const count of [24, 30, 36, 42, 45]) {
          const opts: PageOptions = { path, players: classPlayers(count, withTeams) }
          if (first) {
            await openPage(page, viewport, opts)
            first = false
          } else {
            await remountPage(page, opts)
          }
          await assertClassSideColumns(page, viewport, screen, count, withTeams)
          if (count === 24 || count === 36 || (count === 45 && !withTeams)) {
            await shoot(page, `class-lobby-${count}-${withTeams ? "teams-" : ""}${screen}-${sizeOf(viewport)}`)
          }
        }
      }
    })
  }
}

// Below 1280 px the centre is narrower, so that ordinary first names stay whole.
const firstNames = [
  "Maximilian", "Charlotte", "Mohammed", "Jonathan", "Alexander", "Lena", "Benjamin", "Katharina", "Leon", "Elisabeth",
  "Sebastian", "Valentina", "Noah", "Emma", "Christian", "Franziska", "Gabriel", "Annalena", "Matteo", "Seraina",
  "Frederik", "Johanna", "Dominic", "Magdalena", "Konstantin", "Mia", "Nathanael", "Theodora",
]
for (const viewport of [
  { width: 1024, height: 768 }, { width: 1024, height: 720 }, { width: 1080, height: 810 },
  { width: 1180, height: 820 }, { width: 1024, height: 1366 }, { width: 1279, height: 720 },
]) {
  for (const [screen, path] of [["host", HOST], ["beamer", BEAMER]] as const) {
    test(`class lobby keeps first names whole at ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
      let first = true
      for (const lang of ["de", "fr"]) {
        for (const [count, withTeams] of [[28, false], [36, true]] as const) {
          const roster = classPlayers(count, withTeams)
            .map((p, i) => ({ ...p, username: firstNames[i % firstNames.length]! }))
          const opts: PageOptions = { path, lang, players: roster }
          if (first) await openPage(page, viewport, opts)
          else await remountPage(page, opts)
          first = false
          await assertClassSideColumns(page, viewport, screen, count, withTeams, lang)
          await shoot(page, `class-lobby-vornamen-${count}-${lang}-${screen}-${sizeOf(viewport)}`)
          const broken = await page.locator('[data-testid^="roster-card-"] > * > span:last-child').evaluateAll((labels) =>
            labels.filter((label) => {
              const range = document.createRange()
              range.selectNodeContents(label)
              return new Set(Array.from(range.getClientRects(), (line) => Math.round(line.top))).size > 1
            }).map((label) => label.textContent),
          )
          expect(broken).toEqual([])
        }
      }
    })
  }
}

/** The lines of every name as the text holds them: a soft hyphen at the end of a line is drawn. */
const nameLines = (page: Page) => page.locator('[data-testid^="roster-card-"] > * > span:last-child').evaluateAll((labels) => labels.map((label) => {
  const text = label.firstChild as Text
  const range = document.createRange()
  const lines: string[] = []
  let top = -Infinity
  for (let i = 0; i < text.length; i += 1) {
    range.setStart(text, i)
    range.setEnd(text, i + 1)
    const rect = [...range.getClientRects()].pop()
    if (text.data[i] !== "\u00AD" && rect && rect.top > top + 4) { lines.push(""); top = rect.top }
    lines[lines.length - 1] += text.data[i]
  }
  return lines
}))

const fullNames = [
  "Luca Bernasconi", "Mia Hofstetter", "Noah Zimmermann", "Lea Schwarzenbacher", "Jo Wüthrich", "Anna-Lena Hofstetter",
  "Maximiliane Hofer", "Weihnachtswichtelina",
]
for (const [screen, path] of [["host", HOST], ["beamer", BEAMER]] as const) for (const viewport of [LAPTOP, FULL_HD]) {
  test(`class lobby keeps a surname whole that fits in a line at ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
    await openPage(page, viewport, { path, players: classPlayers(24).map((p, i) => ({ ...p, username: fullNames[i % fullNames.length]! })) })
    await assertClassSideColumns(page, viewport, screen, 24, false)
    await shoot(page, `class-lobby-nachnamen-${screen}-${sizeOf(viewport)}`)
    const read = Object.fromEntries((await nameLines(page)).map((lines) =>
      [lines.join("").replaceAll("\u00AD", ""), lines.map((line) => line.replace(/\u00AD(?=.)/g, "").trim())]))
    expect(Object.keys(read).sort()).toEqual([...fullNames].sort())
    expect(read["Luca Bernasconi"]).toEqual(["Luca", "Bernasconi"])
    expect(read["Mia Hofstetter"]).toEqual(["Mia", "Hofstetter"])
    expect(read["Anna-Lena Hofstetter"]).toEqual(["Anna-Lena", "Hofstetter"])
    // Wider than the card: a hyphen as before, and never a third line.
    for (const name of ["Noah Zimmermann", "Lea Schwarzenbacher", "Weihnachtswichtelina"]) {
      expect(read[name], name).toHaveLength(2)
      expect(read[name]![0], name).toMatch(/\u00AD$/)
    }
    for (const [name, lines] of Object.entries(read)) expect(lines.length, name).toBeLessThanOrEqual(2)
  })
}

// First names and surnames of up to 12 letters, then two that need a second line.
const singleNames = [
  "Maximilian", "Maximiliane", "Konstantinos", "Zimmermann", "Baumgartner", "Christopher", "Mohammed", "Wilhelmine",
  "Friederike", "Bartholomeus", "Schneeberger", "Hugentobler", "Leuenberger", "Elisabeth", "Sebastian", "Katharina",
  "Wüthrich", "Nathanael", "Weihnachtswichtelina", "Schwarzenbacherin",
]
for (const [screen, path, viewport] of [["host", HOST, LAPTOP], ["beamer", BEAMER, FULL_HD]] as const) {
  test(`floating cards keep single names whole and hyphenate long ones at ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
    for (const withTeams of [false, true]) {
      const roster = players(20).map((p, i) => ({ ...p, username: singleNames[i]!, ...(withTeams && { teamId: TEAMS[i % 4] }) }))
      await (withTeams ? remountPage(page, { path, players: roster }) : openPage(page, viewport, { path, players: roster }))
      await lobbyReady(page, 20)
      await shoot(page, `warteraum-einzelnamen${withTeams ? "-teams" : ""}-${screen}-${sizeOf(viewport)}`)
      expect(await lobbyFaults(page)).toEqual([])
      for (const [i, lines] of (await nameLines(page)).entries()) {
        expect(lines.join("").replaceAll("\u00AD", "")).toBe(singleNames[i])
        if (singleNames[i]!.length <= 12) expect(lines, singleNames[i]).toHaveLength(1)
        else {
          expect(lines, singleNames[i]).toHaveLength(2)
          expect(lines[0], singleNames[i]).toMatch(/\u00AD$/)
          for (const line of lines) expect(line.replaceAll("\u00AD", "").length, singleNames[i]).toBeGreaterThanOrEqual(3)
        }
      }
    }
  })
}

test("floating cards move a surname to the second line instead of breaking it", async ({ page }) => {
  const surnames = ["Nico Baumgartner", "Lena Schneeberger", "Anna Bartholomeus", "Mia Zimmermann"]
  await openPage(page, LAPTOP, { path: HOST, players: players(4).map((p, i) => ({ ...p, username: surnames[i]! })) })
  await lobbyReady(page, 4)
  await expect(page.locator('[data-testid^="roster-card-"] > * > span:last-child')).toHaveText(surnames, { useInnerText: false })
  const parts = await page.locator('[data-testid^="roster-card-"] > * > span:last-child').evaluateAll((labels) => labels.map((label) => {
    const text = label.firstChild as Text
    const range = document.createRange()
    range.setStart(text, text.data.indexOf(" ") + 1)
    range.setEnd(text, text.length)
    return new Set(Array.from(range.getClientRects(), ({ top }) => Math.round(top))).size
  }))
  expect(parts).toEqual([1, 1, 1, 1])
})

test("class lobby 45 players: host can reach and remove any player, then collapse", async ({ page }) => {
  await openPage(page, { width: 1280, height: 720 }, { path: HOST, players: classPlayers(45) })
  await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(41)
  await page.getByTestId("roster-overflow-btn").click()
  await expect(page.getByTestId("roster-collapse-btn")).toBeFocused()
  await expect(page.getByTestId("roster-collapse-btn")).toBeInViewport({ ratio: 1 })
  await shoot(page, "class-lobby-45-alle-host-1280x720")

  const allButtons = page.locator('[data-testid^="kick-btn-"]')
  await expect(allButtons).toHaveCount(45)
  const lastKick = page.getByTestId("kick-btn-player-44")
  await lastKick.scrollIntoViewIfNeeded()
  await expect(lastKick).toBeInViewport({ ratio: 1 })
  await lastKick.click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("Spielerin 45 Lorena")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()

  await page.getByTestId("roster-collapse-btn").click()
  await expect(allButtons).toHaveCount(41)
  await expect(page.getByTestId("roster-overflow-btn")).toBeFocused()
  await expect(page.getByTestId("roster-overflow-tile")).toContainText("+ 4")
})

test("class lobby keeps both sides level with an odd row and short names", async ({ page }) => {
  const roster = classPlayers(25).map((p, i) => ({ ...p, username: i % 3 ? p.username : "Jo" }))
  await openPage(page, LAPTOP, { path: BEAMER, players: roster })
  await assertClassSideColumns(page, LAPTOP, "beamer", 25, false)
  for (let i = 0; i < 24; i += 2) {
    const [left, right] = await Promise.all(
      [i, i + 1].map((n) => box(page.getByTestId(`roster-card-player-${n}`))),
    )
    expect(left!.y, `row of player ${i}`).toBeCloseTo(right!.y, 0)
  }
})

test("class lobby PIN does not shrink when the side columns become available", async ({ page }) => {
  test.setTimeout(120_000)
  const count = 24
  const players = classPlayers(count)
  const pin = page.getByTestId("game-pin")
  const fontSize = () => pin.evaluate(element => parseFloat(getComputedStyle(element).fontSize))
  const expectPinFits = async (label: string, qrLabel: string) => {
    const [first, last] = await pin.locator("span").all()
    expect((await box(first)).y).toBeCloseTo((await box(last)).y, 0)
    const pinBox = await box(pin)
    expect(overlaps(pinBox, await box(page.getByText(label, { exact: true })))).toBe(false)
    expect(overlaps(pinBox, await box(page.getByRole("button", { name: qrLabel })))).toBe(false)
  }
  await openPage(page, { width: 1024, height: 719 }, { path: HOST, players })
  let previous = await fontSize()

  for (const viewport of [
    { width: 1050, height: 720 },
    { width: 1100, height: 768 },
    { width: 1279, height: 768 },
    { width: 1280, height: 768 },
  ]) {
    await page.setViewportSize(viewport)
    await expect(page.locator("[data-side]")).toHaveCount(count)
    const current = await fontSize()
    expect.soft(current, sizeOf(viewport)).toBeGreaterThanOrEqual(previous)
    previous = current
    await assertClassSideColumns(page, viewport, "host", count, false)
    await expectPinFits(deGame.gamePinLabel, deGame.enlargeQr)
  }

  const tall = { width: 1024, height: 1200 }
  await openPage(page, tall, { path: HOST, players, lang: "fr" })
  await assertClassSideColumns(page, tall, "host", count, false, "fr")
  await expectPinFits(frGame.gamePinLabel, frGame.enlargeQr)
})

test("class lobby with unbalanced teams fits side columns on host and beamer", async ({ page }) => {
  const unbalanced = classPlayers(24).map((p, i) => ({ ...p, teamId: i < 16 ? "red" : "blue" }))
  const joinField = page.getByTestId("join-field")
  const expectLogoClearance = async () => {
    expect(await joinField.getByRole("heading", { level: 1 }).evaluate(el =>
      el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top,
    )).toBeGreaterThanOrEqual(16)
  }
  await openPage(page, LAPTOP, { path: HOST, players: unbalanced })
  await expect(page.getByTestId("teams-unbalanced-badge")).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId("balance-teams-btn")).toBeInViewport({ ratio: 1 })
  await assertClassSideColumns(page, LAPTOP, "host", 24, true)
  await expectLogoClearance()

  await remountPage(page, { path: BEAMER, players: unbalanced })
  await expect(page.getByTestId("teams-unbalanced-badge")).toBeInViewport({ ratio: 1 })
  await assertClassSideColumns(page, LAPTOP, "beamer", 24, true)
  await expectLogoClearance()
})

test("class lobby latches side columns at 21 and preserves places when players leave", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await openPage(page, LAPTOP, { path: HOST, players: classPlayers(20) })
  const avatars = page.locator('[data-testid^="roster-card-"]')
  await expect(avatars).toHaveCount(20)
  await expect(avatars.first()).not.toHaveAttribute("data-side")

  // The enlarged QR code stays open while the 21st player joins.
  await page.getByRole("button", { name: deGame.enlargeQr }).click()
  const dialog = await page.getByRole("alertdialog").elementHandle()
  const extra = classPlayers(21)[20]!
  await page.evaluate(
    ([event, payload]) => (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, payload),
    [EVENTS.MANAGER.NEW_PLAYER, extra] as const,
  )
  await expect(avatars).toHaveCount(21)
  expect(await dialog?.evaluate((el) => el.isConnected)).toBe(true)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await assertClassSideColumns(page, LAPTOP, "host", 21, false)

  // Drop back to 20: stays in side columns (no flicker back to floating slots).
  await page.evaluate(
    ([event, id]) => (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, id),
    [EVENTS.MANAGER.REMOVE_PLAYER, extra.id] as const,
  )
  await expect(avatars).toHaveCount(20)
  await assertClassSideColumns(page, LAPTOP, "host", 20, false)

  // Fresh 24-player lobby: removing player-4 leaves everyone else in their exact spot.
  await remountPage(page, { path: HOST, players: classPlayers(24) })
  const beforeBoxes = await Promise.all(
    Array.from({ length: 24 }, (_, i) => box(page.getByTestId(`roster-card-player-${i}`))),
  )
  await page.evaluate(
    ([event, id]) => (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, id),
    [EVENTS.MANAGER.REMOVE_PLAYER, "player-4"] as const,
  )
  await expect(avatars).toHaveCount(23)
  for (let i = 0; i < 24; i += 1) {
    if (i === 4) continue
    const after = await box(page.getByTestId(`roster-card-player-${i}`))
    expect(after.x, `player-${i} x`).toBeCloseTo(beforeBoxes[i]!.x, 1)
    expect(after.y, `player-${i} y`).toBeCloseTo(beforeBoxes[i]!.y, 1)
  }
  const replacement = { ...classPlayers(1)[0]!, id: "player-99", username: "Neu 99 Lorena" }
  await page.evaluate(
    ([event, payload]) => (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, payload),
    [EVENTS.MANAGER.NEW_PLAYER, replacement] as const,
  )
  await expect.poll(async () => (await box(page.getByTestId("roster-card-player-99"))).x).toBeCloseTo(
    beforeBoxes[4]!.x,
    1,
  )
  await expect.poll(async () => (await box(page.getByTestId("roster-card-player-99"))).y).toBeCloseTo(
    beforeBoxes[4]!.y,
    1,
  )
})

test("a lobby of 37 keeps its seventh row and its place when one connection is lost", async ({ page }) => {
  await openPage(page, LAPTOP, { path: HOST, players: classPlayers(37) })
  const first = page.getByTestId("roster-card-player-0")
  await assertClassSideColumns(page, LAPTOP, "host", 37, false)
  const before = await box(first)
  expect(await landscapeTop(page, LAPTOP)).toBe(LAPTOP.height)
  await page.evaluate(
    ([event, id]) => (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, id),
    [EVENTS.MANAGER.REMOVE_PLAYER, "player-20"] as const,
  )
  await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(36)
  expect((await box(first)).y).toBeCloseTo(before.y, 0)
  expect(await landscapeTop(page, LAPTOP)).toBe(LAPTOP.height)
})

test("class lobby keeps its share of the picture on a 4K beamer", async ({ page }) => {
  const card = page.getByTestId("roster-card-player-0")
  const widths: number[] = []
  for (const viewport of [FULL_HD, UHD]) {
    await page.evaluate(async () => {
      if (document.fullscreenElement) await document.exitFullscreen()
    })
    await openPage(page, viewport, { path: BEAMER, players: classPlayers(36) })
    await assertClassSideColumns(page, viewport, "beamer", 36, false)
    widths.push((await box(card)).width)
    await shoot(page, `class-lobby-36-beamer-${sizeOf(viewport)}`)
  }
  expect(widths[1]! / widths[0]!).toBeCloseTo(2, 1)
})

for (const viewport of [CLASS_VIEWPORTS[0]!, LAPTOP, FULL_HD]) {
  for (const [screen, path] of [["host", HOST], ["beamer", BEAMER]] as const) {
    test(`French class lobby fits ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
      await openPage(page, viewport, { path, lang: "fr", players: classPlayers(36, true, "Joueuse") })
      await assertClassSideColumns(page, viewport, screen, 36, true, "fr")
      await shoot(page, `class-lobby-36-fr-${screen}-${sizeOf(viewport)}`)
    })
  }
}

test("class lobby on a phone keeps the roster grid below the QR code", async ({ page }) => {
  const phone = PHONES[1]!
  await openPage(page, phone, { path: HOST, players: classPlayers(24) })
  await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(24)
  await expect(page.locator("[data-side]")).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await shoot(page, `class-lobby-24-host-${sizeOf(phone)}`)
})
