// Browser checks for solo, practice, study and public results. No server.
// From packages/web run playwright test --config src/__tests__/e2e/playwright.config.ts soloPagesBounds
// Set SOLO_SHOTS_DIR to keep screenshots.
// Set SOLO_CONTRAST_WEBKIT=1 to run the contrast cases with WebKit.
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import game from "../../locales/de/game.json" with { type: "json" }
import joinCopy from "../../locales/de/join.json" with { type: "json" }
import common from "../../locales/de/common.json" with { type: "json" }
import errors from "../../locales/de/errors.json" with { type: "json" }
import results from "../../locales/de/results.json" with { type: "json" }
import frenchGame from "../../locales/fr/game.json" with { type: "json" }
import englishGame from "../../locales/en/game.json" with { type: "json" }
import spanishGame from "../../locales/es/game.json" with { type: "json" }
import italianGame from "../../locales/it/game.json" with { type: "json" }
import chineseGame from "../../locales/zh/game.json" with { type: "json" }
import frenchJoin from "../../locales/fr/join.json" with { type: "json" }
import englishJoin from "../../locales/en/join.json" with { type: "json" }
import spanishJoin from "../../locales/es/join.json" with { type: "json" }
import italianJoin from "../../locales/it/join.json" with { type: "json" }
import chineseJoin from "../../locales/zh/join.json" with { type: "json" }
import manager from "../../locales/de/manager.json" with { type: "json" }
import examples from "../../../../common/src/contracts/assignment-examples.json" with { type: "json" }
import { DEFAULT_THEME } from "../../../../common/src/types/theme"
import { measure } from "./fixtures/kontrast"
import { contrastRatio } from "../../features/manager/components/console/contrast"

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const ENTRY = "solo-pages-fixture"
const SOCKET = "solo-pages-socket"
const subject = "Winterlandschaften und Berufsbildungszusammenarbeit"
const fixture = { js: "", css: "" }
const assigned = examples.solo.errors.find(e => e.code === "assignment_open")!
const choice = { type: "choice", question: "Wie heisst die Hauptstadt von Frankreich?", answers: ["Paris", "Rom", "Bern", "Wien"], time: 60, cooldown: 1 }
const longQuestion = "Welche dieser Städte ist seit dem Mittelalter fast ohne Unterbruch die Hauptstadt von Frankreich und liegt an der Seine? ".repeat(2).trim()
const assignmentId = examples.get.request.params.id
const assignmentApi = `/api/assignment/${assignmentId}`
const assignmentPath = `/quizz/long/assignment/${assignmentId}`
const child = examples.login.success[0].body
const emojis = ["🐱", "🐶", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐨", "🐯", "🦁", "🐮"]
const study = [
  { ...choice, solutions: [0] },
  { type: "matching", question: "Ordne die Hauptstädte zu.", leftItems: [{ label: "Frankreich", options: ["Rom", "Paris"], correctIndex: 1 }] },
  { type: "fill-blank", question: "Ergänze den Satz.", segments: ["Der Himmel ist", "und klar."], slots: [{ options: ["grün", "blau"], correctIndex: 1 }] },
  { type: "wortarten", question: "Bestimme die Wortarten.", sentence: "Der Ball rollt.", tokens: ["Der", "Ball", "rollt"], disabledTokens: [0], solutions: [0, 1, 2], posSet: ["Artikel", "Nomen", "Verb"] },
  { type: "sequencing", question: "Was kommt zuerst?", items: [{ id: "b", label: "Ende" }, { id: "a", label: "Anfang" }], correctOrder: ["a", "b"] },
  { type: "drop-pin", question: "Wo ist der Kreis?", media: { type: "image", url: "/circle.svg" }, hotspots: [{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }], hotspotSpace: "image" },
  { type: "poll", question: "Welche Stadt gefällt dir besser?", answers: ["Paris", "Rom"] },
]

test.use({ contextOptions: { reducedMotion: "reduce" }, locale: "de-CH" })
if (process.env.SOLO_CONTRAST_WEBKIT) test.use({ browserName: "webkit" })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: join(SRC, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
    define: { __APP_VERSION__: JSON.stringify("test") },
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": SOCKET,
        "@razzoozle/web": SRC.slice(0, -1),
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
            import { io } from "socket.io-client"
            import { EVENTS } from "@razzoozle/common/constants"
            const noop = () => {}
            export let socketClient = { connected: true, emit: (...args) => window.emitted.push(args), on: noop, off: noop }
            export function connectFixture(role) {
              socketClient = io({ transports: ["polling"], auth: { role } })
              window.fixtureSocket = socketClient
              window.wire = []
              socketClient.onAny((event, data) => window.wire.push({ event, data }))
            }
            export const useSocket = () => ({ socket: socketClient, isConnected: true, connect: noop })
            export const useClockSync = noop
            export const getClientId = () => "local"
            export function useEvent(event, handler) {
              useEffect(() => {
                if (window.fixtureSocket) {
                  socketClient.on(event, handler)
                  return () => socketClient.off(event, handler)
                }
                if (event === EVENTS.RESULTS.SHARED_DATA && window.shared) handler(window.shared)
                if (event === EVENTS.RESULTS.SHARED_NOT_FOUND && window.sharedMissing) handler(window.sharedMissing)
                if (event === EVENTS.GAME.START_COOLDOWN) window.countdown = handler
              }, [event, handler])
            }
          `
          if (id !== `\0${ENTRY}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement as h, Fragment, useState } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
            import { Route as Study } from "@razzoozle/web/pages/quizz/$id/study"
            import { Route as Practice } from "@razzoozle/web/pages/quizz/$id/practice"
            import { Route as Solo } from "@razzoozle/web/pages/quizz/$id/solo"
            import { Route as Assignment } from "@razzoozle/web/pages/quizz/$id/assignment.$assignmentId"
            import { Route as Shared } from "@razzoozle/web/pages/r/$id"
            import { Route as Trophies } from "@razzoozle/web/pages/trophies/index"
            import Background from "@razzoozle/web/components/Background"
            import Toaster from "@razzoozle/web/components/Toaster"
            import toast from "react-hot-toast"
            import AnimatedErrorPage from "@razzoozle/web/components/AnimatedErrorPage"
            import { GameAudienceContext } from "@razzoozle/web/features/game/audience"
            import Start from "@razzoozle/web/features/game/components/states/Start"
            import Leaderboard from "@razzoozle/web/features/game/components/states/Leaderboard"
            import Podium from "@razzoozle/web/features/game/components/states/Podium"
            import RoundRecap from "@razzoozle/web/features/game/components/states/RoundRecap"
            import Result from "@razzoozle/web/features/game/components/states/Result"
            import ConfigSelectQuizz from "@razzoozle/web/features/manager/components/configurations/ConfigSelectQuizz"
            import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
            import { ActionFooterHostProvider, ActionFooterHostSlot } from "@razzoozle/web/features/manager/contexts/action-footer-host-context"
            import { MicroLessonViewer } from "@razzoozle/web/features/game/components/answers/MicroLessonViewer"
            import MediaInfoDialog from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/MediaInfoDialog"
            import ResultModalStats from "@razzoozle/web/features/manager/components/ResultModal/ResultModalStats"
            import { ResultModalProvider } from "@razzoozle/web/features/manager/contexts/result-modal-context"
            import Room from "@razzoozle/web/features/game/components/states/Room"
            import Wait from "@razzoozle/web/features/game/components/states/Wait"
            import FinishedScreen from "@razzoozle/web/features/game/components/solo/SoloFinishedScreen"
            import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
            import { applyTheme } from "@razzoozle/web/features/theme/apply"
            import { useThemeStore } from "@razzoozle/web/features/theme/store"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { EVENTS } from "@razzoozle/common/constants"
            import { connectFixture, useEvent } from "${SOCKET}"
            import { useManagerGameSession } from "@razzoozle/web/features/game/hooks/useManagerGameSession"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

            window.applyLightAnswerTheme = () => {
              const theme = { ...DEFAULT_THEME, answerTextColor: "#ffffff", answerColors: Array(4).fill("#142432") }
              useThemeStore.getState().setTheme(theme)
              applyTheme(theme)
            }

            const options = (subject) => h("div", { className: "console-shell mx-auto mt-10 max-w-3xl" },
              h(ConfigProvider, { data: { quizz: [{ id: "learn", subject }], results: [], submissions: [], experienceModesEnabled: "classic,pyramidclimb,deepseaescape,flowerbattle" } },
                h(ActionFooterHostProvider, { activeKey: "play", variant: "compact", strict: false },
                  h(ConfigSelectQuizz), h(ActionFooterHostSlot))))

            function LiveStage({ role, subject }) {
              const [gameId, setGameId] = useState(null)
              const { status: stageStatus, CurrentComponent, roundRecapProgress } = useManagerGameSession(undefined, { shownGameId: gameId })
              const [phoneStatus, setPhoneStatus] = useState(null)
              useEvent(EVENTS.GAME.STATUS, (status) => { if (role === "phone") setPhoneStatus(status) })
              useEvent(EVENTS.MANAGER.GAME_CREATED, (created) => {
                if (role !== "host") return
                useManagerStore.getState().setGameId(created.gameId)
                useManagerStore.getState().setStatus("SHOW_ROOM", { text: "game:waitingForPlayers", inviteCode: created.inviteCode })
                setGameId(created.gameId)
              })
              useEvent(EVENTS.DISPLAY.PAIR_SUCCESS, (paired) => {
                setGameId(paired.gameId)
              })
              if (role === "host" && !gameId) return options(subject)
              const status = role === "phone" ? phoneStatus : stageStatus
              return h("main", { className: "relative flex h-dvh flex-col px-4", style: { "--game-fg": "var(--color-field-ink)" }, "data-status": status?.name },
                role === "phone" && status?.name === "SHOW_RESULT"
                  ? h(Result, { audience: "player", data: status.data })
                  : role !== "phone" && CurrentComponent && ["SHOW_ROOM", "SHOW_ROUND_RECAP", "SHOW_LEADERBOARD", "FINISHED"].includes(status?.name)
                    ? h(CurrentComponent, { data: status.data, controls: role === "host", progress: roundRecapProgress })
                    : status?.name)
            }

            window.renderPage = async ({ path, subject, colorPrimary, language, liveRole }) => {
              window.emitted = []
              document.documentElement.lang = language
              await i18n.changeLanguage(language)
              const host = ["/host-wait", "/podium-recap", "/round-recap", "/display-recap", "/phone-recap"].includes(path) || path.startsWith("/display-lobby-")
              await loadRouteTranslations(host ? "/party/manager/fixture" : path)
              if (liveRole) {
                await loadRouteTranslations("/party/manager/fixture")
                connectFixture(liveRole)
              }
              if (colorPrimary) {
                const theme = { ...DEFAULT_THEME, appTitle: "Schule West", colorPrimary }
                useThemeStore.getState().setTheme(theme)
                applyTheme(theme)
              }
              const players = ["Lena", "Anna", "Lukas"].map((username, i) => ({ username, points: 900 - i * 100, rank: i + 1 }))
              const superlatives = [{ key: "fastest_finger", winnerName: "Lena", winnerAvatar: "dicebear:people:lena", value: 604 }]
              const lobbyPlayers = Array.from({ length: Number(path.split("-").at(-1)) || 0 }, (_, i) => ({
                id: "position-" + i,
                username: ["Lena", "Ada", "Nora", "Ben", "Lukas", "Mia", "Ella", "Noah", "Emil", "Sofia", "Ali", "Fatima", "Tim", "Lea", "Jan", "Anna", "Sami", "Aylin", "Nina", "Lin", "Tom", "Lina", "Sarah", "Max", "Yuna", "Leo", "Iman", "Lara"][i],
                avatar: "dicebear:" + ["people", "fun", "thumbs", "bottts"][i % 4] + ":child-" + i,
                teamId: null,
              }))
              if (path === "/host-wait") useManagerStore.setState({ players: [{ id: "lena", username: "Lena", teamId: "red" }] })
              if (path === "/r/shared" || path === "/r/recap") window.shared = {
                id: path.slice(3), subject, players, date: "2026-12-25",
                recap: path === "/r/recap" ? { superlatives } : undefined,
              }
              window.sharedMissing = path === "/r/missing" ? "missing" : null
              if (path === "/brand") useThemeStore.setState(({ theme }) => ({ theme: { ...theme, appTitle: subject } }))
              const stage = (component, data, props) => h("div", {
                className: "flex min-h-dvh flex-col px-4", style: { "--game-fg": "var(--color-field-ink)" },
              }, h(component, { data, ...props }))
              const fullRanking = Array.from({ length: 16 }, (_, index) => ({
                id: String(index), username: "Rang " + (index + 1), points: 1600 - index * 100, streak: 0,
              }))
              const rankingStage = (component, data, audience = "display", props) => h("div", { className: "h-dvh overflow-hidden" },
                h("div", { className: "flex h-full flex-col px-4 pt-20 pb-4", style: { "--game-fg": "var(--color-field-ink)" } },
                  h(GameAudienceContext.Provider, { value: audience }, h(component, { data, ...props }))))
              const screens = {
                "/brand": h(Background, { field: "cream", scrollable: true }),
                "/404": h(AnimatedErrorPage, { variant: "notFound" }),
                "/start": stage(Start, { subject, time: 5 }),
                "/podium": stage(Podium, { subject, top: players }, { stickers: Boolean(colorPrimary) }),
                "/leaderboard": rankingStage(Leaderboard, { oldLeaderboard: fullRanking, leaderboard: fullRanking }),
                "/podium-ranking": rankingStage(Podium, { subject, top: fullRanking, endScreen: "full" }),
                "/podium-recap": rankingStage(Podium, { subject, top: players, recap: { superlatives } }, "presenter"),
                "/round-recap": rankingStage(RoundRecap, { roundRecap: superlatives }, "presenter"),
                "/display-recap": rankingStage(RoundRecap, { roundRecap: superlatives }, "display", { controls: false }),
                "/phone-recap": stage(Result, { correct: true, points: 900, myPoints: 900, rank: 1, streak: 1, roundRecap: superlatives }, { audience: "player" }),
                "/manager/play": liveRole ? h(LiveStage, { role: liveRole, subject }) : options(subject),
                "/lesson": stage(MicroLessonViewer, undefined, { slides: [{
                  id: "one", title: language === "fr" ? "Compter jusqu’à six" : "Bis sechs zählen", type: "text",
                  content: language === "fr" ? "Compte jusqu’à **six**.\\n1. **Un**\\n- **Deux**" : "Zähle bis **sechs**.\\n1. **Eins**\\n- **Zwei**",
                }] }),
                "/manager/config/media": h(MediaInfoDialog, { open: true, item: {
                  id: "photo", filename: "illustration.svg", url: "/circle.svg",
                  category: "generated", source: "upload", type: "image", size: 2048, uploadedAt: "2026-01-01T00:00:00Z",
                } }),
                "/manager/config/results": h("div", { className: "console-shell mx-auto mt-10 max-w-3xl" },
                  h(ResultModalProvider, { onClose: () => {}, result: { players, questions: [{
                    type: "choice", answers: ["Paris", "Bern"], solutions: [0],
                    playerAnswers: [{ playerName: "Lena", answerId: 0, responseMs: 604 }],
                  }] } }, h(ResultModalStats))),
                "/wait": stage(Wait, { text: "game:waitingForPlayers" }),
                "/host-wait": stage(Room, { text: "game:waitingForPlayers", inviteCode: "123456" }),
                "/finished": h(FinishedScreen, {
                  subject, totalPoints: 900, playerName: "Lena", onReplay: () => {},
                  leaderboard: players.map(p => ({ playerName: p.username, score: p.points, answeredAt: "2026-12-25" })),
                }),
              }
              if (path.startsWith("/display-lobby-")) {
                screens[path] = rankingStage(Room, { text: "game:waitingForPlayers", inviteCode: "123456", lobbyPlayers }, "display", { controls: false })
              }
              const root = createRootRoute()
              const route = (value, path) => value.update({ id: path, path, getParentRoute: () => root })
              const routeTree = root.addChildren([
                createRoute({ getParentRoute: () => root, path: "/", component: () => screens[path] ?? h(Background, { field: "cream" }) }),
                route(Study, "/quizz/$id/study"), route(Practice, "/quizz/$id/practice"),
                route(Solo, "/quizz/$id/solo"), route(Shared, "/r/$id"), route(Trophies, "/trophies"),
                route(Assignment, "/quizz/$id/assignment/$assignmentId"),
              ])
              const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [screens[path] ? "/" : path] }) })
              createRoot(document.getElementById("root")).render(h(Fragment, null, h(RouterProvider, { router }), h(Toaster)))
            }
            // Same notice as socket-context.tsx.
            window.loseConnection = () => toast.loading(i18n.t("join:connection.lost"))
          `
        },
      },
    ],
    build: {
      write: false, assetsInlineLimit: Infinity, target: "esnext",
      rolldownOptions: { input: ENTRY, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected one bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

test("an editor preview skips the name and returns to the editor without ranking", async ({ page }) => {
  const scoreRequests: string[] = []
  page.on("request", request => {
    if (request.url().endsWith("/solo-score")) scoreRequests.push(request.url())
  })
  await open(page, "/quizz/learn/solo?preview=true")
  await expect(page.getByRole("textbox")).toHaveCount(0)
  await page.getByTestId("solo-choice-tile-0").click()
  await page.getByRole("button", { name: game.solo.finish }).click()
  const back = page.getByRole("link", { name: game.solo.returnToEditor })
  await expect(page.getByTestId("solo-finished-leaderboard")).toHaveCount(0)
  for (const [width, height] of [[375, 667], [390, 844], [440, 956]]) {
    await page.setViewportSize({ width, height })
    await expect(back).toBeInViewport({ ratio: 1 })
  }
  expect(scoreRequests).toEqual([])

  // A directly opened tab with navigation history cannot close itself.
  await page.evaluate(() => history.pushState(null, "", "/preview-history"))
  await back.click()
  await expect(page).toHaveURL("https://solo-fixture.invalid/manager/quizz/learn")
})

test("practice links from an unlocked solo start and result, without showing points", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await open(page, "/quizz/learn/solo")
  const practice = page.getByRole("button", { name: "Üben", exact: true })
  await expect(practice).toBeVisible()
  if (process.env.SOLO_SHOTS_DIR) {
    for (const [width, height] of [[390, 844], [1366, 768]]) {
      await page.setViewportSize({ width, height })
      await page.screenshot({ path: join(process.env.SOLO_SHOTS_DIR, `solo-start-${width}.png`), animations: "disabled" })
    }
  }
  await page.getByRole("textbox").fill("Lena")
  await page.getByRole("button", { name: game.startGame }).click()
  await page.getByTestId("solo-choice-tile-1").click()
  await page.getByRole("button", { name: game.solo.finish }).click()
  await expect(practice).toBeEnabled()
  await practice.click()
  await expect(page.getByText(game.practice.banner)).toBeVisible()
  await page.getByRole("textbox").fill("Lena")
  await page.getByRole("button", { name: game.startGame }).click()
  await page.getByTestId("solo-choice-tile-1").click()
  await page.getByRole("button", { name: game.solo.finish }).click()
  await expect(page.getByTestId("practice-finished")).toBeVisible()
  await expect(page.getByTestId("practice-score")).toHaveCount(0)

  await open(page, "/quizz/locked/solo")
  await expect(page.getByRole("textbox")).toBeVisible()
  await expect(practice).toHaveCount(0)
})

async function checkAssignmentNotice(page: Page, name: string) {
  const message = page.getByRole("alert")
  await expect(message).toHaveText(errors.assignments.assignment_open)
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [440, 956], [1366, 768]]) {
    await page.setViewportSize({ width, height })
    await checkVisible(message)
    await expect(message).toBeInViewport({ ratio: 1 })
    await shoot(page, name)
  }
}

for (const mode of ["solo", "practice", "study"]) {
  test(`${mode} explains an open assignment on entry`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await open(page, `/quizz/assigned/${mode}`)
    await checkAssignmentNotice(page, `${mode}-assigned`)
    await expect(page.getByRole("button", { name: common.home })).toBeVisible()
  })
}

test("study hides solutions if an assignment opens during review", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await open(page, "/quizz/demo/study")
  // The page may still be loading: the lock has to answer the check behind "next", not the first load.
  await expect(page.getByTestId("study-question")).toContainText(study[0].question)
  await page.route("**/study", route => route.fulfill(assigned), { times: 1 })
  await page.getByTestId("study-next").click()
  await expect(page.getByRole("alert")).toHaveText(errors.assignments.assignment_open)
  await expect(page.getByTestId("study-page")).toBeHidden()
  await page.getByRole("button", { name: game.study.checkAgain }).click()
  await expect(page.getByTestId("study-question")).toContainText(study[1].question)
})

for (const mode of ["solo", "practice"]) {
  test(`${mode} keeps the question without scoring when an assignment opens`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await open(page, `/quizz/demo/${mode}`)
    await page.getByRole("textbox").fill("Lena")
    await page.getByRole("button", { name: game.startGame }).click()
    const answer = page.getByTestId("solo-choice-tile-0").getByRole("button")
    const next = page.getByRole("button", { name: game.solo.next, exact: true })
    await answer.click()
    await next.click()
    await expect(page.getByText("2 / 2")).toBeVisible()
    await expect(answer).toBeEnabled()
    await page.route("**/check-answer", route => route.fulfill(assigned))
    await answer.click()
    await checkAssignmentNotice(page, `${mode}-interrupted`)
    await expect(page.getByTestId("question-text")).toContainText(choice.question)
    await expect(answer).toBeDisabled()
    await expect(page.getByTestId("solo-score-toast")).toBeHidden()
    await expect(page.getByRole("button", { name: game.solo.finish })).toBeHidden()
    const key = mode === "practice" ? "razzoozle_solo_progress:practice" : "razzoozle_solo_progress"
    const progress = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)!), key)
    expect(progress).toMatchObject({ currentIndex: 1, answers: [{ correct: true }], totalPoints: 100, streak: 1 })
  })

  test(`${mode} keeps the result when an assignment opens before submission`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await open(page, `/quizz/learn/${mode}`)
    await page.getByRole("textbox").fill("Lena")
    await page.getByRole("button", { name: game.startGame }).click()
    await page.getByTestId("solo-choice-tile-0").click()
    await page.route(`**/${mode}-score`, route => route.fulfill(assigned))
    await page.getByRole("button", { name: game.solo.finish }).click()
    await expect(page.getByRole("alert")).toContainText(errors.assignments.assignment_open)
    await expect(page.getByTestId(mode === "solo" ? "solo-finished-recap" : "practice-finished")).toBeVisible()
  })
}

const reviewed = [
  ...study.map(question => ({ time: 20, cooldown: 5, ...question })),
  { type: "slider", question: "Wie hoch ist der Säntis?", min: 0, max: 5000, correct: 2502, unit: "m", time: 20, cooldown: 5 },
]
const reviewAnswers = [
  { answer: { answerId: 1 }, correct: false, points: 0 },
  { answer: { answerText: "[1]" }, correct: true, points: 1000 },
  { answer: { answerText: "[0]" }, correct: false, points: 0 },
  { answer: { answerText: '["","Nomen","Nomen"]' }, correct: false, points: 500 },
  { answer: { answerText: '["a","b"]' }, correct: true, points: 1000 },
  { answer: { answerText: '{"x":0.9,"y":0.2}' }, correct: false, points: 0 },
  { answer: { answerId: 0 }, correct: null, points: null },
  { answer: {}, correct: false, points: 0 },
].map((answer, questionIndex) => ({ questionIndex, ...answer }))

for (const [width, height] of [[320, 568], [375, 667], [390, 844], [440, 956], [768, 1024], [1366, 768]]) {
  test(`a child works through an assignment at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(90_000)
    const text = game.assignments
    const failures = errors.assignments
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.setViewportSize({ width, height })
    await open(page, assignmentPath)
    const button = (name: string) => page.getByRole("button", { name, exact: true })
    const step = async (name: string) => {
      // Only the content scrolls, never the page around it.
      expect(await page.evaluate(() => {
        const { scrollWidth, scrollHeight } = document.documentElement
        return { wide: scrollWidth > innerWidth, tall: scrollHeight > innerHeight }
      }), name).toEqual({ wide: false, tall: false })
      for (const control of await page.getByRole("button").filter({ visible: true }).all()) {
        // Not the bounding box: a dialog is still scaling in.
        expect(await control.evaluate((el: HTMLElement) => el.offsetHeight), await control.textContent() ?? "").toBeGreaterThanOrEqual(44)
      }
      await shoot(page, `auftrag-${name}`)
    }
    const replies: Record<string, (object | null)[]> = {}
    const requests: { route: string; body: unknown }[] = []
    // null is a lost connection.
    await page.route(`**${assignmentApi}/*`, async route => {
      const name = route.request().url().split("/").at(-1)!
      requests.push({ route: name, body: route.request().postDataJSON() })
      if (name === "logout") return route.fulfill({ status: 204 })
      const reply = replies[name]?.shift()
      return reply ? route.fulfill(reply) : route.abort()
    })
    const refusal = (name: "login", code: string) => {
      const { status, body } = examples[name].errors.find(error => error.code === code)!
      return { status, json: body }
    }
    const deadline = Date.now() + 9 * 60_000
    const session = { ...child, deadline }

    // Sign in. The names come in alphabetical order.
    await expect(page.getByRole("option").first()).toContainText("Änna Berger")
    await expect(button(text.login)).toBeDisabled()
    await step("1-anmelden")
    await page.getByText(text.nameMissing).click()
    await expect(page.getByText(text.nameMissingHint)).toBeVisible()
    await page.getByText(text.nameMissing).click()
    await chooseName(page, "Mia Keller")
    await expect(page.locator("#emoji-pin-1")).toBeFocused()
    await enterPin(page)
    replies.login = [refusal("login", "invalid"), refusal("login", "locked"), { json: session }]
    await button(text.login).click()
    await expect(page.getByRole("alert")).toHaveText(failures.invalid)
    await step("2-falsche-pin")
    await button(text.login).click()
    await expect(page.getByRole("alert")).toContainText("Warte 58 Sekunden")
    await step("3-gesperrt")
    await button(text.login).click()

    // Overview with one way on.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hallo Mia Keller")
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
    await expect(page.getByText("Versuch 1 von 2")).toBeVisible()
    await expect(page.getByText(text.reviewAfterDeadline)).toBeInViewport({ ratio: 1 })
    await expect(button(text.start)).toBeInViewport({ ratio: 1 })
    await step("4-uebersicht")
    replies.attempt = [{ json: { ...examples.attempt.success[0].body, questions: [choice, { type: "matching", question: "Ordne die Hauptstädte zu.", leftItems: [
      { label: "Frankreich", options: ["Rom", "Paris"], correctIndex: 0 }, { label: "Italien", options: ["Rom", "Paris"], correctIndex: 0 },
    ], time: 60, cooldown: 1 }] } }]
    await button(text.start).click()

    // A lost connection keeps the answer. The retry shows the stored verdict.
    const tile = page.getByTestId("solo-choice-tile-0").getByRole("button")
    await expect(tile).toBeEnabled()
    await expect(page.getByText(/^Abgabe bis \d\d:\d\d$/)).toBeVisible()
    await checkVisible(button(text.logout))
    await step("5-frage")
    await tile.click()
    await expect(page.getByText(failures.answerNotSent)).toBeVisible()
    await expect(page.getByTestId("solo-choice-tile-1").getByRole("button")).toBeDisabled()
    await step("6-nicht-gesendet")
    replies.answer = [{ json: examples.answer.success[1].body }]
    await button(text.retrySending).click()
    await expect(page.getByTestId("solo-score-toast")).toBeVisible()
    await checkVisible(button(game.solo.next))
    await step("7-urteil")

    // Signing out in the middle asks first.
    await button(text.logout).click()
    await expect(page.getByRole("alertdialog")).toContainText("Bestätigte Antworten sind gespeichert.")
    await step("8-rueckfrage")
    await button(text.keepPlaying).click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await button(game.solo.next).click()

    await page.getByTestId("solo-slot-select-0").selectOption({ label: "Paris" })
    await page.getByTestId("solo-slot-select-1").selectOption({ label: "Paris" })
    replies.answer = [{ json: { questionIndex: 1, correct: false, points: 500, stored: false } }]
    await page.getByTestId("solo-slot-submit").click()
    await expect(page.getByTestId("solo-score-toast")).toContainText(game.partlyCorrect)
    await step("9-teilweise")
    await button(game.solo.finishAssignment).click()

    // The attempt waits until it is handed in.
    await expect(page.getByRole("alert")).toHaveText(failures.notSubmitted)
    await step("10-nicht-abgegeben")
    const outcome = { ...examples.submit.success[0].body.outcome, score: 1500, maxScore: 2000, scoredCount: 2, partialCount: 1 }
    replies.submit = [{ json: { ...examples.submit.success[0].body, outcome } }]
    await button(text.retrySending).click()
    await expect(page.getByText("1 von 2 richtig · 75 %")).toBeVisible()
    await expect(page.getByText("1 · Teilweise richtig", { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.getByText("Noch 1 Versuch")).toBeVisible()
    await expect(page.getByText(text.reviewAfterDeadline)).toBeInViewport({ ratio: 1 })
    await expect(button(text.done)).toBeInViewport({ ratio: 1 })
    await step("11-ergebnis")
    expect(requests.filter(({ route }) => route === "answer").map(({ body }) => body)).toEqual([
      { attemptId: 19, questionIndex: 0, answerId: 0 }, { attemptId: 19, questionIndex: 0, answerId: 0 },
      { attemptId: 19, questionIndex: 1, answerText: "[1,1]" },
    ])

    // The next child at the same device finds nothing of the first.
    await button(text.done).click()
    await expect(page.getByText(text.loggedOut)).toBeVisible()
    await step("12-abgemeldet")
    expect(requests.at(-1)!.route).toBe("logout")
    await button(text.login).click()
    await expect(button(text.login)).toBeDisabled()
    await expect(page.locator("#emoji-pin-1")).toHaveText("·")
    await chooseName(page, "Ben Kunz")
    await enterPin(page)
    const ended = {
      ...examples.session.success[2].body, student: { studentId: 3, displayName: "Ben Kunz" },
      outcomes: [{ ...outcome, attemptId: 30, endedByDeadline: true }],
      review: { questions: reviewed, answers: reviewAnswers },
    }
    replies.login = [{ json: { ...examples.login.success[2].body, ...ended } }]
    replies.session = [{ json: ended }]
    await button(text.login).click()
    await expect(page.getByText(text.deadlineAnswersCount)).toBeVisible()
    await expect(page.getByText("Dein bestes Ergebnis: 1 von 2 richtig · 75 %")).toBeVisible()
    await expect(page.getByText("1 · Teilweise richtig", { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.getByText("Mia")).toHaveCount(0)
    await step("13-geschlossen")

    await button(text.showReview).click()
    const cards = page.getByTestId("assignment-review").getByRole("listitem")
    await expect(cards).toHaveCount(reviewed.length)
    await expect(cards.nth(0)).toContainText("Deine Antwort: RomRichtig ist: Paris")
    await expect(cards.nth(5).getByTestId("drop-pin-reveal-pin")).toBeVisible()
    await expect(cards.nth(7)).toContainText(`${game.reveal.noAnswer}Richtig ist: 2502 m`)
    await checkVisible(button(text.back))
    await step("14-loesungen")
    await cards.nth(5).scrollIntoViewIfNeeded()
    await step("15-loesungen-bild")
    await button(text.back).click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hallo Ben Kunz")

    const stored = await page.evaluate(() => [sessionStorage, localStorage].flatMap(storage =>
      Array.from({ length: storage.length }, (_, i) => `${storage.key(i)}=${storage.getItem(storage.key(i)!)}`)).join("\n"))
    for (const trace of ["razzoozle_solo", "assignment", child.token, "Mia", "Ben", "Paris"]) expect(stored).not.toContain(trace)
  })
}

test("an assignment closes in the middle and shows what counts", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, assignmentPath)
  await startAssignment(page)
  const tile = page.getByTestId("solo-choice-tile-0").getByRole("button")
  const refused = (code: string) => {
    const { status, body } = examples.answer.errors.find(error => error.code === code)!
    return { status, json: body }
  }
  await page.route("**/answer", route => route.fulfill(refused("login_required")), { times: 1 })
  await tile.click()
  await expect(page.getByRole("alert")).toHaveText(errors.assignments.login_required)
  await shoot(page, "auftrag-16-neu-anmelden")

  // The same child lands on the open question again.
  await page.route("**/login", route => route.fulfill({ json: {
    ...child, canStart: false, open: { ...examples.attempt.success[0].body, questions: [choice, choice], answers: [{ questionIndex: 0, correct: true, points: 1000 }] },
  } }), { times: 1 })
  await chooseName(page, "Mia Keller")
  await enterPin(page)
  await page.getByRole("button", { name: game.assignments.login }).click()
  await expect(page.getByText("2 / 2")).toBeVisible()
  await expect(tile).toBeEnabled()
  await page.route("**/answer", route => route.fulfill(refused("assignment_closed")), { times: 1 })
  await tile.click()
  await expect(page.getByRole("alert")).toHaveText(errors.assignments.assignment_closed)
  await shoot(page, "auftrag-17-frist")
  await page.route("**/session", route => route.fulfill({ json: examples.session.success[2].body }), { times: 1 })
  await page.getByRole("button", { name: game.assignments.overview }).click()
  await expect(page.getByText(game.assignments.deadlineAnswersCount)).toBeVisible()
  await expect(page.getByRole("button", { name: game.assignments.showReview })).toBeVisible()
})

