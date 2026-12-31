import { expect, test, type Locator, type Page } from "@playwright/test"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import {
  answerLiveQuestion,
  joinLivePlayer,
  openLiveGame,
  startLiveGame,
} from "./helpers/live-game"

const viewports = [
  { width: 1366, height: 768 },
  { width: 1280, height: 800 },
]

const animals = [
  { answer: "Igel", letter: "A", glyph: 'polygon[points="12,3 22,21 2,21"]' },
  {
    answer: "Reh",
    letter: "B",
    glyph: 'polygon[points="12,2 22,12 12,22 2,12"]',
  },
  { answer: "Ente", letter: "C", glyph: "circle" },
  { answer: "Schaf", letter: "D", glyph: "rect" },
]
const answers = animals.map(({ answer }) => answer)

const questions = [
  {
    type: "choice",
    question:
      "Welches dieser Tiere hält im Winter Winterschlaf und wacht erst im Frühling wieder auf?",
    answers,
    solutions: [0],
    time: 90,
    cooldown: 5,
  },
  {
    type: "choice",
    question: "Welches Tier legt Eier?",
    answers,
    solutions: [2],
    time: 90,
    cooldown: 5,
  },
]

const players = ["Fuchs", "Marder", "Eule", "Dachs", "Hase", "Otter"]
// The first name is the only valid one; the others catch a returning duplicate.
const answerWindowActions = /^(Auflösen|Frage überspringen|Überspringen)$/
const timerActions = /^10[\u00a0 ]Sekunden (dazugeben|wegnehmen)$/
const check = { timeout: 1_500 }

test.use({
  locale: "de-CH",
  viewport: viewports[0],
  contextOptions: { reducedMotion: "reduce" },
  trace: "off",
  screenshot: "off",
  video: "off",
})
test.setTimeout(180_000)

function answerCard(scope: Page | Locator, answer: string) {
  return scope
    .getByRole("button")
    .filter({ hasText: new RegExp("^" + answer + "$") })
}

const flowToolbar = (host: Page) =>
  host
    .getByTestId("presenter-toolbar")
    .and(host.locator('[data-toolbar-variant="flow"]'))

/** What the lobby must always show; the QR code is a button without a name. */
function lobbyContent(host: Page) {
  const heading = host.getByRole("heading", { level: 1, name: "Razzoozle" })
  return {
    pin: host.getByTestId("game-pin"),
    qr: heading
      .locator("..")
      .locator('[aria-haspopup="dialog"] svg')
      .first(),
    count: host.getByText(/[:：]\s*6$/),
  }
}

/** The whole content is on screen and starts below the toolbar band. */
async function checkClearOfToolbar(
  toolbar: Locator,
  content: Record<string, Locator>,
) {
  const bar = await toolbar.boundingBox()
  expect(bar, "The toolbar has a box").not.toBeNull()
  for (const [name, item] of Object.entries(content)) {
    await expect
      .soft(item, `GK-12: ${name} is fully visible`)
      .toBeInViewport({ ratio: 1, ...check })
    const box = await item.boundingBox(check)
    expect
      .soft(box?.y ?? -1, `GK-12: the toolbar does not cover ${name}`)
      .toBeGreaterThanOrEqual(bar!.y + bar!.height)
  }
}

const revealContent = (scope: Page | Locator) =>
  Object.fromEntries(
    answers.map((answer) => [
      answer,
      scope.getByText(answer, { exact: true }).locator("xpath=ancestor::*[@data-tile][1]"),
    ]),
  )

async function checkToolbar(toolbar: Locator) {
  await expect(toolbar).toBeVisible()
  const buttons = await toolbar
    .getByRole("button")
    .filter({ visible: true })
    .evaluateAll((elements) =>
      elements.map((element) => {
        const { top, height, width } = element.getBoundingClientRect()
        const name = element.getAttribute("aria-label") ?? element.textContent
        return { name, center: top + height / 2, height, width }
      }),
    )
  const buttonCenters = buttons.map(({ center }) => center)
  expect(buttonCenters.length).toBeGreaterThan(1)
  expect
    .soft(
      buttons.filter(({ height, width }) => Math.min(height, width) < 44),
      "GK-12: every toolbar button is at least 44×44 px",
    )
    .toEqual([])
  const buttonRowSpan = Math.max(...buttonCenters) - Math.min(...buttonCenters)
  const variant = await toolbar.getAttribute("data-toolbar-variant")
  const viewport = toolbar.page().viewportSize()
  expect
    .soft(
      buttonRowSpan,
      `P19: ${variant} toolbar buttons occupy one row at ${viewport?.width}×${viewport?.height}`,
    )
    .toBeLessThanOrEqual(8)
}

