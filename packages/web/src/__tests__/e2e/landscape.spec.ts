// Real-browser check of Raz and Zoo at the lower edge: whole and never stretched, clear of
// every text and control of the real pages, and moved only by the index of the focused field.
// Run from the repository root:
// playwright test -c packages/web/src/__tests__/e2e/playwright.config.ts landscape
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const ENTRY = "landscape-fixture"
const SOCKET = "landscape-socket"
const FIXTURE_URL = "https://landscape.invalid/"

const fixture = { js: "", css: "" }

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
            const noop = () => {}
            const errors = new Set()
            const emit = (event) => {
              if (event === "player:join") queueMicrotask(() => {
                errors.forEach(callback => callback("errors:game.notFound"))
              })
            }
            const socket = { id: "socket-0", connected: true, sendBuffer: [], emit, on: noop, off: noop, timeout: () => ({ emit: noop }) }
            export const socketClient = socket
            export const SocketProvider = ({ children }) => children
            export const getClientId = () => "client-0"
            export const useSocket = () => ({ socket, isConnected: true, clientId: "client-0", connect: noop })
            export function useEvent(event, callback) {
              useEffect(() => {
                if (event !== "game:errorMessage") return
                errors.add(callback)
                return () => errors.delete(callback)
              }, [event, callback])
            }
            export const useClockSync = noop
          `
          if (id !== `\0${ENTRY}`) return
          return `
            import "@razzoozle/web/index.css"
            import { createElement as h } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
            import { useThemeStore } from "@razzoozle/web/features/theme/store"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
            import { Route as Shell } from "@razzoozle/web/pages/__root"
            import { Route as AuthLayout } from "@razzoozle/web/pages/(auth)/layout"
            import { Route as AuthIndex } from "@razzoozle/web/pages/(auth)/index"
            import { Route as ManagerLogin } from "@razzoozle/web/pages/(auth)/manager/index"
            import { Route as ManagerGame } from "@razzoozle/web/pages/party/manager/$gameId"
            import { Route as PlayerGame } from "@razzoozle/web/pages/party/$gameId"
            import "@fontsource-variable/rubik/wght.css"

            const auth = AuthLayout.update({ id: "/(auth)", getParentRoute: () => Shell })
            const routeTree = Shell.addChildren([
              auth.addChildren([
                AuthIndex.update({ id: "/", path: "/", getParentRoute: () => auth }),
                ManagerLogin.update({ id: "/manager", path: "/manager", getParentRoute: () => auth }),
              ]),
              ManagerGame.update({ id: "/party/manager/$gameId", path: "/party/manager/$gameId", getParentRoute: () => Shell }),
              PlayerGame.update({ id: "/party/$gameId", path: "/party/$gameId", getParentRoute: () => Shell }),
            ])
            window.showStatus = (name, data) => useManagerStore.getState().setStatus(name, data)
            window.renderPage = async (path, { room, host, player, language = "de" }) => {
              if (player) usePlayerStore.setState({ gameId: "game-1", ...player })
              if (room) usePlayerStore.getState().join("game-1", room)
              if (host) useManagerStore.setState({ gameId: "game-1", inviteCode: "123450", players: [], ...host })
              await i18n.changeLanguage(language)
              await loadRouteTranslations(path)
              const router = createRouter({ history: createMemoryHistory({ initialEntries: [path] }), routeTree })
              window.goTo = (to) => router.navigate({ to })
              createRoot(document.getElementById("root")).render(h(RouterProvider, { router }))
              await document.fonts.ready
            }
            // The room accepts the PIN, then the name.
            window.showPlayer = (status) => usePlayerStore.setState({ status })
            window.setCharacters = (characterMode) => useThemeStore.setState(({ theme }) => ({ theme: { ...theme, characterMode } }))
            window.acceptPin = () => usePlayerStore.getState().join("game-1", { klassen: false })
            window.enterGame = async (state) => {
              usePlayerStore.setState({ gameId: "game-1", ...state })
              await loadRouteTranslations("/party/game-1")
              await window.goTo("/party/game-1")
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

interface PageState {
  language?: string
  room?: { klassen: boolean; requireIdentifier?: boolean; roster?: object[] }
  host?: { status: { name: string; data: object }; players?: object[] }
  player?: { status: { name: string; data: object }; player: object }
}

async function openPage(page: Page, viewport: { width: number; height: number }, path: string, state: PageState = {}) {
  await page.setViewportSize(viewport)
  await page.route(`${FIXTURE_URL}**`, (route) => route.request().url() === FIXTURE_URL
    ? route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"></head><body class="font-display"><div id="root"></div></body></html>',
      })
    : route.fulfill({ status: 404 }))
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderPage" in window)
  await page.evaluate(([target, state]) =>
    (window as unknown as { renderPage: (_: string, __: unknown) => Promise<void> }).renderPage(target, state),
  [path, state] as const)
}

