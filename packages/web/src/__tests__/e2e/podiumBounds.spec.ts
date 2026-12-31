// Podium, overall standings and the results of the game worlds in the real app, above the
// landscape. Set STAGE_SHOTS_DIR to keep the images.
import { join } from "node:path"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import { DEFAULT_THEME } from "../../../../common/src/types/theme"
import type { ExperienceTransition } from "../../../../common/src/types/game/experience"
import de from "../../locales/de/game.json" with { type: "json" }
import it from "../../locales/it/game.json" with { type: "json" }
import es from "../../locales/es/game.json" with { type: "json" }
import { buildApp, open } from "./fixtures/app"
import { ANSICHTEN, GAME_ID, INVITE_CODE, roster, type Ansicht, type Game } from "./fixtures/ansichten"

// A trace holds the whole app once per page.
test.use({ trace: "off", screenshot: "off" })
test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})

const laptop = { width: 1366, height: 768 }
const projector = { width: 1920, height: 1080 }

const winners = ["Maximilian von G.", "Anna-Katharina", "Lena"]
const people = (count: number) => roster(Array.from({ length: count }, (_, i) => winners[i] ?? `Alessandra ${i + 1}`))
const teamStandings = ["red", "green", "blue", "yellow"].map((teamId, i) =>
  ({ teamId, points: 21_400 - i * 3170, playerCount: 6, rank: i + 1 }))
const finished = (count: number, teams = false) =>
  ({ subject: "Schweizer Geografie", top: people(count), endScreen: "full", ...(teams && { teamStandings }) })
const ending = (mode: string, terminalView: "final_results" | "recap_leaderboard", count: number): ExperienceTransition => ({
  mode, phase: "game_complete", terminalView,
  resultsProjection: {
    displayResults: people(count).map(({ username, points }, i) => ({ username, points, rank: i + 1 })),
    ...(mode !== "deepSeaEscape" && { teamStandings }),
  },
})

/** The end of a game on one screen. */
async function finale(page: Page, viewport: typeof laptop, audience: "presenter" | "display", view: Partial<Ansicht> = {}) {
  let game!: Game
  await open(page, {
    id: "podium", name: "podium", audience, status: "FINISHED", data: finished(3), content: [], settle: 300,
    shows: '[data-testid="podium"]', act: async (_page, remote) => { game = remote }, ...view,
  }, "", viewport)
  return game
}

