// Real-browser geometry of the game stage and the player answer boards (AG-01 to
// AG-03): cards, lobby and action rows measured inside the real GameWrapper, so
// the presenter toolbar and the player name bar take part. Needs no server.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts stageBounds
// Set STAGE_SHOTS_DIR to keep the screenshots (ag01/, ag02/, ag03/).
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import deCommon from "../../locales/de/common.json" with { type: "json" }
import deDisplay from "../../locales/de/display.json" with { type: "json" }
import deErrors from "../../locales/de/errors.json" with { type: "json" }
import deGame from "../../locales/de/game.json" with { type: "json" }
import deManager from "../../locales/de/manager.json" with { type: "json" }
import enGame from "../../locales/en/game.json" with { type: "json" }
import esGame from "../../locales/es/game.json" with { type: "json" }
import frGame from "../../locales/fr/game.json" with { type: "json" }
import itGame from "../../locales/it/game.json" with { type: "json" }
import itManager from "../../locales/it/manager.json" with { type: "json" }
import zhGame from "../../locales/zh/game.json" with { type: "json" }
import { EVENTS } from "../../../../common/src/constants"
import type { Theme } from "../../../../common/src/types/theme"
import { contrastRatio } from "../../features/manager/components/console/contrast"
import { disableColorMix } from "./disableColorMix"

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://stage-fixture.invalid/"
const ENTRY = "stage-bounds-fixture"
const SOCKET = "stage-bounds-socket"
const LIGHT_PRIMARY = { colorPrimary: "#ffffff" }

const fixture = { js: "", css: "" }
const gameLocales = { de: deGame, en: enGame, es: esGame, fr: frGame, it: itGame, zh: zhGame }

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
            const emissions = []
            const handlers = new Map()
            const noop = () => {}
            const socket = {
              connected: true,
              sendBuffer: [],
              emit: (...args) => emissions.push(args),
              timeout: () => ({
                emit: (event, data, ack) => {
                  socket.emit(event, data)
                  ack(null, true)
                },
              }),
              on: noop,
              off: noop,
            }
            export const socketClient = socket
            export const getClientId = () => "client-0"
            export const useSocket = () => ({ socket, isConnected: true, clientId: "client-0" })
            export function useEvent(event, callback) {
              useEffect(() => {
                const listeners = handlers.get(event) ?? new Set()
                listeners.add(callback)
                handlers.set(event, listeners)
                return () => listeners.delete(callback)
              }, [event, callback])
            }
            export const useClockSync = noop
            window.stageSocket = {
              emissions,
              receive: (event, payload) => [...(handlers.get(event) ?? [])].forEach((callback) => callback(payload)),
            }
          `
          if (id !== `\0${ENTRY}`) return
          return `
          import "@fontsource-variable/rubik/wght.css"
          import "@razzoozle/web/index.css"
          import { createElement, Fragment, useState } from "react"
          import { createRoot } from "react-dom/client"
          import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider, RouterProvider } from "@tanstack/react-router"
          import Toaster from "@razzoozle/web/components/Toaster"
          import { applyTheme } from "@razzoozle/web/features/theme/apply"
          import { sceneFromStatus } from "@razzoozle/web/features/theme/scene"
          import { useThemeStore } from "@razzoozle/web/features/theme/store"
          import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
          import { FinalePresenter } from "@razzoozle/web/features/game/components/display/FinalePresenter"
          import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
          import { Board } from "@razzoozle/web/features/game/phone/Board"
          import { PhoneSoloFrame } from "@razzoozle/web/features/game/phone/solo/PhoneSoloFrame"
          import { BrainstormBoard } from "@razzoozle/web/features/game/components/answers/BrainstormBoard"
          import { WordCloudDisplay } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
          import Answers from "@razzoozle/web/features/game/components/states/Answers"
          import Prepared from "@razzoozle/web/features/game/components/states/Prepared"
          import Question from "@razzoozle/web/features/game/components/states/Question"
          import Responses from "@razzoozle/web/features/game/components/states/Responses"
          import Room from "@razzoozle/web/features/game/components/states/Room"
          import { Route as DisplayRoute } from "@razzoozle/web/pages/display/index"
          import { Route as PlayerRoute } from "@razzoozle/web/pages/party/$gameId"
          import { Route as ManagerRoute } from "@razzoozle/web/pages/party/manager/$gameId"
          import { Route as StudyRoute } from "@razzoozle/web/pages/quizz/$id/study"
          import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
          import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
          import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
          import { setLowLatencyPref } from "@razzoozle/web/features/game/utils/lowLatencyPref"
          import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

          const noop = () => {}

          function HoverFixture({ name }) {
            const [toggled, setToggled] = useState(false)
            if (name === "footer" || name === "assignment-footer") {
              const assignment = name === "assignment-footer"
              return createElement(PhoneSoloFrame, { current: 1, total: 2 }, createElement(Board, {
                tone: "scene", above: null,
                bar: createElement(SoloFooterControls, {
                  assignment, autoAdvance: toggled, toggleAutoAdvance: () => setToggled(!toggled),
                  nextQuestion: noop, currentIndex: assignment ? 1 : 0, questions: [1, 2],
                }),
              }))
            }
            if (name === "words") return createElement(WordCloudDisplay, {
              words: [{ text: "Sonnenschein", count: 2 }],
            })
            return createElement(BrainstormBoard, {
              ideas: [{ id: "gold", text: "Sonnenschein", upvotes: 1 }],
            })
          }

          const screens = {
            FINISHED: FinalePresenter,
            SELECT_ANSWER: Answers,
            SHOW_PREPARED: Prepared,
            SHOW_QUESTION: Question,
            SHOW_RESPONSES: Responses,
            SHOW_ROOM: Room,
          }
          // Same props as pages/quizz/$id/solo.tsx, pages/display/play.tsx (beamer)
          // and pages/party (host, player).
          const routes = {
            PARTY: [PlayerRoute, "/party/$gameId", "/party/game-1"],
            MANAGER: [ManagerRoute, "/party/manager/$gameId", "/party/manager/game-1"],
            DISPLAY_REGISTER: [DisplayRoute, "/display/", "/display/"],
            STUDY: [StudyRoute, "/quizz/$id/study", "/quizz/quiz-1/study"],
          }
          const stage = ({ status, data, manager, beamer, canvas, overlay, presenterLayout }) => {
            if (status === "HOVER") return createElement(HoverFixture, { name: data })
            if (routes[status]) {
              const [route, path, entry] = routes[status]
              const rootRoute = createRootRoute()
              const router = createRouter({
                history: createMemoryHistory({ initialEntries: [entry] }),
                routeTree: rootRoute.addChildren([route.update({
                  id: path, path, getParentRoute: () => rootRoute,
                })]),
              })
              // Same siblings as main.tsx.
              return createElement(Fragment, null, createElement(RouterProvider, { router }), createElement(Toaster))
            }
            // The canvas and immersive layouts carry a scene that fills its box.
            const content = canvas || overlay
              ? createElement("div", { "data-testid": "scene", className: "absolute inset-0" })
              : createElement(screens[status], { data, controls: !beamer })
            if (beamer) {
              return createElement(
                "div",
                { className: "display-kiosk cream-field relative h-dvh w-dvw overflow-hidden" },
                createElement(
                  "div",
                  { className: "display-stage h-full w-full" },
                  createElement(
                    GameWrapper,
                    { statusName: status, manager: true, managerKioskFullBleed: true, controls: false },
                    content,
                  ),
                ),
              )
            }
            return createElement(
              GameWrapper,
              {
                statusName: status,
                manager: true,
                onNext: async () => true,
                onBack: manager ? noop : undefined,
                fullBleedCanvas: canvas,
                presenterLayout: overlay ? "experience-immersive" : presenterLayout,
              },
              content,
            )
          }
          const fixtureRoot = createRoot(document.getElementById("root"))
          window.renderStage = async (options) => {
            const { status, players = [], locale = "de" } = options
            await i18n.changeLanguage(locale)
            if (options.current) {
              document.documentElement.dataset.scene = sceneFromStatus(status)
              document.documentElement.dataset.surface = "stage"
            }
            if (options.theme) applyTheme(options.theme)
            if (options.theme?.logo) useThemeStore.setState(state => ({ theme: { ...state.theme, ...options.theme } }))
            await loadRouteTranslations(options.manager ? "/party/manager" : "/party/game-1")
            if (options.lowLatency) setLowLatencyPref(true)
            if (status === "DISPLAY_REGISTER") await loadRouteTranslations("/display/")
            useManagerStore.setState({ gameId: "game-1", inviteCode: "123456", players })
            if (options.manager) useManagerStore.getState().setStatus(status === "MANAGER" ? "SHOW_RESPONSES" : status, options.data)
            usePlayerStore.setState({
              gameId: "game-1",
              player: { username: "Lena", points: 0 },
            })
            if (status === "PARTY") {
              localStorage.setItem("player_token:game-1", "fixture-token")
              usePlayerStore.getState().setStatus("WAIT", { text: "game:waitingForPlayers" })
            }
            useQuestionStore.setState({
              questionStates: status === "SHOW_ROOM" ? null : { current: options.current ?? 1, total: 6 },
            })
            // The parts of a page ask the router where they are.
            const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory({ initialEntries: ["/party/manager/game-1"] }) })
            fixtureRoot.render(createElement(RouterContextProvider, { router }, stage(options)))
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
  status: "SELECT_ANSWER" | "SHOW_PREPARED" | "SHOW_QUESTION" | "SHOW_RESPONSES" | "SHOW_ROOM" | "PARTY" | "MANAGER" | "DISPLAY_REGISTER" | "HOVER" | "STUDY"
  data: unknown
  manager?: boolean
  lowLatency?: boolean
  /** Paired display: full bleed, without the presenter toolbar. */
  beamer?: boolean
  /** Flower Battle: the scene fills the stage behind the flow toolbar. */
  canvas?: boolean
  /** Immersive experience: floating toolbar over the scene. */
  overlay?: boolean
  presenterLayout?: "normal" | "experience-immersive"
  players?: unknown[]
  locale?: string
  current?: number
  /** Theme fields that differ from the default theme. */
  theme?: Partial<Theme>
}

interface Viewport {
  width: number
  height: number
}

async function openStage(
  page: Page,
  viewport: Viewport,
  stage: Omit<Stage, "status"> & { status: Stage["status"] | "FINISHED" },
) {
  await page.setViewportSize(viewport)
  await page.route(`${FIXTURE_URL}**`, (route) => {
    const url = route.request().url()
    if (url === FIXTURE_URL) {
      return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"></head><body><div id="root"></div></body></html>',
        })
    }
    if (stage.status === "STUDY" && url === `${FIXTURE_URL}api/quizz/quiz-1/study`) {
      return route.fulfill({ json: stage.data })
    }
    return route.fulfill({ status: 404 })
  })
  // QuestionMedia tells the answering phone from the host by the route.
  if (!(stage.manager || stage.beamer)) {
    await page.addInitScript(() => history.replaceState(null, "", "/party/game-1"))
  }
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderStage" in window)
  await renderStage(page, stage)
}

async function renderStage(page: Page, stage: Parameters<typeof openStage>[2]) {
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

// Texts below 2.2 % of the screen height, which the last row cannot read. The host's
// toolbar and the initials in an avatar are exempt.
const tooSmall = (page: Page, smallest?: number) => page.evaluate((smallest) => {
  const found: string[] = []
  const walker = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement!
    const { width, height, right } = parent.getBoundingClientRect()
    const size = parseFloat(getComputedStyle(parent).fontSize)
    if (!walker.currentNode.textContent!.trim() || width <= 1 || height <= 1 || right < 0 || size >= (smallest ?? 0.0219 * innerHeight)) continue
    if (!parent.checkVisibility() || parent.closest('[data-testid="presenter-toolbar"], .sr-only, .select-none')) continue
    found.push(`${size}px: ${walker.currentNode.textContent}`)
  }
  return found
}, smallest)

const players = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `player-${i}`,
    clientId: `client-${i}`,
    username: `Spielerin ${i + 1}`,
    points: 0,
    streak: 0,
    connected: true,
  }))

const ranking = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    username: `Spielerin ${i + 1}`,
    points: 24_000 - i * 310,
    rank: i + 1,
  }))

const STAGE_VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
]
const PHONE = { width: 375, height: 667 }
const PHONE_390 = { width: 390, height: 844 }
const PLAYER_VIEWPORTS = [PHONE, PHONE_390, { width: 440, height: 956 }]

for (const viewport of [{ width: 320, height: 568 }, ...PLAYER_VIEWPORTS, STAGE_VIEWPORTS[0]!, STAGE_VIEWPORTS[2]!]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`FB1 a long free-text response leaves its count visible at ${size}`, async ({ page }) => {
    const text = "W".repeat(200)
    await openStage(page, viewport, {
      status: "SHOW_RESPONSES", manager: true, beamer: true,
      data: { type: "type-answer", question: "Antwort?", acceptedAnswers: ["A".repeat(200)], textResponses: { [text]: 19 } },
    })
    const entry = page.getByText(text, { exact: true })
    await expect(entry).toBeVisible()
    expect(await entry.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    const count = entry.locator("..").getByText("19", { exact: true })
    expect((await box(count)).right).toBeLessThan(viewport.width)
  })
}

async function hoverInPlace(target: Locator) {
  await target.hover()
  await target.evaluate(async (element) => {
    getComputedStyle(element).backgroundColor
    await Promise.all(element.getAnimations().map((animation) => animation.finished))
  })
}

test.describe("HV3 touch actions", () => {
  for (const [index, viewport] of PLAYER_VIEWPORTS.entries()) {
    for (const [locale, game] of Object.entries(gameLocales)) {
      test(`solo and assignment footers fit ${locale} at ${viewport.width}px`, async ({ browser }) => {
        const page = await browser.newPage({
          hasTouch: true, isMobile: true, deviceScaleFactor: index === 0 ? 2 : 3,
          reducedMotion: "reduce",
        })
        try {
          for (const [data, action] of [["footer", game.solo.next], ["assignment-footer", game.solo.finishAssignment]]) {
            await openStage(page, viewport, { status: "HOVER", data, locale })
            const toggle = page.getByRole("button", { name: game.solo.autoNext, exact: true })
            const next = page.getByRole("button", { name: action, exact: true })
            for (const pressed of [false, true]) {
              await expect(toggle).toHaveAttribute("aria-pressed", String(pressed))
              const stateLabel = pressed ? game.controls.autoOn : game.controls.autoOff
              await expect(toggle.getByText(stateLabel, { exact: true })).toBeVisible()
              for (const [label, target] of [[action, next], ["auto-advance", toggle]] as const) {
                await expect(target).toBeVisible()
                const bounds = await box(target)
                expect.soft(bounds.width, `${data} ${label} width, ${stateLabel}`).toBeGreaterThan(0)
                expect.soft(bounds.x, `${data} ${label} left, ${stateLabel}`).toBeGreaterThanOrEqual(0)
                expect.soft(bounds.right, `${data} ${label} right, ${stateLabel}`).toBeLessThanOrEqual(viewport.width)
                expect.soft(await hiddenEdges(target), `${data} ${label} clipped, ${stateLabel}`).toEqual([])
              }
              if (!pressed) {
                expect((await box(toggle)).height).toBeGreaterThanOrEqual(44)
                await toggle.tap()
              }
            }
          }
        } finally {
          await page.close()
        }
      })
    }
  }
})

for (const viewport of PLAYER_VIEWPORTS) {
  test.describe(`Hover states at ${viewport.width}px`, () => {
    test("HV3 static brainstorm cards stay in place on hover", async ({ page }) => {
      await openStage(page, viewport, { status: "HOVER", data: "brainstorm" })
      const card = page.getByTestId("brainstorm-card-gold")
      const original = await box(card)
      await hoverInPlace(card)
      expect(await box(card)).toEqual(original)
    })

    test("HV3 static words stay visually fixed", async ({ page }) => {
      await openStage(page, viewport, { status: "HOVER", data: "words" })
      const word = page.getByTestId("word-cloud-item-Sonnenschein")
      const original = await box(word)
      await hoverInPlace(word)
      expect(await box(word)).toEqual(original)
    })
  })
}

