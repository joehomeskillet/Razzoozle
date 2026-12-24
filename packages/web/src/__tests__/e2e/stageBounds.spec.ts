// Real-browser geometry of the game stage and the player answer boards (AG-01 to
// AG-03): cards, lobby and action rows measured inside the real GameWrapper, so
// the presenter toolbar and the player name bar take part. Needs no server.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts stageBounds
// Set STAGE_SHOTS_DIR to keep the screenshots (ag01/, ag02/, ag03/).
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import deGame from "../../locales/de/game.json" with { type: "json" }

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://stage-fixture.invalid/"
const ENTRY = "stage-bounds-fixture"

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
        "@razzoozle/web/features/game/contexts/socket-context": ENTRY,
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
          if (id === ENTRY) return `\0${ENTRY}`
        },
        load(id) {
          if (id !== `\0${ENTRY}`) return
          return `
          import "@fontsource-variable/rubik/wght.css"
          import "@razzoozle/web/index.css"
          import { createElement } from "react"
          import { createRoot } from "react-dom/client"
          import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
          import Answers from "@razzoozle/web/features/game/components/states/Answers"
          import Responses from "@razzoozle/web/features/game/components/states/Responses"
          import Room from "@razzoozle/web/features/game/components/states/Room"
          import Wait from "@razzoozle/web/features/game/components/states/Wait"
          import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
          import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
          import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
          import i18n from "@razzoozle/web/i18n"

          const noop = () => {}
          const socket = { connected: true, emit: noop, on: noop, off: noop }
          export const socketClient = socket
          export const getClientId = () => "client-0"
          export const useSocket = () => ({ socket, isConnected: true, clientId: "client-0" })
          export const useEvent = noop
          export const useClockSync = noop

          const screens = {
            SELECT_ANSWER: Answers,
            SHOW_RESPONSES: Responses,
            SHOW_ROOM: Room,
            WAIT: Wait,
          }
          window.renderStage = async ({ status, data, manager, players = [] }) => {
            await i18n.changeLanguage("de")
            useManagerStore.setState({ gameId: "game-1", inviteCode: "123456", players })
            usePlayerStore.setState({ gameId: "game-1", player: { username: "Lena", points: 0 } })
            useQuestionStore.setState({
              questionStates: status === "SHOW_ROOM" || status === "WAIT" ? null : { current: 1, total: 6 },
            })
            createRoot(document.getElementById("root")).render(
              createElement(
                GameWrapper,
                { statusName: status, manager, onNext: noop, onBack: manager ? noop : undefined },
                createElement(screens[status], { data }),
              ),
            )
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

interface Stage {
  status: "SELECT_ANSWER" | "SHOW_RESPONSES" | "SHOW_ROOM" | "WAIT"
  data: unknown
  manager?: boolean
  players?: unknown[]
}

interface Viewport {
  width: number
  height: number
}

async function openStage(page: Page, viewport: Viewport, stage: Stage) {
  await page.setViewportSize(viewport)
  await page.route(`${FIXTURE_URL}**`, (route) =>
    route.request().url() === FIXTURE_URL
      ? route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"></head><body><div id="root"></div></body></html>',
        })
      : route.fulfill({ status: 404 }),
  )
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderStage" in window)
  await page.evaluate(
    (options) =>
      (
        window as unknown as { renderStage: (_: unknown) => Promise<void> }
      ).renderStage(options),
    stage,
  )
}

const shoot = async (page: Page, name: string) => {
  const dir = process.env.STAGE_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`) })
}

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox()
  if (!rect) throw new Error(`Not rendered: ${locator}`)
  return {
    ...rect,
    right: rect.x + rect.width,
    bottom: rect.y + rect.height,
  }
}

/** Edges of each match that are off screen, clipped or covered by something else. */
const hiddenEdges = (locator: Locator) =>
  locator.evaluateAll((elements) =>
    elements.flatMap((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect()
      const x = (left + right) / 2
      const y = (top + bottom) / 2
      const edges: [string, number, number][] = [
        ["top", x, top + 2],
        ["bottom", x, bottom - 2],
        ["left", left + 2, y],
        ["right", right - 2, y],
      ]
      return edges
        .filter(([, px, py]) => {
          const hit = document.elementFromPoint(px, py)
          return !hit || !el.contains(hit)
        })
        .map(([edge]) => `${el.textContent?.slice(0, 30)}: ${edge}`)
    }),
  )

const players = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `player-${i}`,
    clientId: `client-${i}`,
    username: `Spielerin ${i + 1}`,
    points: 0,
    streak: 0,
    connected: true,
  }))

