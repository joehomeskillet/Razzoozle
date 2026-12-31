// Real host and paired display, including the restored roster and the podium wrapper.
import { expect, test, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import { DEFAULT_THEME } from "../../../../common/src/types/theme"
import { ANSICHTEN, GAME_ID, type Game } from "./fixtures/ansichten"
import { buildApp, open } from "./fixtures/app"

const stageSizes = [[1366, 768], [1920, 1080], [1024, 768], [960, 540]] as const

test.beforeAll(async () => {
  test.setTimeout(180_000)
  await buildApp()
})

test("Alle Plätze uncovers the standings and returns to the paused award on both screens", async ({ page, browser }) => {
  const display = await browser.newPage()
  const view = ANSICHTEN.find(item => item.id === "51")!
  const screens = new Map<Page, Game>()
  const sent = (event: string) => page.evaluate(name => {
    const { game } = window as unknown as { game: { sent: [string, unknown][] } }
    return game.sent.filter(([key]) => key === name).at(-1)?.[1]
  }, event)
  try {
    await Promise.all(([page, display] as const).map((screen, index) => open(screen, {
      ...view,
      audience: index === 0 ? "presenter" : "display",
      settle: 0,
      beforeOpen: async p => {
        await p.clock.install()
        await p.addInitScript(event => {
          Object.assign(window, { gameReplies: { [event]: true } })
        }, EVENTS.MANAGER.SHOW_LEADERBOARD)
      },
      act: async (p, game) => { screens.set(p, game) },
    })))

    const recap = (screen: Page) => screen.getByTestId("recap-sequence")
    const card = (screen: Page) => recap(screen).getByText("Mia", { exact: true })
    const relayProgress = async (step: number, paused: boolean) => {
      const progress = { gameId: GAME_ID, step, paused }
      await expect.poll(() => sent(EVENTS.DISPLAY.SET_RECAP)).toEqual(progress)
      await screens.get(display)!.receive(EVENTS.DISPLAY.RECAP, progress)
    }
    const toggleStandings = async (button: string, terminalView: "recap_leaderboard" | "final_results", revision: number) => {
      await page.getByRole("button", { name: button, exact: true }).click()
      await expect.poll(() => sent(EVENTS.MANAGER.SHOW_LEADERBOARD)).toMatchObject({ gameId: GAME_ID, terminalView })
      await Promise.all([...screens.values()].map(game => game.receive(EVENTS.EXPERIENCE.TRANSITION, {
        mode: "classic", phase: "game_complete", terminalView, revision,
      })))
    }

    await recap(page).getByRole("button", { name: "Pause", exact: true }).click()
    await recap(page).getByTestId("recap-advance").click()
    await relayProgress(1, true)
    await expect(card(page)).toBeVisible()
    await expect(card(display)).toBeVisible()

    await toggleStandings("Alle Plätze", "recap_leaderboard", 1)
    for (const screen of screens.keys()) {
      await expect(recap(screen)).toBeHidden()
      const row = screen.getByTestId("final-standings").getByRole("listitem").first()
      await expect(row).toBeInViewport({ ratio: 1 })
      expect(await row.evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      })).toBe(true)
      await screen.clock.fastForward(8_000)
    }

    await toggleStandings("Zurück", "final_results", 2)
    await expect(card(page)).toBeVisible()
    await expect(card(display)).toBeVisible()
    const resume = recap(page).getByRole("button", { name: "Fortsetzen" })
    await expect(resume).toHaveAttribute("aria-pressed", "true")
    await page.clock.fastForward(5_000)
    await expect(card(page)).toBeVisible()
    await resume.click()
    await relayProgress(1, false)
    await page.clock.fastForward(4_000)
    await relayProgress(2, false)
    await expect(recap(page).getByTestId("recap-final-advance")).toBeVisible()
    await expect(card(display)).toBeHidden()
  } finally {
    await display.close()
  }
})

