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
import deCommon from "../../locales/de/common.json" with { type: "json" }
import deDisplay from "../../locales/de/display.json" with { type: "json" }
import deErrors from "../../locales/de/errors.json" with { type: "json" }
import deGame from "../../locales/de/game.json" with { type: "json" }
import deJoin from "../../locales/de/join.json" with { type: "json" }
import deManager from "../../locales/de/manager.json" with { type: "json" }
import enGame from "../../locales/en/game.json" with { type: "json" }
import esGame from "../../locales/es/game.json" with { type: "json" }
import frGame from "../../locales/fr/game.json" with { type: "json" }
import itGame from "../../locales/it/game.json" with { type: "json" }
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
          import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
          import Toaster from "@razzoozle/web/components/Toaster"
          import { applyTheme } from "@razzoozle/web/features/theme/apply"
          import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
          import { FinalePresenter } from "@razzoozle/web/features/game/components/display/FinalePresenter"
          import SoloShell from "@razzoozle/web/features/game/components/solo/SoloShell"
          import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
          import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
          import RewardRow from "@razzoozle/web/features/game/components/RewardRow"
          import RewardStack from "@razzoozle/web/features/game/components/RewardStack"
          import SoloRewardToast from "@razzoozle/web/features/game/components/SoloRewardToast"
          import { ACHIEVEMENT_META } from "@razzoozle/web/features/game/utils/achievements"
          import { BrainstormBoard } from "@razzoozle/web/features/game/components/answers/BrainstormBoard"
          import { ConfidenceSelector } from "@razzoozle/web/features/game/components/answers/ConfidenceSelector"
          import { WordCloudDisplay } from "@razzoozle/web/features/game/components/answers/WordCloudDisplay"
          import Answers from "@razzoozle/web/features/game/components/states/Answers"
          import Prepared from "@razzoozle/web/features/game/components/states/Prepared"
          import Question from "@razzoozle/web/features/game/components/states/Question"
          import Responses from "@razzoozle/web/features/game/components/states/Responses"
          import Result from "@razzoozle/web/features/game/components/states/Result"
          import Room from "@razzoozle/web/features/game/components/states/Room"
          import SoloAnswers from "@razzoozle/web/features/game/components/states/SoloAnswers"
          import Wait from "@razzoozle/web/features/game/components/states/Wait"
          import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
          import { Route as DisplayRoute } from "@razzoozle/web/pages/display/index"
          import { Route as PlayerRoute } from "@razzoozle/web/pages/party/$gameId"
          import { Route as StudyRoute } from "@razzoozle/web/pages/quizz/$id/study"
          import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
          import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
          import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
          import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"
          import { setLowLatencyPref } from "@razzoozle/web/features/game/utils/lowLatencyPref"
          import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

          const noop = () => {}

          function HoverFixture({ name }) {
            const [toggled, setToggled] = useState(false)
            if (name === "diamond") return createElement(SoloRewardToast, {
              achievementIds: ["streak_10"], visible: true,
            })
            if (name === "badges") return createElement(SoloRewardToast, {
              achievementIds: Object.keys(ACHIEVEMENT_META), visible: true,
            })
            if (name === "reward") return createElement(RewardStack, {
              bonus: true, achievementIds: [], visible: true, tone: "toast",
            })
            if (name === "reward-timer") return toggled ? null : createElement("ul", null,
              createElement(RewardRow, {
                id: "timed", title: "Timer", accent: "var(--color-primary)", reduced: false,
                spring: { duration: 0 }, durationMs: 4000, onDismiss: () => setToggled(true),
              }),
            )
            if (name === "footer" || name === "assignment-footer") {
              const assignment = name === "assignment-footer"
              return createElement(SoloShell, {
                playerName: "Lena", totalPoints: 2750, phaseKey: 0,
                variant: assignment ? "assignment" : "solo",
                footerAction: createElement(SoloFooterControls, {
                  assignment, autoAdvance: toggled, toggleAutoAdvance: () => setToggled(!toggled),
                  nextQuestion: noop, currentIndex: assignment ? 1 : 0, questions: [1, 2],
                }),
              })
            }
            if (name.startsWith("confidence")) return createElement(ConfidenceSelector, {
              value: "high", onChange: noop, disabled: name === "confidence-locked",
            })
            if (name === "words") return createElement(WordCloudDisplay, {
              words: [{ text: "Sonnenschein", count: 2 }], disabled: true,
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
            SHOW_RESULT: Result,
            SHOW_ROOM: Room,
            WAIT: Wait,
          }
          // Same props as pages/quizz/$id/solo.tsx, pages/display/play.tsx (beamer)
          // and pages/party (host, player).
          const routes = {
            PARTY: [PlayerRoute, "/party/$gameId", "/party/game-1"],
            DISPLAY_REGISTER: [DisplayRoute, "/display/", "/display/"],
            STUDY: [StudyRoute, "/quizz/$id/study", "/quizz/quiz-1/study"],
          }
          const stage = ({ status, data, manager, beamer, practice, canvas, overlay, presenterLayout, result, audience }) => {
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
            if (status === "SOLO") {
              return createElement(
                SoloShell,
                {
                  questionCurrent: result ? 10 : 1,
                  questionTotal: result ? 12 : 6,
                  playerName: "Lena",
                  totalPoints: 0,
                  phaseKey: 0,
                  variant: "solo",
                  reserveToastSpace: !practice,
                  footerAction: result && createElement(SoloFooterControls, {
                    autoAdvance: false, toggleAutoAdvance: noop, nextQuestion: noop, currentIndex: 0, questions: [1, 2],
                  }),
                },
                // Same notice as pages/quizz/$id/practice.tsx.
                practice && createElement(
                  "div",
                  { className: "bg-amber-50 px-3 py-2 text-center text-sm text-amber-900" },
                  i18n.t("game:practice.banner"),
                ),
                createElement(SoloAnswers, { quizzId: "quiz-1", question: data }),
                result && createElement(ScoreToast, { correct: result.correct, points: result.points, visible: true }),
              )
            }
            // The canvas and immersive layouts carry a scene that fills its box.
            const content = canvas || overlay
              ? createElement("div", { "data-testid": "scene", className: "absolute inset-0" })
              : createElement(screens[status], { data, controls: !beamer, ...(audience && { audience }) })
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
                manager,
                onNext: async () => true,
                onBack: manager ? noop : undefined,
                fullBleedCanvas: canvas,
                presenterLayout: overlay ? "experience-immersive" : presenterLayout,
              },
              content,
            )
          }
          window.renderStage = async (options) => {
            const { status, players = [], locale = "de" } = options
            await i18n.changeLanguage(locale)
            if (options.theme) applyTheme(options.theme)
            if (options.submittedChunks) useAnswerStore.getState().setSubmittedChunks(options.submittedChunks)
            await loadRouteTranslations(options.manager ? "/party/manager" : "/party/game-1")
            if (options.lowLatency) setLowLatencyPref(true)
            if (status === "DISPLAY_REGISTER") await loadRouteTranslations("/display/")
            useManagerStore.setState({ gameId: "game-1", inviteCode: "123456", players })
            if (options.manager) useManagerStore.getState().setStatus(status, options.data)
            usePlayerStore.setState({
              gameId: "game-1",
              player: options.player ?? { username: "Lena", points: 0 },
            })
            if (status === "PARTY") {
              localStorage.setItem("player_token:game-1", "fixture-token")
              usePlayerStore.getState().setStatus("WAIT", { text: "game:waitingForPlayers" })
            }
            useQuestionStore.setState({
              questionStates: status === "SHOW_ROOM" || status === "WAIT" ? null : { current: 1, total: 6 },
            })
            useSoloStore.setState({
              phase: options.result ? "result" : "answering", lastResult: options.result ?? null,
            })
            createRoot(document.getElementById("root")).render(stage(options))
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
  status: "SELECT_ANSWER" | "SHOW_PREPARED" | "SHOW_QUESTION" | "SHOW_RESPONSES" | "SHOW_RESULT" | "SHOW_ROOM" | "SOLO" | "WAIT" | "PARTY" | "DISPLAY_REGISTER" | "HOVER" | "STUDY"
  data: unknown
  manager?: boolean
  lowLatency?: boolean
  /** Paired display: full bleed, without the presenter toolbar. */
  beamer?: boolean
  /** Practice run: the notice above the solo board takes part in the layout. */
  practice?: boolean
  /** Solo: the checked answer, with the result controls and the score toast. */
  result?: { correct: boolean; points: number; correctAnswer?: string }
  submittedChunks?: string[]
  /** Result: the page of the child passes "player". */
  audience?: "player"
  /** Flower Battle: the scene fills the stage behind the flow toolbar. */
  canvas?: boolean
  /** Immersive experience: floating toolbar over the scene. */
  overlay?: boolean
  presenterLayout?: "normal" | "experience-immersive"
  players?: unknown[]
  player?: { username: string; points: number }
  locale?: string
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
  if (stage.status === "SOLO" || !(stage.manager || stage.beamer)) {
    const path = stage.status === "SOLO" ? "/quizz/quiz-1/solo" : "/party/game-1"
    await page.addInitScript((url) => history.replaceState(null, "", url), path)
  }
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

  test(`FB1 question wraps and a long player name leaves the score visible at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "SHOW_QUESTION",
      data: { question: "W".repeat(60), cooldown: 5 },
      player: { username: "W".repeat(20), points: 98765 },
    })
    const heading = page.getByTestId("question-text")
    await expect(heading).toBeVisible()
    expect(await heading.evaluate((element) =>
      element.scrollWidth <= element.clientWidth + 1,
    )).toBe(true)
    const score = page.getByTestId("player-footer").getByText("98765", { exact: true })
    await expect(score).toBeVisible()
    expect(await hiddenEdges(score)).toEqual([])
  })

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

  test(`FB1 slider midpoint sits under the middle of its track at ${size}`, async ({ page }) => {
    await openBoard(page, viewport, "live", {
      ...choiceQuestion, question: "Zahl wählen", type: "slider", min: 0, max: 10000,
    })
    const track = await box(page.getByTestId("slider-input"))
    const mid = page.getByText("5000", { exact: true }).last()
    const center = await mid.evaluate((label) => {
      const range = document.createRange()
      range.selectNodeContents(label)
      const rect = range.getBoundingClientRect()
      return rect.left + rect.width / 2
    })
    expect(Math.abs(center - (track.x + track.width / 2))).toBeLessThan(2)
  })
}

test("FB1 the word-class picker scrolls on a short screen", async ({ page }) => {
  await openBoard(page, { width: 568, height: 240 }, "live", {
    ...choiceQuestion,
    type: "wortarten",
    question: "Welche Wortart?",
    tokens: ["Heute", "regnet", "es"],
    posSet: ["Adverb", "Verb", "Nomen", "Artikel", "Adjektiv", "Pronomen", "Partikel", "Präposition"],
  })
  await page.getByTestId("wortarten-token-0").click()
  const sheet = page.getByTestId("wortarten-sheet")
  const option = sheet.getByRole("button").last()
  expect((await box(sheet)).y).toBeGreaterThanOrEqual(0)
  await option.click()
  await expect(page.getByTestId("wortarten-token-0")).toHaveAccessibleName(/Heute.*Präposition/)
})

async function hoverInPlace(target: Locator) {
  await target.hover()
  await target.evaluate(async (element) => {
    getComputedStyle(element).backgroundColor
    await Promise.all(element.getAnimations().map((animation) => animation.finished))
  })
}

function textContrast(target: Locator) {
  return target.evaluate((element) => {
    const { color, backgroundColor } = getComputedStyle(element)
    const canvas = document.createElement("canvas")
    const context = canvas.getContext("2d", { willReadFrequently: true })!
    const luminance = (paint: string) => {
      context.fillStyle = paint
      context.fillRect(0, 0, 1, 1)
      const [red, green, blue] = Array.from(context.getImageData(0, 0, 1, 1).data, (n) => {
        const s = n / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!
    }
    const values = [luminance(color), luminance(backgroundColor)]
    return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
  })
}

test.describe("HV3 touch actions", () => {
  for (const [index, viewport] of PLAYER_VIEWPORTS.entries()) {
    test(`reward dismissal and full diamond title fit at ${viewport.width}px`, async ({ browser }) => {
      const page = await browser.newPage({
        hasTouch: true, isMobile: true, deviceScaleFactor: index === 0 ? 2 : 3,
        reducedMotion: "reduce",
      })
      try {
        await openStage(page, viewport, { status: "HOVER", data: "diamond" })
        const title = page.getByRole("listitem").getByText(deGame.achievements.streak_10.name)
        await expect(title).toBeVisible()
        const medal = page.getByRole("listitem").getByRole("img")
        const disc = await box(medal.locator("svg").locator(".."))
        const symbol = await box(medal.locator("svg"))
        expect(symbol.width).toBeGreaterThanOrEqual(24)
        // The coloured disc has to show around the symbol.
        expect(disc.width).toBeGreaterThanOrEqual(symbol.width * 1.35)
        await page.evaluate(() => document.fonts.ready)
        const overflow = await title.evaluate((el) => ({
          width: el.scrollWidth - el.clientWidth,
          height: el.scrollHeight - el.clientHeight,
        }))
        expect(overflow.width).toBeLessThanOrEqual(0)
        expect(overflow.height).toBeLessThanOrEqual(1) // Fractional line height.
        const dismiss = page.getByRole("button", { name: deGame.reward.dismiss })
        await expect(dismiss).toHaveCSS("opacity", "1")
        const target = await box(dismiss)
        expect(target.width).toBeGreaterThanOrEqual(44)
        expect(target.height).toBeGreaterThanOrEqual(44)
        await dismiss.tap()
        await expect(dismiss).toBeHidden()
      } finally {
        await page.close()
      }
    })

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
            const score = page.getByText("2750", { exact: true })
            const name = page.getByText("Lena", { exact: true })
            for (const pressed of [false, true]) {
              await expect(toggle).toHaveAttribute("aria-pressed", String(pressed))
              const stateLabel = pressed ? game.controls.autoOn : game.controls.autoOff
              await expect(toggle.getByText(stateLabel, { exact: true })).toBeVisible()
              for (const [label, target] of [[action, next], ["score", score], ["name", name], ["auto-advance", toggle]] as const) {
                await expect(target).toBeVisible()
                const bounds = await box(target)
                expect.soft(bounds.width, `${data} ${label} width, ${stateLabel}`).toBeGreaterThan(0)
                expect.soft(bounds.x, `${data} ${label} left, ${stateLabel}`).toBeGreaterThanOrEqual(0)
                expect.soft(bounds.right, `${data} ${label} right, ${stateLabel}`).toBeLessThanOrEqual(viewport.width)
                expect.soft(await hiddenEdges(target), `${data} ${label} clipped, ${stateLabel}`).toEqual([])
              }
              expect.soft(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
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

  for (const [locale, game] of Object.entries(gameLocales)) {
    test(`no badge title breaks inside a word at 360px (${locale})`, async ({ page }) => {
      await openStage(page, { width: 360, height: 640 }, { status: "HOVER", data: "badges", locale })
      await page.evaluate(() => document.fonts.ready)
      await shoot(page, `abzeichen-360-${locale}`)
      const rows = page.getByRole("listitem")
      const names = Object.values(game.achievements).flatMap((entry) => "name" in entry ? [entry.name] : [])
      await expect(rows).toHaveCount(names.length)
      for (const name of names) {
        const title = rows.getByText(name, { exact: true })
        await expect(title).toBeVisible()
        // Without the emergency break, a word that is too long sticks out.
        expect.soft(await title.evaluate((el) => {
          el.style.overflowWrap = "normal"
          const text = document.createRange()
          text.selectNodeContents(el)
          return text.getBoundingClientRect().width - el.getBoundingClientRect().width
        }), name).toBeLessThanOrEqual(0.01)
      }
    })
  }

  test("tapping a reward title does not pause auto-dismiss", async ({ browser }) => {
    const page = await browser.newPage({ hasTouch: true, isMobile: true, reducedMotion: "no-preference" })
    try {
      await page.clock.install()
      await openStage(page, PLAYER_VIEWPORTS[1]!, { status: "HOVER", data: "reward-timer" })
      const title = page.getByRole("listitem").getByText("Timer")
      await title.tap()
      await page.clock.runFor(5_000)
      await expect(title).toBeHidden()
    } finally {
      await page.close()
    }
  })
})

test("HV3 reward remains paused while its close button has keyboard focus", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.clock.install()
  await openStage(page, PHONE, { status: "HOVER", data: "reward-timer" })
  const dismiss = page.getByRole("button", { name: "Dismiss" })
  await dismiss.hover()
  await page.clock.runFor(5_000)
  await expect(dismiss).toBeVisible()
  await dismiss.focus()
  await expect(dismiss).toBeFocused()
  await page.mouse.move(0, 0)
  await page.clock.runFor(5_000)
  await expect(dismiss).toBeFocused()
  await expect(dismiss).toHaveCSS("outline-style", "solid")
  await page.keyboard.press("Enter")
  await page.clock.runFor(1_000)
  await expect(dismiss).toBeHidden()
})

for (const viewport of PLAYER_VIEWPORTS) {
  test.describe(`Hover states at ${viewport.width}px`, () => {
    test("HV3 reward close keeps field ink and uses a single hover fill", async ({ page }) => {
      await openStage(page, viewport, { status: "HOVER", data: "reward" })
      const dismiss = page.getByRole("button", { name: deGame.reward.dismiss })
      const ink = await dismiss.evaluate((element) => getComputedStyle(element.closest("li")!).color)
      const cream = await dismiss.evaluate((element) => {
        const probe = document.createElement("span")
        probe.style.backgroundColor = "var(--color-field-cream)"
        element.append(probe)
        const color = getComputedStyle(probe).backgroundColor
        probe.remove()
        return color
      })
      await expect(dismiss).toHaveCSS("color", ink)
      await hoverInPlace(dismiss)
      await expect(dismiss).toHaveCSS("background-color", cream)
      await expect(dismiss).toHaveCSS("color", ink)
      expect(await textContrast(dismiss)).toBeGreaterThanOrEqual(4.5)
    })

    test("HV3 static brainstorm cards stay in place on hover", async ({ page }) => {
      await openStage(page, viewport, { status: "HOVER", data: "brainstorm" })
      const card = page.getByTestId("brainstorm-card-gold")
      const original = await box(card)
      await hoverInPlace(card)
      expect(await box(card)).toEqual(original)
    })

    test("HV3 static words and disabled confidence options stay visually fixed", async ({ page }) => {
      await openStage(page, viewport, { status: "HOVER", data: "words" })
      const word = page.getByTestId("word-cloud-item-Sonnenschein")
      const original = await box(word)
      await hoverInPlace(word)
      expect(await box(word)).toEqual(original)

      await openStage(page, viewport, { status: "HOVER", data: "confidence-locked" })
      const option = page.getByTestId("confidence-option-medium")
      await expect(option).toBeDisabled()
      const fill = await option.evaluate((element) => getComputedStyle(element).backgroundColor)
      await hoverInPlace(option)
      await expect(option).toHaveCSS("background-color", fill)

      await openStage(page, viewport, { status: "HOVER", data: "confidence-active" })
      await page.mouse.move(0, 0)
      await expect(option).toBeEnabled()
      const activeFill = await option.evaluate((element) => getComputedStyle(element).backgroundColor)
      expect(activeFill).not.toBe(fill)
      await hoverInPlace(option)
      await expect(option).not.toHaveCSS("box-shadow", "none")
      await expect(option).toHaveCSS("background-color", activeFill)
      await expect(page.getByTestId("confidence-option-high")).toHaveAttribute("aria-checked", "true")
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

test("HV2 H16 paired satellite changes only the border on hover", async ({ page }) => {
  await openStage(page, STAGE_VIEWPORTS[0]!, { ...lobby, manager: true })
  const satellite = page.getByRole("button", { name: deManager.satellite.title })
  await expect(satellite).toBeVisible()
  const neutral = await paint(satellite)
  await receive(page, EVENTS.DISPLAY.STATUS, { displays: [{ socketId: "fixture" }] })
  await expect.poll(async () => (await paint(satellite)).background).not.toBe(neutral.background)
  await expectHover(satellite, "border")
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
  await expectHover(status, "border")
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
  test(`HV2 H20 active auto mode changes only its border (${presenterLayout})`, async ({ page }) => {
    await openStage(page, STAGE_VIEWPORTS[0]!, { ...lobby, manager: true, presenterLayout })
    const auto = page.getByRole("button", { name: deGame.controls.autoMode })
    await expectHover(auto, "background")
    await auto.click()
    await expect(auto).toHaveAttribute("aria-pressed", "true")
    await page.mouse.move(0, 0)
    await expectHover(auto, "border")
    await expect(auto).toHaveAttribute("aria-pressed", "true")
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

    test("player counter starts at the first question without moving the controls", async ({ page }) => {
      // PARTY already has the first question index, as on a lobby reconnect.
      await openStage(page, viewport, { status: "PARTY", data: null })
      await expect(page.getByTestId("waiting-room")).toBeVisible()
      const bar = page.getByTestId("game-topbar")
      const layout = () => Promise.all([box(bar), box(bar.getByRole("button").first())])
      await expect(bar).toHaveText("")
      const before = await layout()

      await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_START", data: { subject: "Quiz", time: 3 } })
      await expect(page.getByRole("heading", { name: "Quiz" })).toBeVisible()
      await expect(bar).toHaveText("")
      await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_PREPARED", data: { questionNumber: 1, totalAnswers: 4 } })
      await expect(bar).toContainText("1 / 6")
      expect(await layout()).toEqual(before)

      await receive(page, EVENTS.GAME.STATUS, { name: "WAIT", data: { text: "game:waitingForAnswers" } })
      await expect(page.getByRole("heading", { name: deGame.waitingForAnswers })).toBeVisible()
      await expect(bar).toContainText("1 / 6")
    })
  })

  test(`Pyramid confidence stays actionable after answering at ${size}`, async ({ page }) => {
    await openStage(page, viewport, { status: "PARTY", data: null })
    await expect(page.getByTestId("waiting-room")).toBeVisible()
    await receive(page, EVENTS.PLAYER.PYRAMID_STATUS, pyramidPlayerStatus)
    const selector = page.getByRole("radiogroup", { name: deGame.pyramid.confidence.title })
    await expect(selector).toHaveCount(0)
    await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data: choiceQuestion })
    await page.getByRole("button", { name: /Basel/ }).click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toEqual([
      { gameId: "game-1", data: { answerKey: 0, playerToken: "fixture-token", questionIndex: 0, clientMessageId: expect.any(String) } },
    ])
    await expect(selector).toHaveCount(0)
    await receive(page, EVENTS.GAME.STATUS, { name: "WAIT", data: { text: "game:waitingForAnswers" } })
    const waiting = page.getByRole("heading", { name: deGame.waitingForAnswers })
    await expect(waiting).toHaveCount(0)
    await expect(selector).toBeVisible()
    await expect(page.locator("p").filter({ hasText: deGame.sending })).toBeVisible()
    await shoot(page, `vote-wait-${size}`)
    expect(await hiddenEdges(selector)).toEqual([])
    const [answer] = await sent(page, EVENTS.PLAYER.SELECTED_ANSWER) as { data: { clientMessageId: string } }[]
    await receive(page, EVENTS.PLAYER.ANSWER_ACK, {
      accepted: true, reason: "ok", serverReceivedAtMs: 1, clientMessageId: answer!.data.clientMessageId,
    })
    await expect(page.getByTestId("answer-submitted")).toHaveText(deGame.hud.answerSaved)
    // The host changes the time: the same question comes again, still answered.
    await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data: choiceQuestion })
    await expect(page.getByRole("button", { name: /Basel/ })).toBeDisabled()
    await expect(selector).toBeVisible()
    await shoot(page, `vote-answered-${size}`)
    expect(await hiddenEdges(page.getByTestId("answer-submitted"))).toEqual([])
    const low = selector.getByRole("radio", { name: deGame.pyramid.confidence.levels.low })
    const high = selector.getByRole("radio", { name: deGame.pyramid.confidence.levels.high })
    await low.focus()
    await page.keyboard.press("ArrowLeft")
    await expect(high).toBeFocused()
    await expect(high).toBeChecked()
    expect(await sent(page, EVENTS.PLAYER.SELECT_CONFIDENCE)).toEqual([])
    await page.getByRole("button", { name: deGame.pyramid.confidence.submit }).click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECT_CONFIDENCE)).toEqual([
      { gameId: "game-1", playerToken: "fixture-token", confidence: "high" },
    ])
    await receive(page, EVENTS.GAME.UPDATE_QUESTION, { current: 2, total: 2 })
    await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_PREPARED", data: { totalAnswers: 4, questionNumber: 2, questionType: "choice" } })
    await expect(page.getByRole("button", { name: /Basel/ })).toHaveCount(0)
    await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_QUESTION", data: { question: "Q2", cooldown: 5 } })
    await receive(page, EVENTS.GAME.STATUS, { name: "SELECT_ANSWER", data: choiceQuestion })
    await expect(page.getByRole("button", { name: /Basel/ })).toBeEnabled()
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
    await openBoard(page, viewport, "live", { ...choiceQuestion, type, answers: [] })
    const input = page.getByTestId(`${type}-input`)
    const submit = page.getByTestId(`${type}-submit`)
    const oversized = "答".repeat(type === "type-answer" ? 201 : 134)
    await input.fill(oversized)
    if (type === "type-answer") {
      await expect(submit).toBeDisabled()
      await input.press("Enter")
    } else {
      await submit.click()
    }
    await expect(input).toHaveAccessibleDescription(deErrors.game.answerTextTooLong)
    await expect(input).toHaveValue(oversized)
    expect(await sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toEqual([])

    const draft = `${"答".repeat(type === "type-answer" ? 199 : 133)}a`
    await input.fill(draft)
    await submit.click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toEqual([
      { gameId: "game-1", data: { answerKey: -1, answerText: draft, questionIndex: 0, clientMessageId: expect.any(String) } },
    ])
    await expect(page.getByTestId("answer-submitted")).toHaveCount(0)
    await receive(page, EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
    await expect(input).toHaveValue(draft)
    await expect(input).toHaveAttribute("aria-invalid", "true")
    await expect(input).toHaveAccessibleDescription(deErrors.game.invalidAnswer)
    await expect(input).toBeFocused()
    await expect(page.getByTestId("answer-submitted")).toHaveCount(0)
    await input.fill("Bern")
    await expect(input).not.toHaveAttribute("aria-invalid", "true")
    await submit.click()
    await expect.poll(() => sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toHaveLength(2)
  })
}

for (const viewport of PLAYER_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  for (const delta of [0, 50]) {
    test(`Pyramid status keeps points and answer count on one line at ${size} in French (delta ${delta})`, async ({ page }) => {
      await openStage(page, viewport, { status: "PARTY", data: null, locale: "fr" })
      await receive(page, EVENTS.PLAYER.PYRAMID_STATUS, { ...pyramidPlayerStatus, rank: 2, score: 50, delta })
      const answered = page.getByTestId("pyramid-player-status-answered-count")
      await expect(answered).toHaveText("0/1 ont répondu")
      await shoot(page, `status-fr-delta${delta}-${size}`)
      const middle = async (locator: Locator) => {
        const { y, height } = await box(locator)
        return y + height / 2
      }
      const score = await middle(page.getByTestId("pyramid-player-status-score-pill"))
      expect(Math.abs((await middle(answered)) - score)).toBeLessThanOrEqual(2)
    })
  }

  test(`collected Pyramid items are announced in German at ${size}`, async ({ page }) => {
    await openStage(page, viewport, { status: "PARTY", data: null })
    await receive(page, EVENTS.PLAYER.PYRAMID_STATUS, pyramidPlayerStatus)
    await receive(page, EVENTS.GAME.STATUS, { name: "SHOW_RESULT", data: {
      correct: true, message: "game:correct", points: 50, myPoints: 50, rank: 1, aheadOfMe: null,
    } })
    for (const itemId of ["push-down", "skip"]) {
      await receive(page, EVENTS.PLAYER.ITEM_GRANTED, { gameId: "game-1", itemId, newCount: 1, teamId: "blue" })
    }
    const notices = page.getByText(/gesammelt! \(1\)$/)
    await expect(notices).toHaveCount(2)
    for (const id of ["push-down", "skip"] as const) {
      await expect(notices.filter({ hasText: deGame.pyramid.item[id].label })).toBeInViewport({ ratio: 1 })
    }
    await shoot(page, `items-${size}`)
  })
}

async function openFinale(page: Page, viewport: Viewport, theme?: Partial<Theme>, winnerTeamIds?: string[]) {
  await openStage(page, viewport, { status: "PARTY", data: null, theme })
  await receive(page, EVENTS.EXPERIENCE.TRANSITION, {
    mode: winnerTeamIds ? "flowerBattle" : "pyramidClimb", phase: "game_complete", phaseStartedAtServerMs: 0, revision: 1, answered: 2, total: 2,
    terminalView: "final_results",
    resultsProjection: {
      playerRank: 2, winnerTeamIds,
      displayResults: [
        { username: "Spielerin 1", points: 24_000, rank: 1 },
        { username: "Spielerin 2", points: 23_690, rank: 2 },
        { username: "Lena", points: 23_690, rank: 2 },
        { username: "Spielerin 4", points: 23_070, rank: 4 },
      ],
    },
  })
  await receive(page, EVENTS.GAME.STATUS, { name: "FINISHED", data: {
    subject: "Wintertiere", rank: 2, endScreen: "full",
    recap: { myRecap: { accuracyPct: 50, achievements: ["first_correct", "sharpshooter"], correct: 1, fastestMs: 1300, peakStreak: 1, rank: 2, wrong: 1 } },
  } })
  await expect(page.getByTestId("finale-container")).toBeVisible()
}

for (const viewport of PLAYER_VIEWPORTS) {
  test(`flowerBattle shows the winning teams and the child's own rank at ${viewport.width}`, async ({ page }) => {
    await openFinale(page, viewport, undefined, ["blue", "red"])
    const finale = page.getByTestId("finale-container")
    await expect(finale.getByText("Sieger: Adler, Fuchs (2 Teams)")).toBeInViewport({ ratio: 1 })
    await expect(finale.getByText("2. Platz", { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.getByTestId("player-footer")).toHaveText("Lena")
  })
}

test("top3 keeps the fifth player's points in the name bar", async ({ page }) => {
  await openStage(page, PHONE, { status: "PARTY", data: null })
  await expect(page.getByTestId("waiting-room")).toBeVisible()
  await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, {
    gameId: "game-1", player: { username: "Lena", points: 1850 },
    currentQuestion: { current: 6, total: 6 },
    status: { name: "FINISHED", data: { subject: "Wintertiere", rank: 5, endScreen: "top3" } },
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
  await expect(page.getByTestId("finale-container")).toContainText("5. Platz")
  await expect(page.getByTestId("player-footer").getByText("1850")).toBeVisible()
  await expect(page.getByText(/1850/)).toHaveCount(1)
})

test("an experience finale keeps zero points visible for empty and ambiguous standings", async ({ page }) => {
  await openStage(page, PHONE, { status: "PARTY", data: null })
  await expect(page.getByTestId("waiting-room")).toBeVisible()
  await receive(page, EVENTS.GAME.STATUS, { name: "FINISHED", data: { subject: "Wintertiere", rank: 1 } })
  const finale = {
    mode: "deepSeaEscape", phase: "game_complete", phaseStartedAtServerMs: 0, answered: 1, total: 1,
    terminalView: "final_results",
  }
  const footer = page.getByTestId("player-footer")
  const cardPoints = page.getByText(`0 ${deGame.recap.sticker.points}`, { exact: true })
  await receive(page, EVENTS.EXPERIENCE.TRANSITION, {
    ...finale, revision: 1, resultsProjection: { playerRank: 1, displayResults: [] },
  })
  await expect(cardPoints).toBeVisible()
  await expect(footer).toHaveText("Lena")

  const tied = { username: "Lena", points: 0, rank: 1 }
  await receive(page, EVENTS.EXPERIENCE.TRANSITION, {
    ...finale, revision: 2, resultsProjection: { playerRank: 1, displayResults: [tied, tied] },
  })
  await expect(page.getByTestId("finale-container")).toBeVisible()
  await expect(footer.getByText("0", { exact: true })).toBeVisible()
  await expect(cardPoints).toHaveCount(0)
  await expect(page.getByText("0 Punkte", { exact: true })).toHaveCount(2)
})

test("finishing restores missed unlocks and opens the gallery without losing the sticker", async ({ page }) => {
  await openStage(page, PHONE, { status: "PARTY", data: null })
  await expect(page.getByTestId("waiting-room")).toBeVisible()
  await page.evaluate(() => localStorage.setItem("rahoot_achievements", '{"first_correct":3}'))
  const finish = { name: "FINISHED", data: {
    subject: "Wintertiere", rank: 2,
    recap: { myRecap: { accuracyPct: 100, achievements: ["first_correct", "perfect_game", "participation"],
      correct: 1, fastestMs: 1300, peakStreak: 1, rank: 2, wrong: 0 } },
  } }
  await receive(page, EVENTS.GAME.STATUS, finish)
  await expect(page.getByTestId("player-finished-new-game")).toBeVisible()
  await receive(page, EVENTS.GAME.STATUS, finish)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("rahoot_achievements")!)))
    .toEqual({ first_correct: 3, perfect_game: 1, participation: 1 })
  const gallery = page.getByRole("button", { name: deGame.recap.trophies.viewAll })
  await gallery.click()
  await expect(page.getByRole("heading", { name: deJoin.achievements.gallery.title, exact: true })).toBeVisible()
  await page.getByRole("button", { name: deGame.recap.trophies.hideAll }).click()
  await expect(page.getByRole("button", { name: deGame.recap.sticker.create })).toBeVisible()
})

