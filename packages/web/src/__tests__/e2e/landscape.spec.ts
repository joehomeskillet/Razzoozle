// Real-browser check of the Tagwerk landscape: the drawing fills its slot and nothing
// else, no rock shines through along a lit flank, and no text of the real pages stands on it.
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

// Tagwerk profile of the ranking scene, set on the slot: the test does not depend on the theme.
const SKY = [216, 232, 235]
const LIGHT = [255, 175, 91]
const TOKENS = {
  "--ink": "rgb(15 38 57)",
  "--sonne": "rgb(255 229 119)",
  "--schaum": "rgb(203 224 233)",
  "--licht": `rgb(${LIGHT.join(" ")})`,
  "--saum": "rgb(255 216 135)",
  "--schnee": "rgb(255 244 215)",
  "--fern": "rgb(122 172 190)",
  "--fels": "rgb(61 132 162)",
  "--grat": "rgb(26 78 113)",
  "--ufer": "rgb(12 49 73)",
  "--see": "rgb(45 147 160)",
  "--spiegel": "rgb(129 203 201)",
}

// The edge that ridge, rock and light share, and the columns in which the light is wide
// enough to be measured. Right of `beam` the light beam of the sky lies behind the edge.
const SURFACES = [
  { surface: "stage", width: 1366, height: 176, from: [1174, 21], to: [1264, 74], columns: [1180, 1250], beam: 1192 },
  { surface: "phone", width: 390, height: 214, from: [364, 66], to: [390, 86], columns: [368, 385], beam: 368 },
] as const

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
            import { Landscape } from "@razzoozle/web/components/Landscape"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
            import { Route as Shell } from "@razzoozle/web/pages/__root"
            import { Route as AuthLayout } from "@razzoozle/web/pages/(auth)/layout"
            import { Route as AuthIndex } from "@razzoozle/web/pages/(auth)/index"
            import { Route as ManagerLogin } from "@razzoozle/web/pages/(auth)/manager/index"
            import { Route as ManagerGame } from "@razzoozle/web/pages/party/manager/$gameId"
            import { Route as PlayerGame } from "@razzoozle/web/pages/party/$gameId"
            import "@fontsource-variable/rubik/wght.css"

            const slot = document.getElementById("slot")
            if (slot) createRoot(slot).render(h(Landscape, { surface: slot.dataset.surface }))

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
              createRoot(document.getElementById("root")).render(h(RouterProvider, {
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

for (const { surface, width, height, from, to, columns, beam } of SURFACES) {
  for (const deviceScaleFactor of [1, 2]) {
    test.describe(`${surface}, DPR ${deviceScaleFactor}`, () => {
      test.use({ viewport: { width, height }, deviceScaleFactor })

      test("renders_decorative_surface_geometry", async ({ page }) => {
        const style = Object.entries({
          ...TOKENS, width: `${width}px`, height: `${height}px`, background: `rgb(${SKY.join(" ")})`,
        }).map(([name, value]) => `${name}: ${value}`).join("; ")
        await page.setContent(
          `<!doctype html><html lang="de"><body><div id="slot" data-surface="${surface}" style="${style}"></div></body></html>`,
        )
        await page.addStyleTag({ content: fixture.css })
        await page.addScriptTag({ type: "module", content: fixture.js })
        const slot = page.locator("#slot")
        const drawing = slot.locator("svg")
        await expect(drawing).toBeVisible()

        // The drawing covers its slot exactly and stays out of the tab order.
        expect(await drawing.boundingBox()).toEqual({ x: 0, y: 0, width, height })
        expect(await drawing.evaluate((svg) => getComputedStyle(svg).position)).toBe("static")
        await page.keyboard.press("Tab")
        expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY")

        // Ridge and light overlap by one unit along their common edge.
        const middle = { x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 }
        const covers = (token: string, dy: number) =>
          drawing.locator(`path[fill="var(${token})"]`).last().evaluate(
            (path: SVGPathElement, point) => path.isPointInFill(point),
            { x: middle.x, y: middle.y + dy },
          )
        expect(await covers("--grat", 0.5)).toBe(true)
        expect(await covers("--grat", -0.5)).toBe(false)
        expect(await covers("--licht", 0.5)).toBe(true)
        expect(await covers("--licht", -1)).toBe(true)

        // A busy host can refuse the first capture after a cold browser start.
        let shot = ""
        await expect(async () => { shot = (await page.screenshot()).toString("base64") }).toPass({ timeout: 10_000 })
        const seam = await page.evaluate(
          async ({ shot, from, to, columns, dpr }) => {
            const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob())
            const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!
            context.drawImage(image, 0, 0)
            const slope = (to[1] - from[1]) / (to[0] - from[0])
            const pixels = []
            for (let column = columns[0] * dpr; column < columns[1] * dpr; column++) {
              const x = (column + 0.5) / dpr
              const row = Math.floor((from[1] + (x - from[0]) * slope) * dpr)
              for (const y of [row - 1, row]) {
                const [r, g, b] = context.getImageData(column, y, 1, 1).data
                pixels.push({ x, y: (y + 0.5) / dpr, rgb: [r, g, b] })
              }
            }
            return pixels
          },
          { shot, from, to, columns, dpr: deviceScaleFactor },
        )
        expect(seam).toHaveLength((columns[1] - columns[0]) * deviceScaleFactor * 2)
        // In front of the beam everything is light; in front of the sky only light and sky mix.
        const wrong = seam.filter(({ x, rgb }) =>
          x > beam
            ? rgb.some((value, channel) => Math.abs(value - LIGHT[channel]) > 2)
            : rgb[0] < SKY[0] - 2,
        )
        expect(wrong).toEqual([])
      })
    })
  }
}

// The left peak: its lit flank falls towards the sky. Above the horizon only light, light
// beam and sky may show along the edge, and all of them are bright red-wise; rock is not.
for (const { surface, width, height, from, to } of [
  { surface: "stage", width: 1366, height: 176, from: [309, 2], to: [392, 81] },
  { surface: "phone", width: 390, height: 214, from: [104, 4], to: [154, 100] },
] as const) {
  for (const deviceScaleFactor of [1, 2]) {
    test.describe(`left peak, ${surface}, DPR ${deviceScaleFactor}`, () => {
      test.use({ viewport: { width, height }, deviceScaleFactor })

      test("no rock shines through along the lit flank", async ({ page }) => {
        await openSlot(page, surface, "ranking", width, height)
        const shot = await capture(page)
        const dark = await page.evaluate(async ({ shot, from, to, dpr }) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob())
          const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!
          context.drawImage(image, 0, 0)
          const found = []
          // Further down the light is thinner than a pixel.
          for (let row = (from[1] + 4) * dpr; row < (to[1] - 8) * dpr; row++) {
            const y = (row + 0.5) / dpr
            const edge = from[0] + (y - from[1]) * (to[0] - from[0]) / (to[1] - from[1])
            for (let column = Math.floor(edge * dpr); column <= (edge + 2) * dpr; column++) {
              const [r] = context.getImageData(column, row, 1, 1).data
              if (r < 200) found.push([column / dpr, y, r])
            }
          }
          return found
        }, { shot, from, to, dpr: deviceScaleFactor })
        expect(dark).toEqual([])
      })
    })
  }
}