async function shoot(page: Page, name: string) {
  const dir = process.env.STAGE_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`) })
}

/** Not the card a sticker is made from, which waits off screen. */
const seen = (page: Page) => page.locator(':not([aria-hidden="true"] *)')

/** Nothing cuts or covers the parts. */
async function expectWhole(parts: Locator) {
  await expect(parts.first()).toBeVisible()
  expect(await parts.evaluateAll((elements) => elements.filter((el) => {
    const { top, bottom, left, right } = el.getBoundingClientRect()
    const x = (left + right) / 2
    const y = (top + bottom) / 2
    return [[x, top + 1], [x, bottom - 1], [left + 1, y], [right - 1, y]]
      .some(([a, b]) => !el.contains(document.elementFromPoint(a, b)))
  }).map((el) => el.textContent))).toEqual([])
}

/** The last row reads every text, and none stands on the landscape. The controls of the host are exempt. */
async function expectReadable(page: Page) {
  const { texts, landscape } = await page.evaluate(() => {
    const landscape = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--landscape-h")) || 0
    const texts: { text: string, size: number, bottom: number, right: number, cut: boolean }[] = []
    const walker = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement!
      const { width, height, right, bottom } = el.getBoundingClientRect()
      const text = walker.currentNode.textContent!.trim()
      if (!text || width <= 1 || height <= 1 || right < 0) continue
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
      if (el.closest('[data-testid="presenter-toolbar"], button, .sr-only')) continue
      texts.push({ text, size: parseFloat(getComputedStyle(el).fontSize), bottom, right, cut: el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline" })
    }
    return { texts, landscape }
  })
  const { width, height } = page.viewportSize()!
  expect(texts.length).toBeGreaterThan(3)
  expect(texts.filter(({ size }) => size < 26 * width / 1366 - 0.1)).toEqual([])
  expect(texts.filter(({ bottom, right }) => bottom > height - landscape + 0.5 || right > width)).toEqual([])
  expect(texts.filter(({ cut }) => cut)).toEqual([])
  return landscape
}

/** Whole rows only, and below them how many are missing. */
async function expectRanking(page: Page, listed: number, atLeast: number) {
  const rows = page.locator("[data-ranking-row]:visible")
  await expectWhole(rows)
  const count = await rows.count()
  expect(count).toBeGreaterThanOrEqual(atLeast)
  const hint = page.getByTestId("ranking-more")
  if (count === listed) return
  await expect(hint).toHaveText(listed - count === 1 ? "und 1 weitere Person" : `und ${listed - count} weitere`)
  await expect(hint).toBeInViewport({ ratio: 1 })
  const { y, height } = (await rows.last().boundingBox())!
  expect((await hint.boundingBox())!.y).toBeGreaterThanOrEqual(y + height - 0.5)
}

for (const [screen, locale, viewport] of [
  ["presenter", "fr", { width: 1024, height: 768 }],
  ["display", "zh", { width: 960, height: 540 }],
] as const) {
  test(`Z043 ${screen} keeps the school theme and fits 40 places in ${locale}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const data = finished(40, true)
    if (locale === "zh") data.top[0].username = "王小明"
    let game!: Game
    await open(page, {
      id: "podium", name: "podium", audience: screen, status: "FINISHED", data, content: [], settle: 300,
      shows: '[data-testid="podium"]', act: async (_page, remote) => { game = remote },
    }, "", viewport, locale)
    const theme = { ...DEFAULT_THEME, colorPrimary: "#582d49", logo: "/media/karte.svg" }
    await game.receive(EVENTS.MANAGER.THEME, theme)
    await expect.poll(() => page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim().toLowerCase(),
    )).toBe(theme.colorPrimary)
    const podium = page.getByTestId("podium")
    await expect(podium.getByTestId("podium-figures")).toHaveCount(0)
    await expect(podium.getByTestId("winning-team-animal")).toHaveCount(0)
    for (const { username } of data.top.slice(0, 3)) {
      await expectWhole(podium.getByText(username, { exact: true }).and(seen(page)))
    }
    await expectReadable(page)
    await shoot(page, `school-podium-${screen}-${locale}`)
    await game.receive(EVENTS.EXPERIENCE.TRANSITION, {
      ...ending("classic", "recap_leaderboard", 40), revision: 1,
      resultsProjection: { displayResults: data.top.map(({ username, points }, i) => ({ username, points, rank: i + 1 })) },
    })
    const rows = page.getByTestId("final-standings").getByRole("listitem")
    await expect(rows).toHaveCount(40)
    await expectWhole(rows)
    expect(await rows.evaluateAll(items => Math.min(...items.map(item => parseFloat(getComputedStyle(item).fontSize))))).toBeGreaterThanOrEqual(26 * viewport.width / 1366 - 0.1)
    await expectReadable(page)
    await shoot(page, `school-standings-${screen}-${locale}`)
  })
}

test("Z043 the short presenter stage keeps all five ranks beside the teams", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const roster = people(24).map((player, i) => i === 0 ? { ...player, achievements: ["first_correct"] } : player)
  const game = await finale(page, { width: 960, height: 540 }, "presenter", {
    status: "SHOW_LEADERBOARD", shows: '[data-testid="leaderboard-table"]',
    data: { leaderboard: roster, oldLeaderboard: roster, view: "top5", teamStandings },
  })
  const rows = page.getByTestId("leaderboard-table").locator("[data-ranking-row]:visible")
  await expect(rows).toHaveCount(5)
  await expectWhole(rows)
  await expectWhole(page.getByTestId("team-leaderboard"))
  await expect(page.getByTestId("ranking-more")).toHaveText("und 19 weitere")
  const award = page.getByText("holt die Trophäe «Erste richtige Antwort»", { exact: true })
  await expect(award).toBeVisible()
  expect(await award.evaluate(el => el.parentElement!.scrollHeight - el.parentElement!.clientHeight)).toBeLessThanOrEqual(1)

  await game.receive(EVENTS.GAME.STATUS, { name: "FINISHED", data: finished(40, true) })
  const teamCounts = page.getByTestId("podium").getByTestId("team-leaderboard").getByText("6 Spieler", { exact: true })
  await expect(teamCounts).toHaveCount(4)
  expect(await teamCounts.evaluateAll(items => items.filter(el => el.scrollWidth > el.clientWidth + 1))).toEqual([])
  await game.receive(EVENTS.EXPERIENCE.TRANSITION, { ...ending("classic", "recap_leaderboard", 40), revision: 1 })
  const overall = page.getByTestId("final-standings").getByRole("listitem")
  await expect(overall).toHaveCount(40)
  await expectWhole(overall)
})