for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 640 }, ...PLAYER_VIEWPORTS, { width: 820, height: 1180 }]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`an experience finale names the own rank once and leads on to the recap at ${size}`, async ({ page }) => {
    await openFinale(page, viewport)
    await expect(page.getByText("2. Platz", { exact: true })).toHaveCount(1)
    const finale = page.getByTestId("finale-container")
    await expect(finale.getByText("2.", { exact: true })).toHaveCount(2)
    const ownRow = finale.locator('[aria-current="true"]')
    await expect(ownRow).toHaveCount(1)
    await expect(ownRow.getByText("Lena", { exact: true })).toBeVisible()
    await expect(ownRow.getByText("2.", { exact: true })).toBeVisible()
    await expect(page.getByTestId("player-footer")).toHaveText("Lena")
    await expect(page.getByTestId("game-topbar")).not.toContainText("1 / 6")
    await expect(finale.getByText("2. Platz").locator("..")).toContainText("23690 Punkte")
    await shoot(page, `finale-${size}`)
    await page.locator('a[href="/submit"]').scrollIntoViewIfNeeded()
    await shoot(page, `finale-end-${size}`)
    await page.getByRole("button", { name: deGame.recap.trophies.viewAll }).click()
    const labels = page.getByText(deGame.achievements.sharpshooter.name, { exact: true })
    await expect(labels).toHaveCount(2)
    for (const label of await labels.all()) {
      expect(await label.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeCloseTo(1, 1)
    }
  })
}

test("the submit link of the finale stays readable with a white primary colour", async ({ page }) => {
  await openFinale(page, PHONE, LIGHT_PRIMARY)
  const link = page.locator('a[href="/submit"]')
  await link.scrollIntoViewIfNeeded()
  await expect(link).toHaveCSS("text-decoration-line", "underline")
  await shoot(page, "finale-end-light-375x667")
  await page.getByTestId("player-finished-new-game").focus()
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
      field: hex(getComputedStyle(document.documentElement).getPropertyValue("--color-field-cream").trim()),
    }
  })
  expect(contrastRatio(text, field)).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatio(outline, field)).toBeGreaterThanOrEqual(3)
})

for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 640 }, ...PLAYER_VIEWPORTS]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`player answer status is fully on screen at ${size}`, async ({ page }) => {
    const question = { name: "SELECT_ANSWER", data: { ...choiceQuestion, totalPlayer: 30 } }
    await openStage(page, viewport, { status: "PARTY", data: null })
    await expect(page.getByTestId("waiting-room")).toBeVisible()
    await receive(page, EVENTS.GAME.STATUS, question)
    await page.getByRole("button", { name: /Basel/ }).click()

    const sending = page.getByRole("status").filter({ hasText: deGame.sending })
    await expect(sending).toBeVisible()
    expect(await hiddenEdges(sending)).toEqual([])

    // What the server sends for a counted answer, in this order.
    const [answer] = await sent(page, EVENTS.PLAYER.SELECTED_ANSWER) as { data: { clientMessageId: string } }[]
    await receive(page, EVENTS.GAME.STATUS, { name: "WAIT", data: { text: "game:waitingForAnswers" } })
    const waiting = page.locator("p").filter({ hasText: deGame.sending })
    await expect(waiting).toBeVisible()
    await expect(waiting.locator("..").locator("svg")).toHaveCount(0)
    expect(await hiddenEdges(waiting)).toEqual([])
    await receive(page, EVENTS.PLAYER.ANSWER_ACK, {
      accepted: true, reason: "ok", serverReceivedAtMs: 1, clientMessageId: answer!.data.clientMessageId,
    })
    const saved = page.getByTestId("answer-submitted")
    await expect(page.getByRole("heading", { name: deGame.waitingForAnswers })).toBeVisible()
    await expect(saved).toHaveText(deGame.hud.answerSaved)
    await shoot(page, `te1/answer-saved-wait-${size}`)
    await expect(saved).toHaveCSS("font-size", "24px")
    await expect(saved.locator("..").locator("svg[aria-hidden=true]")).toBeVisible()
    await expect(page.locator(".animate-loader")).toHaveCount(0)
    expect(await hiddenEdges(saved)).toEqual([])

    // After a reload the open question comes back with the answer locked.
    await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: "game-1", status: question, player: { username: "Lena", points: 0 },
      currentQuestion: { current: 1, total: 6 }, alreadyAnswered: true,
    })
    await expect(page.getByRole("button", { name: /Basel/ })).toBeDisabled()
    await expect(saved).toHaveText(deGame.hud.answerSaved)
    await shoot(page, `te1/answer-saved-${size}`)
    expect((await box(saved)).y).toBeLessThan((await box(page.getByRole("timer"))).bottom)
    expect((await box(saved)).bottom).toBeLessThanOrEqual((await box(page.getByText("0/30"))).y)
    for (const part of [saved, page.getByRole("timer"), page.getByText("0/30")]) {
      expect(await hiddenEdges(part)).toEqual([])
    }
  })
}