type StageSocket = {
  emissions: [string, unknown][]
  receive: (event: string, payload: unknown) => void
}

const receive = (page: Page, event: string, payload: unknown) =>
  page.evaluate(([name, data]) => {
    (window as unknown as { stageSocket: StageSocket }).stageSocket.receive(name, data)
  }, [event, payload] as const)

const sent = (page: Page, event: string) =>
  page.evaluate((name) =>
    (window as unknown as { stageSocket: StageSocket }).stageSocket.emissions
      .filter(([type]) => type === name).map(([, data]) => data), event)

const pyramidPlayerStatus = {
  gameId: "game-1", teamId: "blue", stepCount: 9, rank: 1, score: 50, step: 1,
  delta: 0, answeredCount: 0, memberCount: 1, targetTeamIds: [],
  itemCounts: { skip: 0, pushDown: 0 },
}
const choiceQuestion = {
  type: "choice", question: "Welche Stadt?", answers: ["Basel", "Bern", "Genf", "Lugano"],
  time: 20, totalPlayer: 2,
}

for (const key of ["Enter", "Space"]) {
  test(`held ${key} advances only once on the host's main action`, async ({ page }) => {
    await openStage(page, { width: 1366, height: 768 }, {
      status: "MANAGER", manager: true, data: { ...choiceQuestion, solutions: [1], responses: { 1: 2 } },
    })
    const next = page.getByTestId("next-btn")
    await expect(next).toHaveText(deCommon.next)
    await receive(page, EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: "game-1", hasControl: true, players: [], currentQuestion: { current: 2, total: 6 },
      status: { name: "SELECT_ANSWER", data: choiceQuestion },
    })
    await expect(next).toHaveText(deGame.controls.revealAnswer)
    await next.focus()
    await page.keyboard.down(key)
    if (key === "Space") {
      await page.keyboard.down(key)
      expect(await sent(page, EVENTS.MANAGER.ABORT_QUIZ)).toEqual([])
      await page.keyboard.up(key)
    }
    expect(await sent(page, EVENTS.MANAGER.ABORT_QUIZ)).toEqual([
      { gameId: "game-1", screen: "SELECT_ANSWER", questionIndex: 1 },
    ])

    await receive(page, EVENTS.GAME.STATUS, {
      name: "SHOW_RESPONSES", data: { ...choiceQuestion, solutions: [1], responses: { 1: 2 } },
    })
    await expect(next).toHaveText(deCommon.next)
    await expect(next).toBeEnabled()
    await expect(next).toBeFocused()
    if (key === "Enter") {
      await page.keyboard.down(key)
      await page.keyboard.up(key)
    }
    expect(await sent(page, EVENTS.MANAGER.SHOW_LEADERBOARD)).toEqual([])
    await page.keyboard.press(key)
    expect(await sent(page, EVENTS.MANAGER.SHOW_LEADERBOARD)).toEqual([
      { gameId: "game-1", screen: "SHOW_RESPONSES", questionIndex: 1 },
    ])
  })
}

test("the host can reach the 44px Pause action without opening the QR dialog", async ({ page }) => {
  test.setTimeout(60_000)
  const stage = { status: "SHOW_QUESTION", manager: true, data: { ...choiceQuestion, cooldown: 60 } } as const
  const viewports = [...STAGE_VIEWPORTS, { width: 1024, height: 768 }, { width: 960, height: 540 },
    { width: 390, height: 844 }, { width: 360, height: 640 }]
  await openStage(page, viewports[0]!, stage)
  const pause = page.getByTestId("presenter-toolbar").getByRole("button", { name: deGame.pause.pauseGame })
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    await expect(pause).toBeInViewport({ ratio: 1 })
    expect(await box(pause)).toMatchObject({ width: 44, height: 44 })
  }
  await pause.press("Enter")
  expect(await sent(page, EVENTS.MANAGER.PAUSE_GAME)).toEqual([expect.objectContaining({ screen: "SHOW_QUESTION" })])
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
})

test("a scrolled word cloud still counts the terms beyond the display limit", async ({ page }) => {
  const textResponses = Object.fromEntries(Array.from({ length: 53 }, (_, index) => [`Begriff ${index + 1}`, 53 - index]))
  await openStage(page, { width: 960, height: 540 }, {
    status: "SHOW_RESPONSES", manager: true,
    data: { type: "word-cloud", question: "Welche Begriffe passen?", textResponses },
  })
  const cloud = page.getByTestId("word-cloud-container")
  await cloud.locator("..").evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect(page.getByText("und 3 weitere Antworten", { exact: true })).toBeVisible()
  await expect(page.getByTestId("word-cloud-item-Begriff 51")).toHaveCount(0)
})

test("stage reveal brings a quiet cross to the answer and keeps short words whole", async ({ page }) => {
  await openStage(page, { width: 1366, height: 768 }, {
    status: "SHOW_RESPONSES", manager: true, beamer: true,
    data: { ...choiceQuestion, solutions: [1], responses: { 0: 4, 1: 9 } },
  })
  const tile = page.locator("[data-tile]").filter({ hasText: "Basel" })
  const word = tile.locator("[data-tile-text]")
  const cross = tile.locator("svg.lucide-x")
  await expect(word).toHaveCSS("hyphens", "manual")
  expect((await box(cross)).x - (await box(word)).right).toBeLessThanOrEqual(20)
  await expect(cross).toHaveAttribute("stroke-width", "4")
})

const paint = (target: Locator) => target.evaluate((el) => {
  const style = getComputedStyle(el)
  return {
    background: style.backgroundColor,
    border: style.borderTopColor,
    color: style.color,
    opacity: style.opacity,
  }
})

async function expectHover(target: Locator, change: "background" | "border") {
  const before = await paint(target)
  const bounds = await box(target)
  await target.hover()
  await expect.poll(async () => (await paint(target))[change], { timeout: 1000 }).not.toBe(before[change])
  expect(await paint(target)).toEqual({ ...before, [change]: expect.any(String) })
  expect(await box(target)).toEqual(bounds)
}

const contrast = (target: Locator, foreground?: string) => target.evaluate((el, foreground) => {
  const { backgroundColor } = getComputedStyle(el)
  const { color } = getComputedStyle(foreground ? el.querySelector(foreground)! : el)
  const ctx = document.createElement("canvas").getContext("2d")!
  const luminance = (fill: string) => {
    ctx.fillStyle = "white"
    ctx.fillRect(0, 0, 1, 1)
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, 1, 1)
    const rgb = Array.from(ctx.getImageData(0, 0, 1, 1).data.subarray(0, 3), (value) => {
      const channel = value / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]! + 0.05
  }
  const text = luminance(color)
  const background = luminance(backgroundColor)
  return Math.max(text, background) / Math.min(text, background)
}, foreground)

const lobby = { status: "SHOW_ROOM", data: { text: "game:waitingForPlayers", inviteCode: "123456" } } as const

test("HV2 H16 paired satellite keeps the selected border on hover", async ({ page }) => {
  await openStage(page, STAGE_VIEWPORTS[0]!, { ...lobby, manager: true })
  const satellite = page.getByRole("button", { name: deManager.satellite.title, exact: true })
  await expect(satellite).toBeVisible()
  const neutral = await paint(satellite)
  await receive(page, EVENTS.DISPLAY.STATUS, { displays: [{ socketId: "fixture" }] })
  await expect.poll(async () => (await paint(satellite)).background).not.toBe(neutral.background)
  await expectHover(satellite, "background")
})

test("HV2 H17 display count and online badge meet AA contrast", async ({ page }) => {
  await openStage(page, STAGE_VIEWPORTS[0]!, { ...lobby, manager: true })
  const title = deManager.display.status.title
  await expect(page.getByRole("button", { name: `${title} (0)`, exact: true })).toBeVisible()
  await receive(page, EVENTS.DISPLAY.STATUS, {
    displays: [{ socketId: "fixture", name: "Beamer", lastPingAt: Math.floor(Date.now() / 1000) }],
  })
  const status = page.getByRole("button", { name: `${title} (1)`, exact: true })
  await expect(status).toBeVisible()
  expect(await contrast(status)).toBeGreaterThanOrEqual(4.5)
  await expectHover(status, "background")
  expect(await contrast(status)).toBeGreaterThanOrEqual(4.5)
  await status.click()
  const badge = page.getByRole("region", { name: title }).getByText(deManager.display.status.online, { exact: true })
  expect(await contrast(badge)).toBeGreaterThanOrEqual(4.5)
})

test("HV2 H19 roster and its confirmation buttons change only the background", async ({ page }) => {
  await openStage(page, STAGE_VIEWPORTS[0]!, { ...lobby, manager: true, players: players(1) })
  const avatar = page.getByTestId("kick-btn-player-0")
  await expectHover(avatar, "background")
  await avatar.click()
  const dialog = page.getByRole("alertdialog")
  const cancel = dialog.getByRole("button", { name: deCommon.cancel })
  const confirm = dialog.getByRole("button", { name: deManager.kickPlayer.confirm })
  await expect(cancel).toBeFocused()
  await expectHover(cancel, "background")
  await expectHover(confirm, "background")
  expect(await contrast(confirm)).toBeGreaterThanOrEqual(4.5)
  await cancel.click()
  await expect(avatar).toBeFocused()
})

for (const presenterLayout of ["normal", "experience-immersive"] as const) {
  test(`HV2 H20 auto mode remains keyboard operable (${presenterLayout})`, async ({ page }) => {
    await openStage(page, STAGE_VIEWPORTS[0]!, { ...lobby, manager: true, presenterLayout })
    const auto = page.getByRole("switch", { name: deGame.controls.autoMode })
    await auto.press("Space")
    await expect(auto).toHaveAttribute("aria-checked", "true")
    await expect(auto).toBeFocused()
    await expect(auto).toHaveCSS("outline-style", "solid")
    await expectHover(auto, "background")
    await auto.press("Enter")
    await expect(auto).toHaveAttribute("aria-checked", "false")
  })
}