test("Z043B enlarges the podium without losing names, trophies or stickers", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const data = finished(24, true)
  data.top[0].username = "Lena"
  data.top[0].achievements = ["first_correct"]
  data.top[1].username = "Anna"
  data.top[2].username = "Maximilian Zimmermann"
  const game = await finale(page, laptop, "presenter", { data })
  const podium = page.getByTestId("podium")
  const [winner, second, third] = data.top.slice(0, 3).map(({ username }) =>
    podium.getByText(username, { exact: true }).and(seen(page)))
  const fontSize = (name: Locator) => name.evaluate(el => parseFloat(getComputedStyle(el).fontSize))
  expect.soft(await fontSize(winner!)).toBeGreaterThan(await fontSize(second!))
  expect.soft(await fontSize(third!)).toBeLessThan(await fontSize(second!))
  expect.soft(await third!.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
  const avatar = podium.getByTestId("podium-winner-name").locator("..").getByRole("img").first()
  expect.soft((await avatar.boundingBox())!.height).toBeGreaterThanOrEqual(80)
  const scores = await Promise.all(data.top.slice(0, 3).map(({ points }) =>
    podium.getByText(String(points), { exact: true }).and(seen(page)).boundingBox()))
  expect.soft(Math.max(...scores.map(box => box!.y)) - Math.min(...scores.map(box => box!.y))).toBeLessThan(1)
  const trophy = podium.getByRole("img", { name: /first correct/ }).and(seen(page))
  expect.soft((await trophy.boundingBox())!.width).toBeGreaterThanOrEqual(40)
  await expectWhole(podium.getByRole("button", { name: "Sticker erstellen" }))

  const figures = podium.getByTestId("podium-figures")
  const board = (await podium.boundingBox())!
  expect.soft((await figures.boundingBox())!.height / board.height).toBeGreaterThanOrEqual(0.35)
  await expect(figures).toBeVisible()
  for (const characterMode of ["off", "reduced"] as const) {
    await game.receive(EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, characterMode })
    await expect(figures).toHaveCount(0)
  }
})

test("Z043B the stage trophy beside a ranked name is readable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const leaderboard = people(24)
  leaderboard[0].achievements = ["first_correct"]
  await finale(page, laptop, "display", {
    status: "SHOW_LEADERBOARD", shows: '[data-testid="leaderboard-table"]',
    data: { leaderboard, oldLeaderboard: leaderboard, view: "top5", teamStandings },
  })
  const trophy = page.getByTestId("leaderboard-row-achievements").getByTestId("achievement-tile")
  await expectWhole(trophy)
  expect((await trophy.boundingBox())!.width).toBeGreaterThanOrEqual(40)
})

test("Z043B the short team podium keeps trophies, scores and sticker actions in view", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const data = finished(40, true)
  data.top[2].achievements = ["first_correct"]
  await finale(page, { width: 960, height: 540 }, "presenter", { data })
  const podium = page.getByTestId("podium")
  await expect(podium.getByTestId("podium-figures")).toHaveCount(0)
  await expectWhole(podium.getByRole("button", { name: "Sticker erstellen" }))
  await expectWhole(podium.getByRole("img", { name: /first correct/ }).and(seen(page)))
  await expectWhole(podium.locator(".stage-podium-score"))
  await expect(podium.getByTestId("ranking-more")).toBeInViewport({ ratio: 1 })
})

for (const withTeams of [false, true]) {
  test(`Z043C the short presenter podium clears the quiz title (${withTeams ? "teams" : "individuals"})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const data = finished(40, withTeams)
    data.top[0].achievements = ["first_correct"]
    await finale(page, { width: 960, height: 540 }, "presenter", { data })
    const podium = page.getByTestId("podium")
    const title = podium.getByRole("heading", { name: data.subject, exact: true })
    const heading = (await title.boundingBox())!
    const winner = podium.locator('.stage-podium-step[data-place="1"]').first()
    expect((await winner.boundingBox())!.y).toBeGreaterThanOrEqual(heading.y + heading.height - 0.5)
    await expectWhole(title)
  })
}

for (const screen of ["presenter", "display"] as const) for (const locale of ["de", "it", "es"] as const) {
  test(`Z043C ${screen} separates team counts and points in ${locale}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const label = { de, it, es }[locale].teamLeaderboard.players_other
    const ranking = { leaderboard: people(40), oldLeaderboard: people(40), view: "top5" }
    let game!: Game
    await open(page, {
      id: "podium", name: "podium", audience: screen, status: "SHOW_LEADERBOARD",
      data: { ...ranking, teamStandings }, content: [], settle: 300,
      shows: '[data-testid="leaderboard-table"]', act: async (_page, remote) => { game = remote },
    }, "", { width: 1024, height: 768 }, locale)
    for (const viewport of [{ width: 1024, height: 768 }, { width: 960, height: 540 }]) {
      await page.setViewportSize(viewport)
      for (const count of [3, 12, 20]) {
        const teams = teamStandings.slice(0, count === 3 ? 4 : 2).map(team => ({ ...team, playerCount: count }))
        for (const status of ["SHOW_LEADERBOARD", "FINISHED"] as const) {
          await game.receive(EVENTS.GAME.STATUS, {
            name: status,
            data: { ...(status === "FINISHED" ? finished(count === 3 ? 12 : count * 2) : ranking), teamStandings: teams },
          })
          const table = page.getByTestId(status === "FINISHED" ? "podium" : "leaderboard-table")
          const counts = table.getByTestId("team-leaderboard").getByText(label.replace("{{count}}", String(count)), { exact: true })
          await expect(counts).toHaveCount(teams.length)
          const collisions = await counts.evaluateAll(items => items.flatMap(el => {
            const range = document.createRange()
            range.selectNodeContents(el)
            const count = range.getBoundingClientRect()
            const row = el.closest(".stage-ranking-band")!
            const score = row.querySelector("[data-team-bar]")!.nextElementSibling!.getBoundingClientRect()
            const sameLine = count.top < score.bottom && count.bottom > score.top
            return count.right > row.getBoundingClientRect().right || (sameLine && count.right + 4 > score.left)
              ? [el.textContent] : []
          }))
          expect.soft(collisions, `${status}, ${viewport.width}px, ${count} players`).toEqual([])
        }
      }
    }
  })
}