for (const [surface, width, full, low] of [["stage", 1366, 176, 95], ["phone", 390, 214, 139]] as const) {
  test(`a lower slot squeezes the ${surface} picture and keeps the peaks`, async ({ page }) => {
    await page.setViewportSize({ width, height: full })
    await openSlot(page, surface, "ranking", width, low)
    const snow = (await page.locator('#slot path[fill="var(--schnee)"]').first().boundingBox())!
    const share = snow.y / low
    expect(share).toBeGreaterThan(0)
    expect(share).toBeLessThan(0.03)
  })
}

test("the ship stays away from the waiting room and keeps its shape elsewhere", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 200 })
  for (const surface of ["stage", "phone"]) {
    await openSlot(page, surface, "lobby", 1366, 123)
    await expect(page.locator("#slot .landscape-ship")).toBeHidden()
  }
  for (const [scene, factor, x] of [["ranking", 0.54, 972], ["podium", 0.68, 1052]] as const) {
    await openSlot(page, "stage", scene, 1366, 176 * factor)
    const ship = (await page.locator("#slot .landscape-ship").boundingBox())!
    expect(ship.x).toBeCloseTo(x, 0)
    // 128 × 24 in the drawing.
    expect(ship.width / ship.height).toBeCloseTo(128 / 24, 0)
    expect(ship.y + ship.height).toBeLessThan(176 * factor)
  }
})