test.describe("HV2 touch lobby", () => {
  test.use({ hasTouch: true, isMobile: true })

  for (const viewport of PLAYER_VIEWPORTS) {
    test(`H21 host QR action is visible before tap at ${viewport.width}px`, async ({ page }) => {
      await openStage(page, viewport, { ...lobby, manager: true })
      expect(await page.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(false)
      const qr = page.getByRole("button", { name: deGame.enlargeQr })
      const label = qr.getByText(deGame.enlargeQr, { exact: true })
      await expect(label).toBeVisible({ timeout: 2000 })
      await expect(qr.locator("svg:not([aria-hidden])")).toBeVisible()
      expect(await hiddenEdges(label)).toEqual([])
      await shoot(page, `lobby-qr-host-${viewport.width}x${viewport.height}`)
      await label.tap()
      await expect(page.getByRole("alertdialog")).toBeVisible()
    })
  }
})

test("HV2 H21 QR trigger changes only the background on mouse hover", async ({ page }) => {
  await openStage(page, STAGE_VIEWPORTS[0]!, { ...lobby, manager: true })
  await expectHover(page.getByRole("button", { name: deGame.enlargeQr }), "background")
})

test("HV2 H22 kiosk fullscreen changes only the background", async ({ page }) => {
  await openStage(page, STAGE_VIEWPORTS[0]!, { status: "DISPLAY_REGISTER", data: null })
  await expectHover(page.getByRole("button", { name: deDisplay.fullscreen }), "background")
})

for (const [index, viewport] of PLAYER_VIEWPORTS.entries()) {
  const size = `${viewport.width}x${viewport.height}`

  test.describe(`player top bar at ${size}`, () => {
    test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: index === 0 ? 2 : 3 })

    test("the head counts from the first question on and keeps its place", async ({ page }) => {
      await openParty(page, viewport)
      const count = page.getByText("Frage 1 von 6", { exact: true })
      // The lobby already knows the first question, as after a reconnect.
      await expect(count).toHaveCount(0)
      await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_START", data: { subject: "Quiz", time: 3 } })
      await expect(page.getByRole("heading", { name: "Quiz" })).toBeVisible()
      await expect(count).toHaveCount(0)
      await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_PREPARED", data: { questionNumber: 1, totalAnswers: 4 } })
      await expect(count).toBeInViewport({ ratio: 1 })
      const before = await box(count)
      await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data: choiceQuestion })
      await expect(page.getByTestId("answer-btn-0")).toBeVisible()
      expect(await box(count)).toEqual(before)
    })
  })

  test(`Pyramid confidence stays actionable after answering at ${size}`, async ({ page }) => {
    await openParty(page, viewport)
    await receive(page, EVENTS.PLAYER.PYRAMID_STATUS, pyramidPlayerStatus)
    const selector = page.getByRole("region", { name: deGame.phone.worlds.confidence.title })
    const basel = page.getByRole("button", { name: /Basel/ })
    await expect(selector).toHaveCount(0)
    await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data: choiceQuestion })
    await basel.click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toEqual([
      { gameId: "game-1", data: { answerKey: 0, playerToken: "fixture-token", questionIndex: 0, clientMessageId: expect.any(String) } },
    ])
    await expect(selector).toHaveCount(0)
    await receive(page, EVENTS.GAME.STATUS, { name: "WAIT", data: { text: "game:waitingForAnswers" } })
    await expect(selector).toBeVisible()
    await expect(page.getByRole("heading", { name: deGame.phone.lobby.look })).toHaveCount(0)
    await expect(page.getByRole("status").filter({ hasText: deGame.sending })).toBeAttached()
    await shoot(page, `vote-wait-${size}`)
    const [answer] = await sent(page, EVENTS.PLAYER.SELECTED_ANSWER) as { data: { clientMessageId: string } }[]
    await receive(page, EVENTS.PLAYER.ANSWER_ACK, {
      accepted: true, reason: "ok", serverReceivedAtMs: 1, clientMessageId: answer!.data.clientMessageId,
    })
    await expect(page.getByRole("status").filter({ hasText: deGame.phone.lobby.saved })).toBeAttached()
    // The host changes the time: the same question comes again, still answered.
    await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data: choiceQuestion })
    await expect(selector).toBeVisible()
    await expect(basel).toHaveCount(0)
    for (const level of ["high", "medium", "low"]) {
      expect(await hiddenEdges(page.getByTestId(`pyramid-confidence-${level}`))).toEqual([])
    }
    expect(await sent(page, EVENTS.PLAYER.SELECT_CONFIDENCE)).toEqual([])
    await page.waitForTimeout(350)
    await page.getByTestId("pyramid-confidence-high").click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECT_CONFIDENCE)).toEqual([
      { gameId: "game-1", playerToken: "fixture-token", confidence: "high" },
    ])
    await receive(page, EVENTS.GAME.UPDATE_QUESTION, { current: 2, total: 2 })
    await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_PREPARED", data: { totalAnswers: 4, questionNumber: 2, questionType: "choice" } })
    await expect(basel).toHaveCount(0)
    await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_QUESTION", data: { question: "Q2", cooldown: 5 } })
    await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data: choiceQuestion })
    await expect(basel).toBeEnabled()
    await expect(selector).toHaveCount(0)
    await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: "game-1",
      status: { name: "SELECT_ANSWER", data: choiceQuestion },
      player: { username: "Lena", points: 0 },
      currentQuestion: { current: 2, total: 2 },
      alreadyAnswered: true,
      pyramidPlayerStatus,
    })
    await expect(selector).toBeVisible()
  })

  const type = (["type-answer", "brainstorm", "word-cloud"] as const)[index]
  test(`${type} validates its length and retries a rejected answer at ${size}`, async ({ page }) => {
    await openParty(page, viewport)
    await receive(page, EVENTS.GAME.UPDATE_QUESTION, { current: 1, total: 2 })
    await receive(page, EVENTS.GAME.STATUS, {
      name: "SELECT_ANSWER", data: { ...choiceQuestion, type, answers: [] },
    })
    const input = page.getByTestId(`${type}-input`)
    const submit = page.getByTestId(`${type}-submit`)
    const oversized = "答".repeat(type === "type-answer" ? 201 : 134)
    await input.fill(oversized)
    await expect(submit).toBeDisabled()
    await input.press("Enter")
    await expect(input).toHaveAccessibleDescription(deErrors.game.answerTextTooLong)
    await expect(input).toHaveValue(oversized)
    expect(await sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toEqual([])

    const draft = `${"答".repeat(type === "type-answer" ? 199 : 133)}a`
    await input.fill(draft)
    await submit.click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toEqual([
      { gameId: "game-1", data: { answerKey: -1, answerText: draft, playerToken: "fixture-token", questionIndex: 0, clientMessageId: expect.any(String) } },
    ])
    await expect(page.getByTestId("answer-submitted")).toHaveCount(0)
    await receive(page, EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
    await expect(page.getByText(deErrors.game.invalidAnswer, { exact: true })).toBeVisible()
    await expect(input).toHaveValue(draft)
    await expect(input).toBeEnabled()
    await expect(page.getByTestId("answer-submitted")).toHaveCount(0)
    await input.fill("Bern")
    await submit.click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toHaveLength(2)
  })
}

for (const viewport of PLAYER_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`a wrapped question and grouped result points stay visible at ${size}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await openParty(page, viewport)
    await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_QUESTION", data: { question: "W".repeat(60), cooldown: 5 } })
    const question = page.getByTestId("question-text")
    await expect(question).toBeVisible()
    expect(await question.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_RESULT", data: {
      correct: true, message: "game:correct", points: 98765, myPoints: 98765, rank: 1, aheadOfMe: null,
    } })
    const score = page.getByTestId("phone-result-points").locator(":scope > span")
    await expect(score).toHaveText("+98’765", { useInnerText: true })
    expect(await hiddenEdges(score)).toEqual([])
  })

  test(`locked matching stays opaque and readable at ${size}`, async ({ page }) => {
    await openParty(page, viewport)
    await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data: {
      type: "matching", question: "Welche Antwort passt?", time: 30, totalPlayer: 3,
      matchItems: [{ label: "Schweiz", options: ["Bern", "Rom"] }],
    } })
    const tiles = page.getByTestId(/^slot-option-0-\d+$/)
    await expect(tiles.nth(0)).toHaveAttribute("data-testid", "slot-option-0-0")
    await expect(tiles.nth(1)).toHaveAttribute("data-testid", "slot-option-0-1")
    await tiles.filter({ hasText: "Bern" }).click()

    const row = page.getByTestId("slot-row-0")
    await expect(row).toHaveText("SchweizBern")
    const submit = page.getByTestId("slot-submit")
    await expect(submit).toBeEnabled()
    const activeFill = (await paint(submit)).background
    await page.waitForTimeout(350) // Leave the double-tap window between selection and review.
    await submit.click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toMatchObject([
      { data: { questionIndex: 0, answerText: "[0]" } },
    ])
    for (const control of [row, submit]) {
      await expect(control).toBeDisabled()
      await expect(control).toHaveCSS("opacity", "1")
      expect(await contrast(control)).toBeGreaterThanOrEqual(4.5)
    }
    expect((await paint(submit)).background).not.toBe(activeFill)
  })

  test(`collected Pyramid items are announced in German at ${size}`, async ({ page }) => {
    await openParty(page, viewport)
    await receive(page, EVENTS.PLAYER.PYRAMID_STATUS, pyramidPlayerStatus)
    await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_RESULT", data: {
      correct: true, message: "game:correct", points: 50, myPoints: 50, rank: 1, aheadOfMe: null,
    } })
    for (const itemId of ["push-down", "skip"]) {
      await receive(page, EVENTS.PLAYER.ITEM_GRANTED, { gameId: "game-1", itemId, newCount: 1, teamId: "blue" })
    }
    // Several items of one question share a line.
    const notice = page.getByRole("status").filter({ hasText: deGame.pyramid.item.skip.label })
    await expect(notice).toHaveCount(1)
    await expect(notice).toContainText(`${deGame.pyramid.item["push-down"].label} 1`)
    await expect(notice).toBeInViewport({ ratio: 1 })
    await shoot(page, `items-${size}`)
  })
}

/** The live page of a child, with the server's answer to its first question. Only that opens the answers. */
async function openParty(page: Page, viewport: Viewport, options: { theme?: Partial<Theme>; teamId?: string } = {}) {
  await openStage(page, viewport, { status: "PARTY", data: null, theme: options.theme })
  await expect.poll(() => sent(page, EVENTS.PLAYER.RECONNECT)).toHaveLength(1)
  await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, {
    gameId: "game-1", player: { username: "Lena", points: 0, teamId: options.teamId },
    currentQuestion: { current: 1, total: 6 }, alreadyAnswered: false,
    status: { name: "WAIT", data: { text: "game:waitingForPlayers", teamMode: Boolean(options.teamId) } },
  })
  await expect(page.getByTestId("waiting-room")).toBeVisible()
}

const finaleRows = [
  { username: "Spielerin 1", points: 24_000, rank: 1 },
  { username: "Spielerin 2", points: 23_690, rank: 2 },
  { username: "Lena", points: 23_690, rank: 2 },
  { username: "Spielerin 4", points: 23_070, rank: 4 },
]

async function openFinale(page: Page, viewport: Viewport, theme?: Partial<Theme>, winnerTeamIds?: string[]) {
  await openParty(page, viewport, { theme, teamId: winnerTeamIds?.[0] })
  await receive(page, EVENTS.EXPERIENCE.TRANSITION, {
    mode: winnerTeamIds ? "flowerBattle" : "pyramidClimb", phase: "game_complete", phaseStartedAtServerMs: 0, revision: 1, answered: 2, total: 2,
    terminalView: "final_results",
    resultsProjection: {
      playerRank: 2, winnerTeamIds, displayResults: finaleRows,
      teamStandings: winnerTeamIds?.map((teamId) => ({ teamId, points: 40_000, playerCount: 2, growthStage: 9 })),
    },
  })
  await receive(page, EVENTS.GAME.STATUS, { name: "FINISHED", data: {
    subject: "Wintertiere", rank: 2, playerCount: 4, endScreen: "full",
    recap: { myRecap: { accuracyPct: 50, achievements: ["first_correct", "sharpshooter"], correct: 1, fastestMs: 1300, peakStreak: 1, rank: 2, wrong: 1 } },
  } })
  await expect(page.getByTestId("finale-container")).toBeVisible()
}

for (const viewport of PLAYER_VIEWPORTS) {
  test(`flowerBattle shows the winning teams and the child's own rank at ${viewport.width}`, async ({ page }) => {
    await openFinale(page, viewport, undefined, ["blue", "red"])
    const finale = page.getByTestId("finale-container")
    await expect(finale.getByRole("heading", { name: "Adler und Fuchs gewinnen" })).toBeInViewport({ ratio: 1 })
    await expect(finale.getByText(/^Lena, 23[’']690 Punkte, Platz 2$/)).toBeInViewport({ ratio: 1 })
  })
}

test("top3 lists the fifth player below the first three", async ({ page }) => {
  await openParty(page, PHONE)
  await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, {
    gameId: "game-1", player: { username: "Lena", points: 1850 },
    currentQuestion: { current: 6, total: 6 },
    status: { name: "FINISHED", data: { subject: "Wintertiere", rank: 5, playerCount: 12, endScreen: "top3",
      recap: { myRecap: { accuracyPct: 50, achievements: [], correct: 3, fastestMs: 1300, peakStreak: 1, rank: 5, wrong: 3 } } } },
  })
  await receive(page, EVENTS.EXPERIENCE.TRANSITION, {
    mode: "pyramidClimb", phase: "game_complete", phaseStartedAtServerMs: 0, revision: 1, answered: 5, total: 5,
    terminalView: "final_results",
    resultsProjection: {
      playerRank: 5,
      displayResults: [
        { username: "Ada", points: 2400, rank: 1 },
        { username: "Noa", points: 2300, rank: 2 },
        { username: "Mia", points: 2000, rank: 3 },
      ],
    },
  })
  const finale = page.getByTestId("finale-container")
  await expect(finale.getByRole("heading", { name: /^Lena, du hast 1[’']850$/ })).toBeVisible()
  await expect(finale.getByText("Platz 5 von 12")).toBeVisible()
  await finale.getByRole("button", { name: deGame.finalResults.standings }).click()
  await expect(finale.getByRole("listitem")).toHaveCount(4)
  await expect(finale.locator('[aria-current="true"]')).toContainText(/5.*Lena.*1[’']850/)
})

test("zero points are named behind the own result, also in empty and ambiguous standings", async ({ page }) => {
  await openParty(page, PHONE)
  await receive(page, EVENTS.GAME.STATUS, { name: "FINISHED", data: { subject: "Wintertiere", rank: 1 } })
  const finale = {
    mode: "deepSeaEscape", phase: "game_complete", phaseStartedAtServerMs: 0, answered: 1, total: 1,
    terminalView: "final_results",
  }
  await page.getByRole("button", { name: deGame.phone.finish.details }).click()
  const points = page.getByRole("definition").first()
  const tied = { username: "Lena", points: 0, rank: 1 }
  for (const [revision, displayResults] of [[1, []], [2, [tied, tied]]] as const) {
    await receive(page, EVENTS.EXPERIENCE.TRANSITION, {
      ...finale, revision, resultsProjection: { playerRank: 1, displayResults },
    })
    await expect(points).toHaveText("0")
  }
})

test("finishing restores missed unlocks and opens the trophies without losing the sticker", async ({ page }) => {
  await openParty(page, PHONE)
  await page.evaluate(() => localStorage.setItem("rahoot_achievements", '{"first_correct":3}'))
  const finish = { name: "FINISHED", data: {
    subject: "Wintertiere", rank: 2, playerCount: 4,
    top: finaleRows.map(({ username, points }, i) => ({ id: String(i), clientId: String(i), connected: true, streak: 0, username, points })),
    recap: { myRecap: { accuracyPct: 100, achievements: ["first_correct", "perfect_game", "participation"],
      correct: 1, fastestMs: 1300, peakStreak: 1, rank: 2, wrong: 0 } },
  } }
  await receive(page, EVENTS.GAME.STATUS, finish)
  await expect(page.getByTestId("player-finished-new-game")).toBeVisible()
  await receive(page, EVENTS.GAME.STATUS, finish)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("rahoot_achievements")!)))
    .toEqual({ first_correct: 3, perfect_game: 1, participation: 1 })
  await page.getByRole("button", { name: deGame.phone.finish.trophies }).click()
  await expect(page.getByRole("heading", { name: "Lena, deine 3 Trophäen" })).toBeVisible()
  await expect(page.getByRole("listitem")).toHaveCount(3)
  await page.getByRole("button", { name: "Zurück" }).click()
  await expect(page.getByRole("button", { name: deGame.phone.finish.sticker })).toBeVisible()
})

for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 640 }, ...PLAYER_VIEWPORTS, { width: 820, height: 1180 }]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`an experience finale names the own rank once and leads on to the table at ${size}`, async ({ page }) => {
    await openFinale(page, viewport)
    const finale = page.getByTestId("finale-container")
    const heading = finale.getByRole("heading", { name: "Lena, Platz 2" })
    await expect(heading).toBeInViewport({ ratio: 1 })
    await expect(finale.getByText(/^von 4, mit 23[’']690 Punkten$/)).toBeInViewport({ ratio: 1 })
    await expect(finale.getByText("Spielerin 1")).toHaveCount(0)
    await shoot(page, `finale-${size}`)
    await finale.getByRole("button", { name: deGame.finalResults.standings }).click()
    const ownRow = finale.locator('[aria-current="true"]')
    await expect(ownRow).toHaveCount(1)
    await expect(ownRow).toContainText(/2.*Lena.*23[’']690/)
    expect(await hiddenEdges(ownRow)).toEqual([])
    await shoot(page, `finale-end-${size}`)
  })
}

test("the links of the finale stay readable with a white primary colour", async ({ page }) => {
  await openFinale(page, PHONE, LIGHT_PRIMARY)
  const link = page.getByRole("button", { name: deGame.finalResults.standings })
  await expect(link).toHaveCSS("text-decoration-line", "underline")
  await shoot(page, "finale-end-light-375x667")
  await page.getByRole("button", { name: deGame.phone.finish.sticker }).focus()
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  await expect(link).toBeFocused()
  await expect(link).toHaveCSS("outline-width", "2px")
  await shoot(page, "finale-end-light-focus-375x667")
  const { text, outline, field } = await link.evaluate((el) => {
    const context = document.createElement("canvas").getContext("2d")!
    const hex = (color: string) => {
      context.fillStyle = color
      return String(context.fillStyle)
    }
    const style = getComputedStyle(el)
    return {
      text: hex(style.color),
      outline: hex(style.outlineColor),
      field: hex(getComputedStyle(el.closest(".phone-board-below")!).backgroundColor),
    }
  })
  expect(contrastRatio(text, field)).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatio(outline, field)).toBeGreaterThanOrEqual(3)
})

for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 640 }, ...PLAYER_VIEWPORTS]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`player answer status is fully on screen at ${size}`, async ({ page }) => {
    const question = { name: "SELECT_ANSWER", data: { ...choiceQuestion, totalPlayer: 30 } }
    await openParty(page, viewport)
    await receive(page, EVENTS.GAME.STATUS, question)
    const tile = page.getByRole("button", { name: /Basel/ })
    await tile.click()
    await expect(tile).toBeDisabled()

    // What the server sends for a counted answer, in this order.
    const [answer] = await sent(page, EVENTS.PLAYER.SELECTED_ANSWER) as { data: { clientMessageId: string } }[]
    await receive(page, EVENTS.GAME.STATUS, { name: "WAIT", data: { text: "game:waitingForAnswers" } })
    const look = page.getByRole("heading", { name: deGame.phone.lobby.look })
    const sending = page.locator("[data-phone-board]").getByText(deGame.sending)
    await expect(sending).toBeVisible()
    await expect(page.getByTestId("answer-check")).toHaveCount(0)
    for (const part of [sending, look]) expect(await hiddenEdges(part)).toEqual([])
    await receive(page, EVENTS.PLAYER.ANSWER_ACK, {
      accepted: true, reason: "ok", serverReceivedAtMs: 1, clientMessageId: answer!.data.clientMessageId,
    })
    const saved = page.getByTestId("answer-submitted")
    await expect(saved).toContainText(deGame.phone.lobby.saved)
    await expect(sending).toHaveCount(0)
    await shoot(page, `te1/answer-saved-wait-${size}`)
    await expect(page.getByTestId("answer-check").locator("svg")).toBeVisible()
    await receive(page, EVENTS.GAME.PLAYER_ANSWER, 17)
    const count = page.getByText("17 von 30 haben geantwortet")
    for (const part of [saved, look, count]) expect(await hiddenEdges(part)).toEqual([])

    // After a reload the open question comes back with the answer locked.
    await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: "game-1", status: question, player: { username: "Lena", points: 0 },
      currentQuestion: { current: 1, total: 6 }, alreadyAnswered: true,
    })
    await expect(tile).toBeDisabled()
    await shoot(page, `te1/answer-saved-${size}`)
    for (const part of [tile, page.getByRole("timer")]) expect(await hiddenEdges(part)).toEqual([])
  })
}