test("a child can work through an assignment with the keyboard alone", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, assignmentPath)
  const press = async (...keys: string[]) => { for (const key of keys) await page.keyboard.press(key) }
  const tabTo = async (target: Locator) => {
    for (let i = 0; i < 12 && !(await target.evaluate(el => el === document.activeElement)); i += 1) await press("Tab")
    await expect(target).toBeFocused()
  }
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await tabTo(page.getByRole("textbox", { name: joinCopy.nameSelect.searchLabel }))
  await page.keyboard.type("Mia")
  await press("Tab", "Enter")
  await expect(page.locator("#emoji-pin-1")).toBeFocused()
  await press("Enter")
  for (let i = 0; i < 4; i += 1) await press("Enter")
  await tabTo(button(game.assignments.login))
  await press("Enter")

  await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
  await tabTo(button(game.assignments.start))
  await press("Enter")
  await expect(page.getByTestId("question-text")).toBeFocused()
  const tile = page.getByTestId("solo-choice-tile-0").getByRole("button")
  await expect(tile).toBeEnabled()
  await tabTo(tile)
  await press("Enter")
  await expect(page.getByTestId("solo-score-toast")).toBeVisible()
  await page.route("**/submit", route => route.fulfill({ json: examples.submit.success[0].body }))
  await tabTo(button(game.solo.finishAssignment))
  await press("Enter")
  // The whole result, so that it is read out at once.
  await expect(page.getByRole("status").filter({ hasText: game.assignments.submitted })).toBeFocused()
  await tabTo(button(game.assignments.done))
  await press("Enter")
  await expect(page.getByText(game.assignments.loggedOut)).toBeFocused()
  await tabTo(button(game.assignments.login))
})

