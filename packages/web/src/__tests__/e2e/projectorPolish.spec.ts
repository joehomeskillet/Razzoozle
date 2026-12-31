import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import { ANSICHTEN, GAME_ID, roster, type Ansicht, type Game } from "./fixtures/ansichten"
import { buildApp, open } from "./fixtures/app"
import { freeze, measure, takeFallbacks } from "./fixtures/kontrast"
import game from "../../locales/de/game.json" with { type: "json" }

const view = (id: string) => ANSICHTEN.find(candidate => candidate.id === id)!
const sizes = [
  { width: 1366, height: 768 }, { width: 1920, height: 1080 },
  { width: 1024, height: 768 }, { width: 960, height: 540 },
]
const intro = (id: string) => ({
  ...view("58"), experience: { ...view(id).experience!, phase: "intro", answered: 0, subject: "Schweizer Geografie" },
})
const paused = (id: string, audience: "presenter" | "display"): Ansicht => ({
  ...view("67"), audience, experience: view(id).experience, shows: "h2",
  act: audience === "display"
    ? (_, socket) => socket.receive(EVENTS.DISPLAY.PAUSED, { gameId: GAME_ID, paused: true })
    : undefined,
})
const finish = (id: string): Ansicht => ({
  ...view(id), experience: {
    ...view(id).experience!, resultsProjection: {
      displayResults: [{ username: "Lena", points: 21400, rank: 1 }, { username: "Mia", points: 9400, rank: 2 }],
      teamStandings: [{ teamId: "red", points: 21400, playerCount: 4, rank: 1 }, { teamId: "blue", points: 9400, playerCount: 3, rank: 2 }],
    },
  },
})
const strip: Ansicht = {
  ...view("45"), data: { ...view("45").data, teamStandings: finish("69b").experience!.resultsProjection!.teamStandings },
}
const names = view("4").players!
const lobby = (audience: "presenter" | "display"): Ansicht => ({
  ...view(audience === "display" ? "11" : "4"), audience, players: names, shows: '[data-testid="game-pin"]',
  data: { ...view("11").data, totalPlayers: names.length, lobbyPlayers: roster(names) },
})
const gaps = (count: number): Ansicht => ({
  ...view("29"),
  data: { ...view("29").data, segments: Array.from({ length: count + 1 }, (_, index) => index === count ? "." : " "),
    slotOptions: Array.from({ length: count }, () => ["Uri", "Bern", "Graubünden"]) },
})
const gapReveal: Ansicht = {
  ...view("39"), data: { ...view("39").data, type: "fill-blank",
    segments: ["Der Rhein entspringt im Kanton ", " und mündet in die ", "."], correctOptions: ["Graubünden", "Nordsee"] },
}
const orderReveal: Ansicht = {
  ...view("39"), data: { ...view("39").data, type: "sequencing", question: "Ordne den Ablauf.",
    correctOrder: ["a", "b", "c"], items: [{ id: "a", label: "Wasser kochen" }, { id: "b", label: "Tee aufgiessen" }, { id: "c", label: "Ziehen lassen" }] },
}
const matchReveal: Ansicht = {
  ...view("39"), data: { ...view("39").data, type: "matching", question: "Ordne die Hauptstädte zu.",
    correctMatchPairs: [["Schweiz", "Bern"], ["Italien", "Rom"]] },
}

test.use({ contextOptions: { reducedMotion: "reduce" } })
test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})

async function show(page: Page, scene: Ansicht, size = sizes[0]) {
  await open(page, { ...scene, settle: 250 }, "", size)
}

test("Auto-Modus has contrast on world titles and during play", async ({ page }) => {
  test.setTimeout(120_000)
  for (const [id, stage] of [["59", "flower-battle-display"], ["63", "pyramid-display"], ["65", "deep-sea-display"]]) {
    for (const scene of [intro(id), { ...view(id), shows: `[data-testid="${stage}"]` }]) {
      await show(page, scene)
      await freeze(page)
      await takeFallbacks(page)
      const { texts, findings } = await measure(page, true)
      expect(texts).toContain(game.controls.autoMode)
      expect.soft(findings.filter(actual => actual.kind === "contrast" && actual.text === game.controls.autoMode)).toEqual([])
    }
  }
})

test("choice labels stay put and the letters are only accessible names", async ({ page }) => {
  for (const audience of ["presenter", "display"] as const) {
    let game!: Game
    await show(page, { ...view("16"), audience, act: async (_, socket) => { game = socket } })
    const text = page.getByTestId("answer-btn-0").locator("[data-tile-text]")
    const before = (await text.boundingBox())!
    await expect.soft(text).toHaveText("Zürich")
    await expect(page.getByTestId("answer-btn-0").getByRole("img", { name: "A", exact: true })).toHaveCount(1)
    await game.receive(EVENTS.GAME.STATUS, { name: "SHOW_RESPONSES", data: view("36").data })
    await expect(page.getByTestId("distribution-bar-0")).toBeAttached()
    await expect.soft(text).toHaveText("Zürich")
    await expect.soft(page.getByTestId("distribution-bar-0").locator("..")).toHaveText("5")
    const after = (await text.boundingBox())!
    expect.soft(after.x).toBeCloseTo(before.x, 0)
    expect.soft(after.y).toBeCloseTo(before.y, 0)
  }
})