test("Z043B the PIN-paired beamer can show a restored podium", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await finale(page, laptop, "display", {
    status: undefined,
    path: `/satellite/${GAME_ID}#pin=${INVITE_CODE}`,
    act: async (_page, game) => {
      await game.receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
        gameId: GAME_ID, hasControl: false, status: { name: "FINISHED", data: finished(24, true) },
        players: [], currentQuestion: { current: 6, total: 6 },
      })
      await game.receive(EVENTS.DISPLAY.PAIR_SUCCESS, { gameId: GAME_ID })
    },
  })
  const podium = page.getByTestId("podium")
  await expect(podium.getByTestId("podium-figures").locator("svg")).toHaveCount(2)
  await expect(podium.getByRole("button", { name: "Sticker erstellen" })).toHaveCount(0)
  await expectReadable(page)
})

test("Z043C P3 the short ranking reserves its trophy line before it appears", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const leaderboard = people(24)
  leaderboard[0] = { ...leaderboard[0], username: "Maximilian-Alexander Zimmermann", achievements: ["first_correct"] }
  await finale(page, { width: 960, height: 540 }, "presenter", {
    status: "SHOW_LEADERBOARD", shows: '[data-testid="leaderboard-table"]', settle: 0,
    data: { leaderboard, oldLeaderboard: leaderboard, view: "top5", teamStandings },
  })
  const slot = page.getByTestId("leaderboard-banner-slot")
  await expect(slot).toBeEmpty()
  const table = page.getByTestId("leaderboard-table")
  const top = (await table.boundingBox())!.y
  await expect(slot.getByText(leaderboard[0].username, { exact: true })).toBeVisible()
  expect((await table.boundingBox())!.y).toBeCloseTo(top, 0)
  const name = table.getByText(leaderboard[0].username, { exact: true })
  await expect(name).toBeVisible()
  expect(await name.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const row = table.locator("[data-ranking-row]").first()
  await expect(row).toHaveCSS("border-radius", "0px")
  await page.setViewportSize({ width: 767, height: 600 })
  await expect(name).not.toHaveAttribute("data-stage-ranking-name")
  expect(await name.evaluate(el => (el as HTMLElement).style.fontSize)).toBe("")
})

test("Z043C P3 all three boards start at 768px and overall ranks leave space for names", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const data = finished(40)
  const game = await finale(page, { width: 768, height: 600 }, "display")
  await expect(page.locator(".stage-podium-step")).toHaveCount(3)
  await game.receive(EVENTS.GAME.STATUS, { name: "SHOW_LEADERBOARD", data: { leaderboard: data.top, oldLeaderboard: data.top, view: "top5" } })
  await expect(page.locator("[data-ranking-row].stage-ranking-band")).toHaveCount(5)
  await game.receive(EVENTS.GAME.STATUS, { name: "FINISHED", data })
  await game.receive(EVENTS.EXPERIENCE.TRANSITION, { ...ending("classic", "recap_leaderboard", 40), revision: 1 })
  const overall = page.getByTestId("final-standings")
  await expect(overall.getByRole("heading")).toHaveClass(/stage-ranking-head/)
  const rank = overall.getByRole("listitem").first()
  await expect(rank).toHaveCSS("border-radius", "0px")
  expect(await rank.evaluate(el => parseFloat(getComputedStyle(el).columnGap) / parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(0.29)
})

test("Z043C P3 the podium hides the ranking until there is room for a whole row", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await finale(page, { width: 960, height: 350 }, "presenter", { data: finished(24, true) })
  const podium = page.getByTestId("podium")
  const heading = podium.getByRole("heading", { name: "Rangliste", exact: true })
  await expect(heading).toBeHidden()
  await expect(podium.getByTestId("ranking-more")).toBeHidden()
  await page.setViewportSize(laptop)
  await expect(heading).toBeVisible()
  await expect(podium.locator("[data-ranking-row]:visible").first()).toBeVisible()
})

