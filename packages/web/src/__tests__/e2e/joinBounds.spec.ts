// Real-browser geometry and contrast of the pages before and after a game: PIN
// entry, class and name join, trophies, the shared result page and the skip link
// of the page shell (A02 to A08, G25, G26, E21). The real routes run in a memory
// router, so no server is needed.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts joinBounds
// Set JOIN_SHOTS_DIR to keep the screenshots.
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { EVENTS } from "../../../../common/src/constants"
import { measure } from "./fixtures/kontrast"
import deCommon from "../../locales/de/common.json" with { type: "json" }
import deGame from "../../locales/de/game.json" with { type: "json" }
import deJoin from "../../locales/de/join.json" with { type: "json" }
import deSubmit from "../../locales/de/submit.json" with { type: "json" }
import frCommon from "../../locales/fr/common.json" with { type: "json" }
import frGame from "../../locales/fr/game.json" with { type: "json" }
import frJoin from "../../locales/fr/join.json" with { type: "json" }
import enCommon from "../../locales/en/common.json" with { type: "json" }
import esCommon from "../../locales/es/common.json" with { type: "json" }
import itCommon from "../../locales/it/common.json" with { type: "json" }
import zhCommon from "../../locales/zh/common.json" with { type: "json" }

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://join-fixture.invalid/"
const ENTRY = "join-bounds-fixture"
const SOCKET = "join-bounds-socket"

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
            import { useEffect, useSyncExternalStore } from "react"
            const handlers = new Map()
            const noop = () => {}
            const connection = new Set()
            const subscribe = (listener) => { connection.add(listener); return () => connection.delete(listener) }
            window.emissions = []
            const socket = { connected: true, emit: (...args) => window.emissions.push(args), on: noop, off: noop, onAny: noop, offAny: noop, timeout: () => ({ emit: noop }) }
            window.setConnected = (connected) => {
              socket.connected = connected
              connection.forEach((listener) => listener())
              window.receive(connected ? "connect" : "disconnect")
            }
            export const socketClient = socket
            export const getClientId = () => "client-0"
            export const useSocket = () => ({
              socket, isConnected: useSyncExternalStore(subscribe, () => socket.connected), clientId: "client-0", connect: noop,
            })
            export function useEvent(event, callback) {
              useEffect(() => {
                const listeners = handlers.get(event) ?? new Set()
                listeners.add(callback)
                handlers.set(event, listeners)
                return () => listeners.delete(callback)
              }, [event, callback])
            }
            export const useClockSync = noop
            export const SocketProvider = ({ children }) => children
            window.receive = (event, payload) =>
              [...(handlers.get(event) ?? [])].map((callback) => callback(payload)).length
          `
          if (id !== `\0${ENTRY}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
            import { Route as Shell } from "@razzoozle/web/pages/__root"
            import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
            import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
            import { Route as AuthLayout } from "@razzoozle/web/pages/(auth)/layout"
            import { Route as AuthIndex } from "@razzoozle/web/pages/(auth)/index"
            import { Route as DisplayPlay } from "@razzoozle/web/pages/display/play"
            import { Route as Trophies } from "@razzoozle/web/pages/trophies/index"
            import { Route as Shared } from "@razzoozle/web/pages/r/$id"
            import { Route as Submit } from "@razzoozle/web/pages/submit/index"
            import { Route as ManagerLogin } from "@razzoozle/web/pages/(auth)/manager/index"
            import { Route as PlayerGame } from "@razzoozle/web/pages/party/$gameId"
            import { Route as Solo } from "@razzoozle/web/pages/quizz/$id/solo"
            import { applyTheme } from "@razzoozle/web/features/theme/apply"
            import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
            import QuizzEditorShell from "@razzoozle/web/features/quizz/components/QuizzEditorShell"
            import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
            import i18n from "@razzoozle/web/i18n"

            window.saveAnswer = () => useAnswerStore.getState().setAnswerSaved("game-1")
            window.applyWhiteAnswerText = () => applyTheme({ ...DEFAULT_THEME, answerTextColor: "white" })
            window.changeLanguage = (language) => i18n.changeLanguage(language)
            window.gameCopyReady = () => i18n.hasResourceBundle(i18n.language, "game")
            window.holdGameCopy = () => {
              const backend = i18n.services.backendConnector.backend
              const read = backend.read.bind(backend)
              const ready = new Promise((resolve) => { window.releaseGameCopy = resolve })
              backend.read = (language, namespace, callback) => {
                if (namespace === "game") {
                  window.requestedGameCopy = true
                  void ready.then(() => read(language, namespace, callback))
                } else read(language, namespace, callback)
              }
            }
            const page = (route, path) => route.update({ id: path, path, getParentRoute: () => Shell })
            const auth = AuthLayout.update({ id: "/(auth)", getParentRoute: () => Shell })
            const routeTree = Shell.addChildren([
              auth.addChildren([
                AuthIndex.update({ id: "/", path: "/", getParentRoute: () => auth }),
                ManagerLogin.update({ id: "/manager", path: "/manager", getParentRoute: () => auth }),
              ]),
              page(DisplayPlay, "/display/play"),
              page(Trophies, "/trophies/"),
              page(Shared, "/r/$id"),
              page(Submit, "/submit/"),
              page(PlayerGame, "/party/$gameId"),
              page(Solo, "/quizz/$id/solo"),
            ])
            window.renderEditor = async () => {
              await i18n.changeLanguage("fr")
              const path = "/manager/quizz"
              const editor = createRoute({
                getParentRoute: () => Shell,
                path,
                component: () => createElement(QuizzEditorProvider, null, createElement(QuizzEditorShell)),
              })
              const router = createRouter({
                history: createMemoryHistory({ initialEntries: [path] }),
                routeTree: Shell.addChildren([editor]),
              })
              createRoot(document.getElementById("root")).render(createElement(RouterProvider, { router }))
              await document.fonts.ready
            }
            window.renderPage = async (path, room, language) => {
              if (room) usePlayerStore.getState().join("game-1", room)
              await i18n.changeLanguage(language)
              const router = createRouter({ history: createMemoryHistory({ initialEntries: [path] }), routeTree })
              createRoot(document.getElementById("root")).render(createElement(RouterProvider, { router }))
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

const PHONES = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 440, height: 956 },
]
const VIEWPORTS = [
  ...PHONES,
  { width: 820, height: 1180 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]
const TOUCH = 44
const EMOJI_SET = [..."🐱🐶🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮"].map((emoji, i) => ({ emoji, label: `Tier ${i + 1}` }))

interface Room {
  klassen: boolean
  requireIdentifier?: boolean
  roster?: { studentId: number; displayName: string; alreadyJoined: boolean }[]
}

async function openPage(
  page: Page,
  viewport: { width: number; height: number },
  path: string,
  achievements: Record<string, number> = {},
  room?: Room,
  language = "de",
) {
  await page.setViewportSize(viewport)
  await page.route(`${FIXTURE_URL}**`, (route) => {
    const url = route.request().url()
    if (url === `${FIXTURE_URL}api/emoji-pin-set`) return route.fulfill({ json: EMOJI_SET })
    if (url === `${FIXTURE_URL}api/quizz/long/solo`) {
      return route.fulfill({ json: { subject: "Winterlandschaften und Berufsbildungszusammenarbeit: Flüsse, Seen, Pässe", studyAllowed: true, questions: [{ type: "choice", question: "Frage?", answers: ["Ja", "Nein"], time: 60, cooldown: 1 }] } })
    }
    if (url === `${FIXTURE_URL}api/quizz/learn/solo`) {
      return route.fulfill({ json: { subject: "Schweizer Geografie: Flüsse, Seen, Pässe und Berge", studyAllowed: true, questions: [{ type: "choice", question: "Frage?", answers: ["Ja", "Nein"], time: 60, cooldown: 1 }] } })
    }
    return url === FIXTURE_URL
      ? route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="${language}"><head><meta name="viewport" content="width=device-width"></head><body class="font-display touch-none overscroll-none"><div id="root"></div></body></html>`,
        })
      : route.fulfill({ status: 404 })
  })
  await page.goto(FIXTURE_URL)
  await page.evaluate(
    (counts) => localStorage.setItem("rahoot_achievements", JSON.stringify(counts)),
    achievements,
  )
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderPage" in window)
  await page.evaluate(
    ([target, state, locale]) =>
      (window as unknown as { renderPage: (_: string, __: unknown, ___: string) => Promise<void> }).renderPage(target, state, locale),
    [path, room, language] as const,
  )
}

const shoot = async (page: Page, name: string) => {
  const dir = process.env.JOIN_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`) })
}