test("up to eight gaps leave padding around the choices and beside the number", async ({ page }) => {
  for (const count of [1, 2, 8]) {
    await show(page, gaps(count))
    const board = page.getByTestId("slot-board")
    await expect(board.getByRole("list")).toHaveCount(count)
    for (const tile of await board.getByRole("listitem").all()) {
      expect.soft(await tile.evaluate(element => {
        const style = getComputedStyle(element)
        return parseFloat(style.paddingLeft) / parseFloat(style.fontSize)
      })).toBeGreaterThanOrEqual(.349)
    }
    if (count > 1) {
      const first = board.getByRole("list").first()
      const number = first.locator("..").getByText("1", { exact: true })
      const gap = await number.evaluate(element => {
        const range = document.createRange()
        range.selectNodeContents(element)
        return element.nextElementSibling!.getBoundingClientRect().left - range.getBoundingClientRect().right
      })
      expect.soft(gap).toBeGreaterThanOrEqual(12)
    }
  }
})

test("sentences, order and matches fill the answer field with the solution colour", async ({ page }) => {
  for (const [scene, answer] of [
    [view("39"), "Im Winter fahren wir mit dem Zug in die Berge"],
    [gapReveal, "Der Rhein entspringt im Kanton Graubünden und mündet in die Nordsee."],
    [orderReveal, "Wasser kochen"],
    [matchReveal, "Bern"],
  ] as const) {
    await show(page, scene)
    const field = page.locator(".stage-board-below")
    await expect.soft(field).toHaveClass(/bg-board-right/)
    await expect.soft(field.getByText(answer, { exact: scene !== matchReveal })).toBeVisible()
  }
})

test("team values use Swiss grouping from 10000 and the world headings have no pictures", async ({ page }) => {
  test.setTimeout(90_000)
  await show(page, strip)
  const teamStrip = page.getByTestId("team-strip")
  await expect.soft(teamStrip).toContainText("21’400")
  await expect(teamStrip).toContainText("9400")
  for (const id of ["69a", "69b", "69c"]) {
    await show(page, finish(id))
    const finale = page.getByTestId("finale-container")
    await expect.soft(finale.locator("header img")).toHaveCount(0, { timeout: 1000 })
    await expect.soft(finale.getByText("21’400", { exact: true }).last()).toBeVisible({ timeout: 1000 })
    await expect(finale.getByText("9400", { exact: true }).last()).toBeVisible()
    if (id === "69b") await expect(finale.getByText(game.finalResults.pyramidRanking)).toBeInViewport()
  }
})

test("Zimmermann fits on one line at 1366 with 45 players", async ({ page }) => {
  for (const audience of ["presenter", "display"] as const) {
    await show(page, lobby(audience))
    const name = page.locator('[data-username="Zimmermann"] > :first-child > span:last-child')
    const { lines, size } = await name.evaluate(element => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return { lines: range.getClientRects().length, size: parseFloat(getComputedStyle(element).fontSize) }
    })
    expect.soft(lines).toBe(1)
    expect.soft(size).toBeGreaterThanOrEqual(20)
  }
})

test("world pause uses the classic stage and only the host can resume", async ({ page }) => {
  for (const audience of ["presenter", "display"] as const) {
    await show(page, paused("59", audience))
    await expect.soft(page.getByTestId("stage-pause-figure")).toBeVisible({ timeout: 1000 })
    await expect(page.getByTestId("resume-game")).toHaveCount(audience === "presenter" ? 1 : 0)
    await expect(page.getByRole("heading", { name: game.pause.paused })).toBeInViewport()
  }
})

test("the narrow world title puts the picture above the copy without the team HUD", async ({ page }) => {
  await show(page, { ...intro("63"), audience: "display" }, sizes[3])
  const title = page.getByRole("heading", { name: "Schweizer Geografie" })
  const board = title.locator("xpath=ancestor::section[1]")
  await expect(title).toBeInViewport({ ratio: 1 })
  await expect(board.getByText(game.finalResults.pyramidRanking)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole("region", { name: /Pyramide/ })).toHaveCount(0)
  const art = board.locator('img[alt=""]')
  await expect(art).toBeInViewport({ ratio: 1 })
  const { y, height } = (await art.boundingBox())!
  expect((await title.boundingBox())!.y).toBeGreaterThanOrEqual(y + height)
})

if (process.env.Z062_SHOTS) {
  for (const audience of ["presenter", "display"] as const) {
    for (const size of sizes) {
      test(`Z062 photos ${audience} ${size.width}`, async ({ page }) => {
        test.setTimeout(180_000)
        const scenes = {
          choice: view("16"), distribution: view("36"), gaps: view("29"), "eight-gaps": gaps(8),
          sentence: view("39"), "gap-sentence": gapReveal, order: orderReveal, matches: matchReveal,
          "team-strip": strip, "team-column": { ...strip, data: { ...strip.data, view: "top5" } },
          "flower-finish": finish("69a"), "pyramid-finish": finish("69b"), "sea-finish": finish("69c"),
          "flower-title": intro("59"), "pyramid-title": intro("63"), "sea-title": intro("65"),
          lobby: lobby(audience), "world-pause": paused("59", audience),
        }
        for (const [name, scene] of Object.entries(scenes)) {
          if (process.env.Z062_SCENE && process.env.Z062_SCENE !== name) continue
          await show(page, { ...scene, audience }, size)
          if (name === "distribution") {
            await expect(page.getByTestId("distribution-bar-3").locator("..").getByText("1", { exact: true })).toHaveCSS("opacity", "1")
          }
          await page.screenshot({ path: join(process.env.Z062_SHOTS!, `${audience}-${size.width}-${name}.png`) })
        }
      })
    }
  }
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    test(`Z062 photos phone ${size.width}`, async ({ page }) => {
      await show(page, { ...view("16"), audience: "player", shows: '[data-testid="answer-btn-0"]' }, size)
      await page.screenshot({ path: join(process.env.Z062_SHOTS!, `player-${size.width}-choice.png`) })
    })
  }
}