for (const screen of ["presenter", "display"] as const) {
  test(`Z043C contact sheet for ${screen}`, async ({ browser }) => {
    test.skip(!process.env.STAGE_SHOTS_DIR, "Only runs when saving screenshots")
    test.setTimeout(120_000)
    for (const [id, name] of [
      ["44", "zwischenrangliste"], ["46", "zwischenrangliste-teams"], ["52", "podest"],
      ["55", "podest-teams"], ["56", "gesamtrangliste"],
    ]) {
      const view = ANSICHTEN.find(view => view.id === id)!
      const page = await browser.newPage({ reducedMotion: "reduce", locale: "de-CH" })
      try {
        await open(page, { ...view, audience: screen, settle: 1500 }, "", laptop)
        for (const viewport of [laptop, projector, { width: 1024, height: 768 }, { width: 960, height: 540 }]) {
          await page.setViewportSize(viewport)
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
          await shoot(page, `z043c-${name}-${screen}`)
        }
      } finally {
        await page.close()
      }
    }
  })
}

test("Z043C contact sheet for the phone control group", async ({ page }) => {
  test.skip(!process.env.STAGE_SHOTS_DIR, "Only runs when saving screenshots")
  await page.emulateMedia({ reducedMotion: "reduce" })
  const data = finished(24)
  data.top[0].username = "Lena"
  const sizes = [{ width: 390, height: 844 }, { width: 360, height: 640 }]
  await open(page, {
    id: "phone", name: "phone", audience: "player", status: "FINISHED",
    data: { ...data, rank: 1, playerCount: 24, recap: { myRecap: { correct: 5, wrong: 1 } } },
    shows: "#finish-ranking", content: [], settle: 300,
  }, "", sizes[0])
  for (const viewport of sizes) {
    await page.setViewportSize(viewport)
    await shoot(page, "z043c-schluss-phone")
    await page.locator("#finish-ranking").click()
    await shoot(page, "z043c-rangliste-phone")
    await page.getByRole("button", { name: "Zurück", exact: true }).click()
  }
})

/** While the steps come up: `shown` can be seen, all of it in the frame, and nothing covers anything else. */
async function expectApart(page: Page, shown: string[]) {
  const texts = people(3).flatMap(({ username, points }) => [username, String(points)])
  const sample = () => page.evaluate((texts) => {
    const visible = (el: Element) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    const podium = document.querySelector('[data-testid="podium"]')!
    const parts: { what: string, box: DOMRect }[] = []
    const walker = document.createTreeWalker(podium, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent!
      const el = walker.currentNode.parentElement!
      if (!texts.includes(text) || el.closest('[aria-hidden="true"]') || !visible(el)) continue
      parts.push({ what: text, box: el.getBoundingClientRect() })
    }
    for (const medal of podium.querySelectorAll('[data-testid="podium-medal"]')) {
      if (visible(medal)) parts.push({ what: `Medaille ${medal.textContent}`, box: medal.getBoundingClientRect() })
    }
    const top = document.querySelector('[data-testid="presenter-toolbar"]')?.getBoundingClientRect().bottom ?? 0
    const bottom = innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--landscape-h")) || 0)
    const outside = parts.filter(({ box }) => box.top < top || box.bottom > bottom || box.left < 0 || box.right > innerWidth)
      .map(({ what }) => what)
    const covered = parts.flatMap((a, i) => parts.slice(i + 1).filter(({ box }) =>
      Math.min(a.box.right, box.right) - Math.max(a.box.left, box.left) > 1
      && Math.min(a.box.bottom, box.bottom) - Math.max(a.box.top, box.top) > 1,
    ).map((b) => `${a.what} / ${b.what}`))
    // A step, the winner's name or a cheering name is on its way.
    const moving = [...podium.querySelectorAll("*")].some((el) => {
      const { transform } = getComputedStyle(el)
      return transform !== "none" && !new DOMMatrix(transform).isIdentity && visible(el)
        && !el.closest('[data-testid="podium-medal"]')
    })
    return { moving, outside, covered, found: parts.map(({ what }) => what) }
  }, texts)
  let frame = await sample()
  // Keep the game clock and the browser's compositor on the same timeline.
  await expect.poll(async () => {
    frame = await sample()
    return { moving: frame.moving, found: [...frame.found].sort() }
  }, { timeout: 4000, intervals: [16] }).toEqual({ moving: true, found: [...shown].sort() })
  expect(frame.outside).toEqual([])
  expect(frame.covered).toEqual([])
}

