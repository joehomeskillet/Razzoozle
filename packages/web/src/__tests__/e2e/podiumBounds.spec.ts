// Podium, overall standings and the results of the game worlds in the real app, above the
// landscape. Set STAGE_SHOTS_DIR to keep the images.
import { join } from "node:path"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import type { ExperienceTransition } from "../../../../common/src/types/game/experience"
import { buildApp, open } from "./fixtures/app"
import { GAME_ID, roster, type Ansicht, type Game } from "./fixtures/ansichten"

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

/** Moves the clock of the page. Fades run on the clock of the browser, which stays behind: take them along. */
async function advance(page: Page, ms: number) {
  await page.clock.runFor(ms)
  await page.evaluate(() => {
    for (const animation of document.getAnimations() as (Animation & { begun?: number })[]) {
      if (animation instanceof CSSAnimation || animation instanceof CSSTransition) continue
      animation.begun ??= Number(animation.startTime)
      animation.pause()
      animation.currentTime = performance.now() - animation.begun
    }
  })
}

/** While the steps come up: `shown` can be seen, all of it in the frame, and nothing covers anything else. */
async function expectApart(page: Page, shown: string[]) {
  const texts = people(3).flatMap(({ username, points }) => [username, String(points)])
  const { found, moving, outside, covered } = await page.evaluate((texts) => {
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
      return transform !== "none" && !new DOMMatrix(transform).isIdentity && !el.closest('[data-testid="podium-medal"]')
    })
    return { moving, outside, covered, found: parts.map(({ what }) => what) }
  }, texts)
  expect(found).toHaveLength(shown.length)
  expect(found).toEqual(expect.arrayContaining(shown))
  expect(moving).toBe(true)
  expect(outside).toEqual([])
  expect(covered).toEqual([])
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
          await expect(name).toHaveCSS("background-color", "rgb(255, 255, 255)")
          await expectWhole(podium.getByText(String(points), { exact: true }).and(seen(page)))
        }
        await expectReadable(page)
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
        if (teams) for (const points of ["21’400", "18’230", "15’060", "11’890"]) {
          await expect(podium.getByText(points, { exact: true })).toBeInViewport({ ratio: 1 })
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
        const lefts = await rows.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)))
        expect(new Set(lefts).size).toBe(columns)
        // The landscape makes room for a large class.
        expect(await expectReadable(page) > 0).toBe(count <= 24)
      })
    }

    for (const [mode, count] of [["flowerBattle", 12], ["pyramidClimb", 12], ["deepSeaEscape", 24], ["deepSeaEscape", 40]] as const) {
      test(`the ${mode} results of ${count} stand on the ground of the scene`, async () => {
        const page = await show(`results-${mode}-${count}`, finished(count), ending(mode, "final_results", count))
        const results = page.getByTestId("finale-container")
        const rows = results.getByRole("listitem")
        await expect(rows).toHaveCount(mode === "deepSeaEscape" ? count : 4)
        await expectWhole(rows)
        await expect(results).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
        if (mode !== "deepSeaEscape") await expect(rows.first()).toContainText("Fuchs")
        expect(await expectReadable(page) > 0).toBe(count <= 24)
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
    await page.clock.install()
    const ranking = { leaderboard: people(24), oldLeaderboard: people(24) }
    const game = await finale(page, viewport, screen, { status: "SHOW_LEADERBOARD", data: ranking, shows: '[data-testid="leaderboard-table"]' })
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100))
    await game.receive(EVENTS.GAME.STATUS, { name: "FINISHED", data: finished(24) })
    await expect(page.getByTestId("podium")).toBeVisible()
    const [first, second, third] = people(3).map(({ username, points }, i) => ({ name: username, step: [String(points), `Medaille ${i + 1}`] }))
    const others = [second!.name, ...second!.step, third!.name, ...third!.step]

    await advance(page, 4100)
    await shoot(page, `podium-steps-${screen}`)
    await expectApart(page, others)

    await advance(page, 2000)
    await expectApart(page, [...first!.step, ...others])

    // Two thirds of its way the winner's name is at its largest.
    await advance(page, 2200)
    await shoot(page, `podium-name-${screen}`)
    await expectApart(page, [first!.name, ...first!.step, ...others])

    // The name has settled: hold the cheer where it leans most.
    await advance(page, 1800)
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