test("the assignment header fits at 320 pixels in all six languages", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  for (const [language, copy, login] of [["de", game, joinCopy], ["en", englishGame, englishJoin], ["es", spanishGame, spanishJoin], ["fr", frenchGame, frenchJoin], ["it", italianGame, italianJoin], ["zh", chineseGame, chineseJoin]] as const) {
    await open(page, assignmentPath, undefined, language)
    await page.route("**/login", route => route.fulfill({ json: {
      ...child, deadline: Date.now() + 60_000, student: { studentId: 2, displayName: "Maximiliana Hohenstein-Freudenberger" },
    } }))
    await page.getByRole("option", { name: "Mia Keller" }).click()
    await page.locator("#emoji-pin-1").click()
    const symbols = page.getByRole("listbox", { name: login.emojiPin.pickerLabel }).getByRole("option")
    for (let i = 0; i < 4; i += 1) await symbols.nth(i).click()
    await page.getByRole("button", { name: copy.assignments.login }).click()
    await checkVisible(page.getByRole("button", { name: copy.assignments.logout }))
    await shoot(page, `auftrag-${language}-uebersicht`)
    await page.getByRole("button", { name: copy.assignments.start }).click()
    await expect(page.getByTestId("solo-choice-tile-0")).toBeVisible()
    await checkVisible(page.getByRole("button", { name: copy.assignments.logout }))
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    // The result toast starts 76 px below the top.
    const due = page.getByText(copy.assignments.dueAt.split("{{")[0].trim())
    await expect(due).toBeInViewport({ ratio: 1 })
    const { y, height } = (await due.boundingBox())!
    expect(height).toBeLessThanOrEqual(16)
    expect(y + height).toBeLessThanOrEqual(76)
    await shoot(page, `auftrag-${language}-frage`)
  }
})