// One page per screen: the game ends in one way after the other, without loading the app again.
for (const viewport of [laptop, projector]) for (const screen of ["presenter", "display"] as const) {
  test.describe(`${screen} at ${viewport.width}`, () => {
    const stage = { revision: 1 } as { page: Page, game: Game, revision: number }
    test.beforeAll(async ({ browser }) => {
      test.setTimeout(180_000)
      stage.page = await browser.newPage({ reducedMotion: "reduce", locale: "de-CH" })
      stage.game = await finale(stage.page, viewport, screen)
    })
    test.afterAll(() => stage.page.close())

    const show = async (name: string, data: object, end?: ExperienceTransition) => {
      const { page, game } = stage
      await game.receive(EVENTS.GAME.STATUS, { name: "FINISHED", data })
      if (end) await game.receive(EVENTS.EXPERIENCE.TRANSITION, { ...end, revision: stage.revision += 1 })
      await page.waitForTimeout(500)
      await shoot(page, `${name}-${screen}`)
      return page
    }

    for (const count of [1, 2, 3, 24, 40]) for (const teams of count === 24 ? [false, true] : [false]) {
      test(`the podium of ${count}${teams ? " with four teams" : ""} stands whole`, async () => {
        const data = finished(count, teams)
        const page = await show(`podium-${count}${teams ? "-teams" : ""}`, data)
        const podium = page.getByTestId("podium")
        for (const { username, points } of data.top.slice(0, 3)) {
          const name = podium.getByText(username, { exact: true }).and(seen(page))
          await expectWhole(name)
          await expect(name).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
          await expect(name).toHaveCSS("color", "rgb(255, 255, 255)")
          await expectWhole(podium.getByText(String(points), { exact: true }).and(seen(page)))
        }
        await expectReadable(page)
        if (count === 24) {
          const scene = podium.getByTestId("podium-figures")
          const frame = (await scene.boundingBox())!
          const figures = scene.locator("svg")
          await expect(figures).toHaveCount(2)
          const eyes = figures.locator('circle[fill="var(--figure-cream)"]')
          const eyeBounds = await eyes.evaluateAll(parts => parts.map(el => el.getBoundingClientRect().toJSON()))
          const steps = await podium.locator(".stage-podium-pedestal").evaluateAll(parts =>
            parts.map(el => el.getBoundingClientRect().toJSON()))
          expect(eyeBounds).toHaveLength(4)
          expect(eyeBounds.slice(0, 2).every(box => box.left >= 0 && box.right <= steps[0].left)).toBe(true)
          expect(eyeBounds.slice(2).every(box => box.left >= steps[2].right && box.right <= frame.x + frame.width)).toBe(true)
        }
        if (count === 1) return

        const medals = podium.getByTestId("podium-medal")
        await expect(medals).toHaveCount(Math.min(count, 3))
        await expectWhole(medals)
        if (count > 2) {
          // The steps tell the places apart from the last row.
          const [silver, gold, bronze] = await medals.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
          expect(silver! - gold!).toBeGreaterThan(0.02 * viewport.height)
          expect(bronze! - silver!).toBeGreaterThan(0.02 * viewport.height)
        }
        if (count > 3) await expectRanking(page, count - 3, teams ? 1 : 8)
        if (teams) {
          await expect(podium.getByTestId("winning-team-animal").locator("img")).toBeInViewport({ ratio: 1 })
          for (const points of ["21’400", "18’230", "15’060", "11’890"]) {
            await expect(podium.getByText(points, { exact: true })).toBeInViewport({ ratio: 1 })
          }
        }
      })
    }

    // The server sends a display FINISHED with the whole result first, then the envelope,
    // and both again when it comes back (emit_classic_display_status, emit_join_snapshot).
    if (screen === "display") test("the list beside the podium outlasts the last envelope and a rejoin", async () => {
      const data = finished(24)
      const page = await show("podium-24-envelope", data, ending("classic", "final_results", 24))
      await expectRanking(page, 21, 8)
      await expect(page.getByTestId("podium").getByRole("heading", { name: data.subject })).toBeVisible()
      await stage.game.receive(EVENTS.MANAGER.SUCCESS_RECONNECT, {
        gameId: GAME_ID, hasControl: false, status: { name: "FINISHED", data }, players: [], currentQuestion: { current: 6, total: 6 },
      })
      await show("podium-24-rejoin", data, ending("classic", "final_results", 24))
      await expectRanking(page, 21, 8)
    })

    // The world leaves the edges of its frame to the scene, the classic game does not.
    for (const mode of ["classic", "flowerBattle"]) for (const [count, columns] of [[10, 1], [24, 2], [40, 3]] as const) {
      test(`all ${count} stand in ${columns} columns of the ${mode} standings`, async () => {
        const page = await show(`standings-${mode}-${count}`, finished(count), ending(mode, "recap_leaderboard", count))
        const rows = page.getByTestId("final-standings").getByRole("listitem")
        await expect(rows).toHaveCount(count)
        await expectWhole(rows)
        const fills = await rows.evaluateAll(els => els.slice(0, 4).map(el => getComputedStyle(el).backgroundColor))
        expect(fills.slice(0, 3)).toEqual([fills[0], fills[0], fills[0]])
        expect(fills[0]).not.toBe(fills[3])
        const lefts = await rows.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)))
        expect(new Set(lefts).size).toBe(columns)
        // The landscape makes room for a large class.
        expect(await expectReadable(page) > 0).toBe(count <= 24)
      })
    }

    for (const [mode, count] of [["flowerBattle", 12], ["pyramidClimb", 12], ["deepSeaEscape", 24], ["deepSeaEscape", 40]] as const) {
      test(`the ${mode} results of ${count} stand on a board of their own`, async () => {
        if (mode === "flowerBattle") {
          await show("standings-before-flower-results", finished(count), ending(mode, "recap_leaderboard", count))
          await expect(stage.page.getByTestId("final-standings")).toBeVisible()
        }
        const page = await show(`results-${mode}-${count}`, finished(count), ending(mode, "final_results", count))
        const results = page.getByTestId("finale-container")
        const rows = results.getByRole("listitem")
        await expect(rows).toHaveCount(mode === "deepSeaEscape" ? count : 4)
        await expectWhole(rows)
        await expect(results).toHaveCSS("background-color", "rgb(255, 255, 255)")
        if (mode !== "deepSeaEscape") await expect(rows.first()).toContainText("Fuchs")
        // The board fills the stage, so it keeps no place for Raz and Zoo.
        expect(await expectReadable(page)).toBe(0)
      })
    }
  })
}