for (const viewport of [PHONES[1], VIEWPORTS[3], VIEWPORTS[4]]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`entry action labels are centred at ${size}`, async ({ page }) => {
    for (const language of ["de", "fr"]) {
      for (const [path, id] of [["/", "join-submit"], ["/manager", "login-submit"]]) {
        await openPage(page, viewport, path, {}, undefined, language)
        const action = page.getByTestId(id)
        await expect(action).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        await shoot(page, `pk6-${id}-${language}-${size}`)
        const { offset, height } = await action.evaluate(el => {
          const range = document.createRange()
          range.selectNode(document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!)
          const text = range.getBoundingClientRect()
          const button = el.getBoundingClientRect()
          return { offset: text.x + text.width / 2 - button.x - button.width / 2, height: button.height }
        })
        expect.soft(Math.abs(offset)).toBeLessThanOrEqual(1)
        expect.soft(height).toBeGreaterThanOrEqual(TOUCH)
      }
    }
  })
}

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox()
  if (!rect) throw new Error(`Not rendered: ${locator}`)
  return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height }
}

/** Contrast as painted: every ancestor's background and opacity takes part. */
const contrast = (locator: Locator, kind: "text" | "outline" | "placeholder" = "text") =>
  locator.evaluate((el, kind) => {
    type Rgba = [number, number, number, number]
    const canvas = document.createElement("canvas")
    canvas.height = 1
    canvas.width = 1
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) throw new Error("No canvas")
    const parse = (color: string): Rgba => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const over = (top: Rgba, below: Rgba, opacity = 1): Rgba => {
      const a = top[3] * opacity
      return [0, 1, 2].map((i) => top[i] * a + below[i] * (1 - a)).concat(1) as Rgba
    }
    const chain: Element[] = []
    for (let node: Element | null = el; node; node = node.parentElement) chain.unshift(node)
    const paint = (index: number, below: Rgba): { fill: Rgba; text: Rgba } => {
      const style = getComputedStyle(chain[index])
      const isTarget = index === chain.length - 1
      // An offset outline is painted against the background behind the link.
      const fill = kind === "outline" && isTarget ? below : over(parse(style.backgroundColor), below)
      const inner = isTarget
        ? { fill, text: over(parse(kind === "outline"
            ? style.outlineColor
            : kind === "placeholder" ? getComputedStyle(el, "::placeholder").color : style.color), fill) }
        : paint(index + 1, fill)
      const opacity = Number(style.opacity)
      return { fill: over(inner.fill, below, opacity), text: over(inner.text, below, opacity) }
    }
    const field = getComputedStyle(document.documentElement).getPropertyValue("--color-field-cream")
    const { fill, text } = paint(0, parse(field))
    const luminance = (color: Rgba) =>
      [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const c = color[i] / 255
        return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      }, 0)
    const [light, dark] = [luminance(fill), luminance(text)].sort((a, b) => b - a)
    return (light + 0.05) / (dark + 0.05)
  }, kind)

const versionLink = (page: Page) => page.getByRole("link", { name: /Razzoozle - v/ })

/** The version link stays below the scroll area, at the top and at the end. */
async function expectFreeVersionLink(page: Page) {
  const link = versionLink(page)
  const scroller = link.locator(
    'xpath=preceding-sibling::*[1]/descendant-or-self::*[contains(concat(" ", @class, " "), " overflow-y-auto ")][1]',
  )
  await expect(scroller).toHaveCSS("overflow-y", "auto")
  for (const place of ["top", "end"]) {
    await scroller.evaluate((el, end) => el.scrollTo(0, end ? el.scrollHeight : 0), place === "end")
    const area = await box(scroller)
    const rect = await box(link)
    expect(rect.y, `link at the ${place}`).toBeGreaterThanOrEqual(area.bottom)
    expect(rect.height).toBeGreaterThanOrEqual(TOUCH)
    expect(rect.bottom).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0)
  }
  await scroller.evaluate((el) => el.scrollTo(0, 0))
  return scroller
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`PIN fields and links are touch targets at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/")
    const digits = page.getByTestId("pin-input").getByRole("textbox")
    await expect(digits).toHaveCount(6)
    await shoot(page, `start-${size}`)
    const targets = [
      ...(await digits.all()),
      page.getByRole("link", { name: deJoin.achievements.gallery.title }),
      versionLink(page),
    ]
    for (const target of targets) {
      const rect = await box(target)
      expect(rect.width).toBeGreaterThanOrEqual(TOUCH)
      expect(rect.height).toBeGreaterThanOrEqual(TOUCH)
    }
    await expect(digits.first()).toHaveCSS("font-variant-numeric", "tabular-nums slashed-zero")
  })

  test(`trophies are readable and free of the version link at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/trophies")
    const back = page.getByRole("link", { name: deCommon.back })
    const heading = page.getByRole("heading", { name: deJoin.achievements.gallery.title, level: 2 })
    await expect(heading).toBeVisible()
    await shoot(page, `trophaeen-gesperrt-${size}`)
    expect((await box(back)).height).toBeGreaterThanOrEqual(TOUCH)
    expect((await box(heading)).x).toBe((await box(back)).x)

    const { name, desc } = deGame.achievements.first_correct
    const cards = page.getByLabel(`, ${deGame.locked}`)
    await expect(cards).toHaveCount(14)
    await expect(cards.first()).toContainText(name)
    await expect(cards.first()).toContainText(desc)
    for (const text of await cards.locator('p, [role="img"] + span').all()) {
      expect(await contrast(text), (await text.textContent()) ?? "").toBeGreaterThanOrEqual(4.5)
      expect(await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12)
      expect(await text.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
    }
    await expectFreeVersionLink(page)
  })
}