const STAGE_VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
]
const PHONE = { width: 375, height: 667 }

for (const viewport of STAGE_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`reveal keeps all answer cards and vote counts visible at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "SHOW_RESPONSES",
      manager: true,
      data: {
        question:
          "Welcher der folgenden Planeten unseres Sonnensystems hat die meisten bekannten Monde und zugleich ein gut sichtbares Ringsystem?",
        answers: ["Merkur", "Saturn", "Mars", "Venus"],
        responses: { 0: 2, 1: 21, 2: 1, 3: 1 },
        solutions: [1],
        type: "choice",
      },
    })
    const view = page.getByTestId("responses-view")
    const cards = view.getByRole("button")
    await expect(cards).toHaveCount(4)
    // The question really takes two lines.
    const heading = view.getByRole("heading")
    const lineHeight = await heading.evaluate((el) =>
      Number.parseFloat(getComputedStyle(el).lineHeight),
    )
    expect((await box(heading)).height).toBeGreaterThan(lineHeight * 1.5)
    await shoot(page, `ag01/aufloesung-${size}`)

    expect(await hiddenEdges(cards)).toEqual([])
    const counts = page.locator(
      ':has(> [data-testid^="distribution-bar-"]) > span > span:last-child',
    )
    await expect(counts).toHaveText(["2", "21", "1", "1"])
    expect(await hiddenEdges(counts)).toEqual([])
    const toolbar = await box(page.getByTestId("presenter-toolbar"))
    expect((await box(heading)).y).toBeGreaterThanOrEqual(toolbar.bottom)
  })

  test(`lobby keeps logo, PIN, counter and QR visible at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "SHOW_ROOM",
      manager: true,
      players: players(6),
      data: { text: "game:waitingForPlayers", inviteCode: "123456" },
    })
    const qr = page.getByRole("button", { name: deGame.enlargeQr })
    const counter = page.getByText(`${deGame.playersJoined}6`)
    await expect(counter).toBeVisible()
    await expect(qr.locator("svg").first()).toBeVisible()
    await shoot(page, `ag02/lobby-${size}`)

    for (const part of [
      page.getByAltText("Razzoozle"),
      page.getByTestId("game-pin"),
      counter,
      qr,
    ]) {
      expect(await hiddenEdges(part)).toEqual([])
    }
    expect((await box(counter)).bottom).toBeLessThanOrEqual((await box(qr)).y)
  })

  test(`lobby avatars stay clear of toolbar, PIN and QR at ${size}`, async ({ page }) => {
    // 20 players fill every lobby slot; long names give the widest cards.
    await openStage(page, viewport, {
      status: "SHOW_ROOM",
      manager: true,
      players: players(20).map((p) => ({ ...p, username: `${p.username} Maximiliane` })),
      data: { text: "game:waitingForPlayers", inviteCode: "123456" },
    })
    const avatars = page.locator('[data-testid^="kick-btn-"]')
    await expect(avatars).toHaveCount(20)
    await shoot(page, `ag02/lobby-voll-${size}`)

    const toolbar = await box(page.getByTestId("presenter-toolbar"))
    const content = [
      await box(page.getByTestId("game-pin").locator("xpath=../..")),
      await box(page.getByText(`${deGame.playersJoined}20`)),
      await box(page.getByRole("button", { name: deGame.enlargeQr })),
    ]
    for (const avatar of await avatars.all()) {
      const rect = await box(avatar)
      const covered = content.filter(
        (part) =>
          rect.x < part.right &&
          part.x < rect.right &&
          rect.y < part.bottom &&
          part.y < rect.bottom,
      )
      expect(covered, (await avatar.textContent()) ?? "").toEqual([])
      // The idle bob lifts avatars by 9px (lobby-bob in index.css).
      expect(rect.y - 9).toBeGreaterThanOrEqual(toolbar.bottom)
      expect(rect.bottom).toBeLessThanOrEqual(viewport.height)
    }
  })
}