for (const screen of ["presenter", "display"] as const) {
  test(`the podium stands whole after its entrance on ${screen}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await finale(page, laptop, screen, { data: finished(24), shows: '[data-testid="podium"] .anim-balanced', settle: 2500 })
    await shoot(page, `podium-24-motion-${screen}`)
    const podium = page.getByTestId("podium")
    await expectWhole(podium.getByTestId("podium-medal"))
    for (const { username } of people(3)) await expectWhole(podium.getByText(username, { exact: true }).and(seen(page)))
    await expectReadable(page)
    await expectRanking(page, 21, 8)
  })
}

// The steps come up 2, 4 and 6 s after the end, the winner's name 2 s later, then all names cheer.
for (const viewport of [laptop, projector]) for (const screen of ["presenter", "display"] as const) {
  test(`names, medals and points stay apart while the podium builds up on ${screen} at ${viewport.width}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.emulateMedia({ reducedMotion: "no-preference" })
    const ranking = { leaderboard: people(24), oldLeaderboard: people(24) }
    const game = await finale(page, viewport, screen, { status: "SHOW_LEADERBOARD", data: ranking, shows: '[data-testid="leaderboard-table"]' })
    await game.receive(EVENTS.GAME.STATUS, { name: "FINISHED", data: finished(24) })
    await expect(page.getByTestId("podium")).toBeVisible()
    const [first, second, third] = people(3).map(({ username, points }, i) => ({ name: username, step: [String(points), `Medaille ${i + 1}`] }))
    const others = [second!.name, ...second!.step, third!.name, ...third!.step]

    await expectApart(page, [third!.name, ...third!.step])
    await expectApart(page, others)
    await shoot(page, `podium-steps-${screen}`)
    await expectApart(page, [...first!.step, ...others])

    const winner = page.getByTestId("podium-winner-name")
    const scale = () => winner.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
    await expect.poll(scale, { intervals: [16] }).toBeGreaterThanOrEqual(1.025)
    await expectApart(page, [first!.name, ...first!.step, ...others])
    await shoot(page, `podium-name-${screen}`)

    // The name has settled: hold the cheer where it leans most.
    await expect.poll(scale, { intervals: [16] }).toBe(1)
    const names = page.locator('[data-testid="podium"] .anim-balanced')
    await expect(names).toHaveCount(3)
    for (const lean of [0.3, 0.6]) {
      await names.evaluateAll((els, lean) => els.forEach((el) => el.getAnimations().forEach((animation) => {
        animation.pause()
        animation.currentTime = 300 + 600 * lean
      })), lean)
      await expectApart(page, [first!.name, ...first!.step, ...others])
    }
    await shoot(page, `podium-cheer-${screen}`)
  })
}