test("PIN row stays inside the card on a 320 px phone", async ({ page }) => {
  await openPage(page, { width: 320, height: 568 }, "/")
  const row = page.getByTestId("pin-input")
  const card = await box(row.locator(".."))
  const last = await box(row.getByRole("textbox").last())
  expect(last.right).toBeLessThan(card.right)
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test("display PIN fields keep their size while filling", async ({ page }) => {
  await openPage(page, { width: 1366, height: 768 }, "/display/play")
  const digits = page.getByTestId("display-pin-input").getByRole("textbox")
  await expect(digits).toHaveCount(6)
  for (const state of ["empty", "filled"]) {
    if (state === "filled") {
      await digits.first().click()
      await page.keyboard.type("100200")
      await expect(digits.last()).toHaveValue("0")
    }
    for (const digit of await digits.all()) {
      const rect = await box(digit)
      expect(rect.width, state).toBeGreaterThanOrEqual(TOUCH)
      expect(rect.height, state).toBeGreaterThanOrEqual(TOUCH)
    }
  }
})

test("the unlock count is readable on every tier with white answer text", async ({ page }) => {
  await openPage(page, PHONES[1], "/trophies", {
    first_correct: 1,
    speed_demon: 2,
    first_responder: 3,
    perfect_game: 10,
  })
  await page.evaluate(() =>
    (window as unknown as { applyWhiteAnswerText: () => void }).applyWhiteAnswerText(),
  )
  for (const count of ["×1", "×2", "×3", "×10"]) {
    const badge = page.getByText(count, { exact: true })
    expect(await contrast(badge), count).toBeGreaterThanOrEqual(4.5)
    const card = badge.locator("..")
    const disc = card.getByRole("img")
    const surface = await card.evaluate((el) => getComputedStyle(el).backgroundColor)
    await expect(disc).not.toHaveCSS("background-color", surface)
    expect((await box(disc.locator("svg"))).width).toBeGreaterThanOrEqual(40)
  }
  await shoot(page, "trophaeen-erreicht-390x844")
})

const names = [
  "Maximiliane Schnyder",
  "Weihnachtswichtelina",
  "Jo",
  ...Array.from({ length: 7 }, (_, i) => `Spielerin ${i + 4}`),
]
const sharedResult = {
  id: "share-1",
  subject: "Winterlandschaften und Berufsbildungszusammenarbeit",
  date: "2026-12-25T10:00:00.000Z",
  players: names.map((username, i) => ({ username, points: 12_580 - i * 488, rank: i + 1 })),
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`shared result shows title, winners and rows at ${size}`, async ({ page }) => {
    await openPage(page, viewport, "/r/share-1")
    await expect
      .poll(() =>
        page.evaluate(
          ([event, data]) =>
            (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, data),
          [EVENTS.RESULTS.SHARED_DATA, sharedResult] as const,
        ),
      )
      .toBe(1)
    const title = page.getByRole("heading", { name: sharedResult.subject })
    await expect(title).toBeVisible()
    await expect.soft(page.getByText("10.", { exact: true })).toHaveCSS(
      "font-variant-numeric",
      "tabular-nums slashed-zero",
    )
    await expect.soft(page.getByText("10140", { exact: true })).toHaveCSS(
      "font-variant-numeric",
      "tabular-nums slashed-zero",
    )
    await shoot(page, `ergebnis-${size}`)

    // Range rects are the painted lines; a box alone hides overflowing words.
    const lines = await title.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return [...range.getClientRects()].map(({ left, right }) => ({ left, right }))
    })
    for (const line of lines) {
      expect(line.left).toBeGreaterThanOrEqual(0)
      expect(line.right).toBeLessThanOrEqual(viewport.width)
    }

    const winners = names.slice(0, 3).map((name) => page.locator("p").getByText(name, { exact: true }).first())
    for (const winner of winners) {
      const lineHeight = await winner.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight))
      const rect = await box(winner)
      expect(rect.height).toBeGreaterThanOrEqual(lineHeight)
      expect(await winner.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
      expect(rect.bottom).toBeLessThanOrEqual((await box(winner.locator("xpath=following-sibling::*[1]"))).y)
    }
    expect((await box(winners[0].locator("../.."))).height).toBeGreaterThanOrEqual(288)

    const row = page.getByText(names[3], { exact: true }).locator("xpath=ancestor::*[contains(., '11116')][1]")
    const style = (locator: Locator) =>
      locator.evaluate((el) => {
        const { backgroundColor, boxShadow } = getComputedStyle(el)
        return { backgroundColor, boxShadow }
      })
    expect(await style(row)).toEqual({ backgroundColor: "rgb(255, 255, 255)", boxShadow: "none" })
    expect((await style(winners[0].locator("xpath=following-sibling::*[1]"))).backgroundColor).not.toBe("rgb(255, 255, 255)")

    const scroller = await expectFreeVersionLink(page)
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight / 3))
    await shoot(page, `ergebnis-gescrollt-${size}`)
  })
}

const LONG_NAME = "Alexandrine Wüthrich-Montgomery"
const classRoom: Room = {
  klassen: true,
  roster: [LONG_NAME, "Anna", "Bruno", "Chiara"].map((displayName, i) => ({
    studentId: i + 1,
    displayName,
    alreadyJoined: false,
  })),
}

const openJoin = (page: Page, room: Room, viewport = PHONES[0], language = "de") =>
  openPage(page, viewport, "/", {}, room, language)

const overflow = (locator: Locator) => locator.evaluate((el) => el.scrollWidth - el.clientWidth)

for (const viewport of PHONES) {
  const size = `${viewport.width}x${viewport.height}`
  test(`the chosen class name is readable in full at ${size}`, async ({ page }) => {
    await openJoin(page, classRoom, viewport, "fr")
    const option = page.getByRole("option", { name: LONG_NAME })
    expect(await overflow(option.getByText(LONG_NAME, { exact: true }))).toBeLessThanOrEqual(0)
    await shoot(page, `klasse-liste-${size}`)
    const list = page.getByRole("listbox")
    const active = page.getByRole("option", { name: "Anna" })
    const idleFill = await active.evaluate((el) => getComputedStyle(el).backgroundColor)
    await list.focus()
    await list.press("ArrowDown")
    await expect(list).toHaveAttribute("aria-activedescendant", await active.evaluate((el) => el.id))
    await option.hover()
    await expect(option).not.toHaveCSS("background-color", idleFill)
    await expect(active).toHaveCSS("background-color", await option.evaluate((el) => getComputedStyle(el).backgroundColor))
    await expect(active).toHaveCSS("outline-style", "solid")
    await expect(active).toHaveCSS("outline-width", "2px")
    await shoot(page, `klasse-liste-tastatur-hover-${size}`)
    await option.click()
    const name = page.getByText(LONG_NAME, { exact: true })
    await expect(name).toBeVisible()
    await expect(page.locator("#emoji-pin-1")).toBeFocused()
    await expect(page.getByRole("combobox", { name: frJoin.emojiPin.pickerLabel })).toHaveCount(0)
    expect(await overflow(name)).toBeLessThanOrEqual(0)
    const submit = page.getByTestId("class-join-submit")
    await expect(submit).toHaveText(frJoin.classJoin.submit)
    await expect(submit).toHaveAccessibleDescription(LONG_NAME)
    expect((await box(submit)).height).toBeLessThanOrEqual(48)
    await shoot(page, `klasse-gewaehlt-${size}`)
  })
}