const landscape = (page: Page) => page.locator(".landscape")

async function shoot(page: Page, name: string) {
  const dir = process.env.LANDSCAPE_SHOTS_DIR
  if (!dir) return
  // Let the view come to rest for the picture.
  await page.waitForTimeout(1500)
  await page.screenshot({ path: join(dir, `${name}.png`) })
}

/** Raz and Zoo stand still and the page leaves their place free. */
async function expectLandscape(page: Page, height: number, place = height) {
  await expect(landscape(page).locator("svg").first()).toBeVisible()
  await expect.poll(async () => Math.abs((await landscape(page).boundingBox())!.height - height)).toBeLessThanOrEqual(0.5)
  expect(await page.evaluate(() => parseFloat(document.documentElement.style.getPropertyValue("--landscape-h")))).toBeCloseTo(place, 0)
  await expect.poll(() => landscape(page).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
}

/** Runs in the page: the texts and controls that reach into the picture, or only what the eye can see of them. */
function touching(seen: boolean) {
  const picture = document.querySelector(".landscape")?.getBoundingClientRect()
  if (!picture) return []
  const cuts = (rect: DOMRect, element: Element) => {
    if (rect.width <= 1 || rect.height <= 1) return false
    let { top, bottom, left, right } = rect
    let opacity = 1
    for (let node: Element | null = seen ? element : null; node; node = node.parentElement) {
      const style = getComputedStyle(node)
      opacity *= Number(style.opacity)
      if (style.overflow === "visible" || node === document.body) continue
      const box = node.getBoundingClientRect()
      top = Math.max(top, box.top)
      bottom = Math.min(bottom, box.bottom)
      left = Math.max(left, box.left)
      right = Math.min(right, box.right)
    }
    const bounds = element.closest('[data-testid="join-field"]')
      ? [...document.querySelectorAll(".landscape svg")].map(el => el.getBoundingClientRect())
      : [picture]
    return opacity > 0.02 && bottom > top && right > left && bounds.some(box =>
      top < box.bottom - 0.5 && bottom > box.top + 0.5 && left < box.right && right > box.left)
  }
  const found: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const { parentElement: parent, textContent } = walker.currentNode
    if (!textContent!.trim() || parent!.closest(".sr-only, script, style, title") || !parent!.checkVisibility()) continue
    const range = document.createRange()
    range.selectNodeContents(walker.currentNode)
    if ([...range.getClientRects()].some((rect) => cuts(rect, parent!))) found.push(textContent!.trim())
  }
  for (const control of document.querySelectorAll<HTMLElement>("input, button, a[href]")) {
    if (control.checkVisibility() && !control.classList.contains("sr-only") && cuts(control.getBoundingClientRect(), control)) {
      found.push(`${control.tagName} ${control.textContent || control.getAttribute("aria-label")}`)
    }
  }
  return found
}

/** Neither text nor control touches it once the page has come to rest. */
async function expectFree(page: Page, height: number, place = height) {
  await expectLandscape(page, height, place)
  await expect.poll(() => page.evaluate(touching, false)).toEqual([])
}

/** Looks at every frame while `act` brings in a view, and until all of its parts have come to rest. */
async function expectFreeWhile(page: Page, act: () => Promise<void>) {
  await page.addScriptTag({ content: `
    window.watched = { frames: 0, found: new Set() }
    const touching = ${touching}
    const look = () => {
      if (!window.watched) return
      window.watched.frames += 1
      touching(true).forEach((name) => window.watched.found.add(name))
      requestAnimationFrame(look)
    }
    look()
  ` })
  await act()
  const watched = await page.evaluate(() => {
    const view = window as unknown as { watched?: { frames: number; found: Set<string> } }
    const { frames, found } = view.watched!
    delete view.watched
    return { frames, found: [...found] }
  })
  expect(watched.found).toEqual([])
  expect(watched.frames).toBeGreaterThan(10)
}