async function checkGk04Controls(host: Page, acceptingAnswers: boolean) {
  const toolbar = flowToolbar(host)
  const timeButtons = toolbar.getByRole("button", { name: timerActions })
  await expect
    .soft(timeButtons, "P19: timer buttons only appear while accepting answers")
    .toHaveCount(acceptingAnswers ? 2 : 0, check)

  if (acceptingAnswers) {
    await expect
      .soft(
        toolbar.getByRole("button", { name: answerWindowActions }),
        "P18: exactly one action closes the answer window",
      )
      .toHaveCount(1, check)
    await expect
      .soft(
        toolbar.getByRole("button", { name: "Auflösen", exact: true }),
        "P18: the action is labelled Auflösen",
      )
      .toBeVisible(check)
  } else {
    await expect
      .soft(
        host.getByTestId("game-control-panel"),
        "V-4: the panel is absent outside the answer window",
      )
      .toHaveCount(0, check)
  }
}

async function atBothViewports(
  host: Page,
  phase: string,
  verify: () => Promise<void>,
) {
  for (const viewport of viewports) {
    await test.step(
      phase + " at " + viewport.width + "×" + viewport.height,
      async () => {
        await host.setViewportSize(viewport)
        await verify()
      },
    )
  }
}

test("the classic host stage keeps the lobby, answer shapes and reveal readable", async ({
  page: host,
  browser,
}) => {
  const game = await openLiveGame(host, { questions })

  try {
    const waiting = host.getByRole("heading", {
      name: "Warten auf Spieler",
      exact: true,
    })
    await expect(waiting).toBeVisible()
    const playerPages = await Promise.all(
      players.map((name) =>
        joinLivePlayer(browser, game, {
          name,
          viewport: { width: 390, height: 844 },
        }),
      ),
    )

    await atBothViewports(host, "Lobby with six players", async () => {
      await checkClearOfToolbar(flowToolbar(host), lobbyContent(host))
      await Promise.all([
        expect
          .soft(
            host.getByRole("img", { name: "Razzoozle", exact: true }),
            "P20: the whole logo is visible",
          )
          .toBeInViewport({ ratio: 1, ...check }),
        expect
          .soft(
            host.getByText(/^Verbundene Spieler:\s*6$/),
            "P20: the count of six is fully visible without scrolling",
          )
          .toBeInViewport({ ratio: 1, ...check }),
        expect
          .soft(waiting, "P20: the empty-lobby heading disappears")
          .toHaveCount(0, check),
      ])
    })

    await startLiveGame(game)
    await expect(host.getByTestId("answer-btn-0")).toBeVisible({
      timeout: 30_000,
    })
    await atBothViewports(host, "Accepting answers", async () => {
      await Promise.all(
        animals.map(({ answer, glyph }) =>
          expect
            .soft(
              answerCard(host, answer).locator("svg " + glyph),
              "P22: " + answer + " carries its shape before reveal",
            )
            .toBeVisible(check),
        ),
      )
    })

    // Leave two answers open so the teacher can close the window explicitly.
    await Promise.all(
      playerPages
        .slice(0, 4)
        .map((page, index) => answerLiveQuestion(page, animals[index].answer)),
    )
    await host.getByTestId("next-btn").click()

    const reveal = host.getByTestId("responses-view")
    await expect(reveal).toBeVisible({ timeout: 25_000 })
    await atBothViewports(host, "Revealing answers", async () => {
      const heading = reveal.getByRole("heading", {
        name: questions[0].question,
      })
      const lineCount = await heading.evaluate((element) => {
        const text =
          element.querySelector("p")?.firstChild ?? element.firstChild
        if (!text) return 0
        const range = document.createRange()
        range.selectNodeContents(text)
        return range.getClientRects().length
      })
      expect
        .soft(lineCount, "P21: the fixture question wraps")
        .toBeGreaterThanOrEqual(2)
      await checkClearOfToolbar(flowToolbar(host), revealContent(reveal))
      await Promise.all(
        animals.map(({ letter, glyph }, index) =>
          // The letter is the name of the shape beside the count, above its bar.
          expect
            .soft(
              reveal
                .getByTestId(`distribution-bar-${index}`)
                .locator("..")
                .getByRole("img", { name: letter, exact: true })
                .locator("svg " + glyph),
              "P22: distribution bar " +
                letter +
                " carries the same shape as its answer",
            )
            .toBeVisible(check),
        ),
      )
    })
  } finally {
    await game.cleanup()
  }
})