test("study and practice labels fit at 320 pixels in all six languages", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  for (const [language, copy] of [["de", game], ["en", englishGame], ["es", spanishGame], ["fr", frenchGame], ["it", italianGame], ["zh", chineseGame]] as const) {
    await open(page, "/quizz/learn/solo", undefined, language)
    for (const label of [copy.study.badge, copy.practice.action]) {
      const button = page.getByRole("button", { name: label, exact: true })
      await expect(button).toBeInViewport()
      expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
  }
})

for (const count of [0, 6, 20, 28]) {
  test(`paired lobby fits ${count} children on the projector`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 })
    await open(page, `/display-lobby-${count}`)
    await expect(page.getByText(`${game.playersJoined}${count}`)).toBeVisible()
    const names = page.locator("[data-username]")
    await expect(names).toHaveCount(count)
    await expect(page.locator("[data-username] img")).toHaveCount(count)
    for (const name of await names.all()) await expect(name).toBeInViewport({ ratio: 1 })
    await expect(page.getByTestId(/^kick-btn-/)).toHaveCount(0)
    await expect(page.getByRole("button", { name: game.enlargeQr })).toHaveCount(0)
    await shoot(page, `beamer-warteraum-${count}-1920x1080`)
  })
}

test("round recap and advance controls on host, beamer and phone", async ({ page }) => {
  for (const [surface, path, width, height] of [
    ["host", "/round-recap", 1366, 768], ["beamer", "/display-recap", 1920, 1080],
    ["handy", "/phone-recap", 375, 667], ["handy", "/phone-recap", 390, 844], ["handy", "/phone-recap", 440, 956],
  ] as const) {
    await page.setViewportSize({ width, height })
    await open(page, path)
    await expect(page.getByText("Lena", { exact: true })).toBeInViewport()
    const pause = page.getByRole("button", { name: game.recap.pause })
    if (surface === "host") {
      await pause.click()
      await expect(page.getByRole("button", { name: game.recap.resume })).toBeInViewport()
      await expect(page.getByRole("button", { name: common.skip })).toBeInViewport()
    } else {
      await expect(pause).toHaveCount(0)
    }
    await shoot(page, `rueckblick-${surface}-${width}x${height}`)
  }
})

test("classic options apply round recap and explain the disabled world setting", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/manager/play")
  await page.getByTestId("quizz-row-learn").click()
  await page.getByTestId("play-options-btn").click()
  const recap = page.getByRole("switch", { name: manager.selectQuizz.roundRecap })
  await expect(recap).toHaveAttribute("aria-checked", "false")
  await recap.click()
  await expect(recap).toHaveAttribute("aria-checked", "true")
  await shoot(page, "spieloptionen-1366x768")
  const world = page.getByTestId("experience-mode-select")
  await world.selectOption("pyramid_climb")
  await expect(recap).toBeDisabled()
  await expect(page.getByText(manager.selectQuizz.roundRecapClassicOnly)).toBeVisible()
  await world.selectOption("classic")
  await page.getByTestId("play-options-apply-btn").click()
  await page.getByTestId("quizz-start-btn").click()
  expect(await page.evaluate(() => (window as unknown as { emitted: unknown[][] }).emitted)).toContainEqual([
    "game:create", { quizzId: "learn", selectedModes: { experienceMode: "classic", leaderboard: "top5", roundRecap: true } },
  ])
})

test("leaderboard option uses real dialog close, Escape, discard and apply flows", async ({ page }) => {
  const emitted = () => page.evaluate(() => (window as unknown as { emitted: unknown[][] }).emitted)
  const latestCreateModes = async () => {
    const calls = await emitted()
    const create = [...calls].reverse().find(([event]) => event === "game:create")
    return (create?.[1] as { selectedModes: Record<string, unknown> } | undefined)?.selectedModes
  }

  // Default without opening options sends "top5".
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/manager/play")
  await page.getByTestId("quizz-row-learn").click()
  await page.getByTestId("quizz-start-btn").click()
  expect(await latestCreateModes()).toEqual({ experienceMode: "classic", leaderboard: "top5" })

  // Layout, hiding on all three game worlds, real × / Escape -> discard -> "top5".
  await open(page, "/manager/play")
  await page.getByTestId("quizz-row-learn").click()
  await page.getByTestId("play-options-btn").click()
  const panel = page.getByTestId("play-options-panel")
  const discardPanel = page.getByTestId("play-options-discard-panel")
  const leaderboard = panel.getByTestId("leaderboard-select")
  const leaderboardLabel = panel.locator("#leaderboard-select-label")
  const endscreenLabel = panel.locator("#endscreen-select-label")
  const top5Radio = leaderboard.locator('input[value="top5"]')
  const allRadio = leaderboard.locator('input[value="all"]')

  await expect(leaderboard).toBeVisible()
  await expect(panel.locator("#leaderboard-select-label-desc")).toHaveCount(0)
  await expect(top5Radio).toBeChecked()
  await expect(allRadio).not.toBeChecked()
  expect((await leaderboardLabel.boundingBox())!.y).toBeLessThan((await endscreenLabel.boundingBox())!.y)
  expect(await panel.evaluate((el) => {
    const lb = el.querySelector("#leaderboard-select-label")
    const end = el.querySelector("#endscreen-select-label")
    return Boolean(lb && end && (lb.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING))
  })).toBe(true)
  await checkControlContrast(leaderboardLabel, "leaderboard-label")
  await checkControlContrast(leaderboard, "leaderboard-radios")

  const world = panel.getByTestId("experience-mode-select")
  for (const mode of ["pyramid_climb", "deep_sea_escape", "flower_battle"]) {
    await world.selectOption(mode)
    await expect(leaderboard).toHaveCount(0)
  }
  await world.selectOption("classic")
  await expect(leaderboard).toBeVisible()

  await allRadio.check()
  await expect(allRadio).toBeChecked()

  // Closing via the real Radix × button opens the discard confirmation.
  await panel.locator("[data-dialog-close-button]").click()
  await expect(discardPanel).toBeVisible()
  await expect(panel).toBeVisible()

  // Pressing Escape dismisses only the warning and preserves the "all" draft.
  await page.keyboard.press("Escape")
  await expect(discardPanel).toBeHidden()
  await expect(panel).toBeVisible()
  await expect(allRadio).toBeChecked()

  // Pressing Escape on the real options dialog opens the discard confirmation again.
  await page.keyboard.press("Escape")
  await expect(discardPanel).toBeVisible()

  await page.getByTestId("play-options-discard-btn").click()
  await expect(discardPanel).toBeHidden()
  await expect(panel).toBeHidden()
  await page.getByTestId("quizz-start-btn").click()
  expect(await latestCreateModes()).toEqual({ experienceMode: "classic", leaderboard: "top5" })

  // Discard resets reopening back to "top5"; Apply commits "all" for start and reopen.
  await open(page, "/manager/play")
  await page.getByTestId("quizz-row-learn").click()
  await page.getByTestId("play-options-btn").click()
  await allRadio.check()
  await page.keyboard.press("Escape")
  await expect(discardPanel).toBeVisible()
  await page.getByTestId("play-options-discard-btn").click()
  await expect(panel).toBeHidden()

  await page.getByTestId("play-options-btn").click()
  await expect(top5Radio).toBeChecked()
  await expect(allRadio).not.toBeChecked()
  await allRadio.check()
  await panel.getByTestId("play-options-apply-btn").click()
  await expect(panel).toBeHidden()

  await page.getByTestId("quizz-start-btn").click()
  expect(await latestCreateModes()).toEqual({ experienceMode: "classic", leaderboard: "all" })

  await page.getByTestId("play-options-btn").click()
  await expect(allRadio).toBeChecked()
  await expect(top5Radio).not.toBeChecked()

  // Responsive check at 1366x768, 1920x1080 and 390x844.
  for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await expect(leaderboard).toBeVisible()
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    for (const label of await leaderboard.locator("label").all()) {
      expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    await checkControlContrast(leaderboardLabel, `leaderboard-label-${width}`)
    await checkControlContrast(leaderboard, `leaderboard-radios-${width}`)
    await shoot(page, `spieloptionen-zwischenrangliste-${width}x${height}`)
  }

  // Omitting leaderboard when an experience world is chosen.
  await open(page, "/manager/play")
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.getByTestId("quizz-row-learn").click()
  await page.getByTestId("play-options-btn").click()
  await world.selectOption("flower_battle")
  await expect(leaderboard).toHaveCount(0)
  await panel.getByTestId("play-options-apply-btn").click()
  await page.getByTestId("quizz-start-btn").click()
  const worldModes = await latestCreateModes()
  expect(worldModes).toMatchObject({ experienceMode: "flowerBattle" })
  expect(worldModes).not.toHaveProperty("leaderboard")
})

