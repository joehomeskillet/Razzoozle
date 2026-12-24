import { expect, test, type Locator, type Page } from "@playwright/test"
import { joinLivePlayer, openLiveGame, playToEnd } from "./helpers/live-game"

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
  contextOptions: { reducedMotion: "reduce" },
  trace: "off",
  screenshot: "off",
  video: "off",
})
test.setTimeout(150_000)

function personalResult(page: Page, title: string): Locator {
  return page.getByText(title, { exact: true }).locator("..")
}

const place = /^\d+\. Platz$/
const personalPoints = /^\d+ Pkt\.$/

test("classic finale shows the podium, readable results and exit confirmation", async ({
  page: host,
  browser,
}) => {
  const game = await openLiveGame(host, { questions, endScreen: "full" })
  try {
    const players = await Promise.all(
      phones.map((phone) => joinLivePlayer(browser, game, phone)),
    )
    await playToEnd(game, [
      players.map((page, index) => ({
        page,
        answer: index === 0 ? "Vier" : "Drei",
      })),
    ])

    await test.step("P2/P13: the host sees the classic podium", async () => {
      const podium = host.getByTestId("podium")
      await expect
        .soft(podium, "Classic mode has a podium after the last question")
        .toBeVisible({ timeout: 15_000 })
    })

    for (const [index, player] of players.entries()) {
      const { name, viewport } = phones[index]
      await test.step(`P1/P15: rank and points fit on ${viewport.width}×${viewport.height}`, async () => {
        const result = personalResult(player, game.title)
        await expect(result).toBeVisible()
        await expect
          .soft(
            result.getByText(place),
            "Personal rank is in the initial viewport",
          )
          .toBeInViewport({ ratio: 1, timeout: 2_000 })
        await expect
          .soft(
            result.getByText(personalPoints),
            "Personal points are in the initial viewport",
          )
          .toBeInViewport({ ratio: 1, timeout: 2_000 })
      })

      await test.step(`P5: ${name}'s row has a visible surface`, async () => {
        const classicList = player
          .getByRole("heading", { name: "Top 3", exact: true })
          .locator("..")
        const standings = player
          .getByTestId("finale-container")
          .or(classicList)
          .first()
        const ownRow = standings
          .getByText(name, { exact: true })
          .locator("../..")
        await expect.soft(ownRow).toBeVisible()
        await expect
          .soft(ownRow, "Own ranking row has a painted background")
          .not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)", {
            timeout: 2_000,
          })
      })
    }

    await test.step("P16: Beenden opens the confirmation without a forced click", async () => {
      const exit = host.getByRole("button", { name: "Beenden", exact: true })
      const confirm = host.getByRole("alertdialog", {
        name: "Spiel wirklich beenden?",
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

    await test.step("P14: Gesamtrangliste lists rank, name and points instead of JSON", async () => {
      await host
        .getByRole("button", { name: "Gesamtrangliste", exact: true })
        .click()
      await expect(
        host.getByRole("button", { name: "Zurück", exact: true }),
      ).toBeVisible()
      await expect
        .soft(host.getByText(/"displayResults":/), "No raw results projection")
        .toHaveCount(0)
      const standings = host.getByRole("region", { name: "Gesamtrangliste" })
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
    })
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
    const result = personalResult(lena, game.title)
    await expect(result.getByText(place)).toBeVisible({ timeout: 15_000 })
    await expect(result.getByText(personalPoints)).toBeVisible()
    await expect(
      lena.getByText("Nora", { exact: true }),
      "P17: a private finale hides other players",
    ).toHaveCount(0)
  } finally {
    await game.cleanup()
  }
})
