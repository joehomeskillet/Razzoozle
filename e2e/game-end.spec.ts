import { expect, test, type Locator, type Page } from "@playwright/test"
import {
  advanceLiveQuestion,
  answerLiveQuestion,
  joinLivePlayer,
  openBeamer,
  openLiveGame,
  playToEnd,
  startLiveGame,
} from "./helpers/live-game"

const questions = [
  {
    type: "choice",
    question: "Wie viel ist zwei plus zwei?",
    answers: ["Drei", "Vier", "Fünf", "Sechs"],
    solutions: [1],
    time: 20,
    cooldown: 5,
  },
]

const phones = [
  { name: "Lena", viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 },
  { name: "Nora", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 },
  {
    name: "Jonas",
    viewport: { width: 440, height: 956 },
    deviceScaleFactor: 3,
  },
]

test.use({
  locale: "de-CH",
  viewport: { width: 1366, height: 768 },
  reducedMotion: "no-preference",
  trace: "off",
  screenshot: "off",
  video: "off",
})
test.setTimeout(150_000)

const finale = (page: Page): Locator => page.getByTestId("finale-container")

// The podium keeps the winner's name transparent until its last reveal step.
const winnerName = (page: Page) =>
  page
    .getByTestId("podium-winner-name")
    .filter({ hasText: new RegExp(`^${phones[0].name}$`) })

/** Presses "Weiter" through every award card the host sees before the podium. */
async function walkThroughAwards(host: Page) {
  const recap = host.getByTestId("recap-sequence")
  await expect(recap, "The awards precede the podium").toBeVisible({
    timeout: 15_000,
  })
  // Paused cards no longer advance by themselves, so every step is a press.
  await recap.getByRole("button", { name: "Pause", exact: true }).click()
  const progress = recap.getByText(/^Auszeichnung \d+ von \d+$/)
  const [current, total] = (await progress.innerText()).match(/\d+/g)!.map(Number)
  for (let card = current; card <= total; card++) {
    await expect(progress).toHaveText(`Auszeichnung ${card} von ${total}`)
    await recap.getByRole("button", { name: "Weiter", exact: true }).click()
  }
  await expect(recap, "The last award hands over to the podium").toHaveCount(0, {
    timeout: 10_000,
  })
}

const place = /Platz \d/