for (const viewport of [PHONE, STAGE_VIEWPORTS[0]]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`enlarged QR code and its close button fit the dialog at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "SHOW_ROOM",
      manager: true,
      data: { text: "game:waitingForPlayers", inviteCode: "123456" },
    })
    await page.getByRole("button", { name: deGame.enlargeQr }).click()
    const dialog = page.getByRole("alertdialog")
    const close = dialog.getByRole("button")
    const code = dialog.locator("svg[viewBox^='0 0 380']")
    await expect(code).toBeVisible()
    await shoot(page, `ag02/qr-dialog-${size}`)

    const outer = await box(dialog)
    expect(outer.x).toBeGreaterThanOrEqual(0)
    expect(outer.right).toBeLessThanOrEqual(viewport.width)
    for (const part of [close, code]) {
      const rect = await box(part)
      expect(rect.x).toBeGreaterThanOrEqual(outer.x)
      expect(rect.y).toBeGreaterThanOrEqual(outer.y)
      expect(rect.right).toBeLessThanOrEqual(outer.right)
      expect(rect.bottom).toBeLessThanOrEqual(outer.bottom)
      expect(await hiddenEdges(part)).toEqual([])
    }
    const closeBox = await box(close)
    expect(closeBox.width).toBeGreaterThanOrEqual(44)
    expect(closeBox.height).toBeGreaterThanOrEqual(44)
    expect(closeBox.bottom).toBeLessThanOrEqual((await box(code)).y)

    await close.click()
    await expect(dialog).toBeHidden()
  })
}

/** Submit fully visible above the name bar without scrolling, 12px below the board. */
async function expectReachableSubmit(page: Page, submit: Locator, above: Locator) {
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  expect(await hiddenEdges(submit)).toEqual([])
  const button = await box(submit)
  expect(button.bottom).toBeLessThanOrEqual(
    (await box(page.getByTestId("player-footer"))).y,
  )
  expect(button.y - (await box(above)).bottom).toBeCloseTo(12, 0)
}

test("sequencing with four items fits a 375x667 phone", async ({ page }) => {
  await openStage(page, PHONE, {
    status: "SELECT_ANSWER",
    data: {
      question: "Ordne die Zahlen der Grösse nach.",
      type: "sequencing",
      time: 30,
      totalPlayer: 3,
      shuffledItems: ["3", "1", "4", "2"].map((label) => ({ id: label, label })),
    },
  })
  const submit = page.getByTestId("sequencing-submit")
  const bank = page.getByText(deGame.sequencing.itemBank, { exact: true }).locator("..")
  const chips = page.getByRole("button", { name: /hinzufügen$|entfernen$/ })
  const expectTouchTargets = async () => {
    await expect(chips).toHaveCount(4)
    for (const chip of await chips.all()) {
      const rect = await box(chip)
      expect(rect.width).toBeGreaterThanOrEqual(44)
      expect(rect.height).toBeGreaterThanOrEqual(44)
    }
    expect(await hiddenEdges(chips)).toEqual([])
  }

  await expect(submit).toBeVisible()
  await shoot(page, "ag03/reihenfolge-375x667")
  await expectTouchTargets()
  await expectReachableSubmit(page, submit, bank)

  for (const label of ["1", "2", "3", "4"]) {
    await page.getByRole("button", { name: `${label} hinzufügen` }).click()
  }
  await expect(submit).toBeEnabled()
  await shoot(page, "ag03/reihenfolge-gelegt-375x667")
  await expectTouchTargets()
  await expectReachableSubmit(page, submit, bank)
})

test("matching with three pairs fits a 375x667 phone", async ({ page }) => {
  const options = ["Bern", "Paris", "Rom"]
  await openStage(page, PHONE, {
    status: "SELECT_ANSWER",
    data: {
      question: "Ordne jedem Land die Hauptstadt zu.",
      type: "matching",
      time: 30,
      totalPlayer: 3,
      matchItems: ["Schweiz", "Frankreich", "Italien"].map((label) => ({ label, options })),
    },
  })
  const submit = page.getByTestId("slot-submit")
  const board = page.getByTestId("slot-board")
  const slots = board.getByRole("combobox")
  await expect(slots).toHaveCount(3)
  for (const [i, option] of options.entries()) {
    await slots.nth(i).selectOption({ label: option })
  }
  await expect(submit).toBeEnabled()
  await shoot(page, "ag03/zuordnen-375x667")

  expect(await hiddenEdges(slots)).toEqual([])
  await expectReachableSubmit(page, submit, board)
})

test("avatar picker shows the upload hint on a 375x667 phone", async ({ page }) => {
  await openStage(page, PHONE, {
    status: "WAIT",
    data: { text: "game:waitingForPlayers" },
  })
  const done = page.getByTestId("answer-actions").getByRole("button")
  await expect(done).toBeVisible()
  await shoot(page, "ag03/avatarwahl-375x667")
  // The picker is taller than the phone; the button must be free once scrolled to.
  await page.getByText(deGame.avatar.uploadHint).scrollIntoViewIfNeeded()
  await done.click()
  await expect(done).toBeHidden()
})