for (const viewport of STAGE_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  for (const screen of ["host", "beamer"]) {
    const answer = { time: 20, totalPlayer: 3, question: "Welche Antwort passt?", submittedBy: "Klasse 5b" }
    for (const [status, data] of [
      ["SHOW_QUESTION", { question: "Welche Antwort passt?", cooldown: 5, submittedBy: "Klasse 5b" }],
      ["SELECT_ANSWER", { ...answer, type: "wortarten", sentence: "Der Hund bellt", tokens: ["Der", "Hund", "bellt"], posSet: ["Nomen"] }],
      ["SELECT_ANSWER", { ...answer, type: "sequencing", shuffledItems: [{ id: "a", label: "Frühling" }, { id: "b", label: "Sommer" }] }],
      ["SELECT_ANSWER", { ...answer, type: "matching", matchItems: [{ label: "Schweiz", options: ["Bern", "Paris"] }] }],
      ["SELECT_ANSWER", { ...answer, type: "word-cloud", answers: ["Schnee", "Donaudampfschifffahrtsgesellschaft"] }],
      ["SHOW_RESPONSES", { question: "Was passt?", type: "matching", responses: {}, correctMatches: ["Bern"], correctMatchPairs: [["Schweiz", "Bern"]] }],
      ["SHOW_RESPONSES", { question: "Was fällt dir ein?", type: "word-cloud", responses: {}, textResponses: { Schnee: 9, Donaudampfschifffahrtsgesellschaft: 1 } }],
    ] as const) {
      const phase = "type" in data ? `${status} ${data.type}` : status
      test(`the last row can read every text of the ${screen} at ${size} (${phase})`, async ({ page }) => {
        await openStage(page, viewport, { status, data, manager: screen === "host", beamer: screen === "beamer" })
        await expect(page.getByRole("heading").first()).toBeVisible()
        expect.soft(await tooSmall(page), phase).toEqual([])
      })
    }

    test(`${screen} answer phase HUD is readable and fits at ${size}`, async ({ page }) => {
      await openStage(page, viewport, {
        status: "SELECT_ANSWER", manager: screen === "host", beamer: screen === "beamer", data: choiceQuestion,
      })
      const timer = page.getByRole("timer")
      const track = page.getByTestId("time-bar-track")
      const answered = page.getByText(deGame.hud.answers, { exact: true })
      const cards = page.getByRole("button", { name: /Basel|Bern|Genf|Lugano/ })
      const fontSize = (locator: Locator) => locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      await expect(cards).toHaveCount(4)
      expect((await box(track)).height).toBeGreaterThanOrEqual(viewport.height * 0.014 - 0.1)
      expect(await fontSize(timer)).toBeCloseTo(viewport.height * 0.07, 0)
      expect(await fontSize(answered)).toBeGreaterThan(16)
      expect((await box(track)).bottom).toBeLessThanOrEqual((await box(page.getByTestId("question-text"))).y)
      expect(await tooSmall(page)).toEqual([])
      expect(await hiddenEdges(timer)).toEqual([])
      expect(await hiddenEdges(cards)).toEqual([])
    })

    test(`HV2 H23 ${screen} reveal keeps answers static and vote counts visible at ${size}`, async ({ page }) => {
      await openStage(page, viewport, {
        status: "SHOW_RESPONSES",
        manager: screen === "host",
        beamer: screen === "beamer",
        data: {
          question:
            "Welcher der folgenden Planeten unseres Sonnensystems hat die meisten bekannten Monde und zugleich ein gut sichtbares Ringsystem?",
          answers: ["Merkur", "Saturn", "Mars", "Venus"],
          // 8, 84, 4 and 4 percent: three of the four bars are short.
          responses: { 0: 2, 1: 21, 2: 1, 3: 1 },
          solutions: [1],
          type: "choice",
        },
      })
      const view = page.getByTestId("responses-view")
      const cards = view.getByText(/^(Merkur|Saturn|Mars|Venus)$/).locator("xpath=../..")
      await expect(cards).toHaveCount(4)
      await expect(view.getByRole("button")).toHaveCount(0, { timeout: 1000 })
      for (const card of await cards.all()) {
        expect(await card.evaluate((el: HTMLElement) => el.tabIndex)).toBe(-1)
        await expect(card).toHaveCSS("cursor", "auto")
      }
      // The question really takes two lines.
      const heading = view.getByRole("heading")
      const lineHeight = await heading.evaluate((el) =>
        Number.parseFloat(getComputedStyle(el).lineHeight),
      )
      expect((await box(heading)).height).toBeGreaterThan(lineHeight * 1.5)
      // Below 1.19 the umlauts of Rubik touch the letters of the line above.
      expect(lineHeight / await heading.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(1.19)
      expect(await tooSmall(page)).toEqual([])
      await shoot(page, `ag01/aufloesung-${screen}-${size}`)

      expect(await hiddenEdges(cards)).toEqual([])
      const counts = page.locator(
        ':has(> [data-testid^="distribution-bar-"]) > span > span.tabular-nums',
      )
      await expect(counts).toHaveText(["2", "21", "1", "1"])
      expect(await hiddenEdges(counts)).toEqual([])
      const toolbar = page.getByTestId("presenter-toolbar")
      await expect(toolbar).toHaveCount(screen === "host" ? 1 : 0)
      const top = screen === "host" ? (await box(toolbar)).bottom : 0
      expect((await box(heading)).y).toBeGreaterThanOrEqual(top)
    })
  }
}

for (const viewport of [...STAGE_VIEWPORTS, { width: 1280, height: 720 }]) {
  const size = `${viewport.width}x${viewport.height}`

  for (const screen of ["host", "beamer"]) {
    test(`${screen} deep-sea ranking shows a class of 30 without scrolling at ${size}`, async ({ page }) => {
      await openStage(page, viewport, {
        status: "FINISHED",
        manager: screen === "host",
        beamer: screen === "beamer",
        data: {
          mode: "deepSeaEscape",
          terminalView: "final_results",
          resultsProjection: { displayResults: ranking(30) },
        },
      })
      const list = page.getByTestId("finale-container").getByRole("list")
      const cards = list.getByRole("listitem")
      await expect(cards).toHaveCount(30)
      await shoot(page, `tiefsee/endrangliste-${screen}-${size}`)

      expect(await hiddenEdges(cards)).toEqual([])
      expect(
        await list.evaluate((el) => el.scrollHeight - el.clientHeight),
      ).toBeLessThanOrEqual(0)

      // Reading order: rank 1 top left, then down each column.
      const rects = await Promise.all(
        (await cards.all()).map(async (card) => ({
          rank: Number(await card.locator("[aria-hidden]").first().textContent()),
          ...(await box(card)),
        })),
      )
      const visual = [...rects].sort((a, b) => a.x - b.x || a.y - b.y)
      expect(visual.map(({ rank }) => rank)).toEqual(
        Array.from({ length: 30 }, (_, i) => i + 1),
      )
      for (const start of [0, 10, 20]) {
        const top = rects[start]!
        expect(top.y).toBe(rects[0]!.y)
        expect(rects.slice(start, start + 10).every(({ x }) => x === top.x)).toBe(true)
      }
    })
  }
}

for (const viewport of STAGE_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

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
    await expect(qr.locator("svg:not([aria-hidden])")).toBeVisible()
    await shoot(page, `ag02/lobby-${size}`)

    for (const part of [
      page.getByRole("img", { name: "Razzoozle" }),
      page.getByTestId("game-pin"),
      counter,
      qr,
    ]) {
      expect(await hiddenEdges(part)).toEqual([])
    }
    if (await page.getByTestId("join-field").count()) {
      expect((await box(qr)).bottom).toBeLessThanOrEqual((await box(counter)).y)
    } else {
      expect((await box(counter)).bottom).toBeLessThanOrEqual((await box(qr)).y)
    }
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
      expect(rect.y).toBeGreaterThanOrEqual(toolbar.bottom)
      expect(rect.bottom).toBeLessThanOrEqual(viewport.height)
    }
  })
}

test("deep-sea ranking keeps rank 1 reachable when it overflows", async ({ page }) => {
  await openStage(page, STAGE_VIEWPORTS[0]!, {
    status: "FINISHED",
    manager: true,
    data: {
      mode: "deepSeaEscape",
      terminalView: "final_results",
      resultsProjection: { displayResults: ranking(60) },
    },
  })
  const list = page.getByTestId("finale-container").getByRole("list")
  const cards = list.getByRole("listitem")
  await expect(cards).toHaveCount(60)
  expect(
    await list.evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeGreaterThan(0)
  expect(await hiddenEdges(cards.first())).toEqual([])
  await cards.last().scrollIntoViewIfNeeded()
  expect(await hiddenEdges(cards.last())).toEqual([])
})

for (const viewport of [PHONE, STAGE_VIEWPORTS[0]]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`enlarged QR code works by keyboard and fits the dialog at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "SHOW_ROOM",
      manager: true,
      data: { text: "game:waitingForPlayers", inviteCode: "123456" },
    })
    const trigger = page.getByRole("button", { name: deGame.enlargeQr })
    await expect(trigger).toBeVisible()
    const hasFocus = () => trigger.evaluate((el) => el === document.activeElement)
    // The presenter toolbar comes first in the tab order.
    for (let i = 0; i < 30 && !(await hasFocus()); i += 1) {
      await page.keyboard.press("Tab")
    }
    await expect(trigger).toBeFocused()
    await page.keyboard.press("Enter")

    const dialog = page.getByRole("alertdialog")
    const close = dialog.getByRole("button", { name: deCommon.close, exact: true })
    await expect(close).toBeFocused()
    const code = dialog.locator("svg[viewBox^='0 0 656']")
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

    await page.keyboard.press("Enter")
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })
}

const fixtureImage = (width: number, height: number) => ({
  type: "image",
  url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="navy"/></svg>`)}`,
})

const mediaFixtures = { image: fixtureImage(800, 600) }



for (const viewport of PLAYER_VIEWPORTS) {
  test(`HV3 study navigation gives hover feedback and offers Done at the end at ${viewport.width}px`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "STUDY",
      data: { subject: "Lernen", questions: [{ question: "Erste Frage" }, { question: "Zweite Frage" }] },
    })
    const prev = page.getByTestId("study-prev")
    const next = page.getByTestId("study-next")
    const fill = (button: Locator) => button.evaluate((element) => getComputedStyle(element).backgroundColor)
    await expect(prev).toBeDisabled()
    const inactivePrev = await fill(prev)
    await hoverInPlace(prev)
    await expect(prev).toHaveCSS("background-color", inactivePrev)
    const activeNext = await fill(next)
    await hoverInPlace(next)
    await expect(next).not.toHaveCSS("background-color", activeNext)
    await next.click()
    await expect(page.getByTestId("study-question")).toHaveText("Zweite Frage")
    await expect(next).toBeEnabled()
    await expect(next).toHaveText(deGame.phone.study.done)
    await expect(prev).toBeEnabled()
    const activePrev = await fill(prev)
    await hoverInPlace(prev)
    await expect(prev).not.toHaveCSS("background-color", activePrev)
  })
}

async function expectMediaLoaded(player: Locator, media: string) {
  await expect(player).toBeVisible()
  if (media === "image") {
    await expect.poll(() => player.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(800)
  }
  if (media === "video") {
    await expect.poll(() => player.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(2)
    expect(await player.evaluate((el: HTMLVideoElement) => [el.videoWidth, el.videoHeight])).toEqual([160, 90])
  }
}

const twoLines = "Welche dieser Städte liegen direkt an der Aare?"
const threeLines = "Welche dieser vier Schweizer Städte liegen direkt an der Aare und haben eine alte Holzbrücke?"

const LAPTOP_PREVIEW_VIEWPORTS = [
  { width: 1366, height: 650 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]

for (const { role, path, viewports } of [
  { role: "manager", path: "/party/manager/game-1", viewports: [...STAGE_VIEWPORTS, ...LAPTOP_PREVIEW_VIEWPORTS] },
  { role: "beamer", path: "/display/play", viewports: [...STAGE_VIEWPORTS, ...LAPTOP_PREVIEW_VIEWPORTS, { width: 800, height: 768 }, { width: 3840, height: 2160 }] },
]) {
  for (const viewport of viewports) {
    const phone = PLAYER_VIEWPORTS.includes(viewport)
    const size = `${viewport.width}x${viewport.height}`
    test.describe(`question preview for ${role} at ${size}`, () => {
      test.use({ deviceScaleFactor: phone ? viewport === PHONE ? 2 : 3 : 1 })

      const questions = phone ? [threeLines] : [choiceQuestion.question, "Welche dieser vier Schweizer Städte  \nliegen direkt an der Aare?"]
      for (const [index, question] of questions.entries()) {
        const shape = phone ? "long" : index === 0 ? "single-line" : "two-line"
        test(`keeps the ${shape} question, image and timer visible while loading`, async ({ page }) => {
          const url = "https://slow-media.invalid/preview.svg"
          let release = () => {}
          const imagePending = new Promise<void>((resolve) => { release = resolve })
          await page.route(url, async (route) => {
            await imagePending
            await route.fulfill({
              contentType: "image/svg+xml",
              body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="100%" height="100%" fill="navy"/></svg>',
            })
          })
          await page.addInitScript((url) => history.replaceState(null, "", url), path)
          await openStage(page, viewport, {
            status: "SHOW_QUESTION",
            manager: role === "manager",
            beamer: role === "beamer",
            data: { question, cooldown: 5, media: { type: "image", url } },
          })
          const heading = page.getByTestId("question-text")
          const image = heading.locator("..").locator("img")
          const timer = page.getByRole("timer")
          await expect(image).toBeVisible()
          await expect(image).toHaveJSProperty("naturalWidth", 0)
          await page.evaluate(() => document.fonts.ready)
          const parts = [heading, image, timer]
          const before = await Promise.all(parts.map(box))
          const hiddenBefore = (await Promise.all(parts.map(hiddenEdges))).flat()
          release()

          await expectMediaLoaded(image, "image")
          expect(hiddenBefore).toEqual([])
          expect((await Promise.all(parts.map(hiddenEdges))).flat()).toEqual([])
          expect(await Promise.all(parts.map(box))).toEqual(before)
          if (viewport.width >= 768) {
            const divider = await box(page.locator(".stage-board-below"))
            const track = await box(page.getByTestId("time-bar-track"))
            expect(before[1]!.bottom).toBeCloseTo(divider.y, 0)
            expect(before[1]!.height).toBeGreaterThanOrEqual((viewport.height - track.bottom) * 0.4)
          } else {
            expect(before[1]!.height).toBeCloseTo(viewport.height * 0.28, 0)
          }
        })
      }
    })
  }
}

const lightAnswers = {
  answerTextColor: "#ffffff",
  answerColors: ["#142432", "#142432", "#142432", "#142432"],
} satisfies Partial<Theme>

/** Total scroll offset of the page and every scroll container around the board. */
const scrollOffset = (inner: Locator) =>
  inner.evaluate((el) => {
    let offset = 0
    for (let node = el.parentElement; node; node = node.parentElement) {
      offset += node.scrollTop
    }
    return offset
  })

const overlaps = async (parts: Record<string, Locator>) => {
  const rects = await Promise.all(
    Object.entries(parts).map(async ([name, part]) => ({ name, ...(await box(part)) })),
  )
  return rects.flatMap((a, i) =>
    rects.slice(i + 1)
      .filter((b) => a.x < b.right - 1 && b.x < a.right - 1 && a.y < b.bottom - 1 && b.y < a.bottom - 1)
      .map((b) => `${a.name} x ${b.name}`),
  )
}

const pictureQuestion = {
  ...choiceQuestion,
  question: "Welcher der folgenden Planeten unseres Sonnensystems hat die meisten bekannten Monde und ein Ringsystem?",
  answers: ["Merkur", "Saturn", "Mars", "Venus"],
  media: fixtureImage(1600, 1600),
}
const phoneSize = `${PHONE.width}x${PHONE.height}`

for (const viewport of [{ width: 360, height: 640 }, ...PLAYER_VIEWPORTS]) {
  test(`Z042B phone and projector share the shuffled bank at ${viewport.width}`, async ({ page }) => {
    const chunks = ["laut", "Hund", "bellt", "Der", "kleine"]
    const order = ["Chur", "Genf", "Luzern", "Bern"]
    const questions = [
      { type: "sentence-builder", question: "Bilde einen Satz.", shuffledChunks: chunks },
      { type: "sequencing", question: "Ordne von West nach Ost.", shuffledItems: order.map((label, i) => ({ id: String([3, 0, 2, 1][i]), label })) },
    ]
    await openParty(page, viewport)
    const banks: string[][][] = []
    const readBank = (items: Locator) => items.evaluateAll(elements =>
      elements.map(el => [el.textContent ?? "", getComputedStyle(el).backgroundColor]))
    for (const question of questions) {
      const data = { ...question, timeLimit: false, time: 3600, totalPlayer: 40 }
      await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data })
      const options = page.getByTestId(/^(sentence-chunk|sequencing-item)-/)
      await expect(options).toHaveText(question.shuffledChunks ?? order)
      await useAppFont(page)
      await shoot(page, `phone-${question.type}-${viewport.width}`)
      banks.push(await readBank(options))
    }
    await page.setViewportSize({ width: 1366, height: 768 })
    for (const [i, data] of questions.entries()) {
      await renderStage(page, { status: "SELECT_ANSWER", data: { ...data, time: 125, totalPlayer: 40 }, beamer: true })
      const items = page.locator(".stage-board-below li")
      await expect(items).toHaveCount(banks[i]!.length)
      expect.soft(await readBank(items)).toEqual(banks[i])
    }
  })
}

if (process.env.H031_SHOTS_DIR) {
  const europe = readFileSync(join(SRC, "../public/media/europe-natural-earth.webp")).toString("base64")
  for (const [screen, sizes] of [
    ["phone", [{ width: 390, height: 844 }, { width: 360, height: 640 }]],
    ["beamer", [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]],
  ] as const) {
    for (const viewport of sizes) {
      for (const [name, question] of Object.entries({
        choice: choiceQuestion,
        image: { ...choiceQuestion, question: "Wo liegt die Schweiz?", answers: ["Mitteleuropa", "Nordeuropa", "Südeuropa", "Osteuropa"],
          media: { type: "image", url: `data:image/webp;base64,${europe}` } },
        slider: { ...choiceQuestion, type: "slider", question: "Wie lang ist der Rhein?", min: 0, max: 3000, step: 1, unit: "km" },
        poll: { ...choiceQuestion, type: "poll", question: "Welche Stadt besuchen wir?" },
      })) {
        test(`H031 screenshots ${screen} ${name} ${viewport.width}x${viewport.height}`, async ({ page }) => {
          const now = Date.now()
          const data = { ...question, serverNowMs: now, questionStartAtServerMs: now - 8000, answerDeadlineAtServerMs: now + 12000 }
          if (screen === "phone") {
            await openParty(page, viewport)
            await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data })
          } else {
            await openStage(page, viewport, { status: "SELECT_ANSWER", data, manager: true, beamer: true })
          }
          await expect(page.getByTestId("question-text")).toBeVisible()
          await expect(page.getByRole("timer")).toBeVisible()
          if (name === "slider") {
            await expect(screen === "phone" ? page.getByTestId("slider-input") : page.locator('[data-mark="3000"]')).toBeVisible()
          } else {
            await expect(page.getByTestId("answer-btn-3")).toBeVisible()
          }
          if (name === "image") await expect.poll(() => page.getByRole("img", { name: question.question }).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
          await useAppFont(page)
          await page.screenshot({ path: join(process.env.H031_SHOTS_DIR!, `${screen}-${name}-${viewport.width}x${viewport.height}.png`) })
        })
      }
    }
  }
}

for (const beamer of [false, true]) {
  for (const viewport of [{ width: 667, height: 375 }, { width: 844, height: 390 }]) {
    test(`a small ${beamer ? "beamer" : "host"} window keeps its own layout at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      const answers = ["Rhein", "Donau", "Rhone", "Aare"]
      for (const question of [
        { type: "slider", min: 0, max: 3000, step: 1, unit: "km" },
        { type: "multiple-select", answers },
        { type: "choice", answers },
      ]) {
        await openStage(page, viewport, {
          status: "SELECT_ANSWER", manager: true, beamer,
          data: { time: 30, totalPlayer: 30, question: "Wie lang ist der Rhein?", ...question },
        })
        await expect(page.getByTestId("question-text")).toBeVisible()
        // What the classes for a phone held sideways change here.
        expect(await page.evaluate(() => {
          const all = [...document.querySelectorAll<HTMLElement>("#root *")]
          const layout = () => all.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect()
            return [x, y, width, height].map(Math.round).join(" ")
          })
          const before = layout()
          for (const el of all) el.classList.remove(...[...el.classList].filter((name) => name.startsWith("phone-sideways:")))
          const after = layout()
          return all.filter((_, i) => before[i] !== after[i]).map((el) => el.className)
        }), question.type).toEqual([])
      }
    })
  }
}