test("classic finale shows the podium, readable results and exit confirmation", async ({
  page: host,
  browser,
}, testInfo) => {
  // Everything the host sends, over either transport.
  const sent: string[] = []
  host.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => sent.push(String(payload))),
  )
  host.on("request", (request) => {
    if (request.method() === "POST") sent.push(request.postData() ?? "")
  })
  const game = await openLiveGame(host, { questions, endScreen: "full" })
  try {
    const beamer = await openBeamer(browser, game)
    const podium = host.getByTestId("podium")
    const documentRoot = host.locator("html")
    await host.evaluate(() => {
      const countHeadingAnimation = (event: AnimationEvent) => {
        if (
          event.target instanceof HTMLElement &&
          event.target.matches('[data-testid="podium"] > h2')
        ) {
          const root = document.documentElement
          const counter = `data-podium-${event.type}`
          root.setAttribute(
            counter,
            String(Number(root.getAttribute(counter)) + 1),
          )
        }
      }
      document.addEventListener("animationstart", countHeadingAnimation)
      document.addEventListener("animationend", countHeadingAnimation)
    })
    const players = await Promise.all(
      phones.map((phone) => joinLivePlayer(browser, game, phone)),
    )
    await test.step("Beenden in a running game opens the confirmation", async () => {
      const exit = host.getByRole("button", { name: "Beenden", exact: true })
      const confirm = host.getByRole("alertdialog", {
        name: "Spiel beenden?",
      })
      await expect
        .soft(
          exit.click({ timeout: 4_000 }),
          "Beenden must receive a pointer click",
        )
        .resolves.toBeUndefined()
      await expect.soft(confirm).toBeVisible({ timeout: 4_000 })
      if (await confirm.isVisible()) {
        await confirm
          .getByRole("button", { name: "Abbrechen", exact: true })
          .click()
      }
    })

    await test.step("Enter right after Escape does not end the game", async () => {
      // Keeps the closing dialog on screen, so Enter always lands in its fade-out.
      const slowFade = await host.addStyleTag({
        content:
          '[role="alertdialog"][data-state="closed"] { animation-duration: 2s !important; }',
      })
      await host.getByRole("button", { name: "Beenden", exact: true }).click()
      const dialog = host.locator('[role="alertdialog"]')
      const confirm = dialog.getByRole("button", { name: "Beenden", exact: true })
      await confirm.focus()
      await expect(confirm).toBeFocused()
      await host.keyboard.press("Escape")
      await host.keyboard.press("Enter")
      await expect(dialog, "Enter came during the fade-out").toHaveAttribute(
        "data-state",
        "closed",
      )
      await expect(dialog).toHaveCount(0)
      await slowFade.evaluate((style) => (style as Element).remove())

      expect(sent.join("\n"), "The host's messages are recorded").toContain(
        '"manager:',
      )
      expect(
        sent.filter((message) => /"manager:(?:leave|endGame)"/.test(message)),
        "The host sends nothing that ends the game",
      ).toEqual([])
      await expect(host.getByTestId("game-pin")).toBeVisible()
    })

    await playToEnd(game, [
      players.map((page, index) => ({
        page,
        answer: index === 0 ? "Vier" : "Drei",
      })),
    ])

    await test.step("The host walks through the awards with Weiter", () =>
      walkThroughAwards(host))

    await test.step("P2/P13: the host sees the classic podium", async () => {
      await expect
        .soft(podium, "Classic mode has a podium after the last question")
        .toBeVisible({ timeout: 15_000 })
      await expect
        .soft(documentRoot, "The first podium entrance plays to completion")
        .toHaveAttribute("data-podium-animationend", "1", { timeout: 15_000 })
    })
    const winner = winnerName(host)
    await test.step("The podium reveals the winner", async () => {
      await expect(winner).toHaveCSS("opacity", "1", { timeout: 15_000 })
      await host.screenshot({ path: testInfo.outputPath("podium-host.png") })
    })
    await test.step("The beamer reveals the same winner by itself", async () => {
      await expect(winnerName(beamer)).toHaveCSS("opacity", "1", {
        timeout: 45_000,
      })
      await beamer.screenshot({ path: testInfo.outputPath("podium-beamer.png") })
    })

    for (const [index, player] of players.entries()) {
      const { viewport } = phones[index]
      await test.step(`P1/P15: the own end of the game fits on ${viewport.width}×${viewport.height}`, async () => {
        const { name } = phones[index]
        // Without a single point nobody is told a place.
        const heading = finale(player).getByRole("heading", {
          name: index === 0 ? new RegExp(`^${name}, Platz 1$`) : new RegExp(`^${name}, (?:Platz [23]|schön, warst du dabei\\.)$`),
        })
        await expect(heading).toBeVisible()
        await expect.soft(heading, "The own result is in the initial viewport").toBeInViewport({ ratio: 1, timeout: 2_000 })
        if (index === 0) {
          await expect
            .soft(finale(player).getByText(/^von 3, mit [\d’]+ Punkten$/), "The points are in the initial viewport")
            .toBeInViewport({ ratio: 1, timeout: 2_000 })
        }
        await expect.soft(player.getByTestId("player-finished-new-game")).toBeInViewport({ ratio: 1, timeout: 2_000 })
        await player.screenshot({
          path: testInfo.outputPath(`endbild-${viewport.width}.png`),
        })
      })
    }

    await test.step("P14: Alle Plätze lists rank, name and points instead of JSON", async () => {
      await host
        .getByRole("button", { name: "Alle Plätze", exact: true })
        .click()
      await expect(
        host.getByRole("button", { name: "Zurück", exact: true }),
      ).toBeVisible()
      await expect
        .soft(host.getByText(/"displayResults":/), "No raw results projection")
        .toHaveCount(0)
      const standings = host.getByRole("region", { name: "Rangliste" })
      const rows = standings.getByRole("list").getByRole("listitem")
      await expect.soft(rows).toHaveCount(phones.length)
      if ((await rows.count()) === 0) return
      for (const [index, phone] of phones.entries()) {
        const row = rows.filter({ hasText: phone.name })
        await expect.soft(row.getByText(/^\d+ Punkte?$/)).toBeVisible()
        await expect.soft(row.getByText(/^Platz [123]$/)).toBeAttached()
        if (index === 0)
          await expect
            .soft(row.getByText("Platz 1", { exact: true }))
            .toBeAttached()
      }
      await host.screenshot({
        path: testInfo.outputPath("gesamtrangliste-host.png"),
      })
    })

    await test.step("P14: Zurück restores the podium without replaying its entrance", async () => {
      await host.getByRole("button", { name: "Zurück", exact: true }).click()
      await expect(podium).toBeVisible({ timeout: 15_000 })
      // Animation events are delivered on a rendering frame after the DOM update.
      await host.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          }),
      )
      await host.screenshot({
        path: testInfo.outputPath("podium-zurueck-host.png"),
      })
      await expect
        .soft(documentRoot, "The podium entrance does not play again")
        .toHaveAttribute("data-podium-animationstart", "1")
      await expect(winner, "The winning name returns already revealed").toHaveCSS(
        "opacity",
        "1",
        { timeout: 1_500 },
      )
    })

    await test.step("P16: Beenden ends the finished game without a forced click or a question", async () => {
      await host
        .getByRole("button", { name: "Beenden", exact: true })
        .click({ timeout: 4_000 })
      await expect(host).toHaveURL(/\/manager\/config/)
      await expect(host.getByRole("alertdialog")).toHaveCount(0)
      expect(
        sent.filter((message) => message.includes('"manager:endGame"')),
        "The host ends the game once",
      ).toHaveLength(1)
    })
  } finally {
    await game.cleanup()
  }
})