const TABLET = { width: 768, height: 1024 }
const PHONE_HEIGHTS = [
  [{ width: 390, height: 844 }, 214], [{ width: 375, height: 667 }, 133.8], [{ width: 440, height: 956 }, 241.5],
] as const
const UPRIGHT_HEIGHTS = [...PHONE_HEIGHTS, [TABLET, 153.6]] as const
const noLandscape = async (page: Page) => {
  await expect(landscape(page)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--landscape-h"))).toMatch(/^(0px)?$/)
}

for (const [viewport, height] of UPRIGHT_HEIGHTS) {
  const size = `${viewport.width}x${viewport.height}`
  // On the tablet the form keeps the middle, the pair stands in the empty corners.
  const place = viewport === TABLET ? 0 : height

  test(`PIN and name keep clear of the landscape at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/")
    await expect(page.getByTestId("pin-input")).toBeVisible()
    await expectFree(page, height, place)
    await shoot(page, `start-${size}`)
    await openPage(page, viewport, "/", { room: { klassen: false } })
    await expect(page.getByTestId("username-input")).toBeVisible()
    await expectFree(page, height, place)
    await shoot(page, `name-${size}`)

    await openPage(page, viewport, "/", { room: { klassen: false, requireIdentifier: true } })
    await expect(page.locator("#identifier")).toBeVisible()
    if (viewport.height === 667) await noLandscape(page)
    else await expectFree(page, height, place)
  })
}

for (const [viewport] of PHONE_HEIGHTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`errors, the open keyboard, a long class list and the login have no landscape at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/")
    await expect(landscape(page)).toHaveCount(1)
    await page.getByTestId("pin-input-digit-0").pressSequentially("123456")
    await expect(page.getByRole("alert")).toBeVisible()
    await noLandscape(page)
    await shoot(page, `start-fehler-${size}`)
    await page.getByTestId("pin-input-digit-0").pressSequentially("1")
    await expect(page.getByRole("alert")).toHaveCount(0)
    await expect(landscape(page)).toHaveCount(1)

    // The keyboard of an iPhone covers the page: only the visual viewport gets smaller.
    const keyboard = (open: boolean) => page.evaluate((open) => {
      const viewport = window.visualViewport!
      if (open) Object.defineProperty(viewport, "height", { configurable: true, value: Math.min(window.innerHeight * 0.6, 520) })
      else delete (viewport as { height?: number }).height
      viewport.dispatchEvent(new Event("resize"))
    }, open)
    await expect(page.getByTestId("pin-input").locator("input:focus")).toHaveCount(1)
    await keyboard(true)
    expect(await page.evaluate(() => window.innerHeight)).toBe(viewport.height)
    await expect(page.locator(".entry[data-compact]")).toBeVisible()
    await noLandscape(page)
    await keyboard(false)
    await expect(page.locator(".entry:not([data-compact])")).toBeVisible()
    await expect(landscape(page)).toHaveCount(1)

    const roster = Array.from({ length: 20 }, (_, i) => ({ studentId: i, displayName: `Kind ${i + 1}`, alreadyJoined: false }))
    await openPage(page, viewport, "/", { room: { klassen: true, roster } })
    await expect(page.getByRole("option").first()).toBeVisible()
    await noLandscape(page)

    await openPage(page, viewport, "/manager")
    await expect(page.getByTestId("login-submit")).toBeVisible()
    await noLandscape(page)
    await shoot(page, `anmeldung-${size}`)
  })
}

test("an upright tablet keeps the pair with an error and at the sign-in, but not behind its keyboard", async ({ page }) => {
  await openPage(page, TABLET, "/")
  await page.getByTestId("pin-input-digit-0").pressSequentially("123456")
  await expect(page.getByRole("alert")).toBeVisible()
  await expectFree(page, 153.6, 0)
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, "height", { configurable: true, value: 717 })
    window.visualViewport!.dispatchEvent(new Event("resize"))
  })
  await noLandscape(page)
  await openPage(page, TABLET, "/manager")
  await expect(page.getByTestId("login-submit")).toBeVisible()
  await expectFree(page, 153.6, 0)
})