async function checkWrapperToolbars(page: Page) {
  // No live route enables the interactive overlay, and a paired display and the
  // low-latency diagnosis widen the bar. Mount the production wrapper with the
  // production lobby and reveal in each layout, entirely in the browser test.
  const web = fileURLToPath(new URL("../packages/web", import.meta.url))
  const requireWeb = createRequire(resolve(web, "package.json"))
  const load = (name: string) => import(pathToFileURL(requireWeb.resolve(name)).href)
  const [{ build }, { default: react }, { default: tailwindcss }] = await Promise.all([
    load("vite"),
    load("@vitejs/plugin-react"),
    load("@tailwindcss/vite"),
  ])
  const entry = "toolbar-fixture"
  const entryPath = resolve(web, entry)
  const bundled = await build({
    root: web,
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: "error",
    resolve: { alias: {
      "@razzoozle/web": resolve(web, "src"),
      "@razzoozle/common": resolve(web, "../common/src"),
    } },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: entry,
        resolveId: (id: string) => id === entryPath ? "\0" + entry : undefined,
        load: (id: string) => id === "\0" + entry ? `
          import { createElement } from "react"
          import { createRoot } from "react-dom/client"
          import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
          import "@fontsource-variable/rubik/wght.css"
          import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
          import "@razzoozle/web/index.css"
          import Button from "@razzoozle/web/components/Button"
          import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
          import Room from "@razzoozle/web/features/game/components/states/Room"
          import Responses from "@razzoozle/web/features/game/components/states/Responses"
          import { SocketContext, socketClient } from "@razzoozle/web/features/game/contexts/socket-context"
          import { setLowLatencyPref } from "@razzoozle/web/features/game/utils/lowLatencyPref"
          import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
          import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
          const [, variant, phase, language] = location.pathname.split("/")
          useManagerStore.setState({
            gameId: "toolbar-fixture", inviteCode: "123456",
            status: { name: phase, data: {} },
            players: ${JSON.stringify(players)}.map((username) => ({ id: username, clientId: username, username, connected: true, points: 0, streak: 0 })),
            totalPlayers: ${players.length},
          })
          useQuestionStore.getState().setQuestionStates({ current: 10, total: 20 })
          setLowLatencyPref(true)
          const receive = (event, payload) =>
            socketClient.listeners(event).forEach((listener) => listener(payload))
          // Everything a running game can add to the bar: the paired display
          // brings a count, the low-latency diagnosis its own button.
          window.widenToolbar = () => {
            receive("display:status", { displays: [{ socketId: "display", name: "Beamer", lastPingAt: Math.floor(Date.now() / 1000) }] })
            receive("metrics:health", {})
          }
          const stage = {
            SHOW_ROOM: () => createElement(Room, { data: { text: "game:waitingForPlayers", inviteCode: "123456" } }),
            SHOW_RESPONSES: () => createElement(Responses, { data: {
              ...${JSON.stringify(questions[0])}, responses: { 0: 3, 1: 1, 2: 1, 3: 1 },
            } }),
          }[phase]
          const noop = () => {}
          // The figures ask the router which screen they are on.
          const inRouter = (screen) => createElement(RouterProvider, { router: createRouter({
            routeTree: createRootRoute({ component: () => screen, notFoundComponent: () => null }),
            history: createMemoryHistory({ initialEntries: ["/party/manager/toolbar-fixture"] }),
          }) })
          void i18n.changeLanguage(language).then(() => loadRouteTranslations("/party/manager/toolbar-fixture")).then(() =>
            createRoot(document.getElementById("root")).render(
              inRouter(createElement(SocketContext.Provider, {
                value: { socket: socketClient, isConnected: true, clientId: "fixture", connect: noop, disconnect: noop, reconnect: noop },
              }, createElement(GameWrapper, {
                statusName: phase, manager: true,
                onNext: noop, onBack: noop,
                toolbarAction: phase === "FINISHED"
                  ? createElement(Button, { variant: "secondary", size: "sm", className: "min-h-11", "data-testid": "toolbar-action" }, i18n.t("manager:showLeaderboard"))
                  : undefined,
                presenterLayout: variant === "overlay" ? "experience-immersive" : "normal",
                fullBleedCanvas: variant === "canvas",
              }, stage?.()))),
            ),
          )
        ` : undefined,
      },
    ],
    build: { write: false, cssCodeSplit: false, rolldownOptions: { input: entryPath } },
  })
  const { output } = Array.isArray(bundled) ? bundled[0] : bundled
  const script = output.find((file: { type: string; isEntry?: boolean }) =>
    file.type === "chunk" && file.isEntry,
  )
  const stylesheet = output.find((file: { fileName: string }) =>
    file.fileName.endsWith(".css"),
  )
  expect(script?.fileName, "Toolbar fixture entry").toBeTruthy()
  expect(stylesheet?.fileName, "Toolbar fixture stylesheet").toBeTruthy()
  const origin = "https://toolbar-fixture.test"
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (/^\/(classic|canvas|overlay)\//.test(url.pathname)) {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><link rel="stylesheet" href="/${stylesheet.fileName}"><body class="font-display"><div id="root"></div><script type="module" src="/${script.fileName}"></script></body>`,
      })
    }
    const file = output.find(({ fileName }: { fileName: string }) => "/" + fileName === url.pathname)
    if (!file) return route.abort()
    return route.fulfill({
      contentType: file.type === "chunk" ? "text/javascript" :
        url.pathname.endsWith(".css") ? "text/css" :
        url.pathname.endsWith(".svg") ? "image/svg+xml" : "font/woff2",
      body: file.type === "chunk" ? file.code : Buffer.from(file.source),
    })
  })
  // Spanish has the longest toolbar labels of the six locales.
  for (const language of ["de", "es"]) {
    for (const variant of ["classic", "canvas", "overlay"]) {
      for (const phase of ["SHOW_ROOM", "SELECT_ANSWER", "SHOW_RESPONSES", "SHOW_LEADERBOARD", "FINISHED"]) {
        await page.goto(`${origin}/${variant}/${phase}/${language}`)
        await expect.poll(async () => {
          const errors = await page.pageErrors()
          if (errors.length) throw errors[0]
          return page.locator("#root > *").count()
        }).toBeGreaterThan(0)
        await page.evaluate(async () => { await document.fonts.ready })
        const toolbar = page.getByTestId("presenter-toolbar")
          .and(page.locator(`[data-toolbar-variant="${variant === "overlay" ? "overlay" : "flow"}"]`))
        await expect(toolbar).toHaveCSS("position", variant === "classic" ? "static" : "absolute")
        const progress = toolbar.getByText("10 / 20", { exact: true })
        if (["SHOW_ROOM", "FINISHED"].includes(phase)) await expect(progress).toHaveCount(0)
        else await expect(progress).toBeVisible()
        await expect(toolbar.getByTestId("game-control-panel"))
          .toHaveCount(phase === "SELECT_ANSWER" ? 1 : 0)
        await expect(toolbar.getByTestId("toolbar-action"))
          .toHaveCount(phase === "FINISHED" ? 1 : 0)
        if (phase !== "FINISHED") {
          await page.evaluate(() => (window as unknown as { widenToolbar(): void }).widenToolbar())
          await expect(toolbar.getByRole("button", { name: / \(1\)$/ })).toHaveText("1")
          await expect(toolbar.locator("button:has(svg.lucide-activity)")).toBeVisible()
        }
        await atBothViewports(page, `${variant} toolbar, ${phase}, ${language}`, async () => {
          await checkToolbar(toolbar)
          if (phase === "SHOW_ROOM") await checkClearOfToolbar(toolbar, lobbyContent(page))
          // In a game world the scene itself shows the result. No board of answers lies under a floating bar.
          if (phase === "SHOW_RESPONSES" && variant === "classic") await checkClearOfToolbar(toolbar, revealContent(page))
        })
      }
    }
  }
}