for (const audience of ["presenter", "display"] as const) {
  test(`${audience} keeps the trophy award label whole and shows places gained`, async ({ page }) => {
    const view = ANSICHTEN.find(item => item.id === "51")!
    const superlatives = [
      { key: "most_achievements", winnerName: "Lena", value: 4 },
      { key: "biggest_climber", winnerName: "Mia", value: 4 },
    ]
    let game!: Game
    await open(page, {
      ...view, audience, settle: 200, data: { ...view.data, recap: { superlatives } },
      act: async (_, remote) => {
        game = remote
        if (audience === "display") await game.receive(EVENTS.DISPLAY.RECAP, { gameId: GAME_ID, step: 0, paused: true })
      },
    }, "", { width: 1024, height: 768 })
    const recap = page.getByTestId("recap-sequence")
    if (audience === "presenter") await recap.getByRole("button", { name: "Pause", exact: true }).click()
    const label = recap.getByText("Trophäensammler", { exact: true })
    for (const [width, height] of stageSizes) {
      await page.setViewportSize({ width, height })
      await expect(label).toBeInViewport({ ratio: 1 })
      expect.soft(await label.evaluate(el => {
        const word = document.createRange()
        word.selectNodeContents(el)
        return word.getClientRects().length
      }), `${width} × ${height}`).toBe(1)
    }
    if (audience === "presenter") {
      await recap.getByTestId("recap-advance").click()
    } else {
      await game.receive(EVENTS.DISPLAY.RECAP, { gameId: GAME_ID, step: 1, paused: true })
    }
    await expect(recap.getByText("4 Plätze", { exact: true })).toBeVisible()
  })

  test(`${audience} keeps long words whole at the end of a round on a 4:3 screen`, async ({ page }) => {
    const view = ANSICHTEN.find(item => item.id === "43")!
    await open(page, { ...view, audience, data: { round: 1, roundRecap: [] }, settle: 400 }, "", { width: 1024, height: 768 })
    const message = page.getByTestId("recap-sequence").getByText("Auszeichnung.")
    await expect(message).toBeInViewport({ ratio: 1 })
    expect(await message.evaluate(el => {
      const word = document.createRange()
      word.selectNodeContents(el)
      word.setStart(el.firstChild!, el.textContent!.indexOf("Auszeichnung."))
      return word.getClientRects().length
    })).toBe(1)
  })

  for (const id of ["43", "51"]) {
    const view = ANSICHTEN.find(item => item.id === id)!
    test(`${audience} shows the full ${view.name} board`, async ({ page }) => {
      const name = "Maximiliane Baumann"
      const awards = [
        { key: "fastest_finger", winnerName: name, value: 1500, winnerAvatar: "dicebear:people:Lena" },
        { key: id === "43" ? "streak" : "hardest_question", winnerName: "#4", value: 50 },
      ]
      const round = id === "43"
      const data = { ...view.data, ...(round ? { roundRecap: awards } : { recap: { superlatives: awards } }) }
      await open(page, {
        ...view, audience, data, settle: 400,
        act: async (_, game) => {
          await game.receive(EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, colorPrimary: DEFAULT_THEME.colorSecondary })
          if (audience === "display") {
            await game.receive(EVENTS.DISPLAY.RECAP, { gameId: "game-1", step: 0, paused: true, ...(round && { round: 1 }) })
          }
        },
      }, "", undefined, round ? "fr" : "zh")
      const recap = page.getByTestId("recap-sequence")
      await expect(recap).toHaveAttribute("aria-live", "polite")
      if (audience === "presenter") await recap.locator("[aria-pressed]").click()
      else await expect(recap.getByRole("button")).toHaveCount(0)
      const winner = recap.getByText(name, { exact: true })
      await expect(recap.getByText(round ? "1,5 s" : "1.5 秒", { exact: true })).toBeVisible()
      for (const [width, height] of stageSizes) {
        await page.setViewportSize({ width, height })
        await expect(recap).toHaveCSS("width", `${width}px`)
        await expect(winner).toBeInViewport({ ratio: 1 })
        const board = (await recap.boundingBox())!
        const top = audience === "display" ? 0 : (await page.getByTestId("presenter-toolbar").boundingBox())!.height
        expect(board.y).toBeCloseTo(top, 0)
        expect(board.y + board.height).toBeCloseTo(height, 0)
        const tile = recap.locator('img[alt=""]').first()
        await expect(tile).toBeInViewport({ ratio: 1 })
        const art = (await tile.boundingBox())!
        expect(art.width).toBeCloseTo(art.height, 0)
        expect(art.width).toBeGreaterThanOrEqual(height * .3)
        expect(art.x + art.width).toBeLessThan(width * .44)
        expect((await winner.boundingBox())!.x).toBeGreaterThan(width * .44)
        const font = await winner.evaluate(el => parseFloat(getComputedStyle(el).fontSize))
        expect(font).toBeGreaterThanOrEqual(width * .045)
        const faults = await recap.locator("h2, p, button:not([aria-hidden])").evaluateAll(parts => {
          const buttons = parts.filter(el => el.tagName === "BUTTON").map(el => el.getBoundingClientRect())
          return parts.filter(el => {
            const { top, bottom, left, right } = el.getBoundingClientRect()
            if (top < 0 || bottom > innerHeight || left < 0 || right > innerWidth || el.scrollWidth > el.clientWidth + 1) return true
            if (el.tagName === "BUTTON") return bottom - top < 44
            if (parseFloat(getComputedStyle(el).fontSize) * 1366 / innerWidth < 26) return true
            // Rubik extends beyond a tight line box. Check every visible line against the stage and controls.
            const text = document.createRange()
            text.selectNodeContents(el)
            return [...text.getClientRects()].some(line => line.top < 0 || line.bottom > innerHeight ||
              buttons.some(btn => line.right > btn.left && line.left < btn.right && line.bottom > btn.top && line.top < btn.bottom))
          }).map(el => el.textContent)
        })
        expect(faults).toEqual([])
      }
      if (audience === "presenter") {
        await winner.click()
        await expect(recap.getByText("2 / 2", { exact: true })).toBeVisible()
        await expect(winner).toHaveCount(0)
      }
    })
  }
}
