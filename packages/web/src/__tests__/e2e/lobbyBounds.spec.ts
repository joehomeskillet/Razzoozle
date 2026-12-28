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
            import AlertDialog from "@razzoozle/web/components/AlertDialog"
            import { FlowerGardenScene } from "@razzoozle/web/experiences/flower-battle/FlowerGardenScene"
            import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
            import Wait from "@razzoozle/web/features/game/components/states/Wait"
            import { useDisplayTypeScale } from "@razzoozle/web/features/game/hooks/useDisplayTypeScale"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
            import { applyTheme } from "@razzoozle/web/features/theme/apply"
            import { useThemeStore } from "@razzoozle/web/features/theme/store"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
            import { Route as DisplayLayout } from "@razzoozle/web/pages/display/layout"
            import { Route as DisplayIndex } from "@razzoozle/web/pages/display/index"
            import { Route as DisplayPlay } from "@razzoozle/web/pages/display/play"
            import { Route as ManagerGame } from "@razzoozle/web/pages/party/manager/$gameId"

            const root = createRootRoute()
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
              wait: () => createElement(GameWrapper, { statusName: "WAIT" },
                createElement(Wait, { data: { text: "game:waitingForPlayers" } })),
              teams: () => createElement(GameWrapper, { statusName: "WAIT" },
                createElement(Wait, { data: { text: "game:waitingForPlayers", teamMode: true } })),
              leave: () => createElement(AlertDialog, {
                open: true, gameTheme: true, title: "Spiel verlassen?", description: "Du bist mitten im Spiel.",
                onConfirm: () => {},
              }),
            }
            let activeRoot = null
            window.renderPage = async ({ path, component, players = [], avatar, appTitle, colorPrimary, lang = "de", teams }) => {
              if (activeRoot) {
                activeRoot.unmount()
                activeRoot = null
                useManagerStore.getState().reset()
              }
              await i18n.changeLanguage(lang)
              await loadRouteTranslations("/party/manager")
              await loadRouteTranslations("/display/")
              if (appTitle || colorPrimary) {
                const theme = { ...useThemeStore.getState().theme, ...(appTitle && { appTitle }), ...(colorPrimary && { colorPrimary }) }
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

const lobbyParts = (page: Page, count: number) => ({
  pin: page.getByTestId("game-pin").locator("xpath=../.."),
  counter: page.getByText(`${deGame.playersJoined}${count}`).locator(".."),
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
        expect(rect.bottom, name).toBeLessThanOrEqual(viewport.height)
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

test("the empty host lobby fits a laptop without scrolling", async ({ page }) => {
  await openPage(page, LAPTOP, { path: HOST })
  await expect(page.getByRole("heading", { name: deGame.waitingForPlayers })).toBeVisible()
  await shoot(page, "lobby-leer-1366x768")
  const scroller = page.locator("div[aria-disabled=false]")
  expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
})

for (const viewport of [{ width: 1280, height: 720 }, LAPTOP]) {
  test(`host lobby shows two unobstructed name lines in every floating slot at ${sizeOf(viewport)}`, async ({ page }) => {
    const roster = players(20).map((player, i) => ({ ...player, username: `Spielerin ${i + 1} Maximiliane` }))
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
    await expect(counts.locator(":scope > span")).toHaveText(TEAMS.map((team) => `${deGame.teams[team]}: 5`))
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
    await page.getByRole("button", { name: deManager.satellite.title }).click()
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

for (const viewport of PHONES) {
  test(`all four teams are in view before scrolling at ${sizeOf(viewport)}`, async ({ page }) => {
    await openPage(page, viewport, { component: "teams" })
    const done = page.getByTestId("answer-actions")
    await expect(done).toBeInViewport({ ratio: 1 })
    await shoot(page, `teamwahl-${sizeOf(viewport)}`)
    const teams = page.getByRole("group", { name: deGame.teams.pick }).getByRole("button")
    await expect(teams).toHaveCount(4)
    for (const team of await teams.all()) {
      await expect(team).toBeInViewport({ ratio: 1 })
      expect(overlaps(await box(team), await box(done))).toBe(false)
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
  name, members: [], hp: 0, shield: 0, effects: ["sunbeam"], growthStage: 10, sunPoints: 3,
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
          mode: "flowerBattle", phase: "question",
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

      // Timer and answer count stand on this line, the cards stay below it.
      const hudLine = await page.getByTestId("flower-battle-presenter-hud").evaluate((el) => {
        const probe = document.createElement("i")
        probe.style.cssText = "position:absolute;bottom:var(--experience-safe-bottom-pad)"
        el.append(probe)
        const { bottom } = probe.getBoundingClientRect()
        probe.remove()
        return bottom
      })
      for (const card of await cards.all()) expect((await box(card)).y).toBeGreaterThanOrEqual(hudLine)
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
    // The letters stand in the middle, without the spacing after the last one.
    const spacing = await code.evaluate((el) => parseFloat(getComputedStyle(el).letterSpacing))
    expect(Math.abs(text.x - card.x - (card.right - (text.right - spacing)))).toBeLessThan(2)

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
      await expect(address).not.toBeInViewport({ ratio: 1 })
      await scroller.focus()
      await page.keyboard.press("End")
      await expect(address).toBeInViewport({ ratio: 1 })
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
    expect(seen[0]!.scrim).toMatch(/\/ 0\.4\)|, 0\.4\)/)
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

for (const viewport of PHONES) {
  test(`avatar choice is one card without the waiting status at ${sizeOf(viewport)}`, async ({ page }) => {
    await openPage(page, viewport, { component: "wait", avatar: "dicebear:fun:x" })
    const preview = page.getByRole("button", { name: deGame.avatar.previewSelected })
    const waiting = page.getByRole("heading", { name: deGame.waitingRoom.joined })
    await expect(preview).toBeVisible()
    const selected = preview.getByRole("img", { name: "Lena" })
    await expect(selected).toBeVisible()
    const avatar = await selected.getAttribute("src")
    await shoot(page, `avatar-${sizeOf(viewport)}`)
    await expect(waiting).toBeHidden()

    // From the preview outwards, exactly one ancestor looks like a card.
    const cards = await preview.evaluate((el) => {
      const probe = document.createElement("i")
      probe.style.borderRadius = "var(--radius-theme)"
      document.body.append(probe)
      const radius = getComputedStyle(probe).borderRadius
      probe.remove()
      const found: boolean[] = []
      const room = el.closest("[data-testid=waiting-room]")
      for (let node = el.parentElement; node && node !== room; node = node.parentElement) {
        const style = getComputedStyle(node)
        // Tailwind composes shadows from transparent layers: only a visible one counts.
        const shadow = /rgba?\((?!0, 0, 0, 0\))/.test(style.boxShadow)
        if (style.borderTopWidth !== "0px" || shadow) found.push(style.borderRadius === radius)
      }
      return found
    })
    expect(cards).toEqual([true])

    await page.getByRole("button", { name: deGame.avatar.done }).click()
    await expect(waiting).toBeVisible()
    const chosen = page.getByTestId("waiting-room").getByRole("img", { name: "Lena" })
    await expect(chosen).toHaveAttribute("src", avatar!)
    expect((await box(chosen)).width).toBe(80)
    await expect(page.getByRole("button", { name: deGame.avatar.change })).toBeVisible()
    await shoot(page, `warten-${sizeOf(viewport)}`)
  })
}

const classPlayers = (count: number, withTeams = false, prefix = "Spielerin") =>
  Array.from({ length: count }, (_, i) => ({
    id: `player-${i}`,
    clientId: `client-${i}`,
    username: `${prefix} ${i + 1} Maximiliane`,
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
  const visibleCount = count > 36 ? 35 : count
  const avatars = page.locator('[data-testid^="roster-card-"]')
  await expect(avatars).toHaveCount(visibleCount)

  const qr = page.getByTestId("join-qr")
  const counter = page.getByText(`${game.playersJoined}${count}`).locator("..")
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
  if (count > 36) {
    await expect(overflowTile).toBeVisible()
    await expect(overflowTile).toContainText(`+ ${count - 35}`)
    tileLocators.push(overflowTile)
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
    expect(rect.bottom, label).toBeLessThanOrEqual(viewport.height)
    expect(centerBoxes.filter((part) => overlaps(rect, part)), `${label} vs center`).toEqual([])
    expect(tileBoxes.filter((other) => overlaps(rect, other)), `${label} vs card`).toEqual([])
    tileBoxes.push(rect)
  }

  const metrics = await avatars.evaluateAll((cards) =>
    cards.map((card) => {
      const avatar = card.querySelector("span > div")
      const avatarRect = avatar?.getBoundingClientRect()
      const name = card.querySelector("span:last-child") as HTMLElement | null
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
  const scale = viewport.width >= 3840 ? 2 : 1
  for (const m of metrics) {
    expect(m.moves, m.name).toBe(false)
    expect(m.avatarW, m.name).toBeGreaterThanOrEqual(40 * scale - 0.5)
    expect(m.avatarW, m.name).toBeLessThanOrEqual(48 * scale + 0.5)
    expect(m.avatarH, m.name).toBeCloseTo(m.avatarW, 0)
    expect(m.fontSize, m.name).toBeGreaterThanOrEqual(14 * scale - 0.1)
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
    test(`class lobby (24, 30, 36, 45) with and without teams fits ${sizeOf(viewport)} on ${screen}`, async ({ page }) => {
      if (screen === "host") await page.emulateMedia({ reducedMotion: "no-preference" })
      let first = true
      for (const withTeams of [false, true]) {
        for (const count of [24, 30, 36, 45]) {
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
          const broken = await page.locator('[data-testid^="roster-card-"] span:last-child').evaluateAll((labels) =>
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

test("class lobby 45 players: host can reach and remove any player, then collapse", async ({ page }) => {
  await openPage(page, { width: 1280, height: 720 }, { path: HOST, players: classPlayers(45) })
  await expect(page.locator('[data-testid^="roster-card-"]')).toHaveCount(35)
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
  await expect(dialog).toContainText("Spielerin 45 Maximiliane")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()

  await page.getByTestId("roster-collapse-btn").click()
  await expect(allButtons).toHaveCount(35)
  await expect(page.getByTestId("roster-overflow-btn")).toBeFocused()
  await expect(page.getByTestId("roster-overflow-tile")).toContainText("+ 10")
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

test("class lobby unbalanced teams keeps host roster grid and fits beamer side columns", async ({ page }) => {
  const unbalanced = classPlayers(24).map((p, i) => ({ ...p, teamId: i < 16 ? "red" : "blue" }))
  await openPage(page, LAPTOP, { path: HOST, players: unbalanced })
  await expect(page.getByTestId("teams-unbalanced-badge")).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId("balance-teams-btn")).toBeInViewport({ ratio: 1 })
  const avatars = page.locator('[data-testid^="roster-card-"]')
  await expect(avatars).toHaveCount(24)
  await avatars.last().scrollIntoViewIfNeeded()
  await expect(avatars.last()).toBeInViewport({ ratio: 1 })

  await remountPage(page, { path: BEAMER, players: unbalanced })
  await expect(page.getByTestId("teams-unbalanced-badge")).toBeInViewport({ ratio: 1 })
  await assertClassSideColumns(page, LAPTOP, "beamer", 24, true)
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
  const replacement = { ...classPlayers(1)[0]!, id: "player-99", username: "Neu 99 Maximiliane" }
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