async function openSlot(page: Page, surface: string, scene: string, width: number, height: number) {
  const style = Object.entries({
    ...TOKENS, width: `${width}px`, height: `${height}px`, background: `rgb(${SKY.join(" ")})`,
  }).map(([name, value]) => `${name}: ${value}`).join("; ")
  await page.goto("about:blank")
  await page.setContent(
    `<!doctype html><html lang="de"><body><div data-scene="${scene}"><div id="slot" data-surface="${surface}" style="${style}"></div></div></body></html>`,
  )
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await expect(page.locator("#slot svg")).toBeVisible()
}

/** A busy host can refuse the first capture after a cold browser start. */
async function capture(page: Page) {
  let shot = ""
  await expect(async () => { shot = (await page.screenshot()).toString("base64") }).toPass({ timeout: 10_000 })
  return shot
}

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

/** The landscape stands still and announces its height. */
async function expectLandscape(page: Page, height: number) {
  await expect(landscape(page).locator("svg")).toBeVisible()
  await expect.poll(async () => Math.abs((await landscape(page).boundingBox())!.height - height)).toBeLessThanOrEqual(0.5)
  expect(await page.evaluate(() => parseFloat(document.documentElement.style.getPropertyValue("--landscape-h")))).toBeCloseTo(height, 0)
  expect(await landscape(page).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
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
    return opacity > 0.02 && bottom > top && right > left &&
      top < picture.bottom - 0.5 && bottom > picture.top + 0.5 && left < picture.right && right > picture.left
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
async function expectFree(page: Page, height: number) {
  await expectLandscape(page, height)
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

const PHONE_HEIGHTS = [[{ width: 390, height: 844 }, 214], [{ width: 375, height: 667 }, 133.8]] as const
const noLandscape = async (page: Page) => {
  await expect(landscape(page)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--landscape-h"))).toMatch(/^(0px)?$/)
}

for (const [viewport, height] of PHONE_HEIGHTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`PIN and name keep clear of the landscape at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/")
    await expect(page.getByTestId("pin-input")).toBeVisible()
    await expectFree(page, height)
    await shoot(page, `start-${size}`)
    await openPage(page, viewport, "/", { room: { klassen: false } })
    await expect(page.getByTestId("username-input")).toBeVisible()
    await expectFree(page, height)
    await shoot(page, `name-${size}`)

    await openPage(page, viewport, "/", { room: { klassen: false, requireIdentifier: true } })
    await expect(page.locator("#identifier")).toBeVisible()
    if (viewport.height === 667) await noLandscape(page)
    else await expectFree(page, height)
  })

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
      if (open) Object.defineProperty(viewport, "height", { configurable: true, value: window.innerHeight * 0.6 })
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
          await expect(page.locator(".landscape-ship")).toBeHidden()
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

for (const [viewport, height] of PHONE_HEIGHTS) {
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
    await expectFree(page, scale * 0.54)
    await shoot(page, `rangliste-${size}`)

    // The steps of the podium come up one after the other, from below.
    await expectFreeWhile(page, async () => {
      await show("FINISHED", { subject: "Geografie", top: people(3), endScreen: "full" })
      await expect(page.getByTestId("podium-winner-name")).toHaveCSS("opacity", "1", { timeout: 20_000 })
      await expectFree(page, scale * 0.68)
    })
    await shoot(page, `podest-${size}`)
  })
}