test("live classic game reaches both round recaps on three browser pages", async ({ browser, request }) => {
  const url = process.env.WZ1_BROWSER_URL
  test.skip(!url, "requires the loopback Rust fixture")
  test.setTimeout(90_000)
  const context = await browser.newContext({ reducedMotion: "reduce" })
  const base = new URL(url!)
  expect(base.hostname).toBe("127.0.0.1")
  try {
    const openRole = async (role: string, width: number, height: number) => {
      const page = await context.newPage()
      await page.setViewportSize({ width, height })
      await page.route(base.href, route => route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta name="viewport" content="width=device-width"><body class="font-display"><div id="root"></div></body>',
      }))
      await page.goto(base.href)
      await renderPage(page, "/manager/play", undefined, "de", role)
      await page.waitForFunction(() => Reflect.get(window, "fixtureSocket")?.connected)
      return page
    }
    const emit = (page: Page, event: string, payload: object) => page.evaluate(
      ({ event, payload }) => { Reflect.get(window, "fixtureSocket").emit(event, payload) }, { event, payload })
    const until = async <T,>(page: Page, event: string, filter: object = {}) => {
      const found = await page.waitForFunction(({ event, filter }) =>
        Reflect.get(window, "wire").find((message: { event: string; data: Record<string, unknown> }) =>
          message.event === event && Object.entries(filter).every(([key, value]) => message.data?.[key] === value)),
      { event, filter })
      return (await found.jsonValue())!.data as T
    }

    const host = await openRole("host", 1366, 768)
    const display = await openRole("display", 1920, 1080)
    const phone = await openRole("phone", 390, 844)
    await host.getByTestId("quizz-row-learn").click()
    await host.getByTestId("play-options-btn").click()
    await host.getByRole("switch", { name: manager.selectQuizz.roundRecap }).click()
    await host.getByTestId("play-options-apply-btn").click()
    await host.getByTestId("quizz-start-btn").click()
    const { gameId, inviteCode } = await until<{ gameId: string; inviteCode: string }>(host, "manager:gameCreated")
    await emit(display, "display:pinJoin", { gameId, pin: inviteCode })
    await until(display, "display:pairSuccess")
    await emit(phone, "player:login", { gameId, data: { username: "Lena", avatar: "dicebear:people:lena" } })
    const { playerToken } = await until<{ playerToken: string }>(phone, "game:successJoin")
    await expect(display.getByText("Lena", { exact: true })).toBeVisible()
    await emit(host, "manager:startGame", { gameId })

    const answer = async (index: number, answerKey: number) => {
      await expect(phone.locator("main")).toHaveAttribute("data-status", "SELECT_ANSWER", { timeout: 20_000 })
      await emit(phone, "player:selectedAnswer", { gameId, data: { answerKey, playerToken, questionIndex: index } })
      await expect(phone.getByText(game.roundRecap.title)).toBeVisible({ timeout: 15_000 })
      await expect(host.locator("main")).toHaveAttribute("data-status", "SHOW_RESPONSES")
    }
    await answer(0, 1)
    await emit(host, "manager:showLeaderboard", { gameId })
    await expect(host.getByTestId("round-recap")).toBeVisible()
    await expect(display.getByTestId("round-recap")).toBeVisible()
    await host.getByRole("button", { name: game.recap.pause }).click()
    await until(display, "display:recap", { round: 1, paused: true })
    await display.evaluate(() => Reflect.get(window, "fixtureSocket").disconnect().connect())
    await display.waitForFunction(() => Reflect.get(window, "fixtureSocket").connected)
    await display.evaluate(() => { Reflect.set(window, "wire", []) })
    await emit(display, "display:pinJoin", { gameId, pin: inviteCode })
    await until(display, "display:recap", { round: 1, paused: true })
    await shoot(host, "live-rueckblick-host")
    await shoot(display, "live-rueckblick-beamer")
    const finalAward = phone.getByText(game.roundRecap.slowest_player)
    expect((await phone.getByText(game.roundRecap.title).locator("..").boundingBox())!.height).toBeLessThan(240)
    await finalAward.scrollIntoViewIfNeeded()
    await expect(finalAward).toBeInViewport({ ratio: 1 })
    await shoot(phone, "live-rueckblick-handy")
    await host.getByRole("button", { name: game.recap.resume }).click()
    await host.getByRole("button", { name: common.skip }).click()
    await expect(host.getByTestId("round-recap")).toHaveCount(0)
    await emit(host, "manager:nextQuestion", { gameId })
    await answer(1, 2)
    await emit(host, "manager:setAuto", { gameId, auto: true })
    await expect(host.getByTestId("round-recap")).toBeVisible({ timeout: 12_000 })
    await expect(display.getByTestId("round-recap")).toBeVisible()
    for (const page of [host, display, phone]) {
      await expect(page.locator("main")).toHaveAttribute("data-status", "FINISHED", { timeout: 20_000 })
    }
  } finally {
    await context.close()
    await request.post(new URL("/fixture/done", base).href)
  }
})

async function open(page: Page, path: string, colorPrimary?: string, language = "de") {
  await page.unrouteAll({ behavior: "wait" })
  await page.route("**/*", route => {
    const url = new URL(route.request().url())
    if (url.pathname === "/") return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="de"><meta name="viewport" content="width=device-width"><body class="font-display touch-none overscroll-none"><div id="root"></div></body></html>',
    })
    if (url.pathname === "/circle.svg") return route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="50"/></svg>',
    })
    if (url.pathname === "/api/quizz/demo/study") return route.fulfill({ json: { subject, questions: study } })
    if (url.pathname === "/api/quizz/learn/solo") return route.fulfill({ json: { subject, questions: [choice], studyAllowed: true } })
    if (url.pathname === "/api/quizz/learn/study") return route.fulfill({ json: { subject, questions: study } })
    if (url.pathname === "/api/quizz/learn/check-answer") return route.fulfill({ json: { correct: false, points: 0, correctAnswer: "Paris" } })
    if (url.pathname === "/api/quizz/learn/solo-score") return route.fulfill({ json: { leaderboard: [], studyAllowed: true } })
    if (url.pathname === "/api/quizz/locked/solo") return route.fulfill({ json: { subject, questions: [choice], studyAllowed: false } })
    if (url.pathname === "/api/quizz/locked/study") return route.fulfill({ status: 403, body: "study_denied" })
    if (url.pathname.startsWith("/api/quizz/assigned/")) return route.fulfill(assigned)
    if (url.pathname === "/api/quizz/live/study") return route.fulfill({ status: 403, body: "game_live" })
    if (url.pathname === "/api/quizz/live/solo") return route.fulfill({ json: { subject, questions: [choice], studyAllowed: false } })
    if (url.pathname === "/api/emoji-pin-set") return route.fulfill({ json: emojis.map(emoji => ({ emoji, label: emoji })) })
    if (url.pathname === assignmentApi) return route.fulfill({ json: {
      ...examples.get.success[0].body, quizzId: "long", quizSubject: subject, className: "Klasse 4b",
      roster: ["Zoe Ammann", "Mia Keller", "Ben Kunz", "Änna Berger", ...Array.from({ length: 18 }, (_, i) => `Kind ${i + 10}`)]
        .map((displayName, studentId) => ({ studentId: studentId + 1, displayName })),
    } })
    if (url.pathname === assignmentApi + "/login") return route.fulfill({ json: child })
    if (url.pathname === assignmentApi + "/session") return route.fulfill({ json: examples.session.success[0].body })
    if (url.pathname === assignmentApi + "/attempt") return route.fulfill({ json: {
      ...examples.attempt.success[0].body, questions: [{ ...choice, question: longQuestion }],
    } })
    if (url.pathname === assignmentApi + "/answer") return route.fulfill({ json: { questionIndex: 0, correct: true, points: 100, stored: false } })
    if (url.pathname === assignmentApi + "/logout") return route.fulfill({ status: 204 })
    if (url.pathname === "/api/quizz/long/solo") return route.fulfill({ json: { subject, questions: [{ ...choice, question: longQuestion }] } })
    if (url.pathname === "/api/quizz/demo/solo") return route.fulfill({ json: { subject, questions: [choice, choice] } })
    if (url.pathname.endsWith("/check-answer")) return route.fulfill({ json: { correct: true, points: 100 } })
    return route.fulfill({ status: 404, json: {} })
  })
  await page.goto("https://solo-fixture.invalid/")
  await renderPage(page, path, colorPrimary, language)
}

async function chooseName(page: Page, name: string) {
  await page.getByRole("textbox", { name: joinCopy.nameSelect.searchLabel }).fill(name.slice(0, 4))
  await page.getByRole("option", { name }).click()
}

async function enterPin(page: Page) {
  await page.locator("#emoji-pin-1").click()
  const symbols = page.getByRole("listbox", { name: joinCopy.emojiPin.pickerLabel }).getByRole("option")
  for (let i = 0; i < 4; i += 1) await symbols.nth(i).click()
}

async function startAssignment(page: Page) {
  await chooseName(page, "Mia Keller")
  await enterPin(page)
  await page.getByRole("button", { name: game.assignments.login }).click()
  await page.getByRole("button", { name: game.assignments.start }).click()
}

async function startRun(page: Page, path: string) {
  if (path === assignmentPath) return startAssignment(page)
  await page.getByRole("textbox").fill("Lena")
  await page.getByRole("button", { name: game.startGame }).click()
}

async function renderPage(page: Page, path: string, colorPrimary?: string, language = "de", liveRole?: string) {
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderPage" in window)
  await page.evaluate(args => (window as unknown as { renderPage: (args: unknown) => Promise<void> }).renderPage(args), { path, subject, colorPrimary, language, liveRole })
}

test("an assignment shows a slider out of sight before it is sent", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 })
  await open(page, assignmentPath)
  await page.route(`**${assignmentApi}/attempt`, route => route.fulfill({ json: {
    ...examples.attempt.success[0].body,
    questions: [{ ...choice, type: "slider", question: longQuestion, min: 0, max: 3000, step: 1, time: 60 }],
  } }))
  let answers = 0
  await page.route(`**${assignmentApi}/answer`, route => {
    answers += 1
    return route.fulfill({ json: { questionIndex: 0, correct: true, points: 100, stored: false } })
  })
  await startAssignment(page)
  const slider = page.getByTestId("solo-slider-input")
  const submit = page.getByTestId("solo-slider-submit")
  await expect(submit).toBeEnabled()
  await expect(slider).not.toBeInViewport({ ratio: 1 })
  const tap = async () => {
    const at = (await submit.boundingBox())!
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
  }
  await tap()
  await expect(slider).toBeInViewport({ ratio: 1 })
  await page.waitForTimeout(100)
  expect(answers).toBe(0)
  await tap()
  await expect.poll(() => answers).toBe(1)
})