test("a paired display shows the ranking between two questions, then the podium", async ({
  page: host,
  browser,
}) => {
  const game = await openLiveGame(host, {
    questions: [
      ...questions,
      { ...questions[0], question: "Wie viel ist drei plus drei?", answers: ["Sieben", "Acht", "Neun", "Sechs"], solutions: [3] },
    ],
    endScreen: "full",
  })
  try {
    // The error page makes room for the next state, so a look at the end would miss it.
    // Kept here, as a reload would clear a mark in the document.
    const errorPages: string[] = []
    const beamer = await openBeamer(browser, game, async (page) => {
      await page.exposeFunction("reportErrorPage", (text: string) => { errorPages.push(text) })
      await page.addInitScript(() => {
        new MutationObserver(() => {
          const errorPage = document.querySelector('[data-testid="error-page"]')
          if (errorPage) {
            (window as unknown as { reportErrorPage: (text: string) => void })
              .reportErrorPage(errorPage.textContent ?? "")
          }
        }).observe(document, { childList: true, subtree: true })
      })
    })
    const players = await Promise.all(
      phones.map((phone) => joinLivePlayer(browser, game, phone)),
    )
    const answer = (right: string, wrong: string) =>
      Promise.all(
        players.map((player, index) =>
          answerLiveQuestion(player, index === 0 ? right : wrong),
        ),
      )
    await startLiveGame(game)

    await test.step("Ranking after the first question, one player with a trophy", async () => {
      await answer("Vier", "Drei")
      await expect(host.getByTestId("responses-view")).toBeVisible({ timeout: 20_000 })
      const next = host.getByTestId("next-btn")
      await next.click()
      await expect(beamer.getByTestId("leaderboard-table")).toBeVisible({ timeout: 20_000 })
      for (const { name } of phones) {
        await expect(beamer.getByTestId(`leaderboard-row-${name}`)).toBeVisible()
      }
      await expect(beamer.getByTestId("leaderboard-banner-slot")).toContainText(phones[0].name, {
        timeout: 10_000,
      })
      await next.click()
    })

    await test.step("Podium after the second question", async () => {
      await answer("Sechs", "Acht")
      await advanceLiveQuestion(game, true)
      await walkThroughAwards(host)
      await expect(beamer.getByTestId("podium")).toBeVisible({ timeout: 20_000 })
      await expect(winnerName(beamer)).toHaveCSS("opacity", "1", { timeout: 45_000 })
    })
    expect(errorPages, "The error page never showed").toEqual([])
  } finally {
    await game.cleanup()
  }
})