const ENTRIES = [
  { name: "start", path: "/", action: "pin-input-digit-0" },
  { name: "name", path: "/", action: "join-submit", room: { klassen: false, requireIdentifier: true } },
  { name: "anmeldung", path: "/manager", action: "login-submit" },
]
const scrolls = (page: Page) => page.locator(".entry").evaluate((el) => el.scrollHeight > el.clientHeight)

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  const size = `${viewport.width}x${viewport.height}`
  const height = viewport.width * 0.1289 * 0.7

  for (const { name, path, action, room } of ENTRIES) {
    test(`the wide entry stands clear above the landscape: ${name} at ${size}`, async ({ page }) => {
      test.setTimeout(120_000)
      for (const language of ["de", "en", "es", "fr", "it", "zh"]) {
        await openPage(page, viewport, path, { language, room })
        await expect(page.getByTestId(action)).toBeVisible()
        await expectFree(page, height)
        expect(await scrolls(page), language).toBe(false)
        if (language === "de") {
          const [picture, footer] = [await landscape(page).boundingBox(), await page.locator(".entry footer").boundingBox()]
          expect(Math.abs(picture!.y + picture!.height - footer!.y)).toBeLessThanOrEqual(1)
          await shoot(page, `${name}-${size}`)
        }
        if (name === "start") await page.getByTestId(action).pressSequentially("123456")
        else await page.getByTestId(action).click()
        await expect(page.getByRole("alert")).toBeVisible()
        await expectFree(page, height)
        expect(await scrolls(page), `${language}, error`).toBe(false)
        if (language === "de") await shoot(page, `${name}-fehler-${size}`)
      }
    })
  }
}

// The smallest windows with a landscape: with it or, where it does not fit, without it.
for (const viewport of [{ width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
  test(`the entry never scrolls nor touches the landscape at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    test.setTimeout(120_000)
    for (const { name, path, action, room } of ENTRIES) {
      for (const language of ["de", "fr"]) {
        await openPage(page, viewport, path, { language, room })
        if (name === "start") await page.getByTestId(action).pressSequentially("123456")
        else await page.getByTestId(action).click()
        await expect(page.getByRole("alert")).toBeVisible()
        await expect.poll(() => page.evaluate(touching, false)).toEqual([])
        expect(await scrolls(page), `${path}, ${language}`).toBe(false)
      }
    }
  })
}

test("the wide entry drops the landscape where the form needs its place", async ({ page }) => {
  const roster = Array.from({ length: 20 }, (_, i) => ({ studentId: i, displayName: `Kind ${i + 1}`, alreadyJoined: false }))
  await openPage(page, { width: 1366, height: 768 }, "/", { room: { klassen: true, roster } })
  await expect(page.getByRole("option").first()).toBeVisible()
  await noLandscape(page)
  await openPage(page, { width: 1366, height: 719 }, "/manager")
  await expect(page.getByTestId("login-submit")).toBeVisible()
  await noLandscape(page)
})

for (const [viewport, height] of UPRIGHT_HEIGHTS) {
  test(`the landscape of the phone's waiting room stands on the lower edge at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await openPage(page, viewport, "/party/game-1", { player: {
      player: { username: "Lena", points: 0 }, status: { name: "WAIT", data: { text: "game:waitingForPlayers" } },
    } })
    await expect(page.getByTestId("waiting-room")).toBeVisible()
    await expectLandscape(page, height)
    const picture = (await landscape(page).boundingBox())!
    expect(Math.abs(picture.y + picture.height - viewport.height)).toBeLessThanOrEqual(1)
    await shoot(page, `warten-${viewport.width}x${viewport.height}`)
    // The open avatar choice needs the whole screen.
    await page.getByRole("button", { name: "Avatar ändern", exact: true }).click()
    await expect(page.getByRole("button", { name: "Fertig", exact: true })).toBeVisible()
    await noLandscape(page)
  })
}