for (const viewport of STAGE_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  for (const screen of ["host", "beamer"]) {
    test(`the last row can read every text of the ${screen} at ${size}`, async ({ page }) => {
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
        await openStage(page, viewport, { status, data, manager: screen === "host", beamer: screen === "beamer" })
        await expect(page.getByRole("heading").first()).toBeVisible()
        expect.soft(await tooSmall(page), `${status} ${"type" in data ? data.type : ""}`).toEqual([])
      }
    })

    test(`${screen} answer phase HUD is readable and fits at ${size}`, async ({ page }) => {
      await openStage(page, viewport, {
        status: "SELECT_ANSWER", manager: screen === "host", beamer: screen === "beamer", data: choiceQuestion,
      })
      const timer = page.getByRole("timer")
      const digits = timer.getByText("20", { exact: true })
      const labels = [page.getByText(deGame.hud.time, { exact: true }), page.getByText(deGame.hud.answers, { exact: true })]
      const cards = page.getByRole("button", { name: /Basel|Bern|Genf|Lugano/ })
      const fontSize = (locator: Locator) => locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      await expect(cards).toHaveCount(4)
      expect((await box(timer)).width).toBeCloseTo(viewport.height * 0.14, 0)
      expect(await fontSize(digits)).toBeCloseTo(viewport.height * 0.14 * 0.34, 0)
      for (const label of labels) expect(await fontSize(label)).toBeGreaterThan(16)
      // Both groups start on one line, although a clock and a number stand below.
      const [time, answered] = await Promise.all(labels.map(box))
      expect(Math.abs(time!.y - answered!.y)).toBeLessThanOrEqual(2)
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

const MODES = ["live", "solo"] as const

/** Open an answer board as a live player or in the solo run. */
const openBoard = (
  page: Page,
  viewport: Viewport,
  mode: (typeof MODES)[number],
  question: object,
  practice = false,
) =>
  openStage(page, viewport, {
    practice,
    status: mode === "solo" ? "SOLO" : "SELECT_ANSWER",
    data: { time: 30, totalPlayer: 3, ...question },
  })

for (const viewport of PLAYER_VIEWPORTS) {
  test.describe(`Answer hover states at ${viewport.width}px`, () => {
    test("HV3 a choice tile adds a shadow without moving, scaling or changing its fill", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" })
      await openBoard(page, viewport, "solo", { question: "Wähle die Hauptstadt", type: "choice", answers: ["Bern", "Paris"] })
      const tile = page.getByTestId("solo-choice-tile-0").getByRole("button")
      await tile.hover()
      await page.mouse.move(0, 0)
      const initial = await box(tile)
      const fill = await tile.evaluate((element) => getComputedStyle(element).backgroundColor)
      await hoverInPlace(tile)
      expect(await box(tile)).toEqual(initial)
      await expect(tile).not.toHaveCSS("box-shadow", "none")
      await expect(tile).toHaveCSS("background-color", fill)
    })

    test("the scroll hint is gone once the tiles have slid in", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" })
      await openBoard(page, viewport, "solo", { question: "Wähle die Hauptstadt", type: "choice", answers: ["Bern", "Paris", "Rom", "Wien"] })
      await expect(page.getByTestId("solo-choice-tile-3")).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId("stage-scroll-hint")).toHaveCount(0, { timeout: 3000 })
    })

    test("HV3 confirm actions only change fill when enabled", async ({ page }) => {
      await openBoard(page, viewport, "solo", {
        question: "Die Hauptstadt ist …",
        type: "fill-blank",
        segments: ["Die Hauptstadt ist", "."],
        slots: [{ options: ["Bern", "Rom"] }],
      })
      const submit = page.getByTestId("solo-slot-submit")
      await expect(submit).toBeDisabled()
      const fill = () => submit.evaluate((element) => getComputedStyle(element).backgroundColor)
      const disabledFill = await fill()
      await hoverInPlace(submit)
      expect(await fill()).toBe(disabledFill)
      await page.getByRole("combobox").selectOption({ label: "Bern" })
      await expect(submit).toBeEnabled()
      await page.mouse.move(0, 0)
      const enabledFill = await fill()
      const enabledBox = await box(submit)
      await hoverInPlace(submit)
      expect(await fill()).not.toBe(enabledFill)
      expect(await box(submit)).toEqual(enabledBox)

      await openBoard(page, viewport, "solo", { question: "Wähle einen Wert", type: "slider", min: 0, max: 100 })
      await page.mouse.move(0, 0)
      const slider = page.getByTestId("solo-slider-submit")
      await expect(slider).toBeEnabled()
      const sliderFill = await slider.evaluate((element) => getComputedStyle(element).backgroundColor)
      await hoverInPlace(slider)
      await expect(slider).not.toHaveCSS("background-color", sliderFill)
      await page.mouse.down()
      await expect(slider).toHaveCSS("scale", "none")
      await page.mouse.move(0, 0)
      await page.mouse.up()
    })

    test("HV3 study navigation gives hover feedback until it reaches a limit", async ({ page }) => {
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
      await expect(next).toBeDisabled()
      await expect(next).toHaveCSS("background-color", activeNext)
      await expect(prev).toBeEnabled()
      await hoverInPlace(prev)
      await expect(prev).not.toHaveCSS("background-color", inactivePrev)
    })
  })
}

const fixtureImage = (width: number, height: number) => ({
  type: "image",
  url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="navy"/></svg>`)}`,
})

// One silent PCM sample so Chromium renders the native audio controls.
const silentAudio = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA=="

// One second of 160x90 navy VP8, so the player has metadata and a real frame.
const fixtureVideo = {
  type: "video",
  url: "data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJ/EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggJp7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjIuMy4xMDBXQYxMYXZmNjIuMy4xMDBEiYhAj0AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WI/AnJf8yKVqycgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QL68IA4JCwgaC6gVqagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYyLjMuMTAwc3PWY8CLY8WI/AnJf8yKVqxnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjExLjEwMCBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAwMDAwMAAfQ7Z1QMDngQCj04EAAICwBQCdASqgAFoAAEcIhYWIhYSIAgICdaoCBnmVphqqTXcQ6qk13EOqpNdxDqqTXcQ6qk13EN4A/v+N5P/9tA//bQP/20D/7aB/jebzWrEAo5iBAMgAEQIAARAQABgAGFgv9AAIgIEAAACjmIEBkAARAgABEBAAGAAYWC/0AAiAgQAAAKOYgQJYABECAAEQEAAYABhYL/QACICBAAAAo5iBAyAAEQIAARAQABgAGFgv9AAIgIEAAAAcU7trkbuPs4EAt4r3gQHxggGj8IED",
}

const mediaFixtures: Record<string, object> = {
  image: fixtureImage(800, 600),
  video: fixtureVideo,
  audio: { type: "audio", url: silentAudio },
}

/** The question media really decoded, so the layout is measured with content. */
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
  { role: "player", path: "/party/game-1", viewports: [...PLAYER_VIEWPORTS, ...LAPTOP_PREVIEW_VIEWPORTS] },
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
          if (role !== "player") await page.addInitScript((url) => history.replaceState(null, "", url), path)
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
          if (role !== "player") {
            const heightRatio = viewport.width >= 1024 ? 0.42 : 0.28
            expect(before[1]!.height).toBeCloseTo(viewport.height * heightRatio, 0)
          }
        })
      }
    })
  }
}

// Chrome 100 drops every rule with :has(), which came with Chrome 105.
test("the solo image keeps its place without :has() at 375x667", async ({ page }) => {
  const css = fixture.css
  fixture.css = css.replaceAll(":has(", ":unknown-has(")
  try {
    await openBoard(page, PHONE, "solo", { ...choiceQuestion, question: threeLines, media: mediaFixtures.image })
  } finally {
    fixture.css = css
  }
  const player = page.getByTestId("question-text").locator("..").locator("img")
  await expectMediaLoaded(player, "image")
  expect((await box(player)).height).toBeGreaterThanOrEqual(96)
  expect(await hiddenEdges(player)).toEqual([])
})

for (const viewport of [...PLAYER_VIEWPORTS, { width: 375, height: 553 }, { width: 320, height: 568 }, { width: 667, height: 375 }, { width: 844, height: 390 }]) {
  const size = `${viewport.width}x${viewport.height}`

  for (const mode of MODES) {
    test(`a slow image does not move the ${mode} answers at ${size}`, async ({ page }) => {
      const slowUrl = "https://slow-media.invalid/q.svg"
      let release = () => {}
      const held = new Promise<void>((resolve) => { release = resolve })
      await page.route(slowUrl, async (route) => {
        await held
        await route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"/>',
        })
      })
      await openBoard(page, viewport, mode, { ...choiceQuestion, question: threeLines, media: { type: "image", url: slowUrl } })
      const answers = page.getByRole("button", { name: /Basel|Bern|Genf|Lugano/ })
      const image = page.getByRole("img", { name: threeLines })
      await expect(answers).toHaveCount(4)
      const before = await box(answers.first())
      release()
      await expectMediaLoaded(image, "image")
      expect((await box(answers.first())).y).toBe(before.y)
    })
  }

  for (const media of ["image", "video"]) {
    test(`live ${media} leaves room for the answers at ${size}`, async ({ page }) => {
      await openBoard(page, viewport, "live", { ...choiceQuestion, question: threeLines, media: mediaFixtures[media] })
      const player = page.getByTestId("question-text").locator("..").locator(media === "image" ? "img" : media)
      await expectMediaLoaded(player, media)
      if (viewport.width < viewport.height) expect((await box(player)).height).toBeGreaterThanOrEqual(96)
      const answers = page.getByRole("button", { name: /Basel|Bern|Genf|Lugano/ })
      await expect(answers).toHaveCount(4)
      await shoot(page, `s10/live-${media}-${size}`)
      for (const part of [player, page.getByTestId("question-text"), page.getByRole("timer"), answers]) {
        expect(await hiddenEdges(part)).toEqual([])
        expect(await scrollOffset(part.first())).toBe(0)
      }
      for (const answer of await answers.all()) {
        expect((await box(answer)).height).toBeGreaterThanOrEqual(44)
        // A trial click checks that the tile takes a tap where it is now.
        await answer.click({ trial: true, timeout: 4000 })
      }
      expect(await scrollOffset(answers.first())).toBe(0)
      await answers.last().click()
      await expect.poll(() => sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toHaveLength(1)
    })
  }
}

for (const [width, height] of [[375, 553], [360, 560], [320, 568], [1280, 720]]) {
  test(`live image shows long answers above the name bar at ${width}x${height}`, async ({ page }) => {
    const labels = [
      "Basel am Rhein im Nordwesten",
      "Bern an der Aare in der Mitte",
      "Genf am Genfersee ganz im Westen",
      "Lugano am Luganersee im Süden",
    ]
    await openBoard(page, { width, height }, "live", {
      ...choiceQuestion, question: threeLines, answers: labels, media: mediaFixtures.image,
    })
    const image = page.getByRole("img", { name: threeLines })
    await expectMediaLoaded(image, "image")
    const media = await box(image)
    expect(media.height).toBeGreaterThanOrEqual(96)
    expect(media.width).toBeGreaterThanOrEqual(128)
    const answers = page.getByRole("button", { name: /Basel|Bern|Genf|Lugano/ })
    await expect(answers).toHaveCount(4)
    expect(await hiddenEdges(answers)).toEqual([])
    for (const part of [page.getByRole("timer"), page.getByText(deGame.hud.answers, { exact: true })]) {
      await expect(part).toBeVisible()
      expect(await hiddenEdges(part)).toEqual([])
    }
  })
}

const checkAnswerUrl = `${FIXTURE_URL}api/quizz/quiz-1/check-answer`

const lightAnswers = {
  answerTextColor: "#ffffff",
  answerColors: ["#142432", "#142432", "#142432", "#142432"],
} satisfies Partial<Theme>

async function expectLockedField(field: Locator, text?: string) {
  await expect(field).toBeDisabled()
  const tokenPaint = await field.evaluate(el => {
    const probe = document.createElement("span")
    probe.style.backgroundColor = "var(--surface-3)"
    probe.style.color = "var(--ink-muted)"
    el.after(probe)
    const { backgroundColor, color } = getComputedStyle(probe)
    probe.remove()
    return { backgroundColor, color }
  })
  await expect.soft(field).toHaveCSS("opacity", "1", { timeout: 1000 })
  await expect.soft(field).toHaveCSS("background-color", tokenPaint.backgroundColor, { timeout: 1000 })
  await expect.soft(text ? field.locator(text) : field).toHaveCSS("color", tokenPaint.color, { timeout: 1000 })
  expect.soft(await contrast(field, text)).toBeGreaterThanOrEqual(4.5)
}

async function expectVisibleFocus(field: Locator) {
  await field.focus()
  await expect(field).toBeFocused()
  await expect.soft(field).toHaveCSS("outline-style", "solid")
  await expect.soft(field).toHaveCSS("outline-width", "2px")
  expect.soft(await field.evaluate(el => {
    const style = getComputedStyle(el)
    const top = el.getBoundingClientRect().top - parseFloat(style.outlineWidth) - parseFloat(style.outlineOffset)
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY !== "visible" &&
        top < parent.getBoundingClientRect().top + parent.clientTop) return false
    }
    return top >= 0
  })).toBe(true)
}

for (const viewport of PLAYER_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  test(`NB23 live multi-select keeps text in place and locks every tile at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "SELECT_ANSWER", theme: lightAnswers,
      data: { ...choiceQuestion, type: "multiple-select", answers: ["Die Schweiz liegt in Europa", "Kanada", "Japan", "Kenia"] },
    })
    const picked = page.getByTestId("answer-btn-0")
    const other = page.getByTestId("answer-btn-1")
    const label = picked.getByText("Die Schweiz liegt in Europa")
    await expect(picked).toBeEnabled()
    await page.evaluate(() => document.fonts.ready)
    const before = await box(label)
    await picked.click()
    await expect(picked).toHaveAttribute("aria-pressed", "true")
    await expect.soft(picked.locator(":scope > svg.lucide-check")).toBeVisible({ timeout: 1000 })
    expect.soft(await box(label)).toEqual(before)
    await page.getByTestId("multi-select-submit").click()
    await expectLockedField(other, "p")
    await expectLockedField(picked, "p")
    await expect(picked).toHaveAttribute("aria-pressed", "true")
    expect(await box(label)).toEqual(before)
  })

  test(`NB23 live choice stays locked and marked while the next message is pending at ${size}`, async ({ page }) => {
    await openStage(page, viewport, { status: "SELECT_ANSWER", theme: lightAnswers, data: choiceQuestion })
    const picked = page.getByTestId("answer-btn-0")
    const other = page.getByTestId("answer-btn-1")
    await expect(picked).toBeEnabled()
    await page.evaluate(() => document.fonts.ready)
    const before = await box(picked)
    await picked.click()
    await expectLockedField(other, "p")
    await expectLockedField(picked, "p")
    await expect(picked).toHaveAttribute("aria-pressed", "true")
    await expect(picked).not.toHaveCSS("box-shadow", "none")
    expect(await box(picked)).toEqual(before)
  })

  test(`NB23 live slider keeps its position and displays a solid locked field at ${size}`, async ({ page }) => {
    await openBoard(page, viewport, "live", { type: "slider", question: "Wie viele?", min: 0, max: 100 })
    const field = page.getByTestId("slider-input")
    await expect(field).toBeEnabled()
    await page.evaluate(() => document.fonts.ready)
    await field.press("ArrowRight")
    await expect(field).toHaveValue("51")
    const before = await box(field)
    const value = await field.inputValue()
    await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, { gameId: "game-1", alreadyAnswered: true })
    await expectLockedField(field)
    await expect(field).toHaveValue(value)
    expect(await box(field)).toEqual(before)
  })

  for (const type of ["choice", "boolean", "poll", "multiple-select", "confidence"]) {
    test(`NB23 live ${type} reconnect locks every option without a local draft at ${size}`, async ({ page }) => {
      await openStage(page, viewport, {
        status: "SELECT_ANSWER", theme: lightAnswers,
        data: { ...choiceQuestion, type, answers: type === "boolean" ? ["Ja", "Nein"] : choiceQuestion.answers },
      })
      const fields = type === "confidence" ? page.getByRole("radio") : page.getByTestId(/^answer-btn-/)
      await expect(fields.first()).toBeEnabled()
      await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, { gameId: "game-1", alreadyAnswered: true })
      for (const field of await fields.all()) await expectLockedField(field, type === "confidence" ? "span" : "p")
    })
  }

  for (const mode of MODES) {
    test(`NB23 ${mode} word types keep the selected label and mute locked words at ${size}`, async ({ page }) => {
      const prefix = mode === "solo" ? "solo-" : ""
      await openBoard(page, viewport, mode, {
        type: "wortarten", question: "Welche Wortart?", tokens: ["Hund", "."], posSet: ["Nomen"], disabledTokens: [1],
      })
      await page.route(checkAnswerUrl, route => route.fulfill({ json: { correct: true, points: 100 } }))
      const word = page.getByTestId(`${prefix}wortarten-token-0`)
      await expectLockedField(page.getByTestId(`${prefix}wortarten-token-1`))
      await expectVisibleFocus(word)
      await page.keyboard.press("Enter")
      const option = page.getByTestId(`${prefix}wortarten-pos-0-Nomen`)
      await expectVisibleFocus(option)
      await page.keyboard.press("Enter")
      const label = word.getByText("Nomen")
      await expect(label).toBeVisible()
      await expect(word).toHaveAccessibleName(/Hund.*Nomen/)
      const before = await box(word)
      await page.getByTestId(`${prefix}wortarten-submit`).click()
      await expectLockedField(word, "span:last-child")
      await expect(label).toBeVisible()
      expect((await box(word)).height).toBe(before.height)
    })

    test(`NB23 ${mode} drop-pin locks the controls and keeps the image and pin opaque at ${size}`, async ({ page }) => {
      const prefix = mode === "solo" ? "solo-" : ""
      await openBoard(page, viewport, mode, {
        type: "drop-pin", question: "Wo liegt Bern?", media: fixtureImage(400, 225),
      })
      await page.route(checkAnswerUrl, route => route.fulfill({ json: { correct: true, points: 100 } }))
      await page.getByTestId(`${prefix}hotspot-moveRight`).click()
      const image = page.getByTestId(`${prefix}hotspot-image`)
      const pin = page.getByTestId(`${prefix}hotspot-pin`)
      await expect(pin).toBeVisible()
      const before = await box(image)
      await page.getByTestId(`${prefix}hotspot-submit`).click()
      for (const control of ["moveUp", "moveDown", "moveLeft", "moveRight", "fineSteps"]) {
        await expectLockedField(page.getByTestId(`${prefix}hotspot-${control}`))
      }
      await expect.soft(image).toHaveCSS("opacity", "1")
      await expect(pin).toBeVisible()
      expect((await box(image)).height).toBe(before.height)
    })
  }

  for (const type of ["choice", "confidence", "sequencing", "sentence-builder"]) {
    test(`NB23 solo ${type} is readable after a timeout with no answer at ${size}`, async ({ page }) => {
      await page.clock.install()
      await openStage(page, viewport, {
        status: "SOLO", theme: lightAnswers,
        data: { ...choiceQuestion, type, shuffledItems: [{ id: "a", label: "A" }], shuffledChunks: ["A"] },
      })
      await page.route(checkAnswerUrl, route => route.fulfill({ json: { correct: false, points: 0 } }))
      await expect(page.getByTestId("question-text")).toBeVisible()
      await page.clock.fastForward(21_000)
      if (type === "choice" || type === "confidence") {
        const options = type === "choice" ? page.getByTestId(/^solo-choice-tile-/).getByRole("button") : page.getByRole("radio")
        await expect(options).toHaveCount(type === "choice" ? 4 : 3)
        for (const option of await options.all()) await expectLockedField(option, type === "choice" ? "p" : "span")
      } else {
        const bar = page.getByTestId(`solo-${type}-answer-bar`)
        await expect(bar).toContainText(deGame.reveal.noAnswer)
        expect(await contrast(bar, "p")).toBeGreaterThanOrEqual(4.5)
      }
    })
  }

  test(`NB23 live result text and solution chips stay readable with themed answer ink at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "SHOW_RESULT", theme: { ...lightAnswers, stateColors: { correct: "#142432", wrong: "#ef4444" } },
      data: { correct: false, points: 0, correctChunks: ["Die", "Lösung"] },
      submittedChunks: ["Die", "Antwort"],
    })
    for (const chip of ["Die", "Antwort", "Lösung"]) {
      const label = page.getByText(chip, { exact: true }).first()
      await expect(label).toBeVisible()
      // The player's own chips wrap the text next to an icon.
      const surface = label.locator("xpath=ancestor-or-self::*[contains(@class, 'bg-state-')][1]")
      expect.soft(await contrast(surface)).toBeGreaterThanOrEqual(4.5)
    }
  })

  test(`NB23 keyboard focus clears answer scrollers and outlines sentence chips at ${size}`, async ({ page }) => {
    for (const [type, field, extra] of [
      ["choice", "solo-choice-tile-0", {}],
      ["mathematik", "mathematik-input", {}],
      ["sentence-builder", /^solo-sentence-builder-bank-0-/, { shuffledChunks: ["Bern", "liegt"] }],
    ] as const) {
      await openBoard(page, viewport, "solo", { ...choiceQuestion, type, ...extra })
      await page.keyboard.press("Tab")
      const target = page.getByTestId(field)
      const control = type === "choice" ? target.getByRole("button") : target
      await expectVisibleFocus(control)
      if (type === "sentence-builder") {
        await page.keyboard.press("Enter")
        const placed = page.getByTestId(/^solo-sentence-builder-placed-0-/)
        await expectVisibleFocus(placed)
        await page.route(checkAnswerUrl, route => route.fulfill({ json: { correct: true, points: 100 } }))
        await page.getByTestId(/^solo-sentence-builder-bank-1-/).click()
        await page.getByTestId("solo-sentence-builder-submit").click()
        await expectLockedField(placed)
      }
    }
  })

  test(`NB23 input placeholders use a direct readable token at ${size}`, async ({ page }) => {
    for (const type of ["type-answer", "mathematik"]) {
      await openBoard(page, viewport, "live", { type, question: "Wie viele?" })
      const input = page.getByTestId(`${type}-input`)
      await expect(input).toBeEnabled()
      const colors = await input.evaluate(el => {
        const probe = document.createElement("span")
        probe.style.color = "var(--ink-subtle)"
        el.after(probe)
        const token = getComputedStyle(probe).color
        probe.remove()
        const placeholder = getComputedStyle(el, "::placeholder")
        return { color: placeholder.color, opacity: placeholder.opacity, value: getComputedStyle(el).color, token }
      })
      expect.soft(colors.color).toBe(colors.token)
      expect.soft(colors.color).not.toBe(colors.value)
      expect.soft(colors.opacity).toBe("1")
    }
  })

  test(`NB22 solo multi-select keeps the check out of the answer text at ${size}`, async ({ page }) => {
    await openStage(page, viewport, {
      status: "SOLO", theme: lightAnswers,
      data: { type: "multiple-select", time: 30, question: "Welches Land passt?",
        answers: ["Die Schweiz liegt in Europa", "Kanada", "Japan", "Kenia"] },
    })
    await page.route(checkAnswerUrl, route => route.fulfill({ json: { correct: true, points: 100 } }))
    const tile = page.getByTestId("solo-multiple-select-tile-0").getByRole("button")
    await expect(tile).toBeEnabled()
    await page.evaluate(() => document.fonts.ready)
    const before = await box(tile)
    await tile.click()
    await expect(tile).toHaveAttribute("aria-pressed", "true")
    await expect.soft(tile.locator(":scope > svg.lucide-check")).toBeVisible({ timeout: 1000 })
    const selected = await box(tile)
    const selectedFill = await tile.evaluate(el => getComputedStyle(el).backgroundColor)
    await page.getByTestId("solo-multiple-select-submit").click()
    await expect(tile).toBeDisabled()
    await expect(tile).not.toHaveCSS("background-color", selectedFill)
    expect(selected.height).toBe(before.height)
    expect((await box(tile)).height).toBe(selected.height)
    await expect(tile.locator(":scope > svg.lucide-check")).toBeVisible()
    expect(await contrast(tile, "p")).toBeGreaterThanOrEqual(4.5)
  })

  test(`NB22 live text answer has room for the focus outline at ${size}`, async ({ page }) => {
    await openBoard(page, viewport, "live", { type: "type-answer", question: "Wie heisst die Hauptstadt?" })
    const input = page.getByTestId("type-answer-input")
    await input.focus()
    await expect(input).toBeFocused()
    const { outline, clipped } = await input.evaluate((el) => {
      const style = getComputedStyle(el)
      const outline = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
      const top = el.getBoundingClientRect().top - outline
      let clipped = top < 0
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowY !== "visible") {
          clipped ||= top < parent.getBoundingClientRect().top + parent.clientTop
        }
      }
      return { outline, clipped }
    })
    expect(outline).toBeGreaterThan(0)
    expect(clipped).toBe(false)
  })

  for (const { control, ...question } of [
    { type: "confidence", control: "confidence-option-medium" },
    { type: "type-answer", control: "type-answer-input" },
    { type: "mathematik", control: "mathematik-input" },
    { type: "matching", control: "slot-select-0", matchItems: [{ label: "Schweiz", options: ["Bern", "Rom"] }] },
    { type: "sequencing", control: "sequencing-item-0", shuffledItems: [{ id: "1", label: "Eins" }, { id: "2", label: "Zwei" }] },
    { type: "sentence-builder", control: "sentence-chunk-0", shuffledChunks: ["Das", "passt"] },
  ]) {
    test(`NB22 live locked ${question.type} is opaque and readable at ${size}`, async ({ page }) => {
      await openBoard(page, viewport, "live", { question: "Welche Antwort passt?", ...question })
      const field = page.getByTestId(control)
      await expect(field).toBeEnabled()
      const activeFill = await field.evaluate(el => getComputedStyle(el).backgroundColor)

      if (question.type === "confidence") {
        await page.getByTestId("confidence-option-high").click()
      } else if (question.type === "matching") {
        await field.selectOption("0")
        await page.getByTestId("slot-submit").click()
      } else if (question.type === "sequencing" || question.type === "sentence-builder") {
        // A reconnect can show the locked word bank without the local draft.
        await receive(page, EVENTS.PLAYER.SUCCESS_RECONNECT, { gameId: "game-1", alreadyAnswered: true })
      } else {
        await field.fill(question.type === "mathematik" ? "42" : "Bern")
        await page.getByTestId(`${question.type}-submit`).click()
      }

      await expect(field).toBeDisabled()
      expect.soft(await field.evaluate(el => getComputedStyle(el).opacity)).toBe("1")
      const fill = await field.evaluate(el => getComputedStyle(el).backgroundColor)
      expect(fill).toMatch(/^rgb\(/)
      expect(fill).not.toBe(activeFill)
      expect(await textContrast(field)).toBeGreaterThanOrEqual(4.5)
    })
  }
}