// Z065: the final list of the deep sea, from two children to eighty.
for (const screen of ["presenter", "display"] as const) {
  test(`Z065 the deep sea list keeps its type, rows and rest on the ${screen}`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const game = await finale(page, laptop, screen)
    let revision = 1
    const wrong: string[] = []
    for (const viewport of [laptop, projector, { width: 1024, height: 768 }, { width: 960, height: 540 }, { width: 800, height: 600 }]) {
      await page.setViewportSize(viewport)
      for (const count of [2, 5, 8, 12, 24, 40, 80]) {
        await game.receive(EVENTS.GAME.STATUS, { name: "FINISHED", data: finished(count) })
        await game.receive(EVENTS.EXPERIENCE.TRANSITION, { ...ending("deepSeaEscape", "final_results", count), revision: revision += 1 })
        const board = page.getByTestId("finale-container")
        await expect(board.getByRole("listitem").first()).toContainText("Maximilian")
        await page.waitForTimeout(300)
        await shoot(page, `z065-${count}-${screen}-${viewport.height}`)
        const found = await board.evaluate((section) => {
          const list = section.querySelector("ol")!
          const size = (token: string) => {
            const probe = section.appendChild(document.createElement("span"))
            probe.style.fontSize = `var(--text-stage-${token})`
            const px = parseFloat(getComputedStyle(probe).fontSize)
            probe.remove()
            return px
          }
          const rows = [...list.children] as HTMLElement[]
          const boxes = rows.map((row) => row.getBoundingClientRect())
          const hint = [...section.querySelectorAll(":scope > p")].find((p) => getComputedStyle(p).visibility !== "hidden" && p.textContent!.trim())
          const frame = list.getBoundingClientRect()
          const limit = hint ? hint.getBoundingClientRect().top : Math.min(frame.bottom, innerHeight)
          const apart = boxes.every((a, i) => boxes.slice(i + 1).every((b) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 1 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= 1))
          // Every line of text stays inside its row.
          const inside = rows.every((row, i) => [...row.children].every((part) => {
            const { top, bottom } = part.getBoundingClientRect()
            return top >= boxes[i]!.top - 0.5 && bottom <= boxes[i]!.bottom + 0.5
          }))
          const below = boxes.filter(({ bottom }) => bottom > limit + 0.5).length
          const scrolls = getComputedStyle(list).overflowY === "auto"
          list.scrollTop = list.scrollHeight
          const last = rows.at(-1)!.getBoundingClientRect().bottom <= Math.min(list.getBoundingClientRect().bottom, innerHeight) + 0.5
          list.scrollTop = 0
          return {
            font: parseFloat(getComputedStyle(rows[0]!).fontSize),
            tokens: { row: size("row"), standings: size("standings"), ranking: size("ranking") },
            height: Math.max(...boxes.map(({ height }) => height)),
            columns: new Set(boxes.map(({ left }) => Math.round(left))).size,
            listed: rows.length, hint: hint?.textContent ?? "", apart, inside, below, scrolls, last,
          }
        })
        const at = `${count} at ${viewport.width}x${viewport.height}:`
        // A short window of the host wraps its toolbar and keeps the small type from six places on.
        const few = count <= (screen === "presenter" && viewport.height <= 576 ? 5 : 8)
        const token = few ? "row" : count <= 24 ? "standings" : "ranking"
        const columns = count <= 10 ? 1 : count <= 24 ? 2 : screen === "presenter" && viewport.height <= 576 && count <= 40 ? 4 : 3
        if (Math.abs(found.font - found.tokens[token]) > 0.1) wrong.push(`${at} type ${found.font}, not ${token} ${found.tokens[token]}`)
        // Nobody has to scroll to see a small group.
        if (count <= 8 && found.below) wrong.push(`${at} ${found.below} of the few places cut`)
        if (few && found.height > 3 * found.font + 1) wrong.push(`${at} a row of ${found.height} at type ${found.font}`)
        if (found.columns !== columns) wrong.push(`${at} ${found.columns} columns, not ${columns}`)
        if (!found.apart || !found.inside) wrong.push(`${at} rows or texts overlap`)
        // The projector shows whole rows and says how many are missing; the host scrolls to the last.
        if (screen === "display") {
          if (found.below) wrong.push(`${at} ${found.below} rows cut`)
          const missing = count - found.listed
          const said = missing === 0 ? "" : missing === 1 ? "und 1 weitere Person" : `und ${missing} weitere`
          if (found.hint !== said) wrong.push(`${at} ${found.listed} listed, hint "${found.hint}"`)
        } else if (found.listed !== count || !found.last || (found.below && !found.scrolls)) {
          wrong.push(`${at} the last row is out of reach`)
        }
      }
    }
    expect(wrong).toEqual([])
  })
}