const people = (count: number) => Array.from({ length: count }, (_, i) => ({
  id: `player-${i}`, clientId: `client-${i}`, username: `Kind ${i + 1}`, points: 900 - i * 100, streak: 0, rank: i + 1, connected: true,
}))

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`the host's stage keeps clear of the landscape at ${size}`, async ({ page }) => {
    const scale = viewport.width * 0.1289
    await openPage(page, viewport, "/party/manager/game-1", { host: {
      players: people(3), status: { name: "SHOW_ROOM", data: { text: "game:waitingForPlayers", inviteCode: "123450" } },
    } })
    await expect(page.getByTestId("game-pin")).toBeVisible()
    await shoot(page, `warteraum-${size}`)
    await expectFree(page, scale * 0.7)

    const show = (name: string, data: object) => page.evaluate(([name, data]) =>
      (window as unknown as { showStatus: (_: string, __: object) => void }).showStatus(name, data), [name, data] as const)
    await show("SHOW_QUESTION", { question: "Wie heisst die Bundesstadt?", cooldown: 60 })
    await expect(page.getByText("Wie heisst die Bundesstadt?")).toBeVisible()
    await noLandscape(page)
    await shoot(page, `frage-${size}`)

    await show("SHOW_LEADERBOARD", { leaderboard: people(3), oldLeaderboard: people(3) })
    await expect(page.getByTestId("leaderboard-table")).toBeVisible()
    await noLandscape(page)
    await shoot(page, `rangliste-${size}`)

    // The steps of the podium come up one after the other, from below.
    await expectFreeWhile(page, async () => {
      await show("FINISHED", { subject: "Geografie", top: people(3), endScreen: "full" })
      await expect(page.getByTestId("podium-winner-name")).toHaveCSS("opacity", "1", { timeout: 20_000 })
      await noLandscape(page)
      // Its own figures look out from behind the steps; podiumBounds keeps them off the words.
      await expect(page.getByTestId("podium-figures").locator("svg")).toHaveCount(2)
      await expect(page.getByTestId("podium-figures").locator("svg").first()).toBeVisible()
    })
    await shoot(page, `podest-${size}`)
  })
}

/** The figures as they are painted: the edges of the picture, the shape of an eye and the scale in x and y. */
const paintedFigures = (page: Page) => landscape(page).locator("svg").evaluateAll((svgs) => svgs.map((svg) => {
  const shapes = [...svg.querySelectorAll("path, circle")].map((shape) => shape.getBoundingClientRect())
  const eye = svg.querySelector("circle")!.getBoundingClientRect()
  const { a, d } = (svg as SVGSVGElement).getScreenCTM()!
  return {
    left: Math.min(...shapes.map((shape) => shape.left)),
    right: Math.max(...shapes.map((shape) => shape.right)),
    top: Math.min(...shapes.map((shape) => shape.top)),
    bottom: Math.max(...shapes.map((shape) => shape.bottom)),
    round: eye.width / eye.height,
    even: a / d,
  }
}))

/** Smallest distance in px between a painted figure and a text or control. */
const clearance = (page: Page) => page.evaluate(() => {
  const figures = [...document.querySelectorAll(".landscape svg > path, .landscape svg > g")].map((el) => el.getBoundingClientRect())
  const controls = [...document.querySelectorAll<HTMLElement>("input, button, a[href], h1, h2, p, [data-testid=game-pin], [data-testid=join-qr]")]
    .filter((el) => el.checkVisibility() && !el.closest(".sr-only") && el.getBoundingClientRect().width > 1)
  return Math.min(...controls.flatMap((el) => {
    const box = el.getBoundingClientRect()
    return figures.map((figure) => Math.hypot(
      Math.max(0, box.left - figure.right, figure.left - box.right),
      Math.max(0, box.top - figure.bottom, figure.top - box.bottom),
    ))
  }))
})

const SEVEN = [
  [375, 667], [390, 844], [440, 956], [768, 1024], [1366, 768], [1920, 1080], [2560, 1440],
] as const