test("Deep Sea finale marks the winner's own row in the table with an opaque surface", async ({
  page: host,
  browser,
}) => {
  const game = await openLiveGame(host, {
    questions,
    experienceMode: "deep_sea_escape",
  })
  try {
    const players = await Promise.all(
      phones.map((phone) => joinLivePlayer(browser, game, phone)),
    )
    await startLiveGame(game)
    await expect(host.getByTestId("deep-sea-display")).toBeVisible()
    await Promise.all(
      players.map((player, index) =>
        answerLiveQuestion(player, index === 0 ? "Vier" : "Drei"),
      ),
    )
    const next = host
      .getByTestId("next-btn")
      .and(host.getByRole("button", { name: "Weiter", exact: true }))
    await next.click({ timeout: 25_000 })
    game.finalAdvanceSent = true

    for (const player of players) await expect(finale(player)).toBeVisible({ timeout: 15_000 })
    // Whoever has a place finds the table behind a button.
    for (const [index, player] of players.slice(0, 1).entries()) {
      const { name, viewport } = phones[index]
      await test.step(`P5: own standings row at ${viewport.width}×${viewport.height}`, async () => {
        await finale(player).getByRole("button", { name: "Rangliste", exact: true }).click()
        const ownRow = finale(player).locator('[aria-current="true"]')
        await expect(ownRow).toContainText(name)
        await expect(ownRow).toHaveCSS("opacity", "1")
        const alpha = await ownRow.evaluate((row) => {
          const canvas = document.createElement("canvas")
          canvas.width = canvas.height = 1
          const context = canvas.getContext("2d")!
          context.fillStyle = getComputedStyle(row).backgroundColor
          context.fillRect(0, 0, 1, 1)
          return context.getImageData(0, 0, 1, 1).data[3]
        })
        expect(alpha, "The background of the player's row is fully opaque").toBe(255)
      })
    }
  } finally {
    await game.cleanup()
  }
})

test("private classic finale shows own results and hides other players", async ({
  page: host,
  browser,
}) => {
  const game = await openLiveGame(host, { questions, endScreen: "private" })
  try {
    const [lena, nora] = await Promise.all(
      phones.slice(0, 2).map((phone) => joinLivePlayer(browser, game, phone)),
    )
    await playToEnd(game, [
      [
        { page: lena, answer: "Vier" },
        { page: nora, answer: "Drei" },
      ],
    ])
    await expect(finale(lena).getByText("Plätze werden heute nicht gezeigt.")).toBeVisible({ timeout: 15_000 })
    await expect(finale(lena).getByRole("heading", { name: /^Lena, du hast 1$/ })).toBeVisible()
    await expect(finale(lena).getByText(place), "A private finale shows no place").toHaveCount(0)
    await expect(
      lena.getByText("Nora", { exact: true }),
      "P17: a private finale hides other players",
    ).toHaveCount(0)
  } finally {
    await game.cleanup()
  }
})