for (const status of ["SELECT_ANSWER", "SHOW_ROOM"] as const) {
  test(`the presenter popovers fit on a ${phoneSize} phone in ${status}`, async ({ page }) => {
    await openStage(page, PHONE, {
      status, manager: true, lowLatency: true, data: status === "SELECT_ANSWER" ? pictureQuestion : lobby.data,
    })
    await expect(page.getByTestId("presenter-toolbar")).toBeVisible()
    await receive(page, EVENTS.METRICS.HEALTH, { rtt: { p50: 25, p95: 40, count: 10 } })
    for (const id of ["display-control-popover", "display-status-popover", "low-latency-health-popover"]) {
      const trigger = page.locator(`button[aria-controls="${id}"]`)
      const popover = page.locator(`#${id}`)
      await trigger.click()
      await expect(popover).toBeVisible()
      expect.soft(await hiddenEdges(popover), id).toEqual([])
      await trigger.press("Escape")
      await expect(popover).toBeHidden()
    }
  })
}

test.describe("answer phase without overlaps", () => {
  for (const viewport of [STAGE_VIEWPORTS[0]!, { width: 1366, height: 650 }, STAGE_VIEWPORTS[2]!]) {
    const size = `${viewport.width}x${viewport.height}`

    for (const screen of ["host", "beamer"]) {
      test(`${screen} keeps question, picture, clock and tiles apart at ${size}`, async ({ page }) => {
        await openStage(page, viewport, {
          status: "SELECT_ANSWER", manager: true, beamer: screen === "beamer", data: pictureQuestion,
        })
        const heading = page.getByTestId("question-text")
        const picture = page.getByRole("img", { name: pictureQuestion.question })
        const timer = page.getByRole("timer")
        const tiles = page.locator('[data-testid^="answer-btn-"]')
        await expect(tiles).toHaveCount(4)
        await expect.poll(() => picture.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600)
        await shoot(page, `bildfrage-${screen}-${size}`)
        expect(await overlaps({
          heading, picture, timer, first: tiles.nth(0), second: tiles.nth(1), third: tiles.nth(2), last: tiles.nth(3),
        })).toEqual([])
        for (const part of [heading, picture, timer]) expect(await hiddenEdges(part)).toEqual([])
        // The question wraps, and a class can still make out the picture.
        expect((await box(heading)).height).toBeGreaterThan(viewport.height * 0.1)
        expect((await box(picture)).height).toBeGreaterThanOrEqual(160)
        // Nobody can scroll the beamer.
        if (screen === "beamer") expect(await hiddenEdges(tiles)).toEqual([])
      })
    }
  }

  test(`host phone shows a long question and the clock apart at ${phoneSize}`, async ({ page }) => {
    await openStage(page, PHONE, {
      status: "SELECT_ANSWER", manager: true, data: { ...choiceQuestion, question: pictureQuestion.question },
    })
    const heading = page.getByTestId("question-text")
    const timer = page.getByRole("timer")
    await expect(timer).toBeVisible()
    await shoot(page, `lange-frage-host-${phoneSize}`)
    expect(await hiddenEdges(timer)).toEqual([])
    // The first line starts in view, and the text never runs under the clock.
    const shown = await heading.evaluate((el) => {
      const text = el.getBoundingClientRect()
      const area = el.parentElement!.getBoundingClientRect()
      return { top: text.top - area.top, bottom: Math.min(text.bottom, area.bottom) }
    })
    expect(shown.top).toBeGreaterThanOrEqual(0)
    expect(shown.bottom).toBeGreaterThanOrEqual((await box(page.getByTestId("time-bar-track"))).bottom)
    expect((await box(heading)).y).toBeGreaterThanOrEqual((await box(page.getByTestId("presenter-toolbar"))).bottom)
  })

  for (const viewport of PLAYER_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`

    test(`player picture is centred and every tile is in view at ${size}`, async ({ page }) => {
      await openParty(page, viewport)
      await receive(page, EVENTS.GAME.STATUS, {
        name: "SELECT_ANSWER",
        data: {
          ...choiceQuestion, question: twoLines, media: fixtureImage(1600, 1600),
          serverSeq: 1, answerDeadlineAtServerMs: Date.now() + 60_000,
        },
      })
      const picture = page.getByRole("img", { name: twoLines })
      const tiles = page.locator('[data-testid^="answer-btn-"]')
      await expect(tiles).toHaveCount(4)
      await expect.poll(() => picture.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600)
      await shoot(page, `bildfrage-player-${size}`)
      const { x, width, height } = await box(picture)
      expect(Math.abs(x + width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2)
      expect(height).toBeGreaterThanOrEqual(96)
      expect(await overlaps({ picture, timer: page.getByRole("timer"), first: tiles.first() })).toEqual([])
      expect(await scrollOffset(tiles.first())).toBe(0)
      for (const part of [page.getByTestId("question-text"), picture, tiles]) expect(await hiddenEdges(part)).toEqual([])
      // The tap must not push the picture aside.
      await tiles.first().click()
      await expect(tiles.first()).toBeDisabled()
      const [answer] = await sent(page, EVENTS.PLAYER.SELECTED_ANSWER) as { data: { clientMessageId: string } }[]
      await receive(page, EVENTS.PLAYER.ANSWER_ACK, {
        accepted: true, reason: "ok", serverReceivedAtMs: 1, clientMessageId: answer!.data.clientMessageId,
      })
      expect((await box(picture)).width).toBeCloseTo(width, 0)
    })
  }

  for (const viewport of [...PLAYER_VIEWPORTS, { width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1280, height: 800 }]) {
    test.describe(`drop-pin result at ${viewport.width}x${viewport.height}`, () => {
      test.use({ deviceScaleFactor: viewport === PHONE ? 2 : viewport.width < 640 ? 3 : 1 })

      test("FC3 the full picture is in view", async ({ page }) => {
        await openParty(page, viewport)
        const { url: imageUrl } = fixtureImage(800, 600)
        await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_RESULT", data: {
          correct: true, message: "game:correct", points: 50, myPoints: 50, rank: 1, aheadOfMe: null,
          dropPin: { imageUrl, hotspots: [{ x: 0.3, y: 0.8, w: 0.2, h: 0.1 }] },
        } })
        const reveal = page.getByTestId("drop-pin-reveal")
        const image = reveal.locator("img")
        await expectMediaLoaded(image, "image")
        await expect(reveal.getByTestId("drop-pin-reveal-zone-0")).toBeVisible()
        expect(await hiddenEdges(image)).toEqual([])
      })
    })
  }

  for (const { name, event, status, band } of [
    { name: "pyramid", event: EVENTS.PLAYER.PYRAMID_STATUS, status: { ...pyramidPlayerStatus, itemCounts: { skip: 1, pushDown: 1 } }, band: true },
    {
      name: "deep-sea",
      event: EVENTS.PLAYER.DEEP_SEA_STATUS,
      status: { gameId: "game-1", playerId: "client-0", rank: 1, score: 974, streak: 1, progress: 0.44 },
      band: false,
    },
    {
      name: "flower",
      event: EVENTS.FLOWER_BATTLE.PLAYER_STATUS,
      status: {
        gameId: "game-1", revision: "1", questionIndex: 0, teamId: "blue", growthStage: 3, maxGrowthStage: 10,
        sunPoints: 1, activeEffects: [], victoryResolved: false, winnerTeamIds: [], isWinner: false,
      },
      band: true,
    },
  ]) {
    test(`${name} player has team, question, tiles and items in view at ${phoneSize}`, async ({ page }) => {
      await openParty(page, PHONE)
      await receive(page, event, status)
      await receive(page, EVENTS.GAME.UPDATE_QUESTION, { current: 1, total: 2 })
      await receive(page, EVENTS.GAME.STATUS, {
        name: "SELECT_ANSWER", data: { ...choiceQuestion, question: pictureQuestion.question },
      })
      const last = page.getByTestId("answer-btn-3")
      await expect(last).toBeVisible()
      await shoot(page, `modus-${name}-${phoneSize}`)
      for (const part of [page.getByText("Frage 1 von 2"), page.getByRole("button", { name: deGame.phone.sound.title }), last]) {
        await expect(part).toBeInViewport({ ratio: 1 })
      }
      await expect(page.locator(".phone-board-band")).toHaveCount(band ? 1 : 0)
      if (name === "pyramid") await expect(page.getByTestId("pyramid-item-btn-skip")).toBeInViewport({ ratio: 1 })
      expect(await overlaps({ heading: page.getByTestId("question-text"), timer: page.getByRole("timer"), last })).toEqual([])
    })
  }
})

test.describe("presenter toolbar on small screens", () => {
  const layouts = { classic: {}, canvas: { canvas: true }, overlay: { overlay: true } }

  for (const [layout, options] of Object.entries(layouts)) {
    for (const viewport of [PHONE, { width: 820, height: 1180 }]) {
      const size = `${viewport.width}x${viewport.height}`

      for (const status of ["SHOW_ROOM", "SELECT_ANSWER"] as const) {
        test(`${layout} toolbar stays compact in ${status} at ${size}`, async ({ page }) => {
          await openStage(page, viewport, {
            status, manager: true, ...options,
            data: status === "SHOW_ROOM" ? { text: "game:waitingForPlayers", inviteCode: "123456" } : choiceQuestion,
          })
          const toolbar = page.getByTestId("presenter-toolbar")
          const next = page.getByTestId("next-btn")
          await expect(next).toBeVisible()
          await shoot(page, `leiste-${layout}-${status}-${size}`)
          const buttons = await Promise.all(
            (await toolbar.getByRole("button").filter({ visible: true }).all()).map(async (button) => ({
              name: await button.getAttribute("aria-label") ?? await button.textContent(), ...(await box(button)),
            })),
          )
          expect(buttons.filter(({ width, height }) => width < 44 || height < 44)).toEqual([])
          // Two rows of 44px buttons, their gap and the padding of the bar.
          expect((await box(toolbar)).height).toBeLessThanOrEqual(viewport === PHONE ? 124 : 128)
          // Auto mode, main action and exit share the first row.
          const centre = async (part: Locator) => { const { y, height } = await box(part); return y + height / 2 }
          const auto = await centre(toolbar.getByRole("switch"))
          const exit = toolbar.getByRole("button", { name: deCommon.exit, exact: true })
          expect(await centre(next)).toBeCloseTo(auto, 0)
          expect(await centre(exit)).toBeCloseTo(auto, 0)
          // Exit stays beside the main action, but not within a slip of the hand.
          expect((await box(exit)).x - (await box(next)).right).toBeCloseTo(viewport === PHONE ? 8 : 16, 0)
          // Flower Battle draws its season and team values at the top of the scene.
          if (layout === "canvas") {
            expect((await box(page.getByTestId("scene"))).y).toBeGreaterThanOrEqual((await box(toolbar)).bottom)
          }
        })
      }
    }
  }

  for (const [layout, options] of Object.entries(layouts)) {
    for (const [viewport, locale] of [[PHONE, "es"], [PHONE_390, "fr"], [{ width: 820, height: 1180 }, "es"]] as const) {
      const size = `${viewport.width}x${viewport.height}`

      test(`${layout} toolbar fits low latency and long labels at ${size}`, async ({ page }) => {
        await page.addInitScript(() => localStorage.setItem("razzoozle_low_latency_enabled", "1"))
        await openStage(page, viewport, { ...options, status: "SELECT_ANSWER", manager: true, locale, data: choiceQuestion })
        const toolbar = page.getByTestId("presenter-toolbar")
        const auto = toolbar.getByRole("switch", {
          name: viewport.width < 640 ? gameLocales[locale].controls.autoTitle : gameLocales[locale].controls.autoMode,
        })
        const next = toolbar.getByTestId("next-btn")
        await expect.poll(() => sent(page, EVENTS.METRICS.SUBSCRIBE)).toHaveLength(1)
        await receive(page, EVENTS.METRICS.HEALTH, { rtt: { p95: 42 } })
        await expect(toolbar.locator('[aria-controls="low-latency-health-popover"]')).toBeVisible()
        await expect(toolbar.getByTestId("game-control-panel").getByRole("button")).toHaveCount(2)
        await auto.click()
        await expect(auto).toHaveAttribute("aria-checked", "true")
        await expect(next).toHaveText(gameLocales[locale].controls.revealAnswer)
        // The late font moves the rows while they are measured.
        await page.evaluate(() => document.fonts.ready)
        await shoot(page, `leiste-schnell-${layout}-${locale}-${size}`)

        const buttons = toolbar.getByRole("button").filter({ visible: true })
        expect(await hiddenEdges(buttons)).toEqual([])
        const rows = new Set(await Promise.all((await buttons.all()).map(async (button) => {
          const { width, height, y } = await box(button)
          expect(width).toBeGreaterThanOrEqual(44)
          expect(height).toBeGreaterThanOrEqual(44)
          return Math.round(y + height / 2)
        })))
        expect(rows.size).toBeLessThanOrEqual(2)
        expect((await box(next)).y).toBeCloseTo((await box(auto)).y, 0)
        await next.click({ trial: true })
      })
    }
  }

  test("the canvas toolbar still floats above the scene at 1280x800", async ({ page }) => {
    await openStage(page, STAGE_VIEWPORTS[1]!, { status: "SELECT_ANSWER", manager: true, canvas: true, data: choiceQuestion })
    await expect(page.getByTestId("presenter-toolbar")).toHaveCSS("position", "absolute")
    expect((await box(page.getByTestId("scene"))).y).toBe(0)
  })
})


test.describe("DP8 answer boards and tiles", () => {
  const LONG_WORD = "Donaudampfschifffahrtsgesellschaftskapitän"
  const centre = async (locator: Locator) => {
    const rect = await box(locator)
    return (rect.x + rect.right) / 2
  }

  for (const [screen, viewport, word] of [
    ["host", PHONE, "Berufsbildungszusammenarbeit"],
    ["host", STAGE_VIEWPORTS[0]!, LONG_WORD],
    ["beamer", STAGE_VIEWPORTS[2]!, LONG_WORD],
  ] as const) {
    const size = `${viewport.width}x${viewport.height}`

    test(`G11 ${screen} reveal keeps long words and marks inside their tiles at ${size}`, async ({ page }) => {
      const stage = { manager: screen === "host", beamer: screen === "beamer" }
      const answers = [word, "Bern", word, "Genf"]
      await openStage(page, viewport, { status: "SELECT_ANSWER", ...stage, data: { ...choiceQuestion, answers } })
      const titleStyle = (locator: Locator) => locator.evaluate((el) => {
        const { fontSize, filter, textShadow } = getComputedStyle(el)
        return { fontSize, filter, textShadow }
      })
      const asked = await titleStyle(page.getByTestId("question-text"))

      await openStage(page, viewport, {
        status: "SHOW_RESPONSES",
        ...stage,
        theme: lightAnswers,
        data: { type: "choice", question: choiceQuestion.question, answers, responses: { 0: 2, 1: 5, 2: 1, 3: 1 }, solutions: [1] },
      })
      const view = page.getByTestId("responses-view")
      const tiles = view.getByTestId("response-tiles").getByRole("img").locator("..")
      const marks = tiles.locator("svg.lucide-check, svg.lucide-x")
      await expect(marks).toHaveCount(4)
      await shoot(page, `g11-aufloesung-${screen}-${size}`)

      const revealed = await titleStyle(view.getByRole("heading"))
      if (viewport === PHONE) expect(revealed).toEqual(asked)
      else expect(parseFloat(revealed.fontSize)).toBeLessThan(parseFloat(asked.fontSize))
      for (const text of await tiles.locator(":scope > p").all()) {
        expect(await text.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
      }
      for (const [i, mark] of (await marks.all()).entries()) {
        const rect = await box(mark)
        const tile = await box(tiles.nth(i))
        expect(rect.width).toBeGreaterThanOrEqual(16)
        expect(rect.height).toBeGreaterThanOrEqual(16)
        expect(rect.x).toBeGreaterThanOrEqual(tile.x)
        expect(rect.right).toBeLessThanOrEqual(tile.right)
      }
      // The presenter toolbar wraps on a phone, so the reveal scrolls there.
      for (const tile of await tiles.all()) {
        if (viewport === PHONE) await tile.scrollIntoViewIfNeeded()
        expect(await hiddenEdges(tile)).toEqual([])
        expect.soft(await contrast(tile, "p")).toBeGreaterThanOrEqual(4.5)
        expect.soft(await contrast(tile, "svg.lucide-check, svg.lucide-x")).toBeGreaterThanOrEqual(3)
      }
      const bar = await box(view.getByTestId("distribution-bar-0"))
      const gap = (await box(tiles.first())).y - bar.bottom
      if (viewport === PHONE) expect(gap).toBeGreaterThanOrEqual(8)
      else expect(gap).toBeCloseTo(Math.floor(Math.max(3, viewport.height * 0.004)), 0)
    })
  }

  test("G18 confidence spreads three equal answers over the beamer", async ({ page }) => {
    await openStage(page, STAGE_VIEWPORTS[2]!, {
      status: "SELECT_ANSWER",
      beamer: true,
      data: { ...choiceQuestion, type: "confidence", question: "Der Mond ist kleiner als die Erde.", answers: undefined },
    })
    const container = page.getByTestId("confidence-container")
    const options = container.getByTestId(/^confidence-option-/)
    await expect(options).toHaveCount(3)
    await expect(container.locator("button, [role=radio]")).toHaveCount(0)
    await shoot(page, "g18-selbsteinschaetzung-beamer-1920x1080")
    const rects = await Promise.all((await options.all()).map(box))
    const widths = rects.map((rect) => rect.width)
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2)
    expect(Math.abs((rects[0]!.x + rects[2]!.right) / 2 - 960)).toBeLessThanOrEqual(2)
    for (const option of await options.all()) {
      expect(await option.locator("[data-tile-text]").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(28)
    }
  })

  const lesson = {
    ...choiceQuestion, type: "micro-lesson", question: "Wasser",
    answers: ["Wasser kocht bei 100 Grad.", "Wasser gefriert bei 0 Grad."],
  }

  test("G18 beamer shows the complete lesson in large type without player controls", async ({ page }) => {
    await openStage(page, STAGE_VIEWPORTS[0]!, { status: "SELECT_ANSWER", beamer: true, data: lesson })
    const card = page.getByTestId("microlesson-container")
    await expect(card).toContainText(lesson.answers[0]!)
    await expect(card).toContainText(lesson.answers[1]!)
    expect(await card.locator("p").evaluate((el) => parseFloat(getComputedStyle(el).fontSize)))
      .toBeGreaterThanOrEqual(30)
    await expect(card.getByRole("button")).toHaveCount(0)
    await expect(page.getByTestId("microlesson-next")).toHaveCount(0)
  })

  test("a height rounded up by 1px costs the words neither their size nor their place", async ({ page }) => {
    // As with a zoomed browser or a scaled desktop: the content seems 1px higher than its box.
    await page.addInitScript(() => {
      const height = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight")!
      Object.defineProperty(Element.prototype, "scrollHeight", {
        configurable: true,
        get(this: Element) { return (height.get!.call(this) as number) + ("zoomed" in window && this.matches(".stage-board, .stage-board-below") ? 1 : 0) },
      })
    })
    const sizes: (string | null)[] = []
    for (const zoomed of [false, true]) {
      await openStage(page, STAGE_VIEWPORTS[0]!, {
        status: "SELECT_ANSWER", beamer: true,
        data: { ...choiceQuestion, answers: undefined, type: "fill-blank", segments: ["Die Hauptstadt ist", "."], slotOptions: [["Bern", "Rom"]] },
      })
      if (zoomed) await page.evaluate(() => {
        Object.assign(window, { zoomed: true })
        document.fonts.dispatchEvent(new Event("loadingdone"))
      })
      const word = page.getByTestId("slot-board").getByText("Bern", { exact: true })
      await expect(word).toBeInViewport({ ratio: 1 })
      sizes.push(await word.evaluate((element) => getComputedStyle(element).fontSize))
    }
    expect(sizes[1]).toBe(sizes[0])
  })

  test("slot boards show every option without a select on the beamer", async ({ page }) => {
    for (const question of [
      { type: "fill-blank", segments: ["Die Hauptstadt ist", "."], slotOptions: [["Bern", "Rom"]] },
      { type: "matching", matchItems: [{ label: "Schweiz", options: ["Bern", "Paris"] }] },
    ]) {
      await openStage(page, STAGE_VIEWPORTS[0]!, {
        status: "SELECT_ANSWER",
        beamer: true,
        data: { ...choiceQuestion, answers: undefined, ...question },
      })
      const board = page.getByTestId("slot-board")
      await shoot(page, `auswahl-${question.type}-beamer`)
      await expect(page.getByRole("combobox")).toHaveCount(0)
      await expect(board.getByRole("button")).toHaveCount(0)
      for (const option of question.slotOptions?.flat() ?? question.matchItems!.flatMap(item => item.options)) {
        await expect(board.getByText(option, { exact: true })).toBeInViewport({ ratio: 1 })
      }
    }
  })

  for (const [type, input] of [
    ["mathematik", "mathematik-input"],
    ["word-cloud", "word-cloud-input"],
    ["brainstorm", "brainstorm-input"],
  ]) {
    test(`FC3 the beamer hides the ${type} input`, async ({ page }) => {
      await openStage(page, STAGE_VIEWPORTS[0]!, {
        status: "SELECT_ANSWER", beamer: true, data: { ...choiceQuestion, type },
      })
      await expect(page.getByTestId("question-text")).toBeVisible()
      await expect(page.getByTestId(input!)).toHaveCount(0)
    })
  }

  for (const type of ["word-cloud", "brainstorm"]) {
    test(`the open ${type} without examples claims nothing about the answers`, async ({ page }) => {
      await openStage(page, STAGE_VIEWPORTS[0]!, {
        status: "SELECT_ANSWER",
        beamer: true,
        data: { ...choiceQuestion, type, answers: [] },
      })
      await expect(page.getByTestId("question-text")).toBeVisible()
      // Neither a hint about missing answers nor an empty card.
      await expect(page.getByTestId(new RegExp(`^${type}-`))).toHaveCount(0)
    })
  }

  test("G13 the question image and its clock sit in the middle of the beamer", async ({ page }) => {
    await openStage(page, STAGE_VIEWPORTS[0]!, {
      status: "SHOW_QUESTION",
      beamer: true,
      data: { question: "Welcher Berg ist das?", cooldown: 5, media: mediaFixtures.image },
    })
    const image = page.getByTestId("question-text").locator("..").locator("img")
    await expect(image).toBeVisible()
    await shoot(page, "g13-bildfrage-beamer-1366x768")
    expect(Math.abs(await centre(image) - 683)).toBeLessThanOrEqual(2)
    expect(Math.abs(await centre(page.getByTestId("time-bar-track")) - 683)).toBeLessThanOrEqual(2)
  })
})

const LONG_QUESTION = "Welche der folgenden Aussagen über die Entstehung der Alpen und über die Gletscher der letzten Eiszeit im Schweizer Mittelland trifft nach allem, was wir in den letzten drei Wochen besprochen haben, am ehesten zu?"
const LONG_ANSWERS = [
  "Zwei Erdplatten drückten gegeneinander und falteten das Gestein.",
  "Gletscher haben den Schutt aus dem Norden zu Bergen aufgeschüttet.",
  "Erloschene Vulkane wurden vom Rhein und von der Rhone abgetragen.",
  "Der Wind hat über Jahrtausende Sand aus der Sahara herangetragen.",
]
const LONG_VIEWPORTS = [
  { width: 960, height: 540 }, { width: 1024, height: 768 }, { width: 1280, height: 600 },
  { width: 1280, height: 720 }, { width: 1366, height: 657 }, { width: 1366, height: 768 },
]

const BEAMERTAFEL_VIEWPORTS = [
  { width: 1366, height: 768 }, { width: 1920, height: 1080 },
  { width: 1024, height: 768 }, { width: 960, height: 540 },
]

for (const viewport of [
  { width: 1366, height: 768 }, { width: 1024, height: 768 }, { width: 768, height: 1024 },
  { width: 390, height: 844 }, { width: 360, height: 640 },
]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`Z056 presenter controls stay quiet and in reach at ${size}`, async ({ page }) => {
    const stage = {
      status: "SELECT_ANSWER" as const, manager: true, lowLatency: true,
      data: { ...choiceQuestion, autoMode: true },
    }
    await openStage(page, viewport, stage)
    const toolbar = page.getByTestId("presenter-toolbar")
    const pairing = toolbar.locator('[aria-controls="display-control-popover"]')
    const displayStatus = toolbar.locator('[aria-controls="display-status-popover"]')
    const health = toolbar.locator('[aria-controls="low-latency-health-popover"]')
    await expect(pairing).toBeVisible()
    await receive(page, EVENTS.METRICS.HEALTH, { rtt: { p50: 200, p95: 325, count: 10 } })
    await expect(health).toBeVisible()

    for (const locale of ["de", "fr"] as const) {
      await renderStage(page, { ...stage, locale })
      await useAppFont(page)
      for (const paired of [false, true]) {
        await receive(page, EVENTS.DISPLAY.STATUS, {
          displays: paired ? [{ socketId: "beamer", name: "Beamer", lastPingAt: Math.floor(Date.now() / 1000) }] : [],
        })
        await expect(displayStatus).toHaveAccessibleName(new RegExp(`\\(${paired ? 1 : 0}\\)$`))
        await shoot(page, `presenter-${size}-${locale}-${paired ? "paired" : "unpaired"}`)

        const auto = toolbar.getByRole("switch", {
          name: viewport.width < 640 ? gameLocales[locale].controls.autoTitle : gameLocales[locale].controls.autoMode,
        })
        await expect(auto).toHaveAttribute("aria-checked", "true")
        const buttons = toolbar.getByRole("button").filter({ visible: true })
        for (const button of [...await buttons.all(), auto]) {
          const bounds = await box(button)
          const name = await button.getAttribute("aria-label") ?? await button.textContent()
          expect.soft(bounds.width, `${locale} ${name} width`).toBeGreaterThanOrEqual(44)
          expect.soft(bounds.height, `${locale} ${name} height`).toBeGreaterThanOrEqual(44)
        }
        expect.soft(await hiddenEdges(buttons)).toEqual([])
        const primary = toolbar.locator(".button-primary")
        expect.soft(await primary.count()).toBe(1)
        const action = await box(primary)
        expect.soft(action.x + action.width / 2).toBeGreaterThan(viewport.width / 2)
        for (const key of ["mute", "hapticsOff", "fullscreen"] as const) {
          const button = toolbar.getByRole("button", { name: gameLocales[locale].controls[key], exact: true })
          if (key === "fullscreen" && viewport.width < 640) continue
          await expect.soft(button).toHaveCSS("border-top-width", "0px")
        }
        if (paired) {
          for (const trigger of [pairing, displayStatus]) {
            await expect.soft(trigger).toHaveCSS("border-top-width", "2px")
            const ink = await trigger.evaluate(el => getComputedStyle(el).getPropertyValue("--ink").trim())
            expect.soft(await trigger.evaluate((el, ink) => {
              const ctx = document.createElement("canvas").getContext("2d")!
              ctx.fillStyle = getComputedStyle(el).borderTopColor
              const border = ctx.fillStyle
              ctx.fillStyle = ink
              return border === ctx.fillStyle
            }, ink)).toBe(true)
          }
        }
        await expect(page.getByTestId("time-bar-track")).toBeVisible()
        await health.click()
        const diagnostics = page.locator("#low-latency-health-popover")
        await expect(diagnostics.getByText("325ms")).toBeVisible()
        await expect.poll(() => hiddenEdges(diagnostics)).toEqual([])
        await page.keyboard.press("Escape")
        await expect(health).toBeFocused()
        await health.blur()
        await page.mouse.move(0, 0)
      }
    }
  })
}

for (const viewport of BEAMERTAFEL_VIEWPORTS) {
  for (const screen of ["host", "beamer"]) {
    const size = `${viewport.width}x${viewport.height}`
    test(`Z041 ${screen} keeps the question and tile grid steady at ${size}`, async ({ page }) => {
      const data = {
        ...choiceQuestion, question: "Wie heisst die Bundesstadt der Schweiz?",
        answers: ["Zürich", "Bern", "Genf", "Basel"], solutions: [1],
        answeredCount: 3, totalPlayer: 24, time: 125, cooldown: 4,
        responses: { 0: 0, 1: 18, 2: 6, 3: 0 },
      }
      const options = { manager: screen === "host", beamer: screen === "beamer", current: 2, data }
      const heading = page.getByRole("heading", { name: data.question })
      const track = page.getByTestId("time-bar-track")
      const measure = () => heading.evaluate(el => ({
        x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y, font: getComputedStyle(el).fontSize,
      }))
      await openStage(page, viewport, { ...options, status: "SHOW_QUESTION" })
      await expect(heading).toBeVisible()
      await useAppFont(page)
      await shoot(page, `z041/${screen}-${size}-lesen`)
      const reading = await measure()
      const readingEdge = await page.locator(".stage-board-below").first().boundingBox({ timeout: 500 }).catch(() => null)
      const header = await box(track.locator(".."))
      await renderStage(page, { ...options, status: "SELECT_ANSWER" })
      const tiles = page.locator("[data-tile]")
      await expect(tiles).toHaveCount(4)
      await useAppFont(page)
      await shoot(page, `z041/${screen}-${size}-antworten`)
      const answering = await measure()
      const answeringTiles = await Promise.all((await tiles.all()).map(box))
      await expect(page.getByText("Frage 2 von 6", { exact: true })).toBeVisible()
      const count = page.getByText("3/24", { exact: true })
      const countLabel = page.getByText(deGame.hud.answers, { exact: true })
      await expect(count).toBeVisible()
      const countFontSize = await countLabel.evaluate(el => parseFloat(getComputedStyle(el).fontSize))
      expect.soft((await box(count)).x - (await box(countLabel)).right).toBeGreaterThanOrEqual(countFontSize * 0.24)
      await expect(page.getByRole("timer")).toHaveText("125 s")
      const answerTrack = await box(track)
      expect.soft(await hiddenEdges(tiles)).toEqual([])
      const countAtStart = await box(count)
      for (const seconds of [135, 125, 10, 9]) {
        if (screen === "host" && (seconds === 135 || seconds === 125)) {
          const deltaSeconds = seconds === 135 ? 10 : -10
          await page.getByRole("button", { name: deltaSeconds > 0 ? deGame.controls.addTime : deGame.controls.subtractTime }).click()
          expect(await sent(page, EVENTS.MANAGER.ADJUST_TIMER)).toContainEqual({
            gameId: "game-1", deltaSeconds, screen: "SELECT_ANSWER", questionIndex: 1,
          })
        }
        await receive(page, EVENTS.GAME.COOLDOWN, seconds)
        await expect(page.getByRole("timer")).toHaveText(`${seconds} s`)
        expect.soft(await box(count)).toEqual(countAtStart)
        expect.soft(await Promise.all((await tiles.all()).map(box))).toEqual(answeringTiles)
      }
      await renderStage(page, { ...options, status: "SHOW_RESPONSES" })
      await expect(page.getByTestId("responses-view")).toBeVisible()
      await expect(tiles).toHaveCount(4)
      await useAppFont(page)
      await shoot(page, `z041/${screen}-${size}-aufloesung`)
      expect.soft(await hiddenEdges(tiles)).toEqual([])
      expect.soft(await Promise.all((await tiles.all()).map(box))).toEqual(answeringTiles)
      expect.soft(answering).toEqual(reading)
      expect.soft(answeringTiles[0]!.y).toBeCloseTo((header.y + viewport.height) / 2 + Math.max(3, viewport.height * 0.004), 0)
      expect.soft(readingEdge?.y).toBeCloseTo((header.y + viewport.height) / 2, 0)
      expect.soft(header.height).toBeCloseTo(viewport.height * 0.104, 0)
      expect.soft(answerTrack.x).toBe(0)
      expect.soft(answerTrack.width).toBe(viewport.width)
      await expect(page.getByRole("timer")).toHaveCount(0)
    })

    for (const [name, length, locale, type, media] of [
      ["mittel", 150, "de", "choice", undefined],
      ["lang", 200, "fr", "multiple-select", undefined],
      ["sehr-lang", 450, "de", "choice", undefined],
      ["bild", 0, "zh", "poll", mediaFixtures.image],
    ] as const) {
      test(`Z041 ${screen} ${name} fits at ${size}`, async ({ page }) => {
        const question = length === 0 ? "图中显示的是哪个国家？" : (locale === "fr"
          ? "Observe les montagnes et explique comment les glaciers ont transformé le paysage au cours de la dernière période glaciaire. "
          : `${LONG_QUESTION} Begründe deine Wahl anhand der Landschaft und der Spuren, die das Eis hinterlassen hat. `).repeat(4).slice(0, length)
        expect(question.length).toBe(length || 11)
        const answers = media ? ["瑞士", "法国", "意大利", "奥地利"] : LONG_ANSWERS
        const data = {
          ...choiceQuestion, type, question, answers, media,
          totalPlayer: 40, answeredCount: 19, cooldown: 5, timeLimit: false,
          responses: { 0: 3, 1: 19, 2: 11, 3: 7 }, solutions: [1, 2],
        }
        const options = {
          manager: screen === "host", beamer: screen === "beamer", locale, current: 2, data,
          players: players(40).map((player, i) => ({ ...player, teamId: ["red", "blue", "green", "yellow"][i % 4] })),
          theme: { colorPrimary: "#582d49", logo: mediaFixtures.image.url },
        }
        const tiles = page.locator("[data-tile]")
        const heading = page.getByTestId("question-text")
        const picture = page.getByRole("img", { name: question })
        let answerTiles: Awaited<ReturnType<typeof box>>[] = []
        let pictureHeight = 0
        await openStage(page, viewport, { ...options, status: "SHOW_QUESTION" })
        for (const status of ["SHOW_QUESTION", "SELECT_ANSWER", "SHOW_RESPONSES"] as const) {
          if (status !== "SHOW_QUESTION") await renderStage(page, { ...options, status })
          await expect(heading).toBeVisible()
          if (status === "SELECT_ANSWER") await expect(page.locator("fieldset[disabled]")).toBeAttached()
          if (status === "SHOW_RESPONSES") await expect(page.getByTestId("responses-view")).toBeVisible()
          await useAppFont(page)
          await shoot(page, `z041/${screen}-${size}-${name}-${status}`)
          expect.soft(await cutOff(heading), status).toBe(0)
          expect.soft(await tooSmall(page, stagePx(26, viewport) - 0.1), status).toEqual([])
          expect.soft(await hiddenEdges(heading), status).toEqual([])
          if (status === "SHOW_QUESTION") {
            await expect(page.locator(".stage-board-below")).toHaveCSS("background-color", "rgb(88, 45, 73)")
          }
          if (media && status !== "SHOW_RESPONSES") {
            await expectMediaLoaded(picture, "image")
            const image = await box(picture)
            expect.soft(image.x + image.width / 2, status).toBeCloseTo(viewport.width / 2, 0)
            pictureHeight = image.height
          }
          if (media && status === "SHOW_RESPONSES") {
            const above = await box(page.locator(".stage-board-field").first())
            expect.soft((await box(heading)).y - above.y).toBeCloseTo(viewport.height * 0.03, 0)
          }
          if (status === "SELECT_ANSWER") {
            await expect(page.getByText(gameLocales[locale].hud.answers, { exact: true })).toBeVisible()
            await expect(page.getByText("19/40", { exact: true })).toBeVisible()
            await expect(page.getByRole("timer")).toHaveCount(0)
            await expect(page.getByTestId("time-bar-track")).toHaveCount(0)
          }
          if (status !== "SHOW_QUESTION") {
            await expect(tiles).toHaveCount(4)
            const positions = await Promise.all((await tiles.all()).map(box))
            if (status === "SELECT_ANSWER") answerTiles = positions
            else expect.soft(positions).toEqual(answerTiles)
            expect.soft(await hiddenEdges(tiles), status).toEqual([])
            for (const tile of await tiles.all()) {
              expect.soft(await tile.locator("[data-tile-text]").evaluate(el => el.scrollHeight - el.clientHeight), status).toBeLessThanOrEqual(1)
            }
          }
          if (status === "SHOW_RESPONSES" && type === "poll") {
            await expect(page.locator(".lucide-check, .lucide-x")).toHaveCount(0)
          }
        }
        await test.step("Z042B shows every step in the supplied order with the same question and theme", async () => {
          const shuffledItems = answers.map((label, i) => ({ id: String(4 - i), label }))
          const steps = { ...data, answers: undefined, type: "sequencing", shuffledItems }
          await renderStage(page, { ...options, status: "SELECT_ANSWER", data: steps })
          const rows = page.locator(".stage-board-below li")
          await expect(rows).toHaveText(answers)
          await useAppFont(page)
          await shoot(page, `z042b-${screen}-${size}-${name}`)
          expect.soft(await hiddenEdges(rows)).toEqual([])
          expect.soft(await hiddenEdges(heading)).toEqual([])
          expect.soft(await tooSmall(page, stagePx(26, viewport) - 0.1)).toEqual([])
          await expect(page.getByRole("timer")).toHaveCount(0)
          if (!media) expect((await box(rows.first())).width).toBeCloseTo(viewport.width, 0)
          else expect((await box(picture)).height).toBeCloseTo(pictureHeight, 0)
        })
      })
    }

    test(`Z041 ${screen} confidence labels stay whole at ${size}`, async ({ page }) => {
      const data = {
        ...choiceQuestion, type: "confidence", question: "Der Mond ist kleiner als die Erde.",
        responses: { 0: 18, 1: 5, 2: 1 }, totalPlayer: 24, answeredCount: 24,
      }
      const audience = { manager: screen === "host", beamer: screen === "beamer", current: 2 }
      await openStage(page, viewport, { ...audience, status: "SELECT_ANSWER", data })
      for (const locale of ["de", "fr"] as const) {
        let positions
        for (const status of ["SELECT_ANSWER", "SHOW_RESPONSES"] as const) {
          await renderStage(page, { ...audience, status, data, locale })
          const grid = page.getByTestId(status === "SELECT_ANSWER" ? "confidence-container" : "response-tiles")
          await expect(grid.locator("[data-tile]")).toHaveCount(3)
          await useAppFont(page)
          const labels = await grid.locator("[data-tile-text] > :first-child").evaluateAll(nodes =>
            nodes.map(node => node.getBoundingClientRect().toJSON()))
          expect(labels).toHaveLength(3)
          if (status === "SELECT_ANSWER") positions = labels
          else expect.soft(labels, locale).toEqual(positions)
          for (const label of [gameLocales[locale].confidence.medium, gameLocales[locale].confidence.low]) {
            const lines = await grid.getByText(label, { exact: true }).evaluate(el => {
              const text = el.firstChild!
              const range = document.createRange()
              return [...text.textContent!.matchAll(/\S+/g)].map(word => {
                range.setStart(text, word.index!)
                range.setEnd(text, word.index! + word[0].length)
                return range.getClientRects().length
              })
            })
            expect.soft(Math.max(...lines), `${locale} ${status} ${label}`).toBe(1)
          }
          await shoot(page, `z041/${screen}-${size}-sicherheit-${locale}-${status}`)
        }
      }
    })
  }
}

for (const viewport of [{ width: 360, height: 640 }, ...PLAYER_VIEWPORTS]) {
  test(`Z042C short solutions stay whole on the presenter's phone at ${viewport.width}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "MANAGER", manager: true, locale: "it", data: { ...choiceQuestion, solutions: [1], responses: { 0: 1, 1: 5 } },
    })
    const bern = page.getByTestId("response-tiles").getByText("Bern", { exact: true })
    await expect(bern).toBeInViewport({ ratio: 1 })
    await useAppFont(page)
    await shoot(page, `bern-${viewport.width}`)
    expect(await bern.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getClientRects().length
    })).toBe(1)
  })
}