const setConnected = (page: Page, connected: boolean) =>
  page.evaluate((state) => (window as unknown as { setConnected: (_: boolean) => void }).setConnected(state), connected)

const emitted = (page: Page) =>
  page.evaluate(() => (window as unknown as { emissions: [string, unknown][] }).emissions.map(([event]) => event))

const receive = (page: Page, event: string, payload: unknown) =>
  page.evaluate(([name, data]) => (window as unknown as {
    receive: (name: string, payload: unknown) => number
  }).receive(name, data), [event, payload] as const)

const replayPlayer = (page: Page, text: string) => receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, {
  gameId: "game-1",
  player: { username: "Mia", points: 0 },
  currentQuestion: { current: 1, total: 3 },
  status: { name: "WAIT", data: { text } },
})

for (const viewport of PHONES) {
  test(`a fast login waits for the localized game at ${viewport.width}px`, async ({ page }) => {
    await openPage(page, viewport, "/")
    await expect(page.getByRole("heading", { name: deJoin.join.prompt })).toBeVisible()
    expect(await page.evaluate("window.gameCopyReady()")).toBe(false)
    await page.evaluate("window.changeLanguage('fr')")
    await expect(page.getByRole("heading", { name: frJoin.join.prompt })).toBeVisible()
    expect(await page.evaluate("window.gameCopyReady()")).toBe(false)

    await page.evaluate("window.holdGameCopy()")
    const digits = page.getByTestId("pin-input").getByRole("textbox")
    await digits.first().click()
    await page.keyboard.type("123456")
    await page.getByTestId("join-submit").click()
    await expect.poll(() => emitted(page)).toContain(EVENTS.PLAYER.JOIN)
    await receive(page, EVENTS.GAME.SUCCESS_ROOM, { gameId: "game-1", inviteCode: "123456" })
    const name = page.getByTestId("username-input")
    await expect(name).toHaveAttribute("placeholder", frJoin.usernamePlaceholder)
    await page.waitForFunction("window.requestedGameCopy")
    await name.fill("Mia")
    await name.press("Enter")
    await expect.poll(() => emitted(page)).toContain(EVENTS.PLAYER.LOGIN)
    await receive(page, EVENTS.GAME.SUCCESS_JOIN, { gameId: "game-1", playerToken: "fixture-token" })
    await expect(name).toBeVisible()
    expect(await emitted(page)).not.toContain(EVENTS.PLAYER.RECONNECT)

    await page.evaluate("window.releaseGameCopy()")
    await expect.poll(() => emitted(page)).toContain(EVENTS.PLAYER.RECONNECT)
    await replayPlayer(page, "game:waitingForPlayers")
    await expect(page.getByRole("status").filter({ hasText: frGame.waitingRoom.joined })).toHaveCount(1)
    await expect(page.getByText(frGame.avatar.title, { exact: true })).toBeVisible()
    await page.evaluate("window.changeLanguage('de')")
    await expect(page.getByText(deGame.avatar.title, { exact: true })).toBeVisible()
  })
}

test("a direct game load and reconnect translate the restored game status", async ({ page }) => {
  await openPage(page, PHONES[0], "/party/game-1")
  await expect.poll(() => emitted(page)).toContain(EVENTS.PLAYER.RECONNECT)
  await replayPlayer(page, "game:waitingForAnswers")
  await expect(page.getByRole("heading", { name: deGame.waitingForAnswers })).toBeVisible()
  await setConnected(page, false)
  await setConnected(page, true)
  await expect.poll(async () => (await emitted(page)).filter((event) => event === EVENTS.PLAYER.RECONNECT)).toHaveLength(2)
  await replayPlayer(page, "game:waitingForPlayers")
  await expect(page.getByText(deGame.avatar.title, { exact: true })).toBeVisible()

  await openPage(page, PHONES[0], "/party/game-1")
  await expect.poll(() => emitted(page)).toContain(EVENTS.PLAYER.RECONNECT)
  await replayPlayer(page, "game:waitingForAnswers")
  await expect(page.getByRole("heading", { name: deGame.waitingForAnswers })).toBeVisible()
})

test("a lost connection keeps the typed PIN and holds back the join", async ({ page }) => {
  await openPage(page, { width: 320, height: 568 }, "/")
  const digits = page.getByTestId("pin-input").getByRole("textbox")
  await digits.first().click()
  await page.keyboard.type("1234")
  await setConnected(page, false)
  await expect(digits.nth(3)).toHaveValue("4")
  await expect(digits.nth(4)).toBeFocused()
  const submit = page.getByTestId("join-submit")
  await expect(submit).toBeDisabled()
  await expect(submit).toHaveText(deCommon.reconnecting)
  await page.keyboard.type("56")
  await page.keyboard.press("Enter")
  expect(await emitted(page)).not.toContain(EVENTS.PLAYER.JOIN)
  await setConnected(page, true)
  await submit.click()
  expect(await emitted(page)).toContain(EVENTS.PLAYER.JOIN)
})

test("a lost connection keeps the name, the class list and the emoji PIN", async ({ page }) => {
  await openJoin(page, { klassen: false })
  const name = page.getByTestId("username-input")
  await name.fill("Mia")
  await setConnected(page, false)
  await expect(name).toHaveValue("Mia")
  await name.press("Enter")
  expect(await emitted(page)).toEqual([])

  await openJoin(page, classRoom)
  await page.getByRole("option", { name: LONG_NAME }).click()
  await page.locator("#emoji-pin-1").click()
  await page.getByRole("option").first().click()
  await setConnected(page, false)
  await expect(page.locator("#class-selected-name")).toHaveText(LONG_NAME)
  await expect(page.locator("#emoji-pin-1")).toHaveText(EMOJI_SET[0].emoji)
  await setConnected(page, true)
  await expect(page.locator("#class-selected-name")).toHaveText(LONG_NAME)
  await expect(page.locator("#emoji-pin-1")).toHaveText(EMOJI_SET[0].emoji)
})

