import { expect, test, type Locator, type Page } from "@playwright/test"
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

async function checkToolbar(host: Page, acceptingAnswers: boolean) {
  const toolbar = host.getByTestId("presenter-toolbar")
  const timeButtons = toolbar.getByRole("button", { name: timerActions })

  await expect(toolbar).toBeVisible()
  const buttonCenters = await toolbar
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const { top, height } = button.getBoundingClientRect()
        return top + height / 2
      }),
    )
  expect(buttonCenters.length).toBeGreaterThan(1)
  const buttonRowSpan = Math.max(...buttonCenters) - Math.min(...buttonCenters)
  expect
    .soft(buttonRowSpan, "P19: toolbar buttons occupy one row")
    .toBeLessThanOrEqual(8)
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

test("the classic host stage keeps the lobby, question controls and reveal readable", async ({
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
        expect
          .soft(
            host.getByRole("button", {
              name: /^Verbundene Displays(?: \(\d+\))?$/,
            }),
            "P28: no number without a paired display",
          )
          .toHaveText("", check),
        checkToolbar(host, false),
      ])
    })

    await startLiveGame(game)
    await expect(host.getByTestId("answer-btn-0")).toBeVisible({
      timeout: 30_000,
    })
    await atBothViewports(host, "Accepting answers", async () => {
      await Promise.all([
        checkToolbar(host, true),
        ...animals.map(({ answer, glyph }) =>
          expect
            .soft(
              answerCard(host, answer).locator("svg " + glyph),
              "P22: " + answer + " carries its shape before reveal",
            )
            .toBeVisible(check),
        ),
      ])
    })

    // Leave two answers open so the teacher can close the window explicitly.
    await Promise.all(
      playerPages
        .slice(0, 4)
        .map((page, index) => answerLiveQuestion(page, animals[index].answer)),
    )
    await host
      .getByRole("button", { name: "Auflösen", exact: true })
      .first()
      .click()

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
      await Promise.all([
        checkToolbar(host, false),
        ...animals.flatMap(({ answer, letter, glyph }) => [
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
      ])
    })

    await host.getByTestId("next-btn").click()
    await expect(host.getByTestId("leaderboard-table")).toBeVisible({
      timeout: 25_000,
    })
    await atBothViewports(host, "Leaderboard", () => checkToolbar(host, false))
  } finally {
    await game.cleanup()
  }
})