for (const viewport of BEAMERTAFEL_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`
  test(`Z041 auto-advance stays in the presenter toolbar without moving the tiles at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "MANAGER", manager: true, locale: "it", data: { ...choiceQuestion, solutions: [1], responses: { 0: 1, 1: 5 } },
    })
    const tiles = page.locator("[data-tile]")
    await expect(tiles).toHaveCount(4)
    const toolbar = page.getByTestId("presenter-toolbar")
    const auto = toolbar.getByRole("switch", { name: itGame.controls.autoMode })
    if (await auto.getAttribute("aria-checked") !== "true") await auto.click()
    const before = await Promise.all((await tiles.all()).map(box))
    await receive(page, EVENTS.MANAGER.AUTO_ADVANCE_STATUS, {
      gameId: "game-1", screen: "SHOW_RESPONSES", remainingMs: 8000, deadlineAtServerMs: Date.now() + 8000,
    })
    const timer = toolbar.getByRole("timer")
    await expect(timer).toBeVisible()
    expect(await timer.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(18)
    expect(await Promise.all((await tiles.all()).map(box))).toEqual(before)
    await shoot(page, `z041/host-${size}-auto-it`)
  })
}

test("Z041 Italian auto-advance fits the 375px presenter toolbar", async ({ page }) => {
  await openStage(page, { width: 375, height: 667 }, {
    status: "MANAGER", manager: true, locale: "it", data: { ...choiceQuestion, solutions: [1], responses: { 1: 5 } },
  })
  const toolbar = page.getByTestId("presenter-toolbar")
  const auto = toolbar.getByRole("switch", { name: itGame.controls.autoTitle })
  const qr = toolbar.getByRole("button", { name: itGame.rejoin, exact: true })
  if (await auto.getAttribute("aria-checked") !== "true") await auto.click()
  const before = await box(toolbar)
  await receive(page, EVENTS.MANAGER.AUTO_ADVANCE_STATUS, {
    gameId: "game-1", screen: "SHOW_RESPONSES", remainingMs: 8000, deadlineAtServerMs: Date.now() + 8000,
  })
  const countdown = toolbar.getByTestId("presenter-auto-countdown")
  await expect(countdown.getByRole("timer")).toBeVisible()
  await shoot(page, "z041/host-375x667-auto-it")
  await expect.soft(countdown).toHaveAccessibleName(itManager.auto.countdownLabel)
  await expect.soft(countdown.getByText(itManager.auto.countdownLabel)).toHaveCount(0)
  expect.soft((await box(toolbar)).height).toBe(before.height)
  expect.soft((await box(qr)).x).toBeGreaterThanOrEqual((await box(auto)).right)
  for (const button of await toolbar.getByRole("button").filter({ visible: true }).all()) {
    expect.soft((await box(button)).width).toBeGreaterThanOrEqual(44)
  }
  expect.soft((await box(countdown)).width).toBeLessThanOrEqual(48)
})
// Pixels of a question that a box hides although its edges look free. The large
// letters reach up to 3px below their own last line.
const cutOff = (heading: Locator) => heading.evaluate((el) =>
  Math.max(...[el, el.parentElement!].map((box) => box.scrollHeight - box.clientHeight - 3), 0))