test.describe("recap layout", () => {
  for (const [width, height] of [[667, 375], [667, 331], [640, 300]]) {
    test(`shared awards stay reachable by scrolling at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await open(page, "/r/recap")
      const recap = page.getByTestId("recap-sequence")
      await recap.getByRole("button", { name: game.recap.pause }).evaluate((el: HTMLElement) => el.click())
      for (const target of [recap.getByText("Lena", { exact: true }), recap.getByRole("button", { name: game.recap.advance })]) {
        await target.evaluate((el) => el.scrollIntoView({ block: "center" }))
        await expect(target).toBeInViewport({ ratio: 1 })
        expect(await target.evaluate((el) => {
          const rect = el.getBoundingClientRect()
          const frame = el.closest("section")!.getBoundingClientRect()
          return rect.top >= frame.top && rect.bottom <= frame.bottom
        })).toBe(true)
      }
    })
  }

  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [440, 956], [1366, 768], [1920, 1080], [820, 1180], [390, 664], [360, 640]]) {
    const size = `${width}x${height}`
    test(`shared awards and controls fit at ${size}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      for (const [language, copy] of [["de", game], ["fr", frenchGame]] as const) {
        await open(page, "/r/recap", undefined, language)
        const recap = page.getByTestId("recap-sequence")
        const pause = recap.getByRole("button", { name: copy.recap.pause })
        const next = recap.getByRole("button", { name: copy.recap.advance })
        const winner = recap.getByText("Lena", { exact: true })
        await pause.click()
        await expect(recap.getByRole("button", { name: copy.recap.resume })).toHaveAttribute("aria-pressed", "true")
        await expect(winner).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        await winner.scrollIntoViewIfNeeded()
        await shoot(page, `pk6-share-recap-${language}-${size}`)
        await expect.soft(winner).toBeInViewport({ ratio: 1 })
        const area = (await recap.boundingBox())!
        const winnerBox = (await winner.boundingBox())!
        // A single card shows no counter, so the controls follow the winner.
        await expect(recap.getByText("1 / 1", { exact: true })).toHaveCount(0)
        const controls = (await recap.getByRole("button", { name: copy.recap.resume }).boundingBox())!
        expect.soft(winnerBox.y + winnerBox.height).toBeLessThanOrEqual(controls.y)
        for (const control of [recap.getByRole("button", { name: copy.recap.resume }), next]) {
          const box = (await control.boundingBox())!
          expect.soft(box.height).toBeGreaterThanOrEqual(44)
          expect.soft(box.width).toBeGreaterThanOrEqual(44)
          expect.soft(box.y + box.height).toBeLessThanOrEqual(area.y + area.height)
          expect.soft(await control.evaluate(el => {
            const rect = el.getBoundingClientRect()
            return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
          })).toBe(true)
        }
        await next.click()
        await expect(recap).toBeHidden()
        await expect(page.getByRole("heading", { name: subject })).toBeVisible()
        if (height >= 768) await shoot(page, `pk6-share-podium-${language}-${size}`)
        const podium = page.getByRole("heading", { name: subject }).locator("xpath=../following-sibling::div[1]")
        for (const [rank, tier, foreground] of [[1, "gold", "field-ink"], [2, "silver", "field-ink"], [3, "bronze", "white"]] as const) {
          const medal = podium.getByText(String(rank), { exact: true })
          expect.soft(await medal.evaluate((label, { tier, foreground }) => {
            const fill = getComputedStyle(label.parentElement!).backgroundColor
            const text = getComputedStyle(label).color
            const probe = document.createElement("span")
            label.parentElement!.append(probe)
            probe.style.color = foreground === "white" ? "white" : "var(--color-field-ink)"
            probe.style.backgroundColor = `var(--tier-${tier})`
            const expected = getComputedStyle(probe)
            const matches = fill === expected.backgroundColor && text === expected.color
            probe.remove()
            return matches
          }, { tier, foreground }), `tier colours for rank ${rank}`).toBe(true)
        }
      }
    })
  }

  test("host podium and round recaps keep the controls in view", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 })
    for (const path of ["/podium-recap", "/round-recap"]) {
      await page.emulateMedia({ reducedMotion: path === "/podium-recap" ? "no-preference" : "reduce" })
      await open(page, path)
      const recap = page.getByTestId("recap-sequence")
      const next = recap.getByRole("button", { name: game.recap.advance })
      await expect(next).toBeInViewport({ ratio: 1 })
      await shoot(page, `pk6-${path.slice(1)}-390x664`)
    }
  })

  test("the trophy gallery remains reachable at 360x640", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await open(page, "/trophies")
    await expect(page.getByRole("heading", { name: joinCopy.achievements.gallery.title })).toBeInViewport()
    await expect(page.getByRole("link", { name: common.back })).toBeInViewport()
    await shoot(page, "pk6-trophies-360x640")
  })

  if (process.env.SOLO_SHOTS_DIR) {
    for (const [width, height] of [[390, 844], [820, 1180], [1366, 768]]) {
      test(`captures lesson, media and result details at ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        for (const language of ["de", "fr"]) {
          for (const [path, content] of [
            ["/lesson", page.getByTestId("microlesson-container")],
            ["/manager/config/media", page.getByRole("dialog")],
            ["/manager/config/results", page.getByTestId("result-response-time-stats")],
          ] as const) {
            await open(page, path, undefined, language)
            await expect(content).toBeVisible()
            await page.evaluate(() => document.fonts.ready)
            await shoot(page, `pk6-${path.split("/").at(-1)}-${language}-${width}x${height}`)
          }
        }
      })
    }
  }
})

async function shoot(page: Page, name: string) {
  const dir = process.env.SOLO_SHOTS_DIR
  if (dir) await page.screenshot({
    path: join(dir, `${name}-${page.viewportSize()!.width}.jpg`),
    scale: "css", quality: 88, animations: "disabled", fullPage: true,
  })
}

async function checkTitle(page: Page) {
  const title = page.getByRole("heading", { name: subject })
  await expect(title).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await expect(title.locator("..")).toHaveCSS("opacity", "1")
  const bounds = await title.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const { left, right } = range.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return { left: left - Math.max(box.left, 0), right: Math.min(box.right, innerWidth) - right, overflow: el.scrollWidth - el.clientWidth }
  })
  expect(bounds.left).toBeGreaterThanOrEqual(-1)
  expect(bounds.right).toBeGreaterThanOrEqual(-1)
  expect(bounds.overflow).toBe(0)
}

const copies = { de: game, en: englishGame, es: spanishGame, fr: frenchGame, it: italianGame, zh: chineseGame }
const fiveLines = "Warum schwimmt ein grosses Schiff aus Stahl auf dem Wasser, obwohl eine kleine Münze aus Stahl sofort untergeht?"

for (const [width, height] of [[320, 568], [568, 320], [667, 331], [844, 340], [844, 390]]) {
  const upright = width < height
  const size = `${width}x${height}`
  for (const mode of ["solo", "practice"]) {
    test(`${mode} shows question, answers and verdict at ${size} in all six languages`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width, height })
      for (const [language, copy] of Object.entries(copies)) {
        await open(page, "/404")
        await page.route("**/api/quizz/small/solo", route => route.fulfill({ json: { subject: "Schule", questions: [{
          type: "choice", question: upright ? fiveLines : "Wie viele Äpfel bekommt jede Freundin?", answers: ["1", "2", "3", "4"], time: 60, cooldown: 0,
        }] } }))
        await page.route("**/api/quizz/small/check-answer", route => route.fulfill({ json: { correct: false, points: 0, correctAnswer: "2" } }))
        // Each language starts a new run instead of resuming the last one.
        await page.evaluate(() => sessionStorage.clear())
        await page.reload()
        await renderPage(page, `/quizz/small/${mode}`, undefined, language)
        await page.getByRole("textbox").fill("Lena")
        await page.getByRole("button", { name: copy.startGame }).click()
        const tiles = page.locator('[data-testid^="solo-choice-tile-"] > button')
        await expect(tiles).toHaveCount(4)
        const heading = page.getByTestId("question-text")
        await expect(heading.locator("xpath=ancestor::*[contains(@style, 'opacity')][1]")).toHaveCSS("opacity", "1")
        await shoot(page, `j4-${mode}-${language}`)
        await checkVisible(heading)
        // The practice notice takes the height of the last row away from a phone held sideways.
        for (const tile of (await tiles.all()).slice(0, mode === "solo" || upright ? 4 : 2)) await checkVisible(tile)

        await tiles.first().click()
        const card = page.getByTestId("solo-solution")
        await expect(card).toContainText("2")
        if (mode === "practice") continue
        const toast = page.getByTestId("solo-score-toast")
        await expect(toast).toContainText(copy.wrong)
        await expect(toast.locator("..")).toHaveCSS("opacity", "1")
        await shoot(page, `j4-urteil-${language}`)
        const { x, y, width: wide, height: high } = (await toast.boundingBox())!
        for (const part of [page.getByText("1 / 1", { exact: true }), page.getByText(copy.badge.solo, { exact: true }), card.locator(":scope > div")]) {
          await checkVisible(part)
          const other = (await part.boundingBox())!
          expect(other.x >= x + wide || other.x + other.width <= x || other.y >= y + high || other.y + other.height <= y).toBe(true)
        }
      }
    })
  }
}

async function checkMargins(card: Locator) {
  const rect = await card.boundingBox()
  expect(rect!.x).toBeGreaterThanOrEqual(16)
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(card.page().viewportSize()!.width - 16)
}

async function checkVisible(locator: Locator) {
  await expect(locator).toBeVisible()
  expect(await locator.evaluate(el => {
    const { left, right, top, bottom } = el.getBoundingClientRect()
    return [top + 1, bottom - 1].every(y => el.contains(document.elementFromPoint((left + right) / 2, y)))
      && el.scrollHeight <= el.clientHeight + 1
  })).toBe(true)
}

for (const [path, podiumPlaces] of [["/leaderboard", 0], ["/podium-ranking", 3]] as const) {
  for (const viewport of [{ width: 1600, height: 900 }, { width: 1920, height: 1080 }]) {
    test(`${path} shows only whole ranking rows at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await open(page, path)
      await expect(page.getByText("Rang 4", { exact: true })).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const rows = page.locator("[data-ranking-row]")
      await expect(rows).toHaveCount(16 - podiumPlaces)
      await expect(async () => {
        const { visible, lastBottom, listBottom } = await rows.evaluateAll(elements => {
          const open = elements.filter(el => getComputedStyle(el).visibility === "visible")
          return {
            visible: open.length,
            lastBottom: open.at(-1)?.getBoundingClientRect().bottom ?? Infinity,
            listBottom: elements[0].closest('[data-testid="leaderboard-table"]')?.getBoundingClientRect().bottom
              ?? elements[0].parentElement!.parentElement!.getBoundingClientRect().bottom,
          }
        })
        expect(visible).toBeGreaterThan(0)
        expect(lastBottom).toBeLessThanOrEqual(listBottom)
        expect(lastBottom).toBeLessThan(viewport.height)
        const remaining = 16 - podiumPlaces - visible
        if (remaining > 0) {
          const hint = page.getByText(remaining === 1 ? "und 1 weitere Person" : `und ${remaining} weitere`, { exact: true })
          await checkVisible(hint)
          expect(await hint.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(20)
          expect((await hint.boundingBox())!.y).toBeGreaterThan(lastBottom)
        }
      }).toPass({ timeout: 3000 })
    })
  }
}