for (const [language, common] of Object.entries({ de: deCommon, en: enCommon, es: esCommon, fr: frCommon, it: itCommon, zh: zhCommon })) {
  test(`the reconnecting button fits 320x568 in ${language}`, async ({ page }) => {
    const viewport = { width: 320, height: 568 }
    for (const room of [undefined, { klassen: false }, classRoom]) {
      await openPage(page, viewport, "/", {}, room, language)
      if (room === classRoom) await page.getByRole("option", { name: "Anna" }).click()
      await setConnected(page, false)
      const button = page.getByRole("button", { name: common.reconnecting })
      await expect(button).toBeDisabled()
      expect(await overflow(button)).toBeLessThanOrEqual(0)
      const { x, right } = await box(button)
      expect(x).toBeGreaterThanOrEqual(0)
      expect(right).toBeLessThanOrEqual(viewport.width)
    }
    await shoot(page, `verbindung-weg-${language}-320x568`)
  })
}

async function holdEmojiResponse(page: Page) {
  let release!: () => void
  const reply = new Promise<void>((resolve) => { release = resolve })
  await page.route(`**/api/emoji-pin-set`, async (route) => {
    await reply
    await route.fulfill({ json: EMOJI_SET })
  })
  return release
}

test("the opened emoji picker is scrolled into view", async ({ page }) => {
  await openJoin(page, classRoom)
  const reply = await holdEmojiResponse(page)
  await page.getByRole("option", { name: LONG_NAME }).click()
  await page.locator("#emoji-pin-1").click()
  const combo = page.getByRole("combobox", { name: deJoin.emojiPin.pickerLabel })
  await expect(combo).toBeFocused()
  reply()
  await expect(page.getByRole("option").first()).toBeVisible()
  await expect(combo.locator("../..")).toBeInViewport({ ratio: 1 })
  await shoot(page, "klasse-emoji-375x667")
})

test("loading the emoji list preserves focus and scroll after tabbing out", async ({ page }) => {
  await openJoin(page, classRoom)
  const reply = await holdEmojiResponse(page)
  await page.getByRole("option", { name: LONG_NAME }).click()
  await page.locator("#emoji-pin-1").press("Enter")
  const combo = page.getByRole("combobox", { name: deJoin.emojiPin.pickerLabel })
  await expect(combo).toBeFocused()
  await expect(page.getByRole("status")).toHaveText(deJoin.emojiPin.loading)
  await page.keyboard.press("Shift+Tab")
  const lastSlot = page.locator("#emoji-pin-4")
  await expect(lastSlot).toBeFocused()
  const scroller = page.locator("section").filter({ has: combo })
  await scroller.evaluate((el) => el.scrollTo(0, 0))
  reply()
  await expect(page.getByRole("option")).toHaveCount(EMOJI_SET.length)
  await expect(lastSlot).toBeFocused()
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0)
})

test("the keyboard-active emoji has an outline while another emoji is hovered", async ({ page }) => {
  await openJoin(page, classRoom)
  await page.getByRole("option", { name: LONG_NAME }).click()
  await page.locator("#emoji-pin-1").press("Enter")
  const active = page.getByRole("option").nth(0)
  const hovered = page.getByRole("option").nth(1)
  await expect(hovered).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await hovered.hover()
  await expect(active).toHaveAttribute("aria-selected", "true")
  await expect(hovered).toHaveAttribute("aria-selected", "false")
  await expect(hovered).toHaveCSS("background-color", await active.evaluate((el) => getComputedStyle(el).backgroundColor))
  await expect.soft(active).toHaveCSS("outline-style", "solid")
  await expect.soft(active).toHaveCSS("outline-width", "2px")
  await expect.soft(hovered).toHaveCSS("outline-style", "none")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await expect.soft(hovered).toHaveCSS("transition-property", /\bbackground-color\b/)
  await expect.soft(hovered).toHaveCSS("transition-duration", "0.15s")
  await shoot(page, "klasse-emoji-tastatur-hover-375x667")
  await page.keyboard.press("Enter")
  await expect(page.locator("#emoji-pin-1")).toHaveText(EMOJI_SET[0].emoji)
})

/** Text, fill and input placeholders must not follow the console tokens. */
async function expectStagePaint(page: Page, targets: Record<string, Locator>) {
  const read = async () => {
    const paint: Record<string, { color: string; backgroundColor: string; placeholder?: string }> = {}
    for (const [name, target] of Object.entries(targets)) {
      paint[name] = await target.evaluate((el) => {
        const { color, backgroundColor } = getComputedStyle(el)
        const placeholder = el instanceof HTMLInputElement ? getComputedStyle(el, "::placeholder").color : undefined
        return { color, backgroundColor, placeholder }
      })
    }
    return paint
  }
  const tokens = ["--ink", "--ink-muted", "--ink-subtle", "--surface-3", "--color-gray-500"]
  const before = await read()
  await page.evaluate(
    (names) => names.forEach((name) => document.documentElement.style.setProperty(name, "rgb(255, 0, 255)")),
    tokens,
  )
  // Colour transitions would otherwise still be on their way.
  await page.waitForTimeout(300)
  expect.soft(await read()).toEqual(before)
  await page.evaluate(
    (names) => names.forEach((name) => document.documentElement.style.removeProperty(name)),
    tokens,
  )
  await page.waitForTimeout(300)
}

test("class join and emoji PIN use stage colours, not console tokens", async ({ page }) => {
  await openJoin(page, classRoom)
  const search = page.locator("#student-search")
  const row = page.getByRole("option", { name: "Anna" })
  await expectStagePaint(page, {
    subheading: page.getByText(deJoin.classJoin.subheading),
    search,
    row,
    rowName: row.getByText("Anna", { exact: true }),
  })
  await search.fill("ZZZ")
  await expectStagePaint(page, { noMatch: page.getByRole("status") })
  await shoot(page, "klasse-kein-treffer-375x667")
  await search.fill("")
  await row.click()
  await page.locator("#emoji-pin-1").click()
  const combo = page.getByRole("combobox", { name: deJoin.emojiPin.pickerLabel })
  await combo.press("ArrowDown")
  const emoji = page.getByRole("option").first()
  await expect(emoji).toHaveAttribute("aria-selected", "true")
  await expectStagePaint(page, {
    emojiSearch: combo,
    emojiRow: emoji,
  })
  await combo.fill("ZZZ")
  await expectStagePaint(page, { emojiEmpty: page.getByText(deJoin.emojiPin.noResults) })
})

test("an empty class keeps its own message", async ({ page }) => {
  await openJoin(page, { klassen: true, roster: [] })
  await expect(page.getByRole("status")).toHaveText(deJoin.nameSelect.empty)
  await expect(page.locator("#student-search")).toHaveCount(0)
  await expect(page.getByTestId("class-join-submit")).toHaveCount(0)
  await shoot(page, "klasse-leer-375x667")
})

async function sendJoinError(page: Page, error: string) {
  await page.evaluate(
    ([event, message]) =>
      (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, message),
    [EVENTS.GAME.ERROR_MESSAGE, error] as const,
  )
}