for (const viewport of LONG_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  for (const length of [115, 150, LONG_QUESTION.length]) {
    test(`beamer keeps a question of ${length} characters and every answer in view at ${size}`, async ({ page }) => {
      const question = LONG_QUESTION.slice(0, length)
      const titles: string[] = []
      for (const [status, data] of [
        ["SHOW_QUESTION", { question, cooldown: 5 }],
        ["SELECT_ANSWER", { ...choiceQuestion, question, answers: LONG_ANSWERS }],
        ["SHOW_RESPONSES", { type: "choice", question, answers: LONG_ANSWERS, responses: { 0: 6, 1: 4, 2: 13, 3: 1 }, solutions: [2] }],
      ] as const) {
        await openStage(page, viewport, { status, beamer: true, data })
        const heading = page.getByRole("heading")
        const tiles = status === "SHOW_QUESTION" ? [page.getByRole("timer")] : LONG_ANSWERS.map((answer) => page.getByText(answer, { exact: true }).locator("xpath=ancestor::*[@data-tile][1]"))
        await expect(tiles.at(-1)!).toBeVisible()
        await shoot(page, `r93j-frage-${length}-${status}-${size}`)
        for (const part of [heading, ...tiles]) expect.soft(await hiddenEdges(part), status).toEqual([])
        expect.soft(await tooSmall(page), status).toEqual([])
        expect.soft(await cutOff(heading), status).toBe(0)
        titles.push(await heading.evaluate((el) => getComputedStyle(el).fontSize))
        if (status === "SHOW_RESPONSES") {
          const bar = await box(page.getByTestId("distribution-bar-2"))
          expect.soft(bar.height).toBeGreaterThan(8)
          expect.soft((await box(tiles[0]!)).y - bar.bottom).toBeCloseTo(Math.floor(Math.max(3, viewport.height * 0.004)), 0)
        }
      }
      // The question does not jump when the answer is shown.
      expect(new Set(titles).size).toBe(1)
    })
  }
}