for (const [width, height] of SEVEN) {
  const phone = width / height < 0.6
  const lobby = { status: { name: "WAIT", data: { text: "game:waitingForPlayers" } }, player: { username: "Lena", points: 0 } }
  const room = { status: { name: "SHOW_ROOM", data: { text: "game:waitingForPlayers", inviteCode: "123450" } }, players: people(6) }

  test(`Raz and Zoo are whole, unstretched and clear of everything at ${width}x${height}`, async ({ page }) => {
    const views: [name: string, path: string, ready: string, state: PageState][] = [
      ["pin", "/", "pin-input", {}],
      ["name", "/", "username-input", { room: { klassen: false } }],
      width < height
        ? ["warten", "/party/game-1", "waiting-room", { player: lobby }]
        : ["warteraum", "/party/manager/game-1", "game-pin", { host: room }],
    ]
    for (const [name, path, ready, state] of views) {
      await openPage(page, { width, height }, path, state)
      await expect(page.getByTestId(ready)).toBeVisible()
      await expect(landscape(page).locator("svg")).toHaveCount(phone ? 1 : 2)
      await expect.poll(() => landscape(page).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
      const slot = (await landscape(page).boundingBox())!
      const figures = await paintedFigures(page)
      for (const figure of figures) {
        expect(figure.even, `${name}: scale`).toBeCloseTo(1, 3)
        expect(figure.round, `${name}: eye`).toBeCloseTo(1, 2)
        expect(figure.left, name).toBeGreaterThanOrEqual(0)
        expect(figure.right, name).toBeLessThanOrEqual(width)
        expect(figure.top, name).toBeGreaterThanOrEqual(slot.y)
        expect(figure.bottom, name).toBeLessThanOrEqual(slot.y + slot.height)
      }
      if (!phone) {
        const [raz, zoo] = figures
        // About 4 % from the edges, and large enough for the last row.
        expect(raz!.left / width, name).toBeGreaterThan(0.035)
        expect(raz!.left / width, name).toBeLessThan(0.05)
        expect(1 - zoo!.right / width, name).toBeGreaterThan(0.035)
        expect(1 - zoo!.right / width, name).toBeLessThan(0.05)
        expect(raz!.right, name).toBeLessThan(zoo!.left)
        expect((raz!.bottom - raz!.top) / height, name).toBeGreaterThan(0.13)
      }
      await expect.poll(() => clearance(page), name).toBeGreaterThanOrEqual(8)
      expect(await page.evaluate(touching, false), name).toEqual([])
      await shoot(page, `figuren-${name}-${width}x${height}`)
    }
  })
}

/** Degrees the pupils of the figures are turned by, once they rest. */
const gaze = (page: Page) => landscape(page).locator(".figure-gaze").evaluateAll(async (eyes) => {
  await Promise.all(eyes.flatMap((eye) => eye.getAnimations()).map((animation) => animation.finished))
  return [...new Set(eyes.map((eye) => {
    const { a, b } = new DOMMatrix(getComputedStyle(eye).transform)
    return Math.round(Math.atan2(b, a) * 1800 / Math.PI) / 10
  }))]
})
const pageGaze = (page: Page) => page.evaluate(() => document.documentElement.style.getPropertyValue("--gaze"))

for (const viewport of [TABLET, { width: 1366, height: 768 }]) {
  test(`the eyes follow the index of the PIN field in three steps at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await openPage(page, viewport, "/")
    await expect(landscape(page).locator(".figure-gaze")).toHaveCount(4)
    await expect(landscape(page).locator(".figure-gaze").first()).toHaveCSS("transition-duration", "0.24s")
    await expect(landscape(page).locator(".figure-gaze").first()).toHaveCSS("transition-delay", "0.06s")
    for (const [digit, turn] of [[0, -25], [1, -25], [2, 0], [3, 0], [4, 25], [5, 25]] as const) {
      await page.getByTestId(`pin-input-digit-${digit}`).focus()
      expect(await gaze(page), `field ${digit + 1}`).toEqual([turn])
      // The logo keeps its own way, one step per field.
      const pupil = page.locator(".entry-brand .pupil").first()
      await expect(pupil).toHaveCSS("transform", `matrix(1, 0, 0, 1, ${digit * 3 - 7.5}, 6)`)
    }

    // The same fields with other digits: nothing outside of the form knows them.
    const outside = async (digits: string) => {
      await openPage(page, viewport, "/")
      await page.getByTestId("pin-input-digit-0").pressSequentially(digits)
      await expect(page.getByTestId("pin-input-digit-5")).toBeFocused()
      await gaze(page)
      return page.evaluate(() => [
        ...[...document.documentElement.attributes].map(({ name, value }) => `${name}=${value}`),
        document.querySelector(".landscape")!.outerHTML,
      ].join("\n"))
    }
    const first = await outside("11111")
    expect(await outside("98765")).toBe(first)
    expect(first).not.toContain("11111")

    // Accepted: back to the middle, once, and nothing stays behind.
    await page.evaluate("window.acceptPin()")
    await expect(page.getByTestId("username-input")).toBeVisible()
    expect(await pageGaze(page)).toBe("")
    expect(await gaze(page)).toEqual([0])
  })
}

test("the pupils stay in the eye and go less than half of their way", async ({ page }) => {
  await openPage(page, { width: 1366, height: 768 }, "/")
  // In units of the drawing: the eye has a radius of 35, a pupil goes 15 at most, the iris 73 % of it.
  const eyes = async (digit: number) => {
    await page.getByTestId(`pin-input-digit-${digit}`).focus()
    await gaze(page)
    return landscape(page).locator(".figure-gaze").evaluateAll((groups) => groups.map((group) => {
      const scale = group.closest("svg")!.getScreenCTM()!.a
      const middle = (el: Element) => {
        const box = el.getBoundingClientRect()
        return [(box.x + box.width / 2) / scale, (box.y + box.height / 2) / scale] as const
      }
      const eye = middle(group.previousElementSibling!)
      return [...group.children].map((part) => { const [x, y] = middle(part); return [x - eye[0], y - eye[1]] as const })
    }))
  }
  const [left, middle, right] = [await eyes(0), await eyes(2), await eyes(5)]
  middle.forEach((parts, eye) => parts.forEach((rest, part) => {
    const share = part === 0 ? 0.73 : 1
    for (const place of [left, middle, right]) {
      const [x, y] = place[eye]![part]!
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(15 * share + 0.1)
      expect(Math.hypot(x - rest[0], y - rest[1])).toBeLessThanOrEqual(7.5 * share)
    }
    // Left is left and right is right on the screen, for both figures.
    expect(right[eye]![part]![0]).toBeGreaterThan(rest[0])
    expect(left[eye]![part]![0]).toBeLessThan(rest[0])
  }))
})

/** Every painted line of text and every control: where it stands and how large it is. */
const layout = (page: Page) => page.evaluate(() => {
  const found: string[] = []
  const note = (name: string, { x, y, width, height }: DOMRect) =>
    found.push(`${name} ${[x, y, width, height].map((value) => value.toFixed(1)).join(" ")}`)
  const walker = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const { textContent, parentElement } = walker.currentNode
    if (!textContent!.trim() || !parentElement!.checkVisibility()) continue
    const range = document.createRange()
    range.selectNodeContents(walker.currentNode)
    for (const rect of range.getClientRects()) note(textContent!.trim(), rect)
  }
  for (const control of document.querySelectorAll("#root :is(input, button, a[href], .entry-brand)")) {
    note(control.tagName, control.getBoundingClientRect())
  }
  for (const field of document.querySelectorAll(".entry, .phone-board-fields, .phone-board-fields > *")) {
    found.push(`${field.className} rolls ${field.scrollHeight - field.clientHeight}`)
  }
  return found
})

// The phone client of 10.3 is frozen: Raz and Zoo come and go, everything else stays.
for (const [width, height] of [[375, 667], [390, 844], [440, 956], [768, 1024], [844, 390]] as const) {
  test(`nothing on a phone moves with Raz and Zoo at ${width}x${height}`, async ({ page }) => {
    const self = { username: "Lena", points: 0 }
    const wait = (text: string, more = {}) => ({ player: { player: self, status: { name: "WAIT", data: { text, ...more } } } })
    const views: [name: string, path: string, ready: string, state: PageState][] = [
      ["PIN", "/", '[data-testid="pin-input"]', {}],
      ["name", "/", '[data-testid="username-input"]', { room: { klassen: false } }],
      ["waiting room", "/party/game-1", '[data-testid="waiting-room"]', wait("game:waitingForPlayers")],
      ["own team", "/party/game-1", ".phone-board-band", {
        player: { player: { ...self, teamId: "red" }, status: { name: "WAIT", data: { text: "game:waitingForPlayers", teamMode: true, teamAssignment: "auto", teamRoster: [{ username: "Noah", teamId: "red" }, { username: "Mia", teamId: "red" }] } } },
      }],
      ["after the answer", "/party/game-1", ".phone-board", wait("game:waitingForAnswers")],
      ["pause", "/party/game-1", ".phone-board", { player: { player: self, status: { name: "PAUSED", data: {} } } }],
    ]
    for (const [name, path, ready, state] of views) {
      await openPage(page, { width, height }, path, state)
      await expect(page.locator(ready)).toBeVisible()
      const figures = landscape(page).locator("svg")
      const set = (mode: string) => page.evaluate((mode) =>
        (window as unknown as { setCharacters: (_: string) => void }).setCharacters(mode), mode)
      await set("full")
      if (height > 576) await expect(figures.first(), name).toBeVisible()
      const shown = await layout(page)
      expect(shown.length, name).toBeGreaterThan(3)
      await set("off")
      await expect(figures, name).toHaveCount(0)
      expect(await layout(page), name).toEqual(shown)
    }
  })
}

test("nobody looks at the password", async ({ page }) => {
  await openPage(page, { width: 1366, height: 768 }, "/manager")
  const eyes = landscape(page).locator(".figure-gaze")
  await expect(eyes).toHaveCount(4)
  for (const field of ["login-username", "login-password"]) {
    await page.getByTestId(field).pressSequentially("geheim")
    expect(await pageGaze(page)).toBe("")
    expect(await gaze(page)).toEqual([0])
  }
  // The pupils rest in the middle of the eye.
  expect(await eyes.locator("circle").evaluateAll((circles) => circles.map((circle) => circle.getAttribute("cx")))).toEqual(Array(8).fill("0"))
})

test("the eyes jump and nothing comes up with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openPage(page, { width: 1366, height: 768 }, "/")
  await page.getByTestId("pin-input-digit-5").focus()
  await expect(landscape(page).locator(".figure-gaze").first()).toHaveCSS("transition-duration", "0s")
  expect(await gaze(page)).toEqual([25])
})

for (const [viewport, figures] of [[{ width: 390, height: 844 }, 1], [TABLET, 2]] as const) {
  test(`both come up once when the game is entered at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    const waiting = { player: { username: "Lena", points: 0 }, status: { name: "WAIT", data: { text: "game:waitingForPlayers" } } }
    const enter = async (motion: "no-preference" | "reduce", calm = false) => {
      await page.emulateMedia({ reducedMotion: motion })
      await openPage(page, viewport, "/")
      await expect(landscape(page).locator("svg")).toHaveCount(figures)
      await page.evaluate(([state, calm]) => {
        const view = window as unknown as { rises: number; enterGame: (_: unknown) => Promise<void> }
        view.rises = 0
        document.addEventListener("animationstart", ({ animationName }) => { if (animationName === "figure-rise") view.rises += 1 })
        if (calm) document.documentElement.dataset.motion = "calm"
        return view.enterGame(state)
      }, [waiting, calm] as const)
      await expect(page.getByTestId("waiting-room")).toBeVisible()
      await expect(landscape(page).locator("svg")).toHaveCount(figures)
    }
    const rises = () => page.evaluate(() => (window as unknown as { rises: number }).rises)

    await enter("no-preference")
    await expect.poll(rises).toBe(figures)
    await expect(landscape(page).locator("svg").first()).toHaveCSS("animation-duration", "0.32s")
    await expectLandscape(page, viewport === TABLET ? 153.6 : 214)
    // A question sends them away. They are simply back afterwards.
    const show = (status: object) => page.evaluate((status) =>
      (window as unknown as { showPlayer: (_: object) => void }).showPlayer(status), status)
    await show({ name: "SHOW_QUESTION", data: { question: "Wie heisst die Bundesstadt?", cooldown: 60 } })
    await noLandscape(page)
    await show(waiting.status)
    await expect(landscape(page).locator("svg")).toHaveCount(figures)
    await expect(landscape(page)).not.toHaveAttribute("data-rise", /.*/)
    expect(await rises()).toBe(figures)

    for (const [motion, calm] of [["reduce", false], ["no-preference", true]] as const) {
      await enter(motion, calm)
      await expectLandscape(page, viewport === TABLET ? 153.6 : 214)
      expect(await rises(), `${motion}, calm ${calm}`).toBe(0)
    }

    // Loaded inside the game: a reload or a new connection, not an entry.
    await openPage(page, viewport, "/party/game-1", { player: waiting })
    await expect(landscape(page).locator("svg")).toHaveCount(figures)
    await expect(landscape(page)).not.toHaveAttribute("data-rise", /.*/)
  })
}