test.describe("GK-12 toolbar layout at 1366×768 and 1280×800", () => {
  test("the classic flow toolbar occupies one row through the game phases", async ({
    page: host,
    browser,
  }) => {
    const game = await openLiveGame(host, { questions })
    try {
      const playerPages = await Promise.all(
        players.map((name) =>
          joinLivePlayer(browser, game, {
            name,
            viewport: { width: 390, height: 844 },
          }),
        ),
      )
      const toolbar = flowToolbar(host)
      await atBothViewports(host, "Lobby", () => checkToolbar(toolbar))
      await startLiveGame(game)
      await expect(host.getByTestId("answer-btn-0")).toBeVisible({ timeout: 30_000 })
      await atBothViewports(host, "Accepting answers", () => checkToolbar(toolbar))
      await answerLiveQuestion(playerPages[0], animals[0].answer)
      await host.getByTestId("next-btn").click()
      await expect(host.getByTestId("responses-view")).toBeVisible({ timeout: 25_000 })
      await atBothViewports(host, "Revealing answers", () => checkToolbar(toolbar))
      await host.getByTestId("next-btn").click()
      await expect(host.getByTestId("leaderboard-table")).toBeVisible({ timeout: 25_000 })
      await atBothViewports(host, "Leaderboard", () => checkToolbar(toolbar))
    } finally {
      await game.cleanup()
    }
  })

  test("Flower Battle keeps the absolute flow toolbar on one row", async ({
    page: host,
    browser,
  }) => {
    const game = await openLiveGame(host, {
      questions,
      experienceMode: "flower_battle",
    })
    try {
      const player = await joinLivePlayer(browser, game, {
        name: "Fuchs",
        viewport: { width: 390, height: 844 },
      })
      await startLiveGame(game)
      const confirm = host.getByRole("button", {
        name: "Trotzdem starten",
        exact: true,
      })
      const closeAnswers = host
        .getByTestId("next-btn")
        .and(host.getByRole("button", { name: answerWindowActions }))
      await expect(confirm.or(closeAnswers).first()).toBeVisible({
        timeout: 25_000,
      })
      if (await confirm.isVisible()) await confirm.click()
      await expect(host.getByTestId("flower-battle-display")).toBeVisible({
        timeout: 25_000,
      })
      await expect(player.getByTestId("answer-btn-0")).toBeEnabled({
        timeout: 25_000,
      })
      await atBothViewports(host, "Flower Battle absolute flow toolbar", async () => {
        const toolbar = flowToolbar(host)
        await expect(toolbar).toHaveCSS("position", "absolute")
        await checkToolbar(toolbar)
      })
    } finally {
      await game.cleanup()
    }
  })

  test("GameWrapper keeps every toolbar layout on one row beside a paired display", async ({ page }) => {
    await checkWrapperToolbars(page)
  })
})