// Hard line breaks take a whole line each, however short they are.
const TWELVE_LINES = Array.from({ length: 12 }, (_, i) => `Zeile ${i + 1} im Lied`).join("\\\n") + " stimmt?"
for (const viewport of LONG_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  for (const screen of ["host", "beamer"]) {
    test(`${screen} keeps four answers in view below a question of twelve lines at ${size}`, async ({ page }) => {
      expect(TWELVE_LINES).toHaveLength(213)
      const question = { question: TWELVE_LINES, answers: ["Zwei Erdplatten drückten gegeneinander.", "Gletscher schoben den Schutt zusammen.", "Vulkane wurden vom Rhein abgetragen.", "Der Wind brachte Sand aus der Sahara."] }
      for (const [status, data] of [
        ["SHOW_QUESTION", { ...question, cooldown: 5 }],
        ["SELECT_ANSWER", { ...choiceQuestion, ...question }],
        ["SHOW_RESPONSES", { ...question, type: "choice", responses: { 0: 6, 1: 4, 2: 13, 3: 1 }, solutions: [2] }],
      ] as const) {
        await openStage(page, viewport, { status, manager: screen === "host", beamer: screen === "beamer", data })
        const tiles = status === "SHOW_QUESTION" ? [page.getByRole("timer")]
          : question.answers.map((answer) => page.getByText(answer, { exact: true }).locator("xpath=ancestor::*[@data-tile][1]"))
        await expect(tiles.at(-1)!).toBeVisible()
        await shoot(page, `r93j-zwoelf-${screen}-${status}-${size}`)
        // The host can scroll the question, the class cannot. At 960px the host's toolbar takes two rows.
        const scrolls = screen === "host" && status === "SHOW_RESPONSES" && viewport.width === 960
        for (const tile of tiles) {
          if (scrolls) await tile.scrollIntoViewIfNeeded()
          expect.soft(await hiddenEdges(tile), status).toEqual([])
        }
        expect.soft(await tooSmall(page), status).toEqual([])
        if (status === "SHOW_RESPONSES") {
          expect.soft(await hiddenEdges(page.getByTestId("distribution-bar-2")), status).toEqual([])
          expect.soft((await box(page.getByTestId("distribution-bar-2"))).height, status).toBeGreaterThan(8)
        }
        if (screen === "host") continue
        const heading = page.getByRole("heading")
        expect.soft(await hiddenEdges(heading), status).toEqual([])
        expect.soft(await cutOff(heading), status).toBe(0)
      }
    })
  }
}

for (const viewport of LONG_VIEWPORTS.filter(({ height }) => height < 640)) {
  for (const count of [6, 8, 9, 12]) {
    test(`a low beamer keeps long answers in view below hard line breaks at ${viewport.width}x${viewport.height} (${count} lines)`, async ({ page }) => {
      const question = Array.from({ length: count }, (_, i) => `Zeile ${i + 1} im Lied`).join("\\\n") + " stimmt?"
      for (const [status, data] of [
        ["SELECT_ANSWER", { ...choiceQuestion, question, answers: LONG_ANSWERS }],
        ["SHOW_RESPONSES", { type: "choice", question, answers: LONG_ANSWERS, responses: { 0: 6, 1: 4, 2: 13, 3: 1 }, solutions: [2] }],
      ] as const) {
        const step = `${count} ${status}`
        const options = { status, beamer: true, data }
        if (status === "SELECT_ANSWER") await openStage(page, viewport, options)
        else await renderStage(page, options)
        const heading = page.getByRole("heading")
        await expect(heading).toContainText(`Zeile ${count} im Lied stimmt?`)
        const phase = status === "SHOW_RESPONSES" ? page.getByTestId("distribution-bar-2") : page.getByTestId("answer-btn-3")
        await expect(phase).toBeVisible()
        const tiles = LONG_ANSWERS.map((answer) => page.getByText(answer, { exact: true }).locator("xpath=ancestor::*[@data-tile][1]"))
        await expect(tiles[3]!).toBeVisible()
        await shoot(page, `r94e-${count}-zeilen-${status}-${viewport.width}x${viewport.height}`)
        const parts = status === "SHOW_RESPONSES" ? [heading, ...tiles, phase] : [heading, ...tiles]
        for (const part of parts) expect.soft(await hiddenEdges(part), step).toEqual([])
        expect.soft(await cutOff(heading), step).toBe(0)
        expect.soft(await tooSmall(page), step).toEqual([])
      }
    })
  }
}

/** The letters of the app: index.html sets the class, the fixture has none. */
const useAppFont = (page: Page) => page.evaluate(async () => {
  document.body.classList.add("font-display")
  await document.fonts.load('700 1rem "Rubik Variable"')
  await document.fonts.ready
})

/** Sizes on the stage are given in px of a picture 1366 wide. */
const stagePx = (px: number, { width }: Viewport) => px * width / 1366
const FORTY_CHARACTERS = [
  "Die Alpen sind durch Faltung entstanden.", "Der Rhein hat sie aus Kies aufgeschoben.",
  "Ein Meteorit schlug vor langer Zeit ein.", "Der Wind trug Sand aus der Wüste zu uns.",
]
const VERY_LONG_ANSWER = "Weil der Schnee in den Alpen schmilzt und das Schmelzwasser über den Bodensee in den Rhein fliesst"
const LAST_ROW_VIEWPORTS = [STAGE_VIEWPORTS[0]!, { width: 1024, height: 768 }, STAGE_VIEWPORTS[2]!]

for (const viewport of LAST_ROW_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  for (const screen of ["host", "beamer"]) {
    const stage = { manager: screen === "host", beamer: screen === "beamer" }

    for (const [kind, data, px] of [
      ["a short question", { question: "Wie sind die Alpen entstanden?" }, 37],
      ["a long question", { question: LONG_QUESTION }, 28],
      ["a picture", { question: "Wie sind die Alpen entstanden?", picture: true }, 28],
    ] as const) {
      test(`the last row reads four answers of forty characters below ${kind} on the ${screen} at ${size}`, async ({ page }) => {
        for (const answer of FORTY_CHARACTERS) expect(answer).toHaveLength(40)
        await openStage(page, viewport, {
          status: "SELECT_ANSWER", ...stage,
          data: {
            ...choiceQuestion, question: data.question, answers: FORTY_CHARACTERS, submittedBy: "Klasse 5b",
            ...("picture" in data && { media: mediaFixtures.image }),
          },
        })
        const tiles = page.locator('[data-testid^="answer-btn-"]')
        await expect(tiles).toHaveCount(4)
        const picture = page.getByRole("img", { name: data.question })
        if ("picture" in data) await expectMediaLoaded(picture, "image")
        await useAppFont(page)
        await shoot(page, `a012/kacheln-${screen}-${kind.replaceAll(" ", "-")}-${size}`)
        const heading = page.getByTestId("question-text")
        for (const part of [heading, page.getByRole("timer"), tiles]) {
          expect(await hiddenEdges(part)).toEqual([])
        }
        // Lines in a box that scrolls are cut off for the class.
        expect(await cutOff(heading)).toBe(0)
        if ("picture" in data) {
          const track = await box(page.getByTestId("time-bar-track"))
          const [image, first] = [await box(picture), await box(tiles.first())]
          expect(image.height).toBeGreaterThanOrEqual((viewport.height - track.bottom) * 0.4)
          expect(Math.abs((image.x + image.right) / 2 - viewport.width / 2)).toBeLessThanOrEqual(2)
          const parts = {
            heading, picture, timer: page.getByRole("timer"), first: tiles.first(),
            answered: page.getByText(deGame.hud.answers, { exact: true }).locator(".."),
            ...(screen === "beamer" && { progress: page.getByText("Frage 1 von 6", { exact: true }) }),
          }
          expect(await overlaps(parts)).toEqual([])
          for (const part of Object.values(parts)) expect(await hiddenEdges(part)).toEqual([])
          // On a narrow screen a 4:3 picture is as wide as its column before it is as high as its row.
          const below = await box(page.getByText("eingereicht von Klasse 5b", { exact: true }))
          if (viewport.width >= 1366) expect(below.y - image.bottom).toBeLessThanOrEqual(24)
          expect(Math.abs(first.x - track.x)).toBeLessThanOrEqual(16)
        }
        for (const tile of await tiles.all()) {
          const painted = await tile.evaluate((el) => {
            const text = document.createRange()
            text.selectNodeContents(el.querySelector(":scope > p")!)
            const { borderTopWidth } = getComputedStyle(el)
            return {
              size: parseFloat(getComputedStyle(el.querySelector(":scope > p")!).fontSize),
              shape: el.querySelector("svg")!.getBoundingClientRect().height,
              edge: borderTopWidth,
              text: text.getBoundingClientRect().toJSON() as DOMRect,
            }
          })
          expect.soft(painted.size).toBeGreaterThanOrEqual(stagePx(px, viewport) - 0.5)
          expect.soft(painted.shape).toBeCloseTo(painted.size * 0.94, 0)
          expect.soft(painted.edge).toBe("0px")
          const rect = await box(tile)
          expect.soft(painted.text.left).toBeGreaterThanOrEqual(rect.x)
          expect.soft(painted.text.right).toBeLessThanOrEqual(rect.right)
          expect.soft(painted.text.top).toBeGreaterThanOrEqual(rect.y)
          expect.soft(painted.text.bottom).toBeLessThanOrEqual(rect.bottom)
        }
        expect(await tooSmall(page, stagePx(26, viewport) - 0.1)).toEqual([])
      })
    }

    test(`the ${screen} keeps very long answers in view below a short question at ${size}`, async ({ page }) => {
      await openStage(page, viewport, {
        status: "SELECT_ANSWER", ...stage,
        data: { ...choiceQuestion, question: "Weshalb führt der Rhein im Sommer viel Wasser?", answers: Array(4).fill(VERY_LONG_ANSWER) },
      })
      const tiles = page.locator('[data-testid^="answer-btn-"]')
      await expect(tiles).toHaveCount(4)
      await useAppFont(page)
      await shoot(page, `a012/lange-antworten-${screen}-${size}`)
      for (const part of [page.getByTestId("question-text"), page.getByRole("timer"), tiles]) {
        expect(await hiddenEdges(part)).toEqual([])
      }
      expect(await cutOff(page.getByTestId("question-text"))).toBe(0)
      expect(await tooSmall(page, stagePx(26, viewport) - 0.1)).toEqual([])
    })

    test(`the ${screen} time bar fills without moving the tiles at ${size}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" })
      await openStage(page, viewport, { status: "SELECT_ANSWER", ...stage, data: { ...choiceQuestion, time: 40 } })
      await disableColorMix(page)
      const timer = page.getByRole("timer")
      const track = page.getByTestId("time-bar-track")
      const fill = page.getByTestId("time-bar-fill")
      const heading = page.getByTestId("question-text")
      const first = page.getByTestId("answer-btn-0")
      await expect(timer).toHaveCount(1)
      await expect(page.locator('[role="timer"] svg, [data-testid="time-bar-track"] svg')).toHaveCount(0)
      await useAppFont(page)

      const positions = await fill.evaluate(async (element) => {
        const animations = element.getAnimations()
        const [run] = animations
        if (animations.length !== 1 || !run) throw new Error("Expected one CSS animation on the fill")
        await run.ready
        run.pause()
        const track = element.parentElement!.getBoundingClientRect()
        return [0, 20_000, 40_000].map((time) => {
          run.currentTime = time
          const rect = element.getBoundingClientRect()
          return { x: rect.x - track.x, fraction: rect.width / track.width }
        })
      })
      expect(positions.map(({ x }) => x)).toEqual([0, 0, 0])
      for (const [i, fraction] of [0, 0.5, 1].entries()) expect(positions[i]!.fraction).toBeCloseTo(fraction, 2)

      await page.emulateMedia({ reducedMotion: "reduce" })
      await expect.poll(() => fill.evaluate(element => element.getAnimations().length)).toBe(0)
      const parts = [heading, first, track]
      const before = await Promise.all(parts.map(box))
      await receive(page, EVENTS.GAME.COOLDOWN, 6)
      await expect(timer).toHaveText("6 s")
      const normal = await timer.evaluate(el => ({ color: getComputedStyle(el).color, weight: Number(getComputedStyle(el).fontWeight) }))
      await receive(page, EVENTS.GAME.COOLDOWN, 5)
      await expect(timer).toHaveText("5 s")
      const urgent = await timer.evaluate(el => ({ color: getComputedStyle(el).color, weight: Number(getComputedStyle(el).fontWeight) }))
      expect(urgent.color).not.toBe(normal.color)
      expect(urgent.weight).toBeGreaterThan(normal.weight)
      expect(await Promise.all(parts.map(box))).toEqual(before)
      expect(await hiddenEdges(timer)).toEqual([])
    })
  }

  test(`the beamer names the question at the left of the time bar at ${size}`, async ({ page }) => {
    const progress = page.getByText("Frage 1 von 6", { exact: true })
    const answered = page.getByText(deGame.hud.answers, { exact: true })
    for (const timeLimit of [undefined, false] as const) {
      await openStage(page, viewport, { status: "SELECT_ANSWER", beamer: true, data: { ...choiceQuestion, timeLimit } })
      await expect(answered).toBeVisible()
      await expect(page.getByRole("timer")).toHaveCount(timeLimit === false ? 0 : 1)
      await useAppFont(page)
      await shoot(page, `a012/zaehler${timeLimit === false ? "-ohne-zeitlimit" : ""}-${size}`)
      for (const part of [progress, answered.locator("..")]) expect(await hiddenEdges(part)).toEqual([])
      const [left, right] = [await box(progress), await box(answered.locator(".."))]
      expect(left.right).toBeLessThan(right.x)
      const pad = Math.max(16, viewport.width * 0.04)
      expect(left.x).toBeCloseTo(pad, 0)
      const track = page.getByTestId("time-bar-track")
      if (timeLimit === false) {
        expect(right.right).toBeCloseTo(viewport.width - pad, 0)
        await expect(track).toHaveCount(0)
        continue
      }
      const timer = page.getByRole("timer")
      const digits = await box(timer)
      const bar = await box(track)
      expect(left.right).toBeLessThan(digits.x)
      const gap = await timer.evaluate(el => parseFloat(getComputedStyle(el.parentElement!).columnGap))
      expect(digits.x - right.right).toBeCloseTo(gap, 0)
      expect(bar.x).toBe(0)
      expect(bar.right).toBe(viewport.width)
      expect(digits.right).toBeCloseTo(bar.right - pad, 0)
    }
    await openStage(page, viewport, { status: "SELECT_ANSWER", manager: true, data: choiceQuestion })
    await expect(answered).toBeVisible()
    await expect(progress).toHaveCount(1)
  })

  test(`the last row reads the announcement at ${size}`, async ({ page }) => {
    for (const [type, totalAnswers] of [["choice", 4], ["boolean", 2], ["sequencing", 0], ["matching", 0]] as const) {
      await openStage(page, viewport, { status: "SHOW_PREPARED", beamer: true, data: { type, totalAnswers, questionNumber: 1 } })
      await expect(page.getByRole("heading")).toBeVisible()
      await useAppFont(page)
      await shoot(page, `a012/ankuendigung-${type}-${size}`)
      expect.soft(await tooSmall(page, stagePx(26, viewport) - 0.1), type).toEqual([])
      for (const tile of await page.locator(".button.aspect-square").all()) {
        await expect.soft(tile).toHaveCSS("border-top-width", "2px")
        expect.soft(await hiddenEdges(tile)).toEqual([])
      }
    }
  })
}