test.describe("solo review regressions", () => {
  test.beforeEach(async ({ page }) => {
    await page.route(checkAnswerUrl, (route) => route.fulfill({ json: { correct: false, points: 0 } }))
  })

  for (const viewport of [{ width: 667, height: 375 }, { width: 844, height: 390 }]) {
    const size = `${viewport.width}x${viewport.height}`

    for (const type of ["multiple-select", "type-answer", "sequencing"]) {
      test(`${type} accepts a pointer answer and submits at ${size}`, async ({ page }) => {
        await openBoard(page, viewport, "solo", {
          question: "Welche Antwort passt?",
          type,
          answers: ["Bern", "Basel", "Luzern", "Zürich"],
          shuffledItems: ["3", "1", "4", "2"].map((label) => ({ id: label, label })),
        })
        const submit = page.getByTestId(`solo-${type}-submit`)
        await expect(submit).toBeAttached()
        const scrollAreaHeight = await submit.evaluate((el) => {
          let parent = el.parentElement
          while (parent && getComputedStyle(parent).overflowY !== "auto") parent = parent.parentElement
          return parent?.clientHeight
        })
        console.log(`${size} ${type}: scroll area height=${scrollAreaHeight}px`)
        if (type === "multiple-select") {
          await page.getByTestId("solo-multiple-select-tile-0").click({ timeout: 4000 })
        } else if (type === "type-answer") {
          const input = page.getByTestId("solo-type-answer-input")
          await input.click({ timeout: 4000 })
          await input.fill("Bern")
        } else {
          for (const label of ["1", "2", "3", "4"]) {
            await page.getByRole("button", { name: `${label} hinzufügen` }).click({ timeout: 4000 })
          }
        }

        const request = page.waitForRequest(checkAnswerUrl)
        await submit.click({ timeout: 4000 })
        const payload = type === "multiple-select" ? { answerIds: [0] }
          : type === "type-answer" ? { answerText: "Bern" }
            : { answerText: JSON.stringify(["1", "2", "3", "4"]) }
        expect((await request).postDataJSON()).toEqual({ questionIndex: 0, ...payload })
      })
    }
  }

  for (const { width, height, type, media, minHeight } of [
    { width: 375, height: 667, type: "multiple-select", media: "image", minHeight: 96 },
    { width: 375, height: 667, type: "matching", media: "image", minHeight: 96 },
    { width: 375, height: 553, type: "matching", media: "image", minHeight: 96 },
    { width: 1280, height: 720, type: "choice", media: "image", minHeight: 240 },
    { width: 375, height: 667, type: "multiple-select", media: "video", minHeight: 128 },
    { width: 375, height: 553, type: "multiple-select", media: "video", minHeight: 96 },
    { width: 1280, height: 720, type: "multiple-select", media: "video", minHeight: 240 },
    { width: 1366, height: 650, type: "choice", media: "video", minHeight: 176 },
    { width: 375, height: 667, type: "multiple-select", media: "audio", minHeight: 54 },
    { width: 1280, height: 720, type: "multiple-select", media: "audio", minHeight: 54 },
  ]) {
    test(`question ${media} and heading fit with ${type} at ${width}x${height}`, async ({ page }) => {
      const answers = ["Bern", "Basel", "Luzern", "Zürich"]
      await openBoard(page, { width, height }, "solo", {
        question: "Welche dieser Städte  \nliegen direkt an der Aare?",
        type,
        media: mediaFixtures[media],
        answers: type === "multiple-select" ? answers.map((answer) => `${answer} ${"liegt in Europa ".repeat(8)}`) : answers,
        leftItems: ["Schweiz", "Frankreich", "Italien"].map((label) => ({ label, options: answers })),
      })
      const heading = page.getByTestId("question-text")
      const player = heading.locator("..").locator(media === "image" ? "img" : media)
      const action = page.getByTestId(type === "choice" ? "solo-choice-tile-0"
        : type === "matching" ? "solo-slot-submit" : "solo-multiple-select-submit")
      await expectMediaLoaded(player, media)
      const mediaBounds = await player.evaluate((el) => {
        const frame = el.getBoundingClientRect()
        const area = el.parentElement!.getBoundingClientRect()
        return {
          height: Math.round(frame.height),
          visibleHeight: Math.max(0, Math.round(Math.min(frame.bottom, area.bottom) - Math.max(frame.top, area.top))),
        }
      })
      const headingBounds = await heading.evaluate((el) => ({
        height: el.clientHeight,
        contentHeight: el.scrollHeight,
        lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
      }))
      const offset = await scrollOffset(action)
      console.log(`${width}x${height} ${media}/${type}: media=${mediaBounds.visibleHeight}/${mediaBounds.height}px, heading=${headingBounds.height}/${headingBounds.contentHeight}px, scroll=${offset}`)
      expect(mediaBounds.height).toBeGreaterThanOrEqual(minHeight)
      expect(mediaBounds.visibleHeight).toBe(mediaBounds.height)
      expect(headingBounds.contentHeight).toBeGreaterThan(headingBounds.lineHeight)
      expect(headingBounds.height).toBe(headingBounds.contentHeight)
      for (const part of [player, heading, page.getByRole("timer"), action]) {
        expect(await hiddenEdges(part)).toEqual([])
        expect(await scrollOffset(part)).toBe(0)
      }
    })
  }

  const shortScreen = { width: 375, height: 553 }
  const landscape = { width: 667, height: 375 }
  const mediaCases = [
    ...[twoLines, threeLines].flatMap((question) =>
      (["image", "video"] as const).map((media) => ({ viewport: shortScreen, question, media, practice: false }))),
    ...[shortScreen, landscape].flatMap((viewport) =>
      (["image", "video"] as const).map((media) => ({ viewport, question: threeLines, media, practice: true }))),
    ...PLAYER_VIEWPORTS.map((viewport) => ({ viewport, question: threeLines, media: "image", practice: false })),
    ...[
      landscape,
      { width: 1024, height: 600 },
      { width: 1366, height: 650 },
      { width: 1280, height: 720 },
    ].flatMap((viewport) =>
      (["image", "video"] as const).map((media) => ({ viewport, question: threeLines, media, practice: false }))),
    ...[shortScreen, landscape, { width: 1024, height: 600 }, { width: 1366, height: 650 }].map((viewport) =>
      ({ viewport, question: threeLines, media: "text only", practice: false })),
  ]
  for (const { viewport, question, media, practice } of mediaCases) {
    for (const type of ["multiple-select", "type-answer", "sequencing", "matching", "slider"]) {
      const lines = question === twoLines ? "two-line" : "three-line"
      const size = `${viewport.width}x${viewport.height}`

      test(`${type} with ${media} and a ${lines} question is answerable at ${size}${practice ? " in practice" : ""}`, async ({ page }) => {
        const labels = ["1", "2", "3", "4"]
        await openBoard(page, viewport, "solo", {
          question,
          type,
          media: mediaFixtures[media],
          answers: ["Bern", "Basel", "Luzern", "Zürich"],
          shuffledItems: labels.map((label) => ({ id: label, label })),
          leftItems: ["Schweiz", "Italien"].map((label) => ({ label, options: ["Bern", "Rom"] })),
          min: 0,
          max: 100,
        }, practice)
        const submit = page.getByTestId(type === "matching" ? "solo-slot-submit" : `solo-${type}-submit`)
        const control = {
          "multiple-select": page.getByTestId("solo-multiple-select-tile-0"),
          "type-answer": page.getByTestId("solo-type-answer-input"),
          sequencing: page.getByTestId("solo-sequencing-bank-1"),
          matching: page.getByRole("combobox").first(),
          slider: page.getByTestId("solo-slider-input"),
        }[type]!
        const heading = page.getByTestId("question-text")
        await expect(submit).toBeVisible()
        if (media !== "text only") {
          await expectMediaLoaded(heading.locator("..").locator(media === "image" ? "img" : media), media)
        }
        await shoot(page, `z1/${type}-${media}-${lines}-${size}${practice ? "-practice" : ""}`)
        // Before the first scroll; only the text field scrolls itself in by its focus.
        if (type !== "type-answer") expect(await scrollOffset(control)).toBe(0)
        // Answers pass underneath the row, so it must be opaque.
        expect(await page.getByTestId("stage-action-row").evaluate((el) => getComputedStyle(el).backgroundColor)).toMatch(/^rgb\(/)
        expect(await hiddenEdges(submit)).toEqual([])
        if (viewport.width < 640 && viewport.height >= 640) {
          expect(await heading.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
        }
        await control.evaluate((el) => el.scrollIntoView({ block: "center" }))
        const hidden = { control: await hiddenEdges(control), submit: await hiddenEdges(submit) }
        console.log(`${size} ${media}/${type} ${lines}: control h=${Math.round((await box(control)).height)}, hidden=${JSON.stringify(hidden)}`)
        expect(hidden).toEqual({ control: [], submit: [] })

        if (type === "multiple-select") await control.click({ timeout: 4000 })
        if (type === "type-answer") {
          await control.click({ timeout: 4000 })
          await control.fill("Bern")
        }
        if (type === "sequencing") {
          for (const label of labels) {
            await page.getByRole("button", { name: `${label} hinzufügen` }).click({ timeout: 4000 })
          }
        }
        if (type === "matching") {
          for (const slot of await page.getByRole("combobox").all()) await slot.selectOption({ label: "Bern" })
        }
        if (type === "slider") await control.click({ position: { x: 4, y: 4 }, timeout: 4000 })

        const request = page.waitForRequest(checkAnswerUrl)
        await submit.click({ timeout: 4000 })
        const payload = (await request).postDataJSON()
        if (type === "slider") expect(payload.answerId).toBeLessThan(10)
        else {
          expect(payload).toEqual({
            questionIndex: 0,
            ...{
              "multiple-select": { answerIds: [0] },
              "type-answer": { answerText: "Bern" },
              sequencing: { answerText: JSON.stringify(labels) },
              matching: { answerText: JSON.stringify([0, 0]) },
            }[type],
          })
        }
      })
    }
  }

  for (const viewport of [shortScreen, landscape]) {
    for (const { submit, ...question } of [
      { type: "mathematik", submit: "mathematik-submit" },
      { type: "sentence-builder", shuffledChunks: ["Die", "Hauptstadt", "ist", "Bern"], submit: "solo-sentence-builder-submit" },
      { type: "wortarten", tokens: ["Die", "Hauptstadt", "ist", "Bern"], submit: "solo-wortarten-submit" },
      { type: "fill-blank", segments: ["Die Hauptstadt ist", "."], slots: [{ options: ["Bern", "Rom"] }], submit: "solo-slot-submit" },
      { type: "word-cloud", submit: "word-cloud-submit" },
      { type: "brainstorm", submit: "brainstorm-submit" },
      { type: "micro-lesson", answers: ["Bern liegt an der Aare."], submit: "microlesson-next" },
    ]) {
      test(`${question.type} with an image shows its action before scrolling at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        await openBoard(page, viewport, "solo", { question: threeLines, media: mediaFixtures.image, ...question })
        const action = page.getByTestId(submit)
        await expectMediaLoaded(page.getByTestId("question-text").locator("..").locator("img"), "image")
        await expect(action).toBeVisible()
        expect(await hiddenEdges(action)).toEqual([])
        if (question.type === "word-cloud" || question.type === "brainstorm") {
          await page.getByTestId(`${question.type}-input`).fill("Bern")
          const request = page.waitForRequest(checkAnswerUrl)
          await action.click({ timeout: 4000 })
          expect((await request).postDataJSON()).toEqual({ questionIndex: 0, answerText: "Bern" })
        }
      })
    }
  }

  test("a long question keeps three lines beside a tall word-type board at 375x667", async ({ page }) => {
    await openBoard(page, PHONE, "solo", {
      question: threeLines,
      type: "wortarten",
      sentence: "Der alte Hund schläft heute draussen.",
      tokens: ["Der", "alte", "Hund", "schläft", "heute", "draussen"],
      posSet: ["Artikel", "Adjektiv", "Nomen", "Verb", "Adverb"],
    })
    const heading = page.getByTestId("question-text")
    const submit = page.getByTestId("solo-wortarten-submit")
    await expect(submit).toBeVisible()
    const { visible, lineHeight, height } = await heading.evaluate((el) => {
      const text = el.getBoundingClientRect()
      const area = el.parentElement!.getBoundingClientRect()
      return {
        visible: Math.min(text.bottom, area.bottom) - Math.max(text.top, area.top),
        lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
        height: text.height,
      }
    })
    console.log(`375x667 wortarten: question ${Math.round(visible)}/${Math.round(height)}px`)
    expect(height).toBeGreaterThan(lineHeight * 2)
    expect(visible).toBeGreaterThanOrEqual(Math.min(height, lineHeight * 3))
    expect(await hiddenEdges(submit)).toEqual([])
    const last = page.getByTestId("solo-wortarten-token-5")
    await last.evaluate((el) => el.scrollIntoView({ block: "center" }))
    expect(await hiddenEdges(last)).toEqual([])
    expect(await hiddenEdges(submit)).toEqual([])
    await last.click({ timeout: 4000 })
    await expect(page.getByRole("dialog")).toBeVisible()
  })

  test("a short question with two line breaks keeps three lines beside a tall word-type board at 375x667", async ({ page }) => {
    await openBoard(page, PHONE, "solo", {
      question: "Zeile eins  \nZeile zwei  \nZeile drei",
      type: "wortarten",
      sentence: "Der alte Hund schläft heute draussen.",
      tokens: ["Der", "alte", "Hund", "schläft", "heute", "draussen"],
      posSet: ["Artikel", "Adjektiv", "Nomen", "Verb", "Adverb"],
    })
    const heading = page.getByTestId("question-text")
    const submit = page.getByTestId("solo-wortarten-submit")
    await expect(submit).toBeVisible()
    const { visible, lineHeight, height } = await heading.evaluate((el) => {
      const text = el.getBoundingClientRect()
      const area = el.parentElement!.getBoundingClientRect()
      return {
        visible: Math.min(text.bottom, area.bottom) - Math.max(text.top, area.top),
        lineHeight: Number.parseFloat(getComputedStyle(el).lineHeight),
        height: text.height,
      }
    })
    console.log(`375x667 wortarten (short + breaks): question ${Math.round(visible)}/${Math.round(height)}px`)
    expect(height).toBeGreaterThan(lineHeight * 2)
    expect(visible).toBeGreaterThanOrEqual(Math.min(height, lineHeight * 3))
    expect(await hiddenEdges(submit)).toEqual([])
  })

  test("a very long question leaves submit in view at 375x553", async ({ page }) => {
    await openBoard(page, shortScreen, "solo", {
      question: "Welche Aussage passt zur Hauptstadt? ".repeat(30),
      type: "multiple-select",
      answers: ["Bern", "Basel", "Luzern", "Zürich"],
    })
    const submit = page.getByTestId("solo-multiple-select-submit")
    await expect(submit).toBeVisible()
    expect(await scrollOffset(submit)).toBe(0)
    expect(await hiddenEdges(submit)).toEqual([])
  })

  for (const viewport of [PHONE, { width: 667, height: 375 }, { width: 375, height: 548 }]) {
    test(`drop-pin takes a pin and submits above its extra controls at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await openBoard(page, viewport, "solo", { question: threeLines, type: "drop-pin", media: fixtureImage(1600, 900) })
      const frame = page.getByTestId("solo-hotspot-image")
      const submit = page.getByTestId("solo-hotspot-submit")
      await expect.poll(() => frame.locator("img").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600)
      await submit.evaluate((el) => el.scrollIntoView({ block: "nearest" }))
      await frame.evaluate((el) => el.scrollIntoView({ block: "start" }))
      await shoot(page, `z1/drop-pin-${viewport.width}x${viewport.height}`)
      const image = await box(frame)
      console.log(`${viewport.width}x${viewport.height} drop-pin: image ${Math.round(image.width)}x${Math.round(image.height)}, submit y=${Math.round((await box(submit)).y)}`)
      expect(image.height).toBeGreaterThanOrEqual(144)
      expect(image.width / image.height).toBeCloseTo(16 / 9, 1)
      expect(await hiddenEdges(frame)).toEqual([])
      expect(await hiddenEdges(submit)).toEqual([])
      await frame.click({ timeout: 4000 })
      await page.getByTestId("solo-hotspot-moveRight").click({ timeout: 4000 })
      const request = page.waitForRequest(checkAnswerUrl)
      await submit.click({ timeout: 4000 })
      expect(JSON.parse((await request).postDataJSON().answerText).x).toBeCloseTo(0.55, 1)
    })
  }

  test("drop-pin exposes the entire image above submit at 1280x720", async ({ page }) => {
    const viewport = { width: 1280, height: 720 }
    await openBoard(page, viewport, "solo", {
      question: "Wo liegt Bern?",
      type: "drop-pin",
      media: fixtureImage(1600, 900),
    })
    const frame = page.getByTestId("solo-hotspot-image")
    const submit = page.getByTestId("solo-hotspot-submit")
    await expect.poll(() => frame.locator("img").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600)
    const image = await box(frame)
    const button = await box(submit)
    expect(await hiddenEdges(submit)).toEqual([])
    console.log(`1280x720 drop-pin: image y=${Math.round(image.y)} h=${Math.round(image.height)}, submit y=${Math.round(button.y)} h=${Math.round(button.height)}`)
    expect(image.height).toBeGreaterThanOrEqual(159)
    expect(image.bottom).toBeLessThanOrEqual(button.y)
    expect(image.width / image.height).toBeCloseTo(16 / 9, 1)
    expect(await hiddenEdges(frame)).toEqual([])
    expect(await scrollOffset(submit)).toBe(0)
    await frame.click({ position: { x: image.width / 2, y: image.height * 0.95 }, timeout: 4000 })
    await expect(page.getByTestId("solo-hotspot-pin")).toBeVisible()
    const request = page.waitForRequest(checkAnswerUrl)
    await submit.click({ timeout: 4000 })
    const pin = JSON.parse((await request).postDataJSON().answerText)
    expect(pin.x).toBeCloseTo(0.5, 1)
    expect(pin.y).toBeCloseTo(0.95, 1)
  })
})

/** Total scroll offset of the page and every scroll container around the board. */
const scrollOffset = (inner: Locator) =>
  inner.evaluate((el) => {
    let offset = 0
    for (let node = el.parentElement; node; node = node.parentElement) {
      offset += node.scrollTop
    }
    return offset
  })

/**
 * Submit fully visible above the name bar, 12px below the board and as tall as it
 * was before it moved into the sticky action row.
 */
async function expectReachableSubmit(
  page: Page,
  submit: Locator,
  above: Locator,
  height: number,
) {
  expect(await hiddenEdges(submit)).toEqual([])
  const button = await box(submit)
  expect(button.height).toBeCloseTo(height, 0)
  const nameBar = page.getByText("Lena", { exact: true }).locator("..")
  expect(button.bottom).toBeLessThanOrEqual((await box(nameBar)).y)
  expect(button.y - (await box(above)).bottom).toBeCloseTo(12, 0)
}

for (const mode of MODES) {
  const prefix = mode === "solo" ? "solo-" : ""

  test(`answer buttons are named by letter and answer text (${mode})`, async ({ page }) => {
    await openBoard(page, PHONE, mode, {
      question: "Welche Stadt liegt an der Aare?",
      type: "choice",
      answers: ["Basel", "**Bern** am Fluss"],
    })
    await expect(
      page.getByRole("button", { name: "B Bern am Fluss", exact: true }),
    ).toBeVisible()
  })

  for (const viewport of PLAYER_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`

    if (mode === "solo") {
      const answers = ["Bern", "Basel", "Zurich", "Luzern"]
      const pairs = ["Schweiz", "Frankreich", "Italien", "Spanien"].map((label) => ({ label, options: answers }))
      const boards = [
        { type: "choice", answers, controls: "solo-choice-tile-" },
        { type: "multiple-select", answers, controls: "solo-multiple-select-tile-", submit: "solo-multiple-select-submit" },
        { type: "type-answer", controls: "solo-type-answer-input", submit: "solo-type-answer-submit" },
        {
          type: "sequencing",
          shuffledItems: ["3", "1", "4", "2"].map((label) => ({ id: label, label })),
          controls: "solo-sequencing-bank-",
          submit: "solo-sequencing-submit",
        },
        { type: "matching", leftItems: pairs, controls: "solo-slot-board", submit: "solo-slot-submit" },
        { type: "slider", min: 0, max: 100, controls: "solo-slider-input", submit: "solo-slider-submit" },
        { type: "boolean", answers: ["Ja", "Nein"], controls: "solo-choice-tile-" },
        { type: "poll", answers, controls: "solo-choice-tile-" },
        { type: "sentence-builder", shuffledChunks: ["Die", "Hauptstadt", "ist", "Bern"], controls: "solo-sentence-builder-bank-", submit: "solo-sentence-builder-submit" },
        { type: "mathematik", controls: "mathematik-input", submit: "mathematik-submit" },
        { type: "wortarten", tokens: ["Die", "Hauptstadt", "ist", "Bern"], controls: "solo-wortarten-token-", submit: "solo-wortarten-submit" },
        { type: "fill-blank", segments: ["Die Hauptstadt ist", "."], slots: [{ options: answers }], controls: "solo-slot-board", submit: "solo-slot-submit" },
        {
          type: "drop-pin",
          media: { type: "image", url: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" },
          controls: "solo-hotspot-image",
          submit: "solo-hotspot-submit",
        },
        { type: "word-cloud", controls: "word-cloud-input", submit: "word-cloud-submit" },
        { type: "brainstorm", controls: "brainstorm-input", submit: "brainstorm-submit" },
        { type: "confidence", controls: "confidence-option-" },
        { type: "micro-lesson", answers: ["Bern liegt an der Aare."], controls: "microlesson-slide-s1", submit: "microlesson-next" },
      ]

      for (const { controls, submit, ...question } of boards) {
        test(`solo ${question.type} is reachable at scroll zero on ${size}`, async ({ page }) => {
          await openBoard(page, viewport, mode, { question: "Welche Antwort passt?", ...question })
          const nameBar = page.getByText("Lena", { exact: true }).locator("..")
          const fields = page.locator(`[data-testid^="${controls}"]`)
          const action = submit ? page.getByTestId(submit) : fields.last()
          const heading = page.getByTestId("question-text")
          const timer = page.getByRole("timer")
          await expect(action).toBeVisible()
          const top = (await box(fields.first())).y
          const bottom = (await box(action)).bottom
          const limit = (await box(nameBar)).y
          const offset = await scrollOffset(action)
          console.log(`${size} ${question.type}: controls top=${Math.round(top)}, action bottom=${Math.round(bottom)}, footer top=${Math.round(limit)}, scroll=${offset}`)
          expect(offset).toBe(0)
          expect(bottom).toBeLessThanOrEqual(limit)
          for (const part of [heading, timer, fields, action]) {
            expect(await hiddenEdges(part)).toEqual([])
          }
        })

        // A drop-pin question shows its image as the answer board.
        for (const media of question.type === "drop-pin" ? [] : ["image", "video"]) {
          // Four lines of question on the smallest phone leave these tall boards to scroll.
          const tall = ["matching", "sentence-builder", "micro-lesson"].includes(question.type)
          for (const text of tall && viewport === PHONE ? [twoLines] : [twoLines, threeLines]) {
            const lines = text === twoLines ? "two-line" : "three-line"

            test(`solo ${question.type} with ${media} and a ${lines} question shows every field before scrolling on ${size}`, async ({ page }) => {
              await openBoard(page, viewport, mode, { question: text, media: mediaFixtures[media], ...question })
              const heading = page.getByTestId("question-text")
              const player = heading.locator("..").locator(media === "image" ? "img" : media)
              const fields = page.locator(`[data-testid^="${controls}"]`)
              const parts = [heading, player, page.getByRole("timer"), fields, page.getByRole("combobox")]
              if (submit) parts.push(page.getByTestId(submit))
              await expectMediaLoaded(player, media)
              await expect(fields.first()).toBeVisible()
              const missing = []
              for (const part of parts) missing.push(...await hiddenEdges(part))
              console.log(`${size} ${media}/${question.type} ${lines}: media h=${Math.round((await box(player)).height)}, hidden=${JSON.stringify(missing)}`)
              await shoot(page, `z1/start-${question.type}-${media}-${lines}-${size}`)
              expect(await scrollOffset(fields.first())).toBe(0)
              expect(missing).toEqual([])
            })
          }
        }
      }

      test(`long solo content scrolls with submit and footer in view on ${size}`, async ({ page }) => {
        await openBoard(page, viewport, mode, {
          question: "Welche Aussage passt zur Hauptstadt? ".repeat(30),
          type: "multiple-select",
          answers: answers.map((answer) => `${answer} ${"liegt in Europa ".repeat(16)}`),
        })
        const heading = page.getByTestId("question-text")
        const timer = page.getByRole("timer")
        const submit = page.getByTestId("solo-multiple-select-submit")
        const nameBar = page.getByText("Lena", { exact: true }).locator("..")
        await expect(submit).toBeVisible()
        const footerTop = (await box(nameBar)).y
        const submitTop = (await box(submit)).y
        const timerTop = (await box(timer)).y
        expect(await scrollOffset(heading)).toBe(0)
        expect(await scrollOffset(submit)).toBe(0)
        expect(await hiddenEdges(submit)).toEqual([])

        await heading.locator("..").hover()
        await page.mouse.wheel(0, 160)
        await expect.poll(() => scrollOffset(heading)).toBeGreaterThan(0)
        if (viewport === PHONE) {
          const hint = page.getByTestId("stage-scroll-hint")
          await expect(hint).toBeVisible()
          expect((await box(submit)).y).toBe(submitTop)
          const last = page.getByTestId("solo-multiple-select-tile-3").getByRole("button")
          await last.evaluate((el) => el.scrollIntoView({ block: "end" }))
          await expect(hint).toBeHidden()
          expect(await hiddenEdges(submit)).toEqual([])
          expect((await box(submit)).y).toBe(submitTop)
          expect((await box(nameBar)).y).toBe(footerTop)
          await last.click()
          await expect(submit).toBeEnabled()
          return
        }
        expect(await scrollOffset(submit)).toBe(0)
        expect(await hiddenEdges(submit)).toEqual([])

        const board = await box(page.getByTestId("solo-multiple-select-tile-0").locator("../.."))
        await page.mouse.move(viewport.width / 2, board.y + 12)
        await page.mouse.wheel(0, 160)
        await expect.poll(() => scrollOffset(page.getByTestId("solo-multiple-select-tile-0"))).toBeGreaterThan(0)
        expect(await scrollOffset(submit)).toBe(0)
        expect(await scrollOffset(timer)).toBe(0)
        expect((await box(timer)).y).toBe(timerTop)
        expect((await box(nameBar)).y).toBe(footerTop)
        expect(await hiddenEdges(submit)).toEqual([])
      })
    }

    test(`sequencing with four items fits a ${size} phone (${mode})`, async ({ page }) => {
      await openBoard(page, viewport, mode, {
        question: "Ordne die Zahlen der Grösse nach.",
        type: "sequencing",
        shuffledItems: ["3", "1", "4", "2"].map((label) => ({ id: label, label })),
      })
      const submit = page.getByTestId(`${prefix}sequencing-submit`)
      const bank = page.getByText(`${deGame.sequencing.itemBank} (`).locator("..")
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
      expect(await scrollOffset(submit)).toBe(0)
      await shoot(page, `ag03/reihenfolge-${mode}-${size}`)
      await expectTouchTargets()
      await expectReachableSubmit(page, submit, bank, 52)

      for (const label of ["1", "2", "3", "4"]) {
        const chip = page.getByRole("button", { name: `${label} hinzufügen` })
        const color = await chip.evaluate((el) => getComputedStyle(el).backgroundColor)
        await chip.click()
        await expect(page.getByRole("button", { name: `${label} entfernen` })).toHaveCSS("background-color", color)
      }
      await expect(bank).toContainText(`${deGame.sequencing.itemBank} (0)`)
      await expect(submit).toBeEnabled()
      expect(await scrollOffset(submit)).toBe(0)
      await shoot(page, `ag03/reihenfolge-gelegt-${mode}-${size}`)
      await expectTouchTargets()
      await expectReachableSubmit(page, submit, bank, 52)
    })

    test(`matching with three pairs fits a ${size} phone (${mode})`, async ({ page }) => {
      const options = ["Bern", "Paris", "Rom"]
      const pairs = ["Schweiz", "Frankreich", "Italien"].map((label) => ({ label, options }))
      await openBoard(page, viewport, mode, {
        question: "Ordne jedem Land die Hauptstadt zu.",
        type: "matching",
        ...(mode === "solo" ? { leftItems: pairs } : { matchItems: pairs }),
      })
      const submit = page.getByTestId(`${prefix}slot-submit`)
      const board = page.getByTestId(`${prefix}slot-board`)
      const slots = board.getByRole("combobox")
      await expect(slots).toHaveCount(3)
      expect(await scrollOffset(submit)).toBe(0)
      expect(await hiddenEdges(slots)).toEqual([])
      expect(await hiddenEdges(submit)).toEqual([])
      for (const [i, option] of options.entries()) {
        await slots.nth(i).selectOption({ label: option })
      }
      await expect(submit).toBeEnabled()
      expect(await scrollOffset(submit)).toBe(0)
      await shoot(page, `ag03/zuordnen-${mode}-${size}`)

      expect(await hiddenEdges(slots)).toEqual([])
      await expectReachableSubmit(page, submit, board, 52)
    })
  }
}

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

test("short portrait shows Holzbrücke and hints at longer questions", async ({ page }) => {
  const viewport = { width: 320, height: 568 }
  const question = { ...choiceQuestion, question: threeLines, media: fixtureImage(600, 400) }
  await openBoard(page, viewport, "live", question)
  const heading = page.getByTestId("question-text")
  await expect(heading).toBeVisible()
  expect(await heading.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
  expect(await hiddenEdges(page.locator('[data-testid^="answer-btn-"]'))).toEqual([])
  await openBoard(page, viewport, "live", { ...question, question: threeLines.repeat(3) })
  const lines = await heading.evaluate((el) => {
    const style = getComputedStyle(el)
    return (el.clientHeight - parseFloat(style.paddingBottom)) / parseFloat(style.lineHeight)
  })
  expect(lines).toBeCloseTo(5.5, 1)
  await openBoard(page, { width: 360, height: 640 }, "live", question)
  expect(await hiddenEdges(page.locator('[data-testid^="answer-btn-"]'))).toEqual([])
})

test("phone keeps the final stop beside the blank and covers the width below submit", async ({ page }) => {
  await openBoard(page, PHONE, "live", {
    type: "fill-blank", question: "Ergänze", segments: ["Die Hauptstadt ist", "."], slotOptions: [["Bern", "Rom"]],
  })
  const field = await box(page.getByRole("combobox"))
  const stop = await box(page.getByText(".", { exact: true }))
  expect(stop.x).toBeGreaterThanOrEqual(field.right)
  expect(stop.bottom).toBeLessThanOrEqual(field.bottom)
  expect((await box(page.getByTestId("stage-action-row"))).width).toBe(PHONE.width)
})

// The answers as a child sees them on a small phone and on one held sideways.
const SIDEWAYS = [{ width: 568, height: 320 }, { width: 667, height: 331 }, { width: 844, height: 340 }, { width: 844, height: 390 }]
const SMALL_PHONE = { width: 320, height: 568 }
const wordProblem = "Anna hat 24 Äpfel. Sie gibt Ben ein Drittel davon, isst selber zwei und verteilt den Rest gleichmässig an ihre sieben Freundinnen. Wie viele Äpfel bekommt jede Freundin?"

/** Lines of a text that are clipped or covered. */
const hiddenLines = (locator: Locator) => locator.evaluate((el) => {
  const text = document.createRange()
  text.selectNodeContents(el)
  return [...text.getClientRects()]
    .filter(({ left, top, right, bottom }) =>
      !el.contains(document.elementFromPoint(left + 1, top + 1)) ||
      !el.contains(document.elementFromPoint(right - 1, bottom - 1)))
    .map(({ top }) => Math.round(top))
})

test.describe("answers on small phones and sideways", () => {
  const openLocalised = (page: Page, viewport: Viewport, mode: (typeof MODES)[number], question: object, locale: string) =>
    openStage(page, viewport, {
      status: mode === "solo" ? "SOLO" : "SELECT_ANSWER",
      data: { time: 30, totalPlayer: 30, ...question },
      locale,
    })
  const boards = (mode: (typeof MODES)[number]) => {
    const prefix = mode === "solo" ? "solo-" : ""
    return {
      tiles: (page: Page) => page.locator(mode === "solo" ? '[data-testid^="solo-choice-tile-"] > button' : '[data-testid^="answer-btn-"]'),
      multiple: (page: Page) => page.locator(mode === "solo" ? '[data-testid^="solo-multiple-select-tile-"] > button' : '[data-testid^="answer-btn-"]'),
      slider: (page: Page) => page.getByTestId(`${prefix}slider-input`),
      text: (page: Page) => page.getByTestId(`${prefix}type-answer-input`),
      select: (page: Page) => page.getByTestId(`${prefix}slot-select-0`),
      card: (page: Page) => page.getByTestId(`${prefix}slot-board`),
    }
  }

  for (const mode of MODES) {
    const board = boards(mode)

    for (const viewport of [SMALL_PHONE, { width: 360, height: 560 }, { width: 375, height: 548 }]) {
      test(`a long ${mode} question without a picture is shown to its end at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        await openBoard(page, viewport, mode, { ...choiceQuestion, question: wordProblem, answers: ["1", "2", "3", "4"] })
        const heading = page.getByTestId("question-text")
        await expect(heading).toHaveText(wordProblem)
        await shoot(page, `j4/frage-${mode}-${viewport.width}x${viewport.height}`)
        expect(await hiddenLines(heading)).toEqual([])
        expect(await hiddenEdges(board.tiles(page))).toEqual([])
      })
    }

    test(`a ${mode} question longer than a small phone scrolls with the answers and says so`, async ({ page }) => {
      await openBoard(page, SMALL_PHONE, mode, { ...choiceQuestion, question: wordProblem.repeat(2) })
      const heading = page.getByTestId("question-text")
      await expect(page.getByTestId("stage-scroll-hint")).toBeVisible()
      expect(await heading.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
      const last = board.tiles(page).last()
      await last.scrollIntoViewIfNeeded()
      await expect(page.getByTestId("stage-scroll-hint")).toBeHidden()
      expect(await hiddenEdges(last)).toEqual([])
    })

    for (const viewport of SIDEWAYS) {
      const size = `${viewport.width}x${viewport.height}`

      test(`${mode} answers stand below a short question at ${size}`, async ({ page }) => {
        const question = "Welcher Fluss fliesst durch Basel und mündet danach in die Nordsee?"
        const answers = ["Rhein", "Donau", "Rhone", "Aare"]
        const heading = page.getByTestId("question-text")
        const inView = async (part: Locator) => {
          expect(await hiddenEdges(part)).toEqual([])
          expect(await scrollOffset(part.first())).toBe(0)
        }

        await openBoard(page, viewport, mode, { type: "choice", question, answers })
        await expect(board.tiles(page)).toHaveCount(4)
        await shoot(page, `j4/quer-auswahl-${mode}-${size}`)
        await inView(heading)
        await inView(board.tiles(page))
        const clock = await box(page.getByRole("timer"))
        const title = await box(heading)
        expect(clock.x).toBeGreaterThanOrEqual(title.right)
        for (const tile of await board.tiles(page).all()) expect((await box(tile)).height).toBeGreaterThanOrEqual(44)

        await openBoard(page, viewport, mode, { type: "slider", question: "Wie lang ist der Rhein?", min: 0, max: 3000, step: 1, unit: "km" })
        await expect(board.slider(page)).toBeVisible()
        await shoot(page, `j4/quer-regler-${mode}-${size}`)
        await inView(heading)
        await inView(page.getByTestId("slider-value-display"))
        await inView(board.slider(page))

        await openBoard(page, viewport, mode, { type: "multiple-select", question, answers })
        await expect(board.multiple(page)).toHaveCount(4)
        await shoot(page, `j4/quer-mehrfach-${mode}-${size}`)
        await inView(heading)
        await inView(board.multiple(page).first())
        await inView(board.multiple(page).nth(1))

        await openBoard(page, viewport, mode, { type: "type-answer", question })
        await expect(board.text(page)).toBeFocused()
        await inView(heading)
        await inView(board.text(page))
        expect((await box(page.getByTestId("stage-action-row").getByRole("button"))).height).toBeGreaterThanOrEqual(44)
      })
    }

    const rhine = { type: "slider", question: wordProblem.repeat(2), min: 0, max: 3000, step: 1, unit: "km" }
    /** Answers that reached the server or, in solo, the check. */
    const countAnswers = async (page: Page) => {
      let checks = 0
      await page.route(checkAnswerUrl, (route) => {
        checks += 1
        return route.fulfill({ json: { correct: true, points: 100 } })
      })
      return async () => mode === "solo" ? checks : (await sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).length
    }

    for (const viewport of [SMALL_PHONE, ...SIDEWAYS]) {
      for (const input of ["touch", "keyboard"]) {
        test(`a ${mode} slider out of sight is shown before it is sent by ${input} at ${viewport.width}x${viewport.height}`, async ({ page }) => {
          await openBoard(page, viewport, mode, rhine)
          const answers = await countAnswers(page)
          const slider = board.slider(page)
          const submit = page.getByTestId("stage-action-row").getByRole("button")
          await expect(submit).toBeEnabled()
          expect(await hiddenEdges(slider)).not.toEqual([])

          // A tap where the button is. `click()` would scroll first, which a finger does not.
          const confirm = async () => {
            const { x, right, y, bottom } = await box(submit)
            return input === "touch" ? page.mouse.click((x + right) / 2, (y + bottom) / 2) : page.keyboard.press("Enter")
          }
          if (input === "keyboard") await submit.evaluate((el) => el.focus({ preventScroll: true }))
          await confirm()
          await shoot(page, `j4/regler-gezeigt-${mode}-${input}-${viewport.width}x${viewport.height}`)
          expect(await hiddenEdges(slider)).toEqual([])
          expect(await hiddenEdges(page.getByTestId("slider-value-display"))).toEqual([])
          await page.waitForTimeout(100)
          expect(await answers()).toBe(0)
          await expect(submit).toBeEnabled()

          await confirm()
          await expect.poll(answers).toBe(1)
        })
      }
    }

    for (const viewport of [{ width: 568, height: 170 }, { width: 568, height: 200 }, { width: 568, height: 232 }, { width: 360, height: 260 }]) {
      for (const input of ["touch", "keyboard"]) {
        test(`a ${mode} slider is sent by ${input} only while it is shown at ${viewport.width}x${viewport.height}`, async ({ page }) => {
          await openBoard(page, viewport, mode, rhine)
          const answers = await countAnswers(page)
          const submit = page.getByTestId(mode === "solo" ? "solo-slider-submit" : "slider-submit")
          await expect(submit).toBeEnabled()
          const confirm = async () => {
            const { x, right, y, bottom } = await box(submit)
            return input === "touch" ? page.mouse.click((x + right) / 2, (y + bottom) / 2) : page.keyboard.press("Enter")
          }
          if (input === "keyboard") await submit.evaluate((el) => el.focus({ preventScroll: true }))

          await confirm()
          await shoot(page, `r94d/regler-niedrig-${mode}-${input}-${viewport.width}x${viewport.height}`)
          await page.waitForTimeout(100)
          expect(await answers()).toBe(0)
          for (const part of [page.getByTestId("slider-value-display"), board.slider(page), submit]) {
            expect(await hiddenEdges(part)).toEqual([])
          }
          // Only the stage scrolls. The page around it cannot be scrolled back by hand.
          expect(await page.locator("section").first().evaluate((el) => el.scrollTop)).toBe(0)

          await confirm()
          await expect.poll(answers).toBe(1)
        })
      }
    }

    for (const locale of Object.keys(gameLocales)) {
      test(`${mode} answers fit a small phone upright and sideways in ${locale}`, async ({ page }) => {
        for (const viewport of [SMALL_PHONE, SIDEWAYS[0]!]) {
          const size = `${viewport.width}x${viewport.height}`
          await openLocalised(page, viewport, mode, { type: "choice", question: "Welcher Fluss mündet in die Nordsee?", answers: ["Rhein", "Donau", "Rhone", "Aare"] }, locale)
          await expect(board.tiles(page)).toHaveCount(4)
          await shoot(page, `j4/auswahl-${mode}-${locale}-${size}`)
          expect(await hiddenEdges(board.tiles(page))).toEqual([])
          expect(await hiddenLines(page.getByTestId("question-text"))).toEqual([])
          await openLocalised(page, viewport, mode, { type: "slider", question: "Wie lang ist der Rhein?", min: 0, max: 3000, step: 1 }, locale)
          await expect(board.slider(page)).toBeVisible()
          expect(await hiddenEdges(board.slider(page))).toEqual([])
        }

        // The longest option decides the natural width of the field.
        const field = {
          question: "Ergänze den Satz.", type: "fill-blank", segments: ["Die Pflanze macht Zucker mit ", "."],
          slots: [{ options: ["Fotosynthese im grünen Blatt", "Atmung"] }], slotOptions: [["Fotosynthese im grünen Blatt", "Atmung"]],
        }
        await openLocalised(page, SMALL_PHONE, mode, field, locale)
        await board.select(page).selectOption({ label: "Atmung" })
        await shoot(page, `j4/luecke-${mode}-${locale}-320x568`)
        const card = await box(board.card(page))
        expect((await box(board.select(page))).right).toBeLessThanOrEqual(card.right)
        const stop = await box(page.getByText(".", { exact: true }))
        expect(stop.right).toBeLessThanOrEqual(card.right)
      })
    }

    for (const width of [320, 360, 375, 390]) {
      test(`a long word in a ${mode} blank stays in its card at ${width}px`, async ({ page }) => {
        const options = ["Donaudampfschifffahrtsgesellschaft", "Reederei"]
        await openBoard(page, { width, height: 667 }, mode, {
          question: "Ergänze den Satz.", type: "fill-blank", segments: ["Die Gesellschaft hiess ", " und fuhr auf der Donau."],
          slots: [{ options }], slotOptions: [options],
        })
        await board.select(page).selectOption({ label: options[0]! })
        expect((await box(board.select(page))).right).toBeLessThanOrEqual((await box(board.card(page))).right)
      })
    }

    test(`short words stay whole on the ${mode} tiles at 320px`, async ({ page }) => {
      const words = ["Schweiz", "Sommer", "Herbst", "Winter"]
      for (const [type, tiles] of [["choice", board.tiles(page)], ["multiple-select", board.multiple(page)]] as const) {
        await openBoard(page, SMALL_PHONE, mode, { question: "Was passt?", type, answers: words })
        await expect(tiles).toHaveCount(4)
        await shoot(page, `j4/kacheln-${mode}-${type}-320x568`)
        for (const word of words) {
          const text = tiles.getByText(word, { exact: true }).last()
          expect(await text.evaluate((el) => {
            const range = document.createRange()
            range.selectNodeContents(el)
            return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size
          }), word).toBe(1)
        }
      }
      // The check mark appears without moving or covering the word.
      const tile = board.multiple(page).first()
      const word = tile.getByText("Schweiz", { exact: true }).last()
      const before = await box(word)
      await tile.click()
      await expect(tile).toHaveAttribute("aria-pressed", "true")
      expect(await box(word)).toEqual(before)
      const mark = await box(tile.locator(":scope > svg"))
      const frame = await box(tile)
      expect(mark.right <= before.x || mark.x >= before.right).toBe(true)
      expect(mark.bottom).toBeLessThanOrEqual(frame.bottom)
      expect(mark.y).toBeGreaterThanOrEqual((await box(tile.getByRole("img"))).bottom - 4)
    })
  }

  test("a solo slider out of sight is still sent when the time is up", async ({ page }) => {
    await page.clock.install()
    await openBoard(page, SIDEWAYS[0]!, "solo", { type: "slider", question: wordProblem.repeat(2), min: 0, max: 3000, step: 1 })
    await page.route(checkAnswerUrl, (route) => route.fulfill({ json: { correct: true, points: 100 } }))
    const slider = page.getByTestId("solo-slider-input")
    await slider.fill("1230")
    await page.getByTestId("question-text").evaluate((el) => el.scrollIntoView({ block: "start" }))
    expect(await hiddenEdges(slider)).not.toEqual([])
    const request = page.waitForRequest(checkAnswerUrl)
    await page.clock.fastForward(31_000)
    expect((await request).postDataJSON()).toMatchObject({ answerId: 1230 })
  })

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

  for (const viewport of SIDEWAYS) {
    test(`the verdict is readable without scrolling at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      for (const [locale, game] of Object.entries(gameLocales)) {
        for (const correct of [true, false]) {
          await openStage(page, viewport, { status: "SHOW_RESULT", audience: "player", locale, data: {
            correct, message: correct ? "game:correct" : "game:wrong", points: correct ? 900 : 0, myPoints: 900, rank: 2, aheadOfMe: "Ben", correctAnswer: "Bern",
          } })
          const verdict = page.getByRole("heading", { name: correct ? game.correct : game.wrong, exact: true })
          await expect(verdict).toBeVisible()
          if (locale === "de") await shoot(page, `j4/ergebnis-${correct ? "richtig" : "falsch"}-${viewport.width}x${viewport.height}`)
          expect(await hiddenLines(verdict)).toEqual([])
          expect(await scrollOffset(verdict)).toBe(0)
        }
      }
    })
  }
})

test("phone word cloud keeps common words on one line", async ({ page }) => {
  await openStage(page, { width: 360, height: 640 }, { status: "SHOW_RESULT", data: {
    poll: true, message: "game:wordCloud.thanks", points: 0, myPoints: 0, rank: 1,
    textResponses: { Geschenke: 6, Wollsocken: 6 },
  } })
  for (const word of ["Geschenke", "Wollsocken"]) {
    const text = page.getByText(word, { exact: true })
    expect(await text.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeCloseTo(1, 1)
  }
})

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
    expect(shown.bottom).toBeLessThanOrEqual((await box(timer)).y)
    expect((await box(heading)).y).toBeGreaterThanOrEqual((await box(page.getByTestId("presenter-toolbar"))).bottom)
  })

  for (const viewport of PLAYER_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`

    test(`player picture is centred and every tile is in view at ${size}`, async ({ page }) => {
      await openStage(page, viewport, { status: "PARTY", data: null })
      await expect(page.getByTestId("waiting-room")).toBeVisible()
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
      // The confirmation must not push the picture aside.
      await tiles.first().click()
      await expect(page.getByRole("status").filter({ hasText: deGame.sending })).toBeVisible()
      await expect(page.getByTestId("answer-submitted")).toHaveCount(0)
      const [answer] = await sent(page, EVENTS.PLAYER.SELECTED_ANSWER) as { data: { clientMessageId: string } }[]
      await receive(page, EVENTS.PLAYER.ANSWER_ACK, {
        accepted: true, reason: "ok", serverReceivedAtMs: 1, clientMessageId: answer!.data.clientMessageId,
      })
      await expect(page.getByTestId("answer-submitted")).toBeVisible()
      expect((await box(picture)).width).toBeCloseTo(width, 0)
    })
  }

  test(`live sentence builder shows its submit before scrolling at ${phoneSize}`, async ({ page }) => {
    await openBoard(page, PHONE, "live", {
      question: twoLines, type: "sentence-builder", shuffledChunks: ["Die", "Hauptstadt", "der", "Schweiz", "ist", "Bern"],
    })
    const submit = page.getByTestId("sentence-submit")
    await expect(submit).toBeVisible()
    await shoot(page, `satzbau-player-${phoneSize}`)
    expect(await scrollOffset(submit)).toBe(0)
    expect(await hiddenEdges(submit)).toEqual([])
    const word = page.getByRole("button", { name: "Hauptstadt hinzufügen" })
    const color = await word.evaluate((el) => getComputedStyle(el).backgroundColor)
    await word.click()
    await expect(page.getByRole("button", { name: "Hauptstadt entfernen" })).toHaveCSS("background-color", color)
    await expect(page.getByText(`${deGame.sentenceBuilder.wordBank} (5)`)).toBeVisible()
  })

  for (const viewport of [...PLAYER_VIEWPORTS, { width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1280, height: 800 }]) {
    test.describe(`drop-pin result at ${viewport.width}x${viewport.height}`, () => {
      test.use({ deviceScaleFactor: viewport === PHONE ? 2 : viewport.width < 640 ? 3 : 1 })

      test("FC3 the full picture fits above the name bar", async ({ page }) => {
        await openStage(page, viewport, { status: "PARTY", data: null })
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

  test("live drop-pin fits the whole picture above submit at 1280x720", async ({ page }) => {
    await openBoard(page, { width: 1280, height: 720 }, "live", {
      question: "Wo liegt Bern?", type: "drop-pin", media: fixtureImage(1600, 900),
    })
    const frame = page.getByTestId("hotspot-image")
    const submit = page.getByTestId("hotspot-submit")
    await expect.poll(() => frame.locator("img").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600)
    await shoot(page, "bildziel-player-1280x720")
    const { width, height, bottom } = await box(frame)
    expect(width / height).toBeCloseTo(16 / 9, 1)
    expect(bottom).toBeLessThanOrEqual((await box(submit)).y)
    expect(await hiddenEdges(frame)).toEqual([])
    expect(await hiddenEdges(submit)).toEqual([])
  })

  for (const viewport of PLAYER_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`

    for (const mode of MODES) {
      test(`${mode} lesson names the question once and shows its action at ${size}`, async ({ page }) => {
        await openBoard(page, viewport, mode, {
          question: twoLines, type: "micro-lesson", answers: ["Bern und Aarau liegen an der Aare."],
        })
        await expect(page.getByText(twoLines, { exact: true })).toHaveCount(1)
        const next = page.getByTestId("microlesson-next")
        await expect(next).toBeVisible()
        await shoot(page, `lektion-${mode}-${size}`)
        expect(await scrollOffset(next)).toBe(0)
        expect(await hiddenEdges(next)).toEqual([])
        const slide = page.getByTestId("microlesson-slide-s1")
        expect(await slide.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
        expect((await box(slide)).height).toBeLessThan(120)
      })
    }
  }

  test(`the live action row is opaque and edge to edge at ${phoneSize}`, async ({ page }) => {
    await openBoard(page, PHONE, "live", {
      question: "Ordne die Zahlen der Grösse nach.",
      type: "sequencing",
      shuffledItems: ["3", "1", "4", "2"].map((label) => ({ id: label, label })),
    })
    const row = page.getByTestId("stage-action-row")
    await expect(row.getByTestId("sequencing-submit")).toBeVisible()
    await shoot(page, `aktionszeile-player-${phoneSize}`)
    await expect(row).toHaveCSS("border-top-width", "0px")
    expect(await row.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)")
    expect((await box(row)).width).toBe(PHONE.width)
    await expect(page.getByTestId("answer-actions")).toBeHidden()
  })

  for (const { name, event, status, testId } of [
    { name: "pyramid", event: EVENTS.PLAYER.PYRAMID_STATUS, status: pyramidPlayerStatus, testId: "pyramid-player-status" },
    {
      name: "deep-sea",
      event: EVENTS.PLAYER.DEEP_SEA_STATUS,
      status: { gameId: "game-1", playerId: "client-0", rank: 1, score: 974, streak: 1, progress: 0.44 },
      testId: "deep-sea-player-status",
    },
    {
      name: "flower",
      event: EVENTS.FLOWER_BATTLE.PLAYER_STATUS,
      status: {
        gameId: "game-1", revision: "1", questionIndex: 0, teamId: "blue", growthStage: 3, maxGrowthStage: 10,
        sunPoints: 1, activeEffects: [], victoryResolved: false, winnerTeamIds: [], isWinner: false,
      },
      testId: "flower-battle-player-status",
    },
  ]) {
    test(`${name} player reaches status, tiles and the top bar at ${phoneSize}`, async ({ page }) => {
      await openStage(page, PHONE, { status: "PARTY", data: null })
      await expect(page.getByTestId("waiting-room")).toBeVisible()
      await receive(page, event, status)
      await receive(page, EVENTS.GAME.UPDATE_QUESTION, { current: 1, total: 2 })
      await receive(page, EVENTS.GAME.STATUS, {
        name: "SELECT_ANSWER", data: { ...choiceQuestion, question: pictureQuestion.question },
      })
      const hud = page.getByTestId(testId)
      const scroller = page.locator("[aria-disabled=false]")
      await expect(hud).toBeVisible()
      await expect(page.getByTestId("answer-btn-3")).toBeVisible()
      await shoot(page, `modus-${name}-${phoneSize}`)
      const bar = page.getByTestId("game-topbar")
      await expect(bar).toContainText(/1 \/ 2/)
      await expect(bar.getByRole("button")).toHaveCount(2)
      await expect(bar).toBeInViewport({ ratio: 1 })
      expect(await scrollOffset(hud)).toBe(0)
      expect((await box(hud)).y).toBeGreaterThanOrEqual((await box(scroller)).y)
      expect(await overlaps({ hud, heading: page.getByTestId("question-text"), timer: page.getByRole("timer") })).toEqual([])
      await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight))
      expect(await hiddenEdges(page.getByTestId("answer-btn-3"))).toEqual([])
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
          const auto = await centre(toolbar.getByRole("button").first())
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
        const auto = toolbar.getByRole("button").first()
        const next = toolbar.getByTestId("next-btn")
        await expect.poll(() => sent(page, EVENTS.METRICS.SUBSCRIBE)).toHaveLength(1)
        await receive(page, EVENTS.METRICS.HEALTH, { rtt: { p95: 42 } })
        await expect(toolbar.locator('[aria-controls="low-latency-health-popover"]')).toBeVisible()
        await expect(toolbar.getByTestId("game-control-panel").getByRole("button")).toHaveCount(2)
        await auto.click()
        await expect(auto).toHaveAttribute("aria-pressed", "true")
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

const longLabel = (n: number) => `Schritt ${n}: ${"ein langer Text auf dem Kärtchen ".repeat(5)}`

for (const viewport of [...PLAYER_VIEWPORTS, { width: 667, height: 375 }]) {
  const size = `${viewport.width}x${viewport.height}`

  for (const board of [
    {
      type: "sequencing",
      submit: "sequencing-submit",
      shuffledItems: [3, 1, 5, 4, 2].map((n) => ({ id: `${n}`, label: longLabel(n) })),
    },
    {
      type: "matching",
      submit: "slot-submit",
      matchItems: Array.from({ length: 12 }, (_, i) => ({ label: longLabel(i + 1), options: ["Bern", "Rom"] })),
    },
  ]) {
    test(`long ${board.type} keeps submit on the name bar at ${size}`, async ({ page }) => {
      const { submit: submitId, ...question } = board
      await openBoard(page, viewport, "live", { question: "Was gehört wohin?", ...question })
      const row = page.getByTestId("stage-action-row")
      const submit = page.getByTestId(submitId)
      const footer = page.getByTestId("player-footer")
      const scroller = page.locator("[aria-disabled=false]")
      await expect(submit).toBeVisible()
      const overflow = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)
      expect(overflow).toBeGreaterThan(0)

      for (const [place, top] of [["top", 0], ["end", overflow]] as const) {
        await scroller.evaluate((el, y) => el.scrollTo(0, y), top)
        await shoot(page, `gk09/${board.type}-${place}-${size}`)
        const gap = (await box(footer)).y - (await box(row)).bottom
        expect(Math.abs(gap), `gap at the ${place}`).toBeLessThanOrEqual(1)
        expect(await hiddenEdges(submit)).toEqual([])
      }
    })
  }
}

test.describe("swiping on a stage that is taller than the phone", () => {
  test.use({ hasTouch: true, isMobile: true })

  for (const start of ["question-text", "sequencing-item-0"]) {
    test(`scrolls from ${start} to the last card at 375x667`, async ({ page }) => {
      await openBoard(page, { width: 375, height: 667 }, "live", {
        question: "In welcher Reihenfolge?",
        type: "sequencing",
        shuffledItems: [3, 1, 5, 4, 2].map((n) => ({ id: `${n}`, label: longLabel(n) })),
      })
      const scroller = page.locator("[aria-disabled=false]")
      expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100)

      const from = await box(page.getByTestId(start))
      const x = from.x + from.width / 2
      const y = from.y + from.height / 2
      const touch = await page.context().newCDPSession(page)
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
      for (let step = 1; step <= 10; step++) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - step * 12 }] })
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(50)
    })
  }
})

test("avatar picker shows the upload hint on a 375x667 phone", async ({ page }) => {
  await openStage(page, PHONE, {
    status: "WAIT",
    data: { text: "game:waitingForPlayers" },
  })
  const done = page.getByTestId("answer-actions").getByRole("button")
  await expect(done).toBeVisible()
  await shoot(page, "ag03/avatarwahl-375x667")
  const hint = page.getByText(deGame.avatar.uploadHint)
  const upload = page.getByRole("button", { name: deGame.avatar.upload })
  await expect(upload).toHaveAccessibleDescription(deGame.avatar.uploadHint)
  expect((await box(hint)).bottom).toBeLessThanOrEqual((await box(upload)).y)
  expect((await box(upload)).bottom).toBeLessThanOrEqual((await box(done)).y)
  await done.click()
  await expect(done).toBeHidden()
  await expect(page.getByRole("heading", { name: deGame.waitingRoom.joined })).toBeVisible()
  await expect(page.getByText(deGame.waitingRoom.soon)).toBeVisible()
})

for (const viewport of PLAYER_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`

  for (const teamMode of [false, true]) {
    const mode = teamMode ? "team" : "single"

    test(`avatar done row sits on the name bar at ${size} (${mode})`, async ({ page }) => {
      await openStage(page, viewport, {
        status: "WAIT",
        data: { text: "game:waitingForPlayers", teamMode },
      })
      const row = page.getByTestId("answer-actions")
      const done = row.getByRole("button")
      const footer = page.getByTestId("player-footer")
      const scroller = page.locator("[aria-disabled=false]")
      await expect(done).toBeVisible()

      const overflow = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)

      // Before and after scrolling: no strip of content between row and name bar.
      for (const [place, top] of [["top", 0], ["end", overflow]] as const) {
        await scroller.evaluate((el, y) => el.scrollTo(0, y), top)
        await shoot(page, `gk09/avatar-${mode}-${place}-${size}`)
        const gap = (await box(footer)).y - (await box(row)).bottom
        if (overflow > 0) expect(Math.abs(gap)).toBeLessThanOrEqual(1)
        else expect(gap).toBeGreaterThanOrEqual(0)
        expect(await hiddenEdges(done)).toEqual([])
      }

      // A click without auto-scroll, straight from the top position.
      await scroller.evaluate((el) => el.scrollTo(0, 0))
      const target = await box(done)
      await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
      await expect(done).toBeHidden()
      await expect(page.getByRole("button", { name: deGame.avatar.change })).toBeVisible()
    })
  }
}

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

      expect(await titleStyle(view.getByRole("heading"))).toEqual(asked)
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
      expect((await box(tiles.first())).y - bar.bottom).toBeGreaterThanOrEqual(8)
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
      expect(await option.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(28)
    }
  })

  for (const [locale, game] of Object.entries(gameLocales)) {
    test(`G18 confidence answers stay whole on a phone (${locale})`, async ({ page }) => {
      await openStage(page, PHONE, {
        status: "SELECT_ANSWER",
        locale,
        data: { ...choiceQuestion, type: "confidence", answers: undefined },
      })
      const options = page.getByRole("radio")
      await expect(options).toHaveText([game.confidence.high, game.confidence.medium, game.confidence.low])
      await shoot(page, `g18-selbsteinschaetzung-${locale}-375x667`)
      expect(await hiddenEdges(options)).toEqual([])
      for (const option of await options.all()) {
        expect((await box(option)).height).toBeGreaterThanOrEqual(44)
        expect(await option.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
      }
    })
  }

  const lesson = {
    ...choiceQuestion, type: "micro-lesson", question: "Wasser",
    answers: ["Wasser kocht bei 100 Grad.", "Wasser gefriert bei 0 Grad."],
  }

  test("double tapping next never submits the newly opened last slide", async ({ page }) => {
    await openBoard(page, PHONE, "live", lesson)
    const next = page.getByTestId("microlesson-next")
    await next.click()
    await next.evaluate((el: HTMLButtonElement) => el.click())
    await expect(page.getByTestId("microlesson-container")).toContainText(lesson.answers[1]!)
    expect(await sent(page, EVENTS.PLAYER.SELECTED_ANSWER)).toEqual([])
  })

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

  for (const viewport of PLAYER_VIEWPORTS) {
    test.describe(`lesson at ${viewport.width}px`, () => {
      test.use({ deviceScaleFactor: viewport === PHONE ? 2 : 3 })

      test("G18 player can page through the lesson", async ({ page }) => {
        await openStage(page, viewport, { status: "SELECT_ANSWER", data: lesson })
        const card = page.getByTestId("microlesson-container")
        const next = page.getByTestId("microlesson-next")
        await expect(card).toContainText(lesson.answers[0]!)
        await expect(card).not.toContainText(lesson.answers[1]!)
        expect(await hiddenEdges(next)).toEqual([])
        await next.click()
        await expect(card).toContainText(lesson.answers[1]!)
        await page.getByTestId("microlesson-prev").click()
        await expect(card).toContainText(lesson.answers[0]!)
      })
    })
  }

  test.describe("G19 slider touch target", () => {
    test.use({ hasTouch: true, isMobile: true })
    for (const viewport of PLAYER_VIEWPORTS) {
      test(`a tap 16px above the track changes the value at ${viewport.width}px`, async ({ page }) => {
        await openBoard(page, viewport, "live", { type: "slider", question: "Wie viele?", min: 0, max: 100 })
        const input = page.getByTestId("slider-input")
        await shoot(page, `g19-schieber-${viewport.width}x${viewport.height}`)
        const rect = await box(input)
        expect(rect.height).toBeGreaterThanOrEqual(44)
        await expect(input).toHaveValue("50")
        await page.touchscreen.tap(rect.x + rect.width * 0.2, rect.y + rect.height / 2 - 16)
        await expect.poll(async () => Number(await input.inputValue())).toBeLessThan(30)
      })
    }
  })

  test("G20 both text fields share one focus style", async ({ page }) => {
    const focusStyle = async (type: string) => {
      await openBoard(page, PHONE, "live", { type, question: "Wie viele?" })
      const input = page.getByTestId(`${type}-input`)
      await input.focus()
      await shoot(page, `g20-fokus-${type}-375x667`)
      return input.evaluate((el) => {
        const { outlineColor, outlineWidth, outlineStyle, outlineOffset, boxShadow, borderColor } = getComputedStyle(el)
        return { outlineColor, outlineWidth, outlineStyle, outlineOffset, boxShadow, borderColor }
      })
    }
    expect(await focusStyle("mathematik")).toEqual(await focusStyle("type-answer"))
  })

  test("a focused slot select shows one outline and no ring of the forms plugin", async ({ page }) => {
    await openBoard(page, PHONE, "live", {
      type: "matching", question: "Was passt?", matchItems: [{ label: "Schweiz", options: ["Bern", "Paris"] }],
    })
    const select = page.getByTestId("slot-select-0")
    const shadow = () => select.evaluate((el) => getComputedStyle(el).boxShadow.replace(/\w+\([^)]*\) 0px 0px 0px 0px(, )?/g, ""))
    const rest = await shadow()
    await page.keyboard.press("Tab")
    await select.focus()
    await expect(select).toHaveCSS("outline-width", "2px")
    expect(await shadow()).toBe(rest)
  })

  for (const viewport of [PHONE, STAGE_VIEWPORTS[0]!]) test(`submit buttons match across the answer boards at ${viewport.width}px`, async ({ page }) => {
    test.setTimeout(120_000)
    const boards = [
      { type: "type-answer", submit: "type-answer-submit" },
      { type: "mathematik", submit: "mathematik-submit" },
      { type: "multiple-select", answers: ["Bern", "Paris"], submit: "multi-select-submit" },
      { type: "sentence-builder", shuffledChunks: ["Guten", "Tag"], submit: "sentence-submit" },
      { type: "wortarten", tokens: ["Hund"], posSet: ["Nomen"], submit: "wortarten-submit" },
      { type: "drop-pin", media: fixtureImage(1600, 900), submit: "hotspot-submit" },
      { type: "word-cloud", submit: "word-cloud-submit" },
      { type: "brainstorm", submit: "brainstorm-submit" },
      { type: "slider", min: 0, max: 100, submit: "slider-submit" },
      { type: "matching", matchItems: [{ label: "Schweiz", options: ["Bern", "Paris"] }], submit: "slot-submit" },
      { type: "sequencing", shuffledItems: [{ id: "a", label: "1" }, { id: "b", label: "2" }], submit: "sequencing-submit" },
    ]
    const sizes = []
    for (const { submit, ...question } of boards) {
      await openStage(page, viewport, {
        status: "SELECT_ANSWER", theme: LIGHT_PRIMARY,
        data: { time: 30, totalPlayer: 3, question: "Welche Antwort passt?", ...question },
      })
      const button = page.getByTestId(submit)
      if (submit === "slot-submit") {
        await page.getByRole("combobox").selectOption({ label: "Bern" })
        await expect(button).toBeEnabled()
        await expect(button).toHaveCSS("background-color", "rgb(255, 255, 255)")
        expect(await contrast(button)).toBeGreaterThanOrEqual(4.5)
      }
      const { width, height } = await box(button)
      const fontSize = await button.evaluate((el) => getComputedStyle(el).fontSize)
      sizes.push({ submit, width, height, fontSize })
    }
    for (const size of sizes) {
      expect.soft(Math.abs(size.width - sizes[0]!.width), size.submit).toBeLessThanOrEqual(2)
      expect.soft(Math.abs(size.height - sizes[0]!.height), size.submit).toBeLessThanOrEqual(2)
      expect.soft(size.fontSize, size.submit).toBe(sizes[0]!.fontSize)
    }
  })

  for (const [screen, viewport] of [["player", PHONE], ["beamer", STAGE_VIEWPORTS[0]!]] as const) {
    const description = screen === "beamer"
      ? "slot boards show every option without a select on the beamer"
      : "slot selects keep their arrow clear of the text on the player"
    test(description, async ({ page }) => {
      for (const question of [
        { type: "fill-blank", segments: ["Die Hauptstadt ist", "."], slotOptions: [["Bern", "Rom"]] },
        { type: "matching", matchItems: [{ label: "Schweiz", options: ["Bern", "Paris"] }] },
      ]) {
        await openStage(page, viewport, {
          status: "SELECT_ANSWER",
          beamer: screen === "beamer",
          data: { ...choiceQuestion, answers: undefined, ...question },
        })
        const select = page.getByRole("combobox")
        await shoot(page, `auswahl-${question.type}-${screen}`)
        if (screen === "beamer") {
          const board = page.getByTestId("slot-board")
          await expect(select).toHaveCount(0)
          await expect(board.getByRole("button")).toHaveCount(0)
          for (const option of question.slotOptions?.flat() ?? question.matchItems!.flatMap((item) => item.options)) {
            await expect(board.getByText(option, { exact: true })).toBeInViewport({ ratio: 1 })
          }
          continue
        }
        const { padding, room, text } = await select.evaluate((el: HTMLSelectElement) => {
          const style = getComputedStyle(el)
          const context = document.createElement("canvas").getContext("2d")!
          context.font = style.font
          return {
            padding: parseFloat(style.paddingRight),
            room: el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
            text: context.measureText(el.selectedOptions[0]!.text).width,
          }
        })
        expect(padding).toBeGreaterThanOrEqual(36)
        expect(text).toBeLessThanOrEqual(room)
      }
    })
  }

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

  for (const viewport of PLAYER_VIEWPORTS) {
    test.describe(`examples at ${viewport.width}px`, () => {
      test.use({ deviceScaleFactor: viewport === PHONE ? 2 : 3 })

      test("FC3 the word cloud shows examples without votes", async ({ page }) => {
        await openBoard(page, viewport, "live", { ...choiceQuestion, type: "word-cloud", answers: ["Sonne"] })
        await expect(page.getByText("Beispiele", { exact: true })).toBeVisible()
        const word = page.getByTestId("word-cloud-item-Sonne")
        await expect(word).toHaveText("Sonne")
        await expect(word).not.toHaveAttribute("aria-label")
        await expect(page.getByTestId("word-cloud-input")).toBeVisible()
      })

      test("FC3 brainstorm separates examples from the submit action", async ({ page }) => {
        await openBoard(page, viewport, "live", { ...choiceQuestion, type: "brainstorm", answers: ["Übung"] })
        await expect(page.getByText("Beispiele", { exact: true })).toBeVisible()
        await expect(page.getByRole("button", { name: "Übung" })).toHaveCount(0)
        await expect(page.getByRole("button", { name: "Idee abschicken" })).toBeVisible()
      })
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
    expect(Math.abs(await centre(page.getByRole("timer")) - 683)).toBeLessThanOrEqual(2)
  })

  test("G15 two announced answers are square tiles", async ({ page }) => {
    for (const type of ["boolean", "mathematik", "confidence", "drop-pin"]) {
      await openStage(page, PHONE, {
        status: "SHOW_PREPARED",
        data: { totalAnswers: type === "boolean" ? 2 : 0, questionNumber: 1, type },
      })
      await expect(page.getByRole("heading")).toBeVisible()
      await shoot(page, `g15-vorbereitung-${type}-375x667`)
      if (type !== "boolean") continue
      const tiles = page.locator(".button.aspect-square")
      await expect(tiles).toHaveCount(2)
      for (const preview of await tiles.all()) {
        const tile = await box(preview)
        expect(tile.height).toBeLessThanOrEqual(tile.width * 1.1)
      }
    }
  })

  const soloQuestion = {
    type: "choice", question: "Was ist die Hauptstadt der Schweiz?", answers: ["Basel", "Bern", "Genf", "Lugano"], time: 20,
  }

  for (const [verdict, result] of [
    [deGame.correct, { correct: true, points: 1000 }],
    [deGame.partlyCorrect, { correct: false, points: 667 }],
    [deGame.wrong, { correct: false, points: 0 }],
  ] as const) {
    test(`the solo toast "${verdict}" covers neither the header nor the question`, async ({ page }) => {
      await openStage(page, PHONE, { status: "SOLO", data: soloQuestion, result })
      await expect(page.getByRole("status").filter({ hasText: verdict })).toHaveText(
        result.points ? `${verdict} +${result.points}` : verdict,
      )
      const toast = page.getByTestId("solo-score-toast")
      await expect(toast.getByText(verdict, { exact: true })).toBeVisible()
      if (result.points) await expect(toast).toContainText(`+${result.points}`)
      await shoot(page, `solo-meldung-${result.points}-375x667`)
      const card = await box(toast)
      expect((await box(toast.getByText(verdict, { exact: true }))).height).toBeLessThan(30) // One line.
      for (const label of ["10 / 12", deGame.badge.solo]) {
        expect(card.y, label).toBeGreaterThanOrEqual((await box(page.getByText(label, { exact: true }))).bottom)
      }
      expect(card.bottom).toBeLessThanOrEqual((await box(page.getByTestId("question-text"))).y)
    })
  }

  test("solo shows the solution after a wrong answer", async ({ page }) => {
    await openStage(page, PHONE, {
      status: "SOLO",
      data: soloQuestion,
      result: { correct: false, points: 0, correctAnswer: "Bern" },
    })
    const solution = page.getByTestId("solo-solution")
    await expect(solution).toContainText("Bern")
    await shoot(page, "solo-aufloesung-falsch-375x667")
    expect(await hiddenEdges(solution.locator(":scope > div"))).toEqual([])
  })
})

test.describe("FX5 phone solo layout & focus ring checks", () => {
  const CHECK_VIEWPORTS = [
    { width: 360, height: 640 },
    { width: 360, height: 560 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
    { width: 1280, height: 720 },
  ]

  for (const viewport of [...CHECK_VIEWPORTS, { width: 375, height: 548 }]) {
    const size = `${viewport.width}x${viewport.height}`
    for (const board of [
      { type: "choice", answers: ["Bern", "Basel", "Genf", "Zürich"] },
      { type: "sentence-builder", shuffledChunks: ["Die", "kleine", "Katze", "schläft", "auf", "dem", "Sofa"] },
    ]) {
      test(`FX5 long ${board.type} question is fully readable at ${size}`, async ({ page }) => {
        const question = "Welche Wörter passen in die Lücken, damit der Satz über die kleine Katze auf dem Sofa vollständig und verständlich ist?"
        await openBoard(page, viewport, "solo", { ...board, question })
        const heading = page.getByTestId("question-text")
        await expect(heading).toHaveText(question)
        expect(await hiddenEdges(heading)).toEqual([])
        // Inline Markdown wraps. The bounding box of the whole span includes gaps between lines.
        const clippedLines = await heading.evaluate((el) => {
          const text = document.createRange()
          text.selectNodeContents(el)
          return [...text.getClientRects()]
            .filter(({ left, top, right, bottom }) =>
              !el.contains(document.elementFromPoint(left + 1, top + 1)) ||
              !el.contains(document.elementFromPoint(right - 1, bottom - 1)),
            )
            .map(({ top }) => Math.round(top))
        })
        expect(clippedLines).toEqual([])
      })
    }
  }

  for (const viewport of CHECK_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`

    test(`P2 solo boards keep answers visible above the sticky action bar at ${size}`, async ({ page }) => {
      const cases = [
        {
          name: "wortarten",
          question: "Bestimme die Wortarten.",
          data: {
            type: "wortarten",
            sentence: "Die kleine Katze schläft",
            tokens: ["Die", "kleine", "Katze", "schläft"],
            posSet: ["Artikel", "Adjektiv", "Nomen", "Verb"],
          },
          targets: ["solo-wortarten-token-0", "solo-wortarten-token-1", "solo-wortarten-token-2", "solo-wortarten-token-3", "solo-wortarten-submit"],
        },
        {
          name: "sentence-builder",
          question: "Baue den Satz zusammen.",
          data: {
            type: "sentence-builder",
            shuffledChunks: ["Die", "kleine", "Katze", "schläft", "auf", "dem", "Sofa"],
          },
          targets: ["solo-sentence-builder-answer-bar", "solo-sentence-builder-bank", "solo-sentence-builder-submit"],
        },
        {
          name: "sequencing",
          question: "Ordne der Grösse nach.",
          data: {
            type: "sequencing",
            shuffledItems: ["Maus", "Katze", "Hund", "Elefant"].map((label, i) => ({ id: `${i}`, label })),
          },
          targets: ["solo-sequencing-answer-bar", "solo-sequencing-bank", "solo-sequencing-submit"],
        },
        {
          name: "slider",
          question: "Wie viele?",
          data: { type: "slider", min: 0, max: 100 },
          targets: ["solo-slider-input", "solo-slider-submit"],
        },
        {
          name: "matching",
          question: "Ordne die Hauptstädte zu.",
          data: {
            type: "matching",
            leftItems: ["Schweiz", "Deutschland", "Österreich", "Frankreich"].map((label) => ({
              label,
              options: ["Bern", "Berlin", "Wien", "Paris"],
            })),
          },
          targets: ["solo-slot-select-0", "solo-slot-select-1", "solo-slot-select-2", "solo-slot-select-3", "solo-slot-submit"],
        },
        {
          name: "drop-pin",
          question: threeLines,
          data: {
            type: "drop-pin",
            media: fixtureImage(1600, 900),
          },
          targets: [
            "solo-hotspot-image",
            "solo-hotspot-moveLeft",
            "solo-hotspot-moveUp",
            "solo-hotspot-moveDown",
            "solo-hotspot-moveRight",
            "solo-hotspot-fineSteps",
            "solo-hotspot-submit",
          ],
        },
      ]

      for (const item of cases) {
        await openBoard(page, viewport, "solo", { question: item.question, ...item.data })
        const scrollPinControls = item.name === "drop-pin" && viewport.height < 640
        if (item.name === "drop-pin") {
          const frame = page.getByTestId("solo-hotspot-image")
          await expect.poll(() =>
            frame.locator("img").evaluate((el: HTMLImageElement) => el.naturalWidth),
          ).toBe(1600)
          // A picture has to stay big enough to aim at. On small screens the arrows need a scroll.
          expect.soft((await box(frame)).height, `${size} drop-pin image height`).toBeGreaterThanOrEqual(143)
        }
        const hint = page.getByTestId("stage-scroll-hint")
        if (scrollPinControls) await expect(hint).toBeVisible()
        for (const id of item.targets) {
          const el = page.getByTestId(id)
          await expect(el).toBeVisible()
          if (scrollPinControls && id !== "solo-hotspot-submit" && (await hiddenEdges(el)).length) {
            await el.evaluate((element) => element.scrollIntoView({ block: "center" }))
          }
          const edges = await hiddenEdges(el)
          expect.soft(edges, `${size} ${item.name} ${id} hiddenEdges`).toEqual([])
        }
        if (scrollPinControls) {
          await expect(hint).toBeHidden()
          const fineSteps = page.getByTestId("solo-hotspot-fineSteps")
          await fineSteps.click()
          await expect(fineSteps).toHaveAttribute("aria-pressed", "true")
        }
        const row = page.getByTestId("stage-action-row")
        expect(await hiddenEdges(row), item.name).toEqual([])
        const scroller = page.locator(".overflow-y-auto").filter({ has: row })
        const { scrollWidth, clientWidth } = await scroller.evaluate((el) => ({
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
        }))
        expect(scrollWidth, item.name).toBe(clientWidth)
        expect((await box(row)).width).toBe(clientWidth)
      }
    })
  }

  for (const viewport of [
    { width: 360, height: 640 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
    { width: 1280, height: 720 },
  ]) {
    const size = `${viewport.width}x${viewport.height}`

    test(`P3 solo focus and feedback rings are not clipped at ${size}`, async ({ page }) => {
      const checkBoxPaintNotClipped = async (target: Locator, label: string) => {
        const result = await target.evaluate((el) => {
          const style = getComputedStyle(el)
          const outlineExtent = style.outlineStyle !== "none"
            ? parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
            : 0
          let ringExtent = 0
          if (style.boxShadow && style.boxShadow !== "none") {
            const matches = [...style.boxShadow.matchAll(/(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+([\d.]+)px/g)]
            for (const m of matches) {
              if (parseFloat(m[1]!) === 0 && parseFloat(m[2]!) === 0 && parseFloat(m[3]!) === 0) {
                ringExtent = Math.max(ringExtent, parseFloat(m[4]!))
              }
            }
          }
          const pad = Math.max(outlineExtent, ringExtent)
          const rect = el.getBoundingClientRect()
          const top = rect.top - pad
          const bottom = rect.bottom + pad
          const clippedBy: string[] = []
          for (let parent = el.parentElement; parent; parent = parent.parentElement) {
            const pStyle = getComputedStyle(parent)
            if (pStyle.overflowY !== "visible") {
              const pRect = parent.getBoundingClientRect()
              if (top < pRect.top + parent.clientTop - 0.5) {
                clippedBy.push(`top:${Math.round(top)}<${Math.round(pRect.top + parent.clientTop)} (${parent.tagName}.${parent.className.slice(0, 40)})`)
              }
              if (bottom > pRect.bottom - parent.clientTop + 0.5) {
                clippedBy.push(`bottom:${Math.round(bottom)}>${Math.round(pRect.bottom)} (${parent.tagName})`)
              }
            }
          }
          return { pad, outlineExtent, ringExtent, top, clippedBy }
        })
        expect.soft(result.pad, `${size} ${label} has ring or outline`).toBeGreaterThan(0)
        expect.soft(result.clippedBy, `${size} ${label} clipped`).toEqual([])
      }

      // 1. Choice tile focus + ring-4 on answered
      await openBoard(page, viewport, "solo", {
        type: "choice",
        question: "Welche Stadt?",
        answers: ["Bern", "Basel", "Genf", "Zürich"],
      })
      const firstTile = page.getByTestId("solo-choice-tile-0").getByRole("button")
      await page.keyboard.press("Tab")
      await expect(firstTile).toBeFocused()
      await checkBoxPaintNotClipped(firstTile, "choice focus")
      await page.route(checkAnswerUrl, (route) => route.fulfill({ json: { correct: true, points: 100 } }))
      await firstTile.click()
      await expect(firstTile).toBeDisabled()
      await checkBoxPaintNotClipped(firstTile, "choice selected ring-4")

      // 2. Slider focus + feedback ring-2
      await openBoard(page, viewport, "solo", {
        type: "slider",
        question: "Wie viele?",
        min: 0,
        max: 100,
      })
      const sliderInput = page.getByTestId("solo-slider-input")
      await sliderInput.focus()
      await checkBoxPaintNotClipped(sliderInput, "slider focus")
      await page.route(checkAnswerUrl, (route) => route.fulfill({ json: { correct: true, points: 100 } }))
      await page.getByTestId("solo-slider-submit").click()
      const sliderDisplay = page.getByTestId("slider-value-display")
      await expect(sliderDisplay).toHaveClass(/ring-2/)
      await checkBoxPaintNotClipped(sliderDisplay, "slider feedback ring-2")

      // 3. TypeAnswer focus + feedback ring-2
      await openBoard(page, viewport, "solo", {
        type: "type-answer",
        question: "Wie heisst der höchste Berg der Schweiz?",
      })
      const typeInput = page.getByTestId("solo-type-answer-input")
      await typeInput.focus()
      await checkBoxPaintNotClipped(typeInput, "type-answer focus")
      await typeInput.fill("Dufourspitze")
      await page.route(checkAnswerUrl, (route) => route.fulfill({ json: { correct: true, points: 100 } }))
      await page.getByTestId("solo-type-answer-submit").click()
      await expect(typeInput).toHaveClass(/ring-2/)
      await expect(typeInput).toBeDisabled()
      await checkBoxPaintNotClipped(typeInput, "type-answer feedback ring-2")

      // 4. Mathematik focus
      await openBoard(page, viewport, "solo", {
        type: "mathematik",
        question: "Wie viel ist 6 * 7?",
      })
      const mathInput = page.getByTestId("mathematik-input")
      await mathInput.focus()
      await checkBoxPaintNotClipped(mathInput, "mathematik focus")
    })
  }

  for (const viewport of [{ width: 360, height: 640 }, { width: 360, height: 560 }]) {
    const size = `${viewport.width}x${viewport.height}`

    test(`P2 overflowing solo board shows a scroll hint until scrolled to the bottom at ${size}`, async ({ page }) => {
      await openBoard(page, viewport, "solo", {
        question: "Ordne die Hauptstädte zu.",
        type: "matching",
        leftItems: Array.from({ length: 10 }, (_, i) => ({
          label: `Land ${i + 1}`,
          options: ["Bern", "Berlin", "Wien", "Paris"],
        })),
      })
      const hint = page.getByTestId("stage-scroll-hint")
      await expect(hint).toBeVisible()
      await expect(page.getByTestId("solo-slot-submit")).toBeVisible()
      const last = page.getByTestId("solo-slot-select-9")
      await last.scrollIntoViewIfNeeded()
      await expect(hint).toBeHidden()
      expect(await hiddenEdges(last)).toEqual([])
    })
  }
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
        const tiles = status === "SHOW_QUESTION" ? [page.getByRole("timer")] : LONG_ANSWERS.map((answer) => page.getByText(answer, { exact: true }).locator("xpath=ancestor::*[contains(@class, 'rounded-theme')][1]"))
        await expect(tiles.at(-1)!).toBeVisible()
        await shoot(page, `r93j-frage-${length}-${status}-${size}`)
        for (const part of [heading, ...tiles]) expect.soft(await hiddenEdges(part), status).toEqual([])
        expect.soft(await tooSmall(page), status).toEqual([])
        expect.soft(await cutOff(heading), status).toBe(0)
        titles.push(await heading.evaluate((el) => getComputedStyle(el).fontSize))
        if (status === "SHOW_RESPONSES") {
          const bar = await box(page.getByTestId("distribution-bar-2"))
          expect.soft(bar.height).toBeGreaterThan(8)
          expect.soft((await box(tiles[0]!)).y - bar.bottom).toBeGreaterThanOrEqual(8)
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
          : question.answers.map((answer) => page.getByText(answer, { exact: true }).locator("xpath=ancestor::*[contains(@class, 'rounded-theme')][1]"))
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
  test(`a low beamer keeps long answers in view below hard line breaks at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    for (const count of [6, 8, 9, 12]) {
      const question = Array.from({ length: count }, (_, i) => `Zeile ${i + 1} im Lied`).join("\\\n") + " stimmt?"
      for (const [status, data] of [
        ["SELECT_ANSWER", { ...choiceQuestion, question, answers: LONG_ANSWERS }],
        ["SHOW_RESPONSES", { type: "choice", question, answers: LONG_ANSWERS, responses: { 0: 6, 1: 4, 2: 13, 3: 1 }, solutions: [2] }],
      ] as const) {
        const step = `${count} ${status}`
        await openStage(page, viewport, { status, beamer: true, data })
        const tiles = LONG_ANSWERS.map((answer) => page.getByText(answer, { exact: true }).locator("xpath=ancestor::*[contains(@class, 'rounded-theme')][1]"))
        await expect(tiles[3]!).toBeVisible()
        await shoot(page, `r94e-${count}-zeilen-${status}-${viewport.width}x${viewport.height}`)
        const heading = page.getByRole("heading")
        const parts = status === "SHOW_RESPONSES" ? [heading, ...tiles, page.getByTestId("distribution-bar-2")] : [heading, ...tiles]
        for (const part of parts) expect.soft(await hiddenEdges(part), step).toEqual([])
        expect.soft(await cutOff(heading), step).toBe(0)
        expect.soft(await tooSmall(page), step).toEqual([])
      }
    }
  })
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
          const top = screen === "host" ? (await box(page.getByTestId("presenter-toolbar"))).bottom : 0
          const [image, first] = [await box(picture), await box(tiles.first())]
          expect(image.height).toBeGreaterThanOrEqual((viewport.height - top) * 0.4)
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
          expect(Math.abs(first.x - (await box(page.getByRole("timer"))).x)).toBeLessThanOrEqual(2)
        }
        for (const tile of await tiles.all()) {
          const painted = await tile.evaluate((el) => {
            const text = document.createRange()
            text.selectNodeContents(el.querySelector(":scope > p")!)
            const probe = el.appendChild(document.createElement("i"))
            probe.style.color = "var(--ink)"
            const ink = getComputedStyle(probe).color
            probe.remove()
            const { borderTopWidth, borderTopColor } = getComputedStyle(el)
            return {
              size: parseFloat(getComputedStyle(el.querySelector(":scope > p")!).fontSize),
              shape: el.querySelector("svg")!.getBoundingClientRect().width,
              edge: borderTopWidth, inkEdge: borderTopColor === ink,
              text: text.getBoundingClientRect().toJSON() as DOMRect,
            }
          })
          expect.soft(painted.size).toBeGreaterThanOrEqual(stagePx(px, viewport) - 0.5)
          expect.soft(painted.shape).toBeCloseTo(viewport.width * 0.0285, 0)
          expect.soft([painted.edge, painted.inkEdge]).toEqual(["2px", true])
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

    test(`the ${screen} ring shows the time gone and the time left at ${size}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" })
      const timer = page.getByRole("timer")
      const number = timer.locator(".circular-timer-label")
      // Colours as painted: beside the ring, on the time gone and on the time left.
      const colours = async (elapsed: number, left: number) => {
        const { x, y, width } = await box(timer)
        const png = (await page.screenshot({ clip: { x, y, width, height: width } })).toString("base64")
        return page.evaluate(async ({ png, angles }) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
          const pen = new OffscreenCanvas(image.width, image.height).getContext("2d")!
          pen.drawImage(image, 0, 0)
          const at = (px: number, py: number) => `#${[...pen.getImageData(Math.round(px), Math.round(py), 1, 1).data.subarray(0, 3)]
            .map((value) => value.toString(16).padStart(2, "0")).join("")}`
          const middle = image.width / 2
          // The line runs along the middle of its 9 % of the width.
          const [gone, rest] = angles.map((degrees) => {
            const turn = degrees * Math.PI / 180
            return at(middle + Math.sin(turn) * image.width * 0.455, middle - Math.cos(turn) * image.width * 0.455)
          })
          return { ground: at(2, 2), gone: gone!, rest: rest! }
        }, { png, angles: [elapsed, left] })
      }
      // The colours of the clock are fixed: a stored secondary colour like its track must not hide the ring.
      for (const { oldBrowser, theme } of [
        { oldBrowser: false }, { oldBrowser: true }, { oldBrowser: false, theme: { colorSecondary: "#8AA4B0" } },
      ]) {
        await openStage(page, viewport, { status: "SELECT_ANSWER", ...stage, theme, data: { ...choiceQuestion, time: 40 } })
        await expect(timer).toBeVisible()
        await useAppFont(page)
        if (oldBrowser) await disableColorMix(page)
        const rings: string[] = []
        // The time left runs clockwise from the top: half a turn, and the last tenth.
        for (const [seconds, elapsed, left, minimum] of [[20, 270, 45, 2.4], [4, 200, 6, 2.7]] as const) {
          await receive(page, EVENTS.GAME.COOLDOWN, seconds)
          await expect.poll(async () => {
            const { gone, rest } = await colours(elapsed, left)
            return contrastRatio(rest, gone)
          }, { message: `ring at ${seconds} s`, timeout: 2000 }).toBeGreaterThanOrEqual(minimum)
          await shoot(page, `a012/zeitring-${screen}-${seconds}s-${size}${oldBrowser ? "-chrome100" : theme ? "-eigene-farbe" : ""}`)
          const { ground, gone, rest } = await colours(elapsed, left)
          expect(contrastRatio(gone, ground), `track at ${seconds} s`).toBeGreaterThanOrEqual(2)
          rings.push(rest)
          // The number says it for certain.
          const style = await number.evaluate((el) => {
            const { fontSize, color, opacity } = getComputedStyle(el)
            return { size: parseFloat(fontSize), opacity, color: `#${color.match(/\d+/g)!.slice(0, 3).map((value) => Number(value).toString(16).padStart(2, "0")).join("")}` }
          })
          expect(style.size).toBeGreaterThanOrEqual(stagePx(31, viewport))
          expect(style.opacity).toBe("1")
          expect(contrastRatio(style.color, ground)).toBeGreaterThanOrEqual(4.5)
          expect(await hiddenEdges(timer)).toEqual([])
          expect(await hiddenEdges(number)).toEqual([])
        }
        expect(rings[1]).not.toBe(rings[0])
      }
    })
  }

  test(`the beamer names the question between the clock and the answers at ${size}`, async ({ page }) => {
    const progress = page.getByText("Frage 1 von 6", { exact: true })
    const answered = page.getByText(deGame.hud.answers, { exact: true })
    for (const timeLimit of [undefined, false] as const) {
      await openStage(page, viewport, { status: "SELECT_ANSWER", beamer: true, data: { ...choiceQuestion, timeLimit } })
      await expect(answered).toBeVisible()
      await expect(page.getByRole("timer")).toHaveCount(timeLimit === false ? 0 : 1)
      await useAppFont(page)
      await shoot(page, `a012/zaehler${timeLimit === false ? "-ohne-zeitlimit" : ""}-${size}`)
      for (const part of [progress, answered.locator("..")]) expect(await hiddenEdges(part)).toEqual([])
      const [middle, right, tiles] = [await box(progress), await box(answered.locator("..")), await box(page.getByTestId("answer-btn-0").locator(".."))]
      expect(middle.right).toBeLessThan(right.x)
      // The count of the answers keeps its place at the right edge without a clock.
      expect(right.right).toBeGreaterThan(viewport.width * 0.8)
      if (timeLimit === false) continue
      expect((await box(page.getByRole("timer"))).right).toBeLessThan(middle.x)
      expect(Math.abs((middle.x + middle.right) / 2 - (tiles.x + tiles.right) / 2)).toBeLessThanOrEqual(2)
    }
    await openStage(page, viewport, { status: "SELECT_ANSWER", manager: true, data: choiceQuestion })
    await expect(answered).toBeVisible()
    await expect(progress).toHaveCount(0)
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