test("French class search, picker and rejected PIN at 390x844", async ({ page }) => {
  await openJoin(page, classRoom, PHONES[1], "fr")
  const search = page.locator("#student-search")
  await search.fill("ZZZ")
  await expect(page.getByRole("status")).toHaveText(frJoin.nameSelect.noMatch)
  await shoot(page, "klasse-kein-treffer-390x844")
  await search.clear()
  await page.getByRole("option", { name: LONG_NAME }).click()
  await page.locator("#emoji-pin-1").click()
  await expect(page.getByRole("option").first()).toBeVisible()
  await shoot(page, "klasse-emoji-390x844")
  const combo = page.getByRole("combobox", { name: frJoin.emojiPin.pickerLabel })
  for (let slot = 0; slot < 4; slot++) await combo.press("Enter")
  await page.getByTestId("class-join-submit").click()
  await sendJoinError(page, "errors:game.invalidCredentials")
  await expect(page.getByRole("alert")).toHaveText(frJoin.classJoin.error)
  await shoot(page, "klasse-pin-fehler-390x844")
})

test("the French emoji picker shows an empty search at 820x1180", async ({ page }) => {
  await openJoin(page, classRoom, VIEWPORTS[3], "fr")
  await page.getByRole("option", { name: LONG_NAME }).click()
  await page.locator("#emoji-pin-1").click()
  await expect(page.getByRole("option").first()).toBeVisible()
  await shoot(page, "klasse-emoji-820x1180")
  await page.getByRole("combobox", { name: frJoin.emojiPin.pickerLabel }).fill("ZZZ")
  await expect(page.getByRole("status")).toHaveText(frJoin.emojiPin.noResults)
  await shoot(page, "klasse-emoji-kein-treffer-820x1180")
})

for (const viewport of [PHONES[0], PHONES[1], VIEWPORTS[3], VIEWPORTS[4], VIEWPORTS[5]]) {
  const size = `${viewport.width}x${viewport.height}`
  const requireIdentifier = viewport.width !== 820
  test(`a server error leaves the filled name valid at ${size}`, async ({ page }) => {
    await openJoin(page, { klassen: false, requireIdentifier }, viewport)
    const name = page.getByTestId("username-input")
    await name.fill("Donaudampfschiff")
    const identifier = page.locator("#identifier")
    if (requireIdentifier) {
      const labels = [page.locator('label[for="username"]'), page.locator('label[for="identifier"]')]
      for (const label of labels) expect((await box(label)).height).toBeGreaterThan(1)
      await expectStagePaint(page, {
        nameLabel: labels[0],
        identifierLabel: labels[1],
        hint: page.getByText(deJoin.join.identifierHint),
      })
      await identifier.fill("K-7")
      await shoot(page, `name-kennung-${size}`)
    }
    await page.getByTestId("join-submit").click()
    await sendJoinError(page, "errors:game.serverBusy")
    const alert = page.getByRole("alert")
    await expect(alert).toBeVisible()
    expect((await box(alert)).y).toBeGreaterThan((await box(requireIdentifier ? identifier : name)).y)
    await expect(name).not.toHaveAttribute("aria-invalid", "true")
    await shoot(page, `name-serverfehler-${size}`)
  })
}

