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

const questions = [
  {
    type: "choice",
    question:
      "Welches dieser Tiere hält im Winter Winterschlaf und wacht erst im Frühling wieder auf?",
    answers: animals.map(({ answer }) => answer),
    solutions: [0],
    time: 90,
    cooldown: 5,
  },
  {
    type: "choice",
    question: "Welches Tier legt Eier?",
    answers: animals.map(({ answer }) => answer),
    solutions: [2],
    time: 90,
    cooldown: 5,
  },
]

const players = ["Fuchs", "Marder", "Eule", "Dachs", "Hase", "Otter"]
const answerWindowActions = /^(Auflösen|Frage überspringen|Überspringen)$/
const timerActions = /^10 Sekunden (dazugeben|wegnehmen)$/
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

async function checkToolbar(toolbar: Locator) {
  await expect(toolbar).toBeVisible()
  const buttonCenters = await toolbar
    .getByRole("button")
    .filter({ visible: true })
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const { top, height } = button.getBoundingClientRect()
        return top + height / 2
      }),
    )
  expect(buttonCenters.length).toBeGreaterThan(1)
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
      const logo = host.getByRole("img", { name: "Razzoozle", exact: true })
      const qr = logo
        .locator("..")
        .locator('[aria-haspopup="dialog"] svg')
        .first()
      const pin = host.getByTestId("game-pin")
      await Promise.all([
        expect
          .soft(logo, "P20: the whole logo is visible")
          .toBeInViewport({ ratio: 1, ...check }),
        expect
          .soft(pin, "P20: the whole PIN is visible")
          .toBeInViewport({ ratio: 1, ...check }),
        expect
          .soft(qr, "P20: the whole join QR code is visible")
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
        .soft(lineCount, "P21: the fixture question wraps across two lines")
        .toBe(2)
      await Promise.all(
        animals.flatMap(({ answer, letter, glyph }) => [
          expect
            .soft(
              answerCard(reveal, answer),
              "P9/P21: the whole answer card for " + answer + " is visible",
            )
            .toBeInViewport({ ratio: 1, ...check }),
          // The SVG is decorative in the accessibility tree. Locate it beside its visible letter.
          expect
            .soft(
              reveal
                .getByText(letter, { exact: true })
                .locator("..")
                .locator("svg " + glyph),
              "P22: distribution bar " +
                letter +
                " carries the same shape as its answer",
            )
            .toBeVisible(check),
        ]),
      )
    })
  } finally {
    await game.cleanup()
  }
})

async function checkAbsoluteToolbars(page: Page) {
  // No live route enables the interactive overlay. Mount the production wrapper
  // with its immersive prop and load its stylesheet entirely in the browser test.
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
          import "@fontsource-variable/rubik/wght.css"
          import "@razzoozle/web/i18n"
          import "@razzoozle/web/index.css"
          import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
          import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
          import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
          useManagerStore.setState({ gameId: "toolbar-fixture", inviteCode: "123456" })
          useQuestionStore.getState().setQuestionStates({ current: 1, total: 2 })
          const overlay = location.pathname === "/overlay"
          createRoot(document.getElementById("root")).render(createElement(GameWrapper, {
            statusName: "SELECT_ANSWER", manager: true,
            onNext: () => {}, onBack: () => {},
            presenterLayout: overlay ? "experience-immersive" : "normal",
            fullBleedCanvas: !overlay,
          }))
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
    if (url.pathname === "/flow" || url.pathname === "/overlay") {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><link rel="stylesheet" href="/${stylesheet.fileName}"><body class="font-display"><div id="root"></div><script type="module" src="/${script.fileName}"></script></body>`,
      })
    }
    const file = output.find(({ fileName }: { fileName: string }) => "/" + fileName === url.pathname)
    if (!file) return route.abort()
    return route.fulfill({
      contentType: file.type === "chunk" ? "text/javascript" :
        url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
      body: file.type === "chunk" ? file.code : Buffer.from(file.source),
    })
  })
  for (const variant of ["flow", "overlay"]) {
    await page.goto(`${origin}/${variant}`)
    await expect.poll(async () => {
      const errors = await page.pageErrors()
      if (errors.length) throw errors[0]
      return page.locator("#root > *").count()
    }).toBeGreaterThan(0)
    await page.evaluate(async () => { await document.fonts.ready })
    const toolbar = page.getByTestId("presenter-toolbar")
      .and(page.locator(`[data-toolbar-variant="${variant}"]`))
    await expect(toolbar).toHaveCSS("position", "absolute")
    await expect(toolbar.getByText("1 / 2", { exact: true })).toBeVisible()
    await expect(toolbar.getByRole("button", { name: "Wieder rein", exact: true })).toBeVisible()
    await atBothViewports(page, `Absolute ${variant} toolbar`, () => checkToolbar(toolbar))
  }
}

test.describe("GK-04/GK-12 pending toolbar layout at 1366×768 and 1280×800", () => {
  test.fixme(true, "Populated flow and overlay toolbars wrap at both viewports. Enable after the GK-04 owner decision and integration of GK-12.")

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

  test("GameWrapper keeps absolute flow and immersive overlay toolbars on one row", async ({ page }) => {
    await checkAbsoluteToolbars(page)
  })
})

test.describe("GK-04 pending owner decision", () => {
  test.fixme(true, "GK-04 requires the owner's decision on reveal, timer and display controls.")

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

  test("the display button names no count and shows no digit without a paired display", async ({
    page: host,
  }) => {
    const game = await openLiveGame(host, { questions })
    try {
      await atBothViewports(host, "GK-04 unpaired displays", async () => {
        const displays = host.getByRole("button", { name: "Verbundene Displays", exact: true })
        await expect(displays).toBeVisible()
        await expect(displays).not.toHaveText(/\d/)
      })
    } finally {
      await game.cleanup()
    }
  })
})