async function checkControlContrast(control: Locator, state: string) {
  const samples = await control.evaluate(el => {
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    const paint = (color: string) => {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
    }
    const pixel = () => [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
      .map(channel => channel.toString(16).padStart(2, "0")).join("")
    const label = el.textContent?.trim() || el.getAttribute("aria-label") || el.tagName
    return [el, ...el.querySelectorAll<HTMLElement | SVGElement>("*")].flatMap(part => {
      const text = Array.from(part.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
      if ((!text && part.tagName !== "svg") || !part.getClientRects().length) return []
      const style = getComputedStyle(part)
      const rect = part.getBoundingClientRect()
      if (style.visibility !== "visible" || rect.width <= 1 || rect.height <= 1) return []

      const stack = []
      for (let parent: Element | null = part; parent; parent = parent.parentElement) {
        stack.unshift(getComputedStyle(parent).backgroundColor)
      }
      // Dark end of the shipped cream gradient. Composite translucent fills
      // over it so quiet links also pass at the bottom of the page.
      paint("rgb(229 227 220)")
      stack.forEach(paint)
      const background = pixel()
      paint(style.color)
      return [{ label, foreground: pixel(), background }]
    })
  })
  for (const { label, foreground, background } of samples) {
    expect.soft(contrastRatio(foreground, background), `${label} (${state}, #${foreground} on #${background})`)
      .toBeGreaterThanOrEqual(4.5)
  }
}

const contrastScreens = [
  ["/r/shared", "results", 4],
  ["/trophies", "trophies", 2],
  ["/finished", "solo-finish", 3],
  ["/wait", "player-wait", 7],
  ["/host-wait", "host-wait", 2],
  ["/podium", "podium", 3],
] as const

test.describe("school theme contrast", () => {
  for (const [width, height, deviceScaleFactor] of [[375, 667, 2], [390, 844, 3], [440, 956, 3]]) {
    test.describe(`${width}x${height}`, () => {
      test.use({ viewport: { width, height }, deviceScaleFactor })
      for (const [name, color] of Object.entries({
        yellow: "#ffe860", green: "#b6f38b", white: "#ffffff", violet: DEFAULT_THEME.colorPrimary,
      })) {
        test(`${name} at ${width}px`, async ({ page }) => {
          test.setTimeout(90_000)
          for (const [path, screen, minimum] of contrastScreens) {
            await test.step(screen, async () => {
              await open(page, path, color)
              const controls = page.locator("button:visible, a[href]:visible, [role=button]:visible")
              await expect.poll(() => controls.count()).toBeGreaterThanOrEqual(minimum)
              if (screen === "podium") {
                const winner = page.getByTestId("podium-winner-name")
                await expect(winner).toHaveCSS("opacity", "1")
                await expect(winner.locator("..")).toHaveCSS("opacity", "1")
              }
              await page.evaluate(() => document.fonts.ready)
              for (const control of await controls.all()) {
                await checkControlContrast(control, "rest")
              }
              for (const control of await controls.and(page.locator(".button-primary")).all()) {
                if (!(await control.isEnabled())) continue
                const fill = await control.evaluate(el => getComputedStyle(el).backgroundColor)

                await control.hover()
                await expect(control).not.toHaveCSS("background-color", fill)
                const hoverFill = await control.evaluate(async el => {
                  await Promise.all(el.getAnimations().map(animation => animation.finished))
                  return getComputedStyle(el).backgroundColor
                })
                await checkControlContrast(control, "hover")
                await page.mouse.down()
                await expect(control).not.toHaveCSS("background-color", hoverFill)
                await control.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
                await checkControlContrast(control, "pressed")
                await page.mouse.move(0, 0)
                await page.mouse.up()
              }
              if (screen === "results") {
                await page.getByRole("link", { name: results.share.hostYourOwn }).scrollIntoViewIfNeeded()
              }
              if (screen === "solo-finish") await controls.last().scrollIntoViewIfNeeded()
              await shoot(page, `contrast-${name}-${screen}`)
            })
          }
        })
      }
    })
  }
})

for (const [width, height, deviceScaleFactor] of [[375, 667, 2], [390, 844, 3], [440, 956, 3], [820, 1180, 1], [1366, 768, 1], [1920, 1080, 1]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor })
    test("study answers, navigation and card outline", async ({ page }) => {
      await open(page, "/quizz/demo/study")
      await checkTitle(page)
      const solo = page.getByRole("button", { name: game.solo.play })
      const rect = await solo.boundingBox()
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width - 16)
      const card = page.getByTestId("study-question").locator("..")
      expect(await card.evaluate(el => {
        const probe = document.createElement("span")
        probe.style.color = "var(--border-hairline)"
        el.append(probe)
        const matches = getComputedStyle(probe).color === getComputedStyle(el).borderColor
        probe.remove()
        return matches
      })).toBe(true)
      for (const [index, q] of study.entries()) {
        await expect(page.getByTestId("study-question")).toHaveText(q.question)
        if (q.type === "drop-pin") {
          await expect(page.getByTestId("drop-pin-reveal-zone-0")).toBeVisible()
          await expect(card.locator("img")).toHaveCount(1)
        }
        if (q.type === "fill-blank") await expect(page.getByTestId("study-correct")).toContainText(/Der Himmel ist\s+blau\s+und klar\./)
        if (q.type === "wortarten") await expect(card).toContainText("Der Ball rollt.")
        if (q.type === "poll") await expect(page.getByTestId("study-correct")).toHaveCount(0)
        else await expect(page.getByTestId("study-correct")).toBeVisible()
        await shoot(page, "study-" + q.type)
        if (index < study.length - 1) {
          const next = page.getByTestId("study-next")
          await next.press("Enter")
          await expect(page.getByTestId("study-question")).toHaveText(study[index + 1].question)
          await expect(page.getByTestId("study-page")).toHaveJSProperty("scrollTop", 0)
          await expect(next).toBeFocused()
        }
      }
    })

    if (width === 820 || width === 1920) return
    for (const path of ["/start", "/brand", "/podium", "/finished", "/r/shared", "/quizz/demo/solo"]) {
      test(`long title on ${path}`, async ({ page }) => {
        await open(page, path)
        await checkTitle(page)
        if (path === "/podium") await expect(page.getByText("Lena", { exact: true }).locator("..")).toHaveCSS("opacity", "1")
        if (path === "/r/shared" && width === 1366) {
          for (const score of ["900", "800", "700"]) {
            const field = page.getByText(score, { exact: true })
            await expect(field).toBeInViewport({ ratio: 1 })
            await checkVisible(field)
          }
        }
        if (path === "/r/shared") {
          // Shared places look alike: the steps and medals show the rank, not the type.
          const looks = await Promise.all(["Lena", "Anna", "Lukas"].map(name =>
            page.getByText(name, { exact: true }).first().evaluate(el => {
              const points = el.nextElementSibling!.lastElementChild!
              return [el, points].map(node => getComputedStyle(node).fontSize).join()
            })))
          expect(new Set(looks).size).toBe(1)
        }
        if (path.endsWith("/solo")) await checkMargins(page.locator("h1").locator(".."))
        if (path === "/finished") {
          // A long title wraps, so its lines need their own height at every size.
          expect(await page.getByRole("heading", { name: subject }).evaluate(el => {
            const { fontSize, lineHeight } = getComputedStyle(el)
            return parseFloat(lineHeight) / parseFloat(fontSize)
          })).toBeGreaterThanOrEqual(1.1)
          const actions = page.getByTestId("solo-finished-restart").locator("..").locator("button, a")
          await expect(actions).toHaveCount(3)
          const looks = await actions.evaluateAll(els => els.map(el => {
            const { borderRadius, boxShadow, fontSize } = getComputedStyle(el)
            return [borderRadius, boxShadow, fontSize, el.getBoundingClientRect().height].join()
          }))
          expect(new Set(looks).size).toBe(1)
          const rows = page.getByTestId("solo-finished-leaderboard").locator("ol li")
          await expect(rows).toHaveCount(3)
          for (const row of await rows.all()) {
            await expect(row).toHaveCSS("opacity", "1")
            const ratio = await row.evaluate(el => {
              const style = getComputedStyle(el.firstElementChild!)
              const luminance = (rgb: string) => rgb.match(/\d+/g)!.map(Number).reduce((sum, channel, i) => {
                const c = channel / 255
                return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
              }, 0)
              return (luminance(style.backgroundColor) + 0.05) / (luminance(style.color) + 0.05)
            })
            expect(Math.max(ratio, 1 / ratio)).toBeGreaterThanOrEqual(4.5)
            await expect(row.locator("span").last()).toHaveCSS("font-family", await row.evaluate(el => getComputedStyle(el).fontFamily))
          }
        }
        await shoot(page, path.split("/").pop()!)
        if (path === "/finished") {
          const scroller = page.getByTestId("solo-finished-leaderboard").locator("..")
          await scroller.evaluate(el => el.scrollTo(0, el.scrollHeight))
          const home = page.getByRole("link", { name: common.home })
          await checkVisible(home)
          await shoot(page, "finished-actions")
          if (width === 1366) {
            const rest = await home.evaluate(el => getComputedStyle(el).backgroundColor)
            await home.hover()
            await expect(home).not.toHaveCSS("background-color", rest)
          }
        }
        if (path === "/start") {
          await page.evaluate(() => (window as unknown as { countdown: () => void }).countdown())
          await expect(page.getByText("5", { exact: true })).toBeVisible()
          await shoot(page, "countdown")
        }
      })
    }

    test("practice starts above the fold and advances from the footer", async ({ page }) => {
      await open(page, "/quizz/demo/practice")
      await checkTitle(page)
      const start = page.getByRole("button", { name: game.startGame })
      await checkVisible(page.getByText(game.practice.banner))
      await checkVisible(start)
      await shoot(page, "practice")
      await page.getByRole("textbox").fill("Lena")
      await start.click()
      await page.getByTestId("solo-choice-tile-0").click()
      const next = page.getByRole("button", { name: game.solo.next, exact: true })
      await checkVisible(next)
      await checkVisible(page.getByTestId("question-text"))
      await checkVisible(page.getByTestId("practice-banner"))
      expect(await page.getByTestId("practice-banner").evaluate(el => el.clientHeight >= parseFloat(getComputedStyle(el).lineHeight))).toBe(true)
      const footer = page.getByText("Lena", { exact: true }).locator("..")
      await expect(footer.getByRole("button", { name: game.solo.next, exact: true })).toBeVisible()
      await shoot(page, "practice-result")
      await next.click()
      await expect(page.getByText("2 / 2")).toBeVisible()
    })

    test("404 card has margins on both sides", async ({ page }) => {
      await open(page, "/404")
      const card = page.locator("section[aria-labelledby]").locator("..")
      await expect(card).toBeVisible()
      await checkMargins(card)
      await shoot(page, "404")
    })

    if (width === 375) {
      test("the lost connection notice leaves the unsent score message readable", async ({ page }) => {
        await open(page, "/quizz/long/solo")
        await page.getByRole("textbox").fill("Lena")
        await page.getByRole("button", { name: game.startGame }).click()
        await page.getByTestId("solo-choice-tile-0").click()
        await page.evaluate(() => (window as unknown as { loseConnection: () => void }).loseConnection())
        // The fixture answers the score with 404; offline, the request never arrives.
        await page.route("**/solo-score", route => route.abort())
        await page.getByRole("button", { name: game.solo.finish, exact: true }).click()
        const message = page.getByTestId("solo-score-submit-error")
        await expect(message).toBeVisible()
        const notice = page.getByText(joinCopy.connection.lost).locator("..")
        await expect(notice).toBeVisible()
        await expect(page.getByTestId("solo-finished-score")).toContainText("100")
        await expect(page.getByTestId("solo-finished-leaderboard")).toHaveCount(0)
        await shoot(page, "score-unsent-offline")
        const noticeBounds = (await notice.boundingBox())!
        expect((await message.boundingBox())!.y).toBeGreaterThanOrEqual(noticeBounds.y + noticeBounds.height)
        await checkVisible(page.getByTestId("solo-score-retry"))
      })
    }

    for (const mode of ["solo", "practice"]) {
      test(`${mode} keeps answer geometry and dims unpicked tiles without transparency`, async ({ page }) => {
        await open(page, `/quizz/demo/${mode}`)
        await page.getByRole("textbox").fill("Lena")
        await page.getByRole("button", { name: game.startGame }).click()
        const question = page.getByTestId("question-text")
        const picked = page.getByTestId("solo-choice-tile-0").getByRole("button")
        const other = page.getByTestId("solo-choice-tile-1").getByRole("button")
        const next = page.getByRole("button", { name: game.solo.next, exact: true })
        await expect(picked).toBeEnabled()
        await expect(next).toBeHidden()
        await page.evaluate(() => document.fonts.ready)
        const questionBefore = await question.boundingBox()
        const answerBefore = await other.boundingBox()
        const answerColor = await other.evaluate(el => getComputedStyle(el).backgroundColor)
        await picked.click()
        if (mode === "solo") await expect(page.getByTestId("solo-score-toast")).toContainText("+100")
        await expect(next).toBeVisible()
        expect((await question.boundingBox())!.y).toBeCloseTo(questionBefore!.y, 0)
        expect((await other.boundingBox())!.y).toBeCloseTo(answerBefore!.y, 0)
        await expect(other).toHaveCSS("opacity", "1")
        await expect(other).not.toHaveCSS("background-color", answerColor)
        expect(await other.evaluate(el => getComputedStyle(el).backgroundColor)).toMatch(/^rgb\(/)
      })
    }

    if (width === 375 || width === 390 || width === 440) {
      test("study opens from solo start and finish and returns to the same quiz", async ({ page }) => {
        await open(page, "/quizz/learn/solo")
        const learn = page.getByRole("button", { name: game.study.badge, exact: true })
        await checkVisible(learn)
        await page.reload()
        await renderPage(page, "/quizz/learn/solo")
        await checkVisible(learn)
        for (const screen of ["start", "finish"]) {
          if (screen === "finish") {
            await page.getByRole("textbox").fill("Lena")
            await page.getByRole("button", { name: game.startGame }).click()
            await page.getByTestId("solo-choice-tile-1").click()
            await expect(page.getByTestId("solo-solution")).toContainText("Paris")
            await page.getByRole("button", { name: game.solo.finish }).click()
            await expect(page.getByTestId("solo-finished-restart")).toBeEnabled()
            await learn.scrollIntoViewIfNeeded()
            await checkVisible(learn)
          }
          expect((await learn.boundingBox())!.height).toBeGreaterThanOrEqual(44)
          await learn.click()
          await expect(page.getByTestId("study-correct")).toContainText("Paris")
          await page.getByRole("button", { name: game.solo.play }).click()
          await expect(learn).toBeVisible()
        }
      })

      test("a sent result survives a reload and a visit to the study page", async ({ page }) => {
        const scores: string[] = []
        page.on("request", request => {
          if (request.url().endsWith("/solo-score")) scores.push(request.url())
        })
        await open(page, "/quizz/learn/solo")
        await page.getByRole("textbox").fill("Lena")
        await page.getByRole("button", { name: game.startGame }).click()
        await page.getByTestId("solo-choice-tile-1").click()
        await page.getByRole("button", { name: game.solo.finish }).click()
        const score = page.getByTestId("solo-finished-score")
        const learn = page.getByRole("button", { name: game.study.badge, exact: true })
        await expect(learn).toBeVisible()

        await page.reload()
        await renderPage(page, "/quizz/learn/solo")
        await expect(score).toBeVisible()
        await expect(page.getByText(common.loading)).toHaveCount(0)
        await learn.click()
        await page.getByRole("button", { name: game.solo.play }).click()
        await expect(score).toBeVisible()
        expect(scores).toHaveLength(1)

        await page.getByTestId("solo-finished-restart").click()
        await expect(page.getByRole("textbox")).toBeVisible()
      })

      for (const [id, studyAllowed] of [["learn", false], ["live", true]] as const) {
        test(`solo finish ${studyAllowed ? "shows" : "hides"} study when access changes during play`, async ({ page }) => {
          await open(page, `/quizz/${id}/solo`)
          const learn = page.getByRole("button", { name: game.study.badge, exact: true })
          await page.getByRole("textbox").fill("Lena")
          await expect(learn).toHaveCount(studyAllowed ? 0 : 1)
          await page.getByRole("button", { name: game.startGame }).click()
          await page.getByTestId("solo-choice-tile-1").click()
          const leaderboard = [{ playerName: "Lena", score: 100, answeredAt: "2026-12-25" }]
          await page.route("**/solo-score", route => route.fulfill({ json: { leaderboard, studyAllowed } }))
          await page.getByRole("button", { name: game.solo.finish }).click()
          await expect(page.getByTestId("solo-finished-leaderboard")).toContainText("Lena")
          await expect(learn).toHaveCount(studyAllowed ? 1 : 0)
        })
      }

      for (const [id, message] of [["locked", game.study.denied], ["live", game.study.gameLive]]) {
        test(`study explains the ${id} restriction and hides the solo action`, async ({ page }) => {
          await open(page, `/quizz/${id}/study`)
          await expect(page.getByRole("alert")).toHaveText(message)
          const back = page.getByRole("button", { name: game.solo.play })
          await checkVisible(back)
          await back.click()
          await expect(page.getByRole("textbox")).toBeVisible()
          await expect(page.getByRole("button", { name: game.study.badge })).toHaveCount(0)
        })
      }

      for (const [badge, path, finish] of [
        [game.badge.solo, "/quizz/long/solo", game.solo.finish],
        [game.assignments.logout, assignmentPath, game.solo.finishAssignment],
      ] as const) {
        test(`the points on ${path} clear the header and a long question`, async ({ page }) => {
          await page.emulateMedia({ reducedMotion: "no-preference" })
          await open(page, path)
          await startRun(page, path)
          const counterBounds = (await page.getByText("1 / 1", { exact: true }).boundingBox())!
          const badgeBounds = (await page.getByText(badge, { exact: true }).boundingBox())!
          const [animation] = await Promise.all([
            page.evaluate(() => new Promise<{ initialOpacity: number; top: number }>((resolve) => {
              let initialOpacity: number | undefined
              let top = Infinity
              function sample() {
                const card = document.querySelector('[data-testid="solo-score-toast"]')
                if (card) {
                  const style = getComputedStyle(card.parentElement!)
                  const opacity = Number(style.opacity)
                  initialOpacity ??= opacity
                  top = Math.min(top, card.getBoundingClientRect().top)
                  if (opacity === 1 && style.transform === "none") {
                    resolve({ initialOpacity, top })
                    return
                  }
                }
                requestAnimationFrame(sample)
              }
              requestAnimationFrame(sample)
            })),
            page.getByTestId("solo-choice-tile-0").click(),
          ])
          expect(animation.initialOpacity).toBeLessThan(1)
          expect(animation.top).toBeGreaterThanOrEqual(Math.max(
            counterBounds.y + counterBounds.height,
            badgeBounds.y + badgeBounds.height,
          ))
          const toast = page.getByTestId("solo-score-toast")
          await expect(toast).toContainText("+100")
          await checkVisible(page.getByRole("button", { name: finish, exact: true }))
          await shoot(page, "points-" + path.split("/")[3])
          const card = (await toast.boundingBox())!
          expect((await page.getByTestId("question-text").boundingBox())!.y).toBeGreaterThanOrEqual(card.y + card.height)
        })
      }
      for (const [mode, path] of [["solo", "/quizz/demo/solo"], ["practice", "/quizz/demo/practice"], ["assignment", assignmentPath]]) {
        test(`NB23 ${mode} wrong answers retain readable marks and stable tiles with white answer ink`, async ({ page }) => {
          await open(page, path)
          await page.evaluate(() => (window as unknown as { applyLightAnswerTheme: () => void }).applyLightAnswerTheme())
          await page.route("**/check-answer", route => route.fulfill({ json: { correct: false, points: 0, correctAnswer: "Paris" } }))
          await page.route("**/answer", route => route.fulfill({ json: { questionIndex: 0, correct: false, points: 0, stored: false } }))
          await startRun(page, path)
          const cells = page.getByTestId(/^solo-choice-tile-/).getByRole("button")
          const picked = cells.nth(1)
          await expect(picked).toBeEnabled()
          await page.evaluate(() => document.fonts.ready)
          const before = await picked.boundingBox()
          await picked.click()
          await expect(picked.locator(":scope > svg.lucide-x")).toBeVisible()
          await expect(picked).toHaveAttribute("aria-pressed", "true")
          expect((await picked.boundingBox())!.height).toBe(before!.height)
          for (const tile of await cells.all()) {
            await expect(tile).toBeDisabled()
            await expect(tile).toHaveCSS("opacity", "1")
            await checkControlContrast(tile, "locked")
          }
          const solution = page.getByTestId("solo-solution")
          if (mode === "assignment") await expect(solution).toHaveCount(0)
          else {
            await expect(solution).toContainText("Paris")
            await checkControlContrast(solution, "solution")
          }
        })
      }
    }
    if (width === 375 || width === 390) {
      for (const [key, path] of Object.entries({
        solo: "/quizz/missing/solo", study: "/quizz/missing/study", practice: "/quizz/missing/practice",
        assignment: "/quizz/missing/assignment/example", shared: "/r/missing",
      })) {
        test(`missing ${key} offers a working home button`, async ({ page }) => {
          await open(page, path)
          const alert = page.getByRole("alert")
          await expect(alert).toBeVisible({ timeout: 12_000 })
          if (key === "shared") await checkMargins(alert.locator(".."))
          await expect(alert).toHaveCSS("opacity", "1")
          const home = page.getByRole("button", { name: common.home })
          await checkVisible(home)
          if (key === "solo" || key === "study" || key === "practice") {
            await checkMargins(alert.locator(".."))
            await checkVisible(page.getByRole("button", { name: common.offlinePage.retry }))
          }
          await shoot(page, "error-" + key)
          await home.click()
          await expect(alert).toHaveCount(0)
        })
      }
    }
  })
}