test.describe("GK-04 host controls", () => {
  test("the answer window has one reveal action and timer buttons only while open", async ({
    page: host,
    browser,
  }) => {
    const game = await openLiveGame(host, { questions })
    try {
      await joinLivePlayer(browser, game, {
        name: "Fuchs",
        viewport: { width: 390, height: 844 },
      })
      await atBothViewports(host, "GK-04 lobby", () => checkGk04Controls(host, false))
      await startLiveGame(game)
      await expect(host.getByTestId("answer-btn-0")).toBeVisible({ timeout: 30_000 })
      await atBothViewports(host, "GK-04 accepting answers", () => checkGk04Controls(host, true))
      await host.getByRole("button", { name: "Auflösen", exact: true }).click()
      await expect(host.getByTestId("responses-view")).toBeVisible({ timeout: 25_000 })
      await atBothViewports(host, "GK-04 reveal", () => checkGk04Controls(host, false))
      await host.getByTestId("next-btn").click()
      await expect(host.getByTestId("leaderboard-table")).toBeVisible({ timeout: 25_000 })
      await atBothViewports(host, "GK-04 leaderboard", () => checkGk04Controls(host, false))
    } finally {
      await game.cleanup()
    }
  })

  test("the display button names the count but shows no digit without a paired display", async ({
    page: host,
  }) => {
    const game = await openLiveGame(host, { questions })
    try {
      await atBothViewports(host, "GK-04 unpaired displays", async () => {
        const displays = host.getByRole("button", { name: "Verbundene Beamer (0)", exact: true })
        await expect(displays).toBeVisible()
        await expect(displays).not.toHaveText(/\d/)
      })
    } finally {
      await game.cleanup()
    }
  })
})