for (const [viewport, whitePrimary] of [[PHONES[0], false], [VIEWPORTS[3], true], [VIEWPORTS[4], false]] as const) {
  const size = `${viewport.width}x${viewport.height}`

  test(`the skip link is a translated touch target with a visible outline at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.route(`${FIXTURE_URL}**`, (route) => {
      const url = route.request().url()
      if (whitePrimary && url === `${FIXTURE_URL}theme/theme.json`) {
        return route.fulfill({ json: { colorPrimary: "#ffffff" } })
      }
      return url === FIXTURE_URL
        ? route.fulfill({
            contentType: "text/html",
            body: '<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width"></head><body class="font-display"><div id="root"></div></body></html>',
          })
        : route.fulfill({ status: 404 })
    })
    await page.goto(FIXTURE_URL)
    await page.addStyleTag({ content: fixture.css })
    await page.addScriptTag({ type: "module", content: fixture.js })
    await page.waitForFunction(() => "renderEditor" in window)
    await page.evaluate(() =>
      (window as unknown as { renderEditor: () => Promise<void> }).renderEditor(),
    )
    const skip = page.locator('a[href="#main"]')
    await expect(skip).toBeAttached()
    await expect(page.getByTestId("editor-exit")).toBeVisible()
    await page.keyboard.press("Tab")
    await expect(skip).toBeFocused()
    await shoot(page, `sprungmarke-fr-${size}`)
    await expect(skip).toHaveText(frCommon.skipToContent)
    expect((await box(skip)).height).toBeGreaterThanOrEqual(TOUCH)
    if (whitePrimary) await expect(skip).toHaveCSS("background-color", "rgb(255, 255, 255)")
    await expect(skip).toHaveCSS("outline-style", "solid")
    await expect(skip).toHaveCSS("outline-width", "2px")
    expect.soft(await contrast(skip)).toBeGreaterThanOrEqual(4.5)
    expect.soft(await contrast(skip, "outline")).toBeGreaterThanOrEqual(3)
  })
}

/** The focus ring against what lies under it, which need not be an ancestor of the control. */
const ringContrast = (locator: Locator) => locator.evaluate((el) => {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
  const { outlineColor, outlineOffset, outlineWidth } = getComputedStyle(el)
  const { left, right, top, height } = el.getBoundingClientRect()
  const distance = parseFloat(outlineOffset) + parseFloat(outlineWidth) / 2
  const x = left - distance < 0 ? right + distance : left - distance
  // Bottom to top: every fill under the ring, then the ring itself.
  const fills = document.elementsFromPoint(x, top + height / 2).reverse().map((node) => getComputedStyle(node).backgroundColor)
  const paint = (colors: string[]) => {
    context.clearRect(0, 0, 1, 1)
    for (const color of colors) {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
    }
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).reduce((sum, value, i) => {
      const c = value / 255
      return sum + [0.2126, 0.7152, 0.0722][i]! * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    }, 0)
  }
  const [light, dark] = [paint(fills), paint([...fills, outlineColor])].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
})

/** Every visible text, and the placeholder of every empty field. */
async function expectReadable(page: Page, state: string) {
  const elements = page.locator("body *")
  const found = await elements.evaluateAll((nodes) => nodes.flatMap((node, index) => {
    const { width, height } = node.getBoundingClientRect()
    if (width <= 1 || height <= 1 || !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return []
    if (node instanceof HTMLInputElement) {
      // The active PIN field hides its dash.
      if (!node.value && getComputedStyle(node, "::placeholder").color === "rgba(0, 0, 0, 0)") return []
      return [{ index, kind: node.value ? "text" as const : "placeholder" as const, name: node.value || node.placeholder || node.name }]
    }
    const name = [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent!.trim()).join(" ").trim()
    return name && !node.closest("script, style") ? [{ index, kind: "text" as const, name }] : []
  }))
  expect(found.length, state).toBeGreaterThan(5)
  for (const { index, kind, name } of found) {
    expect.soft(await contrast(elements.nth(index), kind), `${state}: ${name}`).toBeGreaterThanOrEqual(4.5)
  }
}

/** Walks through the page with Tab until the first element comes round again. */
async function expectVisibleFocus(page: Page, state: string, count: number) {
  const seen = new Set<string>()
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab")
    const focused = page.locator(":focus")
    if (await focused.count() === 0) continue
    const name = await focused.evaluate((el) =>
      `${el.tagName} ${el.getAttribute("aria-label") ?? el.id} ${el.textContent}`.trim())
    if (seen.has(name)) break
    seen.add(name)
    await expect.soft(focused, `${state}: ${name}`).toHaveCSS("outline-style", "solid")
    expect.soft(await ringContrast(focused), `${state}: ${name}`).toBeGreaterThanOrEqual(3)
    if (await focused.evaluate((el) => !!el.closest(".entry"))) {
      expect.soft(await focused.evaluate((el) => parseFloat(getComputedStyle(el).outlineWidth)), `${state}: ${name}`)
        .toBeGreaterThanOrEqual(3)
    }
  }
  expect(seen.size, state).toBeGreaterThanOrEqual(count)
}

for (const viewport of [PHONES[1], VIEWPORTS[4], VIEWPORTS[5]]) {
  for (const { name, path, room, submit, fields } of [
    { name: "PIN", path: "/", room: undefined, submit: "join-submit", fields: 6 },
    { name: "Name", path: "/", room: { klassen: false, requireIdentifier: true }, submit: "join-submit", fields: 2 },
    { name: "Anmeldung", path: "/manager", room: undefined, submit: "login-submit", fields: 2 },
  ]) {
    test(`Einstieg ist lesbar: ${name} at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      const shot = `einstieg-${name.toLowerCase()}-${viewport.width}`
      await openPage(page, viewport, path, {}, room)
      await expect(page.getByTestId(submit)).toBeVisible()
      await expect(page.locator("html")).toHaveAttribute("data-scene", "start")
      await expect(page.locator("html")).toHaveAttribute("data-surface", "phone")
      await expectReadable(page, name)
      await shoot(page, shot)
      await expectVisibleFocus(page, name, fields + 4)

      await page.getByTestId(submit).click()
      await expect(page.getByRole("alert")).toBeVisible()
      await expectReadable(page, `${name} mit Fehler`)
      await shoot(page, `${shot}-fehler`)
      await expectVisibleFocus(page, `${name} mit Fehler`, fields + 4)

      await page.getByRole("combobox", { name: deCommon.language.label }).press("Enter")
      const chosen = page.getByRole("option", { name: deCommon.language.de })
      await expect(chosen).toBeFocused()
      await expectReadable(page, `${name} mit Sprachmenü`)
      await shoot(page, `${shot}-sprache`)
      for (const option of [chosen, page.getByRole("option", { name: deCommon.language.en })]) {
        await expect(option).toBeFocused()
        await expect(option).toHaveCSS("outline-style", "solid")
        expect(await ringContrast(option)).toBeGreaterThanOrEqual(3)
        // The fill marks the chosen language, the ring the active one.
        await expect(chosen).toHaveCSS("background-color", "rgb(227, 237, 241)")
        await expect(page.locator('.entry-languages [role="option"]').filter({ hasNotText: deCommon.language.de }).first())
          .toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
        await page.keyboard.press("ArrowDown")
      }
    })
  }

  test(`the information window is readable at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await openPage(page, viewport, "/")
    await versionLink(page).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    for (const text of [dialog.getByText("Razzoozle · v3.0.0"), dialog.getByRole("link"), dialog.getByRole("button")]) {
      expect(await contrast(text)).toBeGreaterThanOrEqual(4.5)
    }
    for (const control of [dialog.getByRole("link"), dialog.getByRole("button")]) {
      await control.focus()
      await page.keyboard.press("Shift+Tab")
      await page.keyboard.press("Tab")
      await expect(control).toBeFocused()
      expect(await ringContrast(control)).toBeGreaterThanOrEqual(3)
    }
    await shoot(page, `einstieg-info-${viewport.width}`)
  })
}

test("the active PIN field has a wide bright ring on the dark ground", async ({ page }) => {
  await openPage(page, PHONES[1], "/")
  const [active, other] = (await page.getByTestId("pin-input").getByRole("textbox").all()).slice(0, 2)
  await active.click()
  await expect(active).toHaveCSS("outline-width", "5px")
  await expect(active).toHaveCSS("outline-color", "rgb(255, 229, 119)")
  await expect(other).toHaveCSS("background-color", "rgb(255, 255, 255)")
  await expect(page.getByTestId("join-submit")).toHaveCSS("background-color", "rgb(255, 229, 119)")
})
// A020: the old phone views on the Tagwerk ground.
const A020_PHONES = [PHONES[1]!, PHONES[0]!]

/** Every visible text reaches 4.5:1 against what really lies behind it. */
async function expectViewReadable(page: Page, name: string, expected: string[]) {
  // The screens fade in.
  await page.waitForTimeout(900)
  await shoot(page, `a020-${name}-${page.viewportSize()!.width}`)
  const { texts, findings } = await measure(page, false)
  for (const text of expected) expect.soft(texts.join("\n"), `${name}: measured`).toContain(text)
  // The class login button is disabled until the PIN is complete: no contrast rule (WCAG 1.4.3).
  expect.soft(findings.filter(({ kind, text, where }) => kind === "contrast" && !where.startsWith("class-join-submit div") &&
    // The drifting question marks of the suggestion page are pure decoration (QuestionMarksField).
    !(text === "?" && where.startsWith("span.absolute"))), `${name}: contrast`).toEqual([])
}

/** The landscape shows and no text or control lies on it. */
async function expectFreeLandscape(page: Page, name: string) {
  const landscape = page.locator(".landscape")
  await expect(landscape, `${name}: landscape`).toBeVisible()
  const cut = await landscape.evaluate((picture) => {
    const { top, bottom } = picture.getBoundingClientRect()
    return [...document.querySelectorAll<HTMLElement>("h1, h2, p, button, a, input, label")]
      // sr-only texts and the closed skip link take no room.
      .filter((el) => el.getBoundingClientRect().height > 1 && el.getBoundingClientRect().width > 1)
      .filter((el) => el.getBoundingClientRect().bottom > top + 0.5 && el.getBoundingClientRect().top < bottom - 0.5)
      .map((el) => el.textContent)
  })
  expect.soft(cut, `${name}: nothing on the landscape`).toEqual([])
}

const status = (page: Page, name: string, data: unknown) => receive(page, EVENTS.GAME.STATUS, { name, data })

async function openPlayer(page: Page, viewport: { width: number; height: number }) {
  await openPage(page, viewport, "/party/game-1")
  await expect.poll(() => emitted(page)).toContain(EVENTS.PLAYER.RECONNECT)
  await replayPlayer(page, "game:waitingForPlayers")
  await expect(page.getByTestId("waiting-room")).toBeVisible()
}

for (const viewport of A020_PHONES) {
  const size = `${viewport.width}x${viewport.height}`

  test(`A020 waiting room, avatar and team choice are readable at ${size}`, async ({ page }) => {
    await openPlayer(page, viewport)
    await expectViewReadable(page, "avatar", [deGame.avatar.title, "Mia"])
    // The open choice needs the whole screen.
    await expect(page.locator(".landscape")).toHaveCount(0)

    await page.getByRole("button", { name: deGame.avatar.done }).click()
    await expect(page.getByRole("heading", { name: deGame.waitingRoom.joined })).toBeVisible()
    await expectViewReadable(page, "waiting", [deGame.waitingRoom.joined, deGame.waitingRoom.soon, deGame.avatar.change])
    await expectFreeLandscape(page, "waiting")

    await status(page, "WAIT", { text: "game:waitingForPlayers", teamMode: true })
    await expectViewReadable(page, "teams", [deGame.teams.pick])
    await status(page, "WAIT", { text: "game:waitingForPlayers", teamMode: true, teamAssignment: "auto" })
    // The fixture socket has no id, so the roster row without one is the own player.
    await receive(page, EVENTS.PLAYER.UPDATE_LEADERBOARD, { leaderboard: [{ username: "Mia", points: 0, teamId: "red" }] })
    await expect(page.getByTestId("assigned-team")).toBeVisible()
    await expectViewReadable(page, "team-assigned", [deGame.waitingRoom.joined, deGame.teams.red])
  })

  test(`A020 pause and the wait after an answer are readable at ${size}`, async ({ page }) => {
    await openPlayer(page, viewport)
    await status(page, "PAUSED", {})
    await expectViewReadable(page, "pause", [deGame.pause.paused, deGame.pause.resumeHint])
    await expectFreeLandscape(page, "pause")

    await status(page, "WAIT", { text: "game:waitingForAnswers" })
    await expectViewReadable(page, "wait-open", [deGame.waitingForAnswers])
    await page.evaluate("window.saveAnswer()")
    await expect(page.getByTestId("answer-submitted")).toBeVisible()
    await expectViewReadable(page, "wait-saved", [deGame.hud.answerSaved, deGame.waitingForAnswers])
  })

  test(`A020 verdict, end and closed room are readable at ${size}`, async ({ page }) => {
    await openPlayer(page, viewport)
    for (const correct of [true, false]) {
      await status(page, "SHOW_RESULT", {
        correct, message: correct ? "game:correct" : "game:wrong", points: correct ? 950 : 0, myPoints: 950,
        rank: 4, aheadOfMe: "Noah", streak: 1, correctAnswer: "Bern",
      })
      await expect(page.getByTestId("answer-result")).toBeVisible()
      await expectViewReadable(page, correct ? "correct" : "wrong", [correct ? deGame.correct : deGame.wrong])
    }

    const top = ["Lena", "Noah", "Mia"].map((username, i) => ({ id: username, username, points: 900 - i * 100 }))
    await status(page, "FINISHED", { subject: "Schweizer Geografie", top, rank: 3, endScreen: "full" })
    await expect(page.getByTestId("player-finished-new-game")).toBeVisible()
    await expectViewReadable(page, "finished", ["Schweizer Geografie", deGame.finalResults.newGame])

    // A finished game ignores the reset.
    await openPlayer(page, viewport)
    await receive(page, EVENTS.GAME.RESET, "errors:game.managerDisconnected")
    await expect(page.getByRole("heading", { name: deGame.ended.byHost.title })).toBeVisible()
    await expectViewReadable(page, "ended", [deGame.ended.byHost.title, deGame.ended.byHost.hint])
  })

  test(`A020 class name and emoji PIN are readable at ${size}`, async ({ page }) => {
    await openJoin(page, classRoom, viewport)
    await expect(page.getByRole("combobox")).toBeVisible()
    await expectViewReadable(page, "class-name", [])
    await page.getByRole("option").first().click()
    await expectViewReadable(page, "emoji-pin", [])
  })
}

test("A020 the solo name card leaves the landscape free", async ({ page }) => {
  await openPage(page, PHONES[1]!, "/quizz/learn/solo")
  await expect(page.getByRole("textbox")).toBeVisible()
  await expectViewReadable(page, "solo-name", ["Schweizer Geografie"])
  await expectFreeLandscape(page, "solo-name")
})

test("A020 the solo name card is measured without a ResizeObserver too", async ({ page }) => {
  await page.addInitScript(() => {
    // Only the screen under test goes without it, the rest of the page keeps a stand-in.
    Object.defineProperty(window, "ResizeObserver", { value: undefined, configurable: true })
  })
  await openPage(page, PHONES[0]!, "/quizz/long/solo")
  await expect(page.getByRole("textbox")).toBeVisible()
  await expect(page.locator(".landscape")).toHaveCount(0)
})

for (const [viewport, fits] of [[VIEWPORTS[4]!, true], [PHONES[1]!, true], [PHONES[0]!, false]] as const) {
  test(`A020 the solo name card shares ${viewport.width}x${viewport.height} with the landscape only if it fits`, async ({ page }) => {
    await openPage(page, viewport, fits ? "/quizz/learn/solo" : "/quizz/long/solo")
    await expect(page.getByRole("textbox")).toBeVisible()
    await expectViewReadable(page, "solo-name-fit", [fits ? "Schweizer Geografie" : "Winterland"])
    const last = page.getByRole("button", { name: deGame.practice.action, exact: true })
    if (fits) await expectFreeLandscape(page, "solo-name-fit")
    else await expect(page.locator(".landscape")).toHaveCount(0)
    // Nothing of the card waits below the fold.
    await expect(last).toBeInViewport({ ratio: 1 })
    await expect(page.locator("#root section p").last()).toBeInViewport({ ratio: 1 })
  })
}

for (const viewport of A020_PHONES) {
  test(`A020 trophies, shared result and suggestion page are readable on the console ground at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    for (const [name, path, expected] of [
      ["trophies", "/trophies", [deJoin.achievements.gallery.title]],
      ["shared", "/r/share-1", ["Winterland", "Maximiliane"]],
      ["submit", "/submit", [deSubmit.form.title]],
    ] as const) {
      await openPage(page, viewport, path)
      if (name === "shared") {
        await expect.poll(() => page.evaluate(
          ([event, data]) => (window as unknown as { receive: (_: string, __: unknown) => number }).receive(event, data),
          [EVENTS.RESULTS.SHARED_DATA, sharedResult] as const,
        )).toBe(1)
      }
      await expect(page.getByText(expected[0]!).filter({ visible: true }).first()).toBeVisible()
      // The real shell: working surface, so no landscape behind it.
      await expect(page.locator("html")).toHaveAttribute("data-surface", "console")
      await expect(page.locator(".landscape")).toHaveCount(0)
      await expectViewReadable(page, `console-${name}`, [...expected])
    }
  })
}