// The submit row stays at the bottom, so the verdict must not end up below it.
const outcomes = [
  {
    question: { type: "wortarten", question: "Bestimme die Wortarten.", sentence: "Der kleine Hund bellt laut.", tokens: ["Der", "kleine", "Hund", "bellt", "laut"], posSet: ["Artikel", "Adjektiv", "Nomen", "Verb"] },
    solution: "Artikel, Adjektiv, Nomen, Verb, Adjektiv",
    answer: async (page: Page) => {
      for (let i = 0; i < 5; i += 1) {
        await page.getByTestId(`solo-wortarten-token-${i}`).click()
        await page.getByTestId(`solo-wortarten-pos-${i}-Verb`).click()
      }
      await page.getByTestId("solo-wortarten-submit").click()
    },
  },
  {
    question: { type: "multiple-select", question: "Welche Zahlen sind gerade?", answers: ["1", "2", "3", "4"] },
    solution: "2, 4",
    answer: async (page: Page) => {
      await page.getByTestId("solo-multiple-select-tile-0").click()
      await page.getByTestId("solo-multiple-select-submit").click()
    },
  },
]
for (const [width, height] of [[360, 640], [360, 740], [1366, 768]]) {
  for (const mode of ["solo", "practice"]) {
    for (const { question, solution, answer } of outcomes) {
      test(`${mode} shows the solution of ${question.type} above the submit row at ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        await open(page, "/404")
        await page.route("**/api/quizz/outcome/solo", route => route.fulfill({ json: { subject: "Schule", questions: [{ ...question, time: 60, cooldown: 0 }] } }))
        await page.route("**/api/quizz/outcome/check-answer", route => route.fulfill({ json: { correct: false, points: 0, correctAnswer: solution } }))
        await page.reload()
        await renderPage(page, `/quizz/outcome/${mode}`)
        await page.getByRole("textbox").fill("Lena")
        await page.getByRole("button", { name: game.startGame }).click()
        await answer(page)
        const card = page.getByTestId("solo-solution")
        await expect(card).toContainText(solution)
        await checkVisible(card.locator(":scope > div"))
        const note = page.getByTestId("solo-note")
        if (mode === "practice") {
          await expect(note).toHaveText(game.wrong)
          await checkVisible(note)
        }
      })
    }
  }
}

// A020: the solo run in the old layout on the Tagwerk ground.
const scene = (page: Page) => page.locator("html").getAttribute("data-scene")

async function answerAndGoOn(page: Page, button: string) {
  // While the screens change, tiles of the question before are still there: click until it counts.
  await expect(async () => {
    await page.getByTestId("solo-choice-tile-1").click({ timeout: 1000 })
    expect(await scene(page)).toBe("reveal")
  }).toPass()
  await page.getByRole("button", { name: button }).last().click()
}

async function expectReadable(page: Page, name: string, expected: string[]) {
  // The screens fade in.
  await page.waitForTimeout(900)
  await shoot(page, `a020-${name}-${page.viewportSize()!.width}`)
  const { texts, findings } = await measure(page, false)
  // A text that was not measured is never good.
  for (const text of expected) expect.soft(texts.join("\n"), `${name}: measured`).toContain(text)
  expect.soft(findings.filter(({ kind }) => kind === "contrast"), `${name}: contrast`).toEqual([])
}

for (const mode of ["solo", "practice"]) {
  test(`A020 scene follows the ${mode} run`, async ({ page }) => {
    await open(page, `/quizz/demo/${mode}`)
    await expect(page.getByRole("textbox")).toBeVisible()
    expect(await scene(page)).toBe("start")
    await startRun(page, "")
    await expect(page.getByTestId("solo-choice-tile-1")).toBeVisible()
    expect(await scene(page)).toBe("question")
    await answerAndGoOn(page, game.solo.next)
    await expect.poll(() => scene(page)).toBe("question")
    await answerAndGoOn(page, game.solo.finish)
    await expect.poll(() => scene(page)).toBe("podium")
    expect(await page.locator("html").getAttribute("data-surface")).toBe("phone")
  })
}

test("A020 scene goes back to start when the stored name is refused at the end", async ({ page }) => {
  await open(page, "/quizz/demo/solo")
  await startRun(page, "")
  await answerAndGoOn(page, game.solo.next)
  // A run stored by an older page can hold a name the server refuses.
  await page.evaluate(() => {
    const run = JSON.parse(sessionStorage.getItem("razzoozle_solo_progress")!)
    sessionStorage.setItem("razzoozle_solo_progress", JSON.stringify({ ...run, playerName: "x" }))
  })
  await open(page, "/quizz/demo/solo")
  await answerAndGoOn(page, game.solo.finish)
  await expect(page.getByRole("textbox")).toHaveValue("x")
  expect(await scene(page)).toBe("start")
})

for (const [width, height] of [[390, 844], [375, 667]]) {
  test(`A020 solo start, verdict and end are readable at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width: width!, height: height! })
    await open(page, "/quizz/learn/solo")
    await expect(page.getByRole("textbox")).toBeVisible()
    await expectReadable(page, "solo-start", [subject.slice(0, 6), game.startGame])
    await startRun(page, "")
    await expectReadable(page, "solo-frage", ["Frankreich", "Lena"])
    await page.getByTestId("solo-choice-tile-1").click()
    await expectReadable(page, "solo-ergebnis", ["Paris", game.solo.finish])
    await page.getByRole("button", { name: game.solo.finish }).last().click()
    await expect(page.getByTestId("solo-finished-score")).toBeVisible()
    await expectReadable(page, "solo-schluss", [game.solo.yourScore, game.solo.replay])

    await open(page, "/quizz/learn/practice")
    await startRun(page, "")
    await page.getByTestId("solo-choice-tile-1").click()
    await page.getByRole("button", { name: game.solo.finish }).click()
    await expect(page.getByTestId("practice-finished")).toBeVisible()
    await expectReadable(page, "practice-schluss", [game.practice.finished, game.practice.notRanked, game.solo.replay])
  })
}

test("A020 the bar of a solo run stays at the bottom when the landscape keeps room", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "/quizz/learn/solo")
  await startRun(page, "")
  await page.evaluate(() => document.documentElement.style.setProperty("--landscape-h", "214px"))
  const bar = page.getByText("Lena", { exact: true }).locator("..")
  await expect.poll(async () => {
    const { y, height } = (await bar.boundingBox())!
    return Math.round(y + height)
  }).toBe(844)
})
