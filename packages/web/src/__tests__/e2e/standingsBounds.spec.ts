// Serverless, like stageBounds.spec.ts. Set STAGE_SHOTS_DIR to keep the images.
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const src = fileURLToPath(new URL("../../", import.meta.url))
const entry = "standings-fixture"
const socket = "standings-socket"
const url = "https://standings.invalid/"
const fixture = { js: "", css: "" }

test.use({ contextOptions: { reducedMotion: "reduce" } })
test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: join(src, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": socket,
        "@razzoozle/web": src.replace(/\/$/, ""),
        "@razzoozle/common": join(src, "../../common/src"),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry || id === socket) return "\0" + id
        },
        load(id) {
          if (id === "\0" + socket) return `
            const noop = () => {}
            export const socketClient = { connected: true, emit: noop, on: noop, off: noop }
            export const getClientId = () => "client"
            export const useSocket = () => ({ socket: socketClient, isConnected: true, clientId: "client" })
            export const useEvent = noop
            export const useClockSync = noop
          `
          if (id !== "\0" + entry) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement as h, Fragment } from "react"
            import { createRoot } from "react-dom/client"
            import Button from "@razzoozle/web/components/Button"
            import CreamBackdrop from "@razzoozle/web/components/CreamBackdrop"
            import { PlantTeamCard } from "@razzoozle/web/experiences/flower-battle/PlantTeamCard"
            import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
            import { FinalePresenter } from "@razzoozle/web/features/game/components/display/FinalePresenter"
            import { GAME_STATE_COMPONENTS_MANAGER } from "@razzoozle/web/features/game/utils/presenterStates"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

            const noop = () => {}
            window.renderStage = async ({ status, data, beamer, lang }) => {
              await i18n.changeLanguage(lang || "de")
              await loadRouteTranslations("/party/manager/game-1")
              useManagerStore.setState({ gameId: "game-1", inviteCode: "123456", terminalView: data.terminalView })
              useQuestionStore.setState({ questionStates: { current: 6, total: 6 } })
              // One root, so that a second call updates the screen as new data from the server does.
              const root = window.stageRoot ??= createRoot(document.getElementById("root"))
              if (status === "plant") return root.render(h("div", { className: "bg-secondary p-4" }, h(PlantTeamCard, data)))
              const screen = data.mode ? FinalePresenter : GAME_STATE_COMPONENTS_MANAGER[status]
              const content = h(screen, { data, stickers: !beamer, controls: !beamer })
              const props = { statusName: status, manager: true }
              const toolbarAction = status === "FINISHED" && h(Button,
                { variant: "secondary", size: "sm", className: "min-h-11" },
                i18n.t(data.terminalView === "recap_leaderboard" ? "manager:backToFinale" : "manager:showLeaderboard"))
              root.render(beamer
                ? h("div", { className: "display-kiosk cream-field relative h-dvh w-dvw overflow-hidden" },
                    h("div", { className: "display-stage h-full w-full" },
                      h(GameWrapper, { ...props, managerKioskFullBleed: true, controls: false }, content)))
                : h(Fragment, null,
                    h(CreamBackdrop, { motif: "brand", brandDensity: "stage" }),
                    h(GameWrapper, { ...props, onNext: noop, onBack: noop, toolbarAction }, content)))
            }
          `
        },
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected one bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

const phone = { width: 375, height: 667 }
const laptop = { width: 1366, height: 768 }
const projector = { width: 1920, height: 1080 }
const names = ["DZ-Alessandra", "DZ-Béatrice", "DZ-Harald"]
const players = (count: number) => Array.from({ length: count }, (_, i) => ({
  id: String(i), username: names[i] ?? `Spielerin ${i + 1}`,
  points: 24_000 - i * 310, streak: 3, rank: i + 1, connected: true,
}))
const finished = (count: number) => ({
  subject: "Die grosse Weihnachtsrunde mit unserer ganzen Klasse und allen Gästen",
  top: players(count), endScreen: "full",
})

async function openStage(page: Page, viewport: typeof phone, data: object,
  { beamer = false, lang = "de", status = "FINISHED" } = {},
) {
  await page.setViewportSize(viewport)
  await page.route("**/*", route => route.request().url() === url
    ? route.fulfill({ contentType: "text/html", body: '<!DOCTYPE html><div id="root"></div>' })
    : route.fulfill({ status: 404 }))
  await page.goto(url)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderStage" in window)
  await page.evaluate(options =>
    (window as unknown as { renderStage: (opts: unknown) => Promise<void> }).renderStage(options),
  { status, data, beamer, lang })
  await page.locator("#root > *").first().waitFor()
  await page.evaluate(() => document.fonts.ready)
}

/** New data for the screen that is already open. */
const update = (page: Page, data: object, status = "FINISHED") => page.evaluate(options =>
  (window as unknown as { renderStage: (opts: unknown) => Promise<void> }).renderStage(options),
{ status, data, beamer: true })

async function shoot(page: Page, name: string) {
  const dir = process.env.STAGE_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`) })
}

async function expectVisible(parts: Locator) {
  await expect(parts.first()).toBeVisible()
  expect(await parts.evaluateAll(elements => elements.flatMap(el => {
    const { top, bottom, left, right } = el.getBoundingClientRect()
    const x = (left + right) / 2
    const y = (top + bottom) / 2
    const edges = [[x, top + 1], [x, bottom - 1], [left + 1, y], [right - 1, y]]
    return edges.some(([a, b]) => !el.contains(document.elementFromPoint(a, b))) ? [el.textContent] : []
  }))).toEqual([])
}

// Texts below 2.2 % of the screen height, which the last row cannot read. The host's
// toolbar and the initials in an avatar are exempt.
const tooSmall = (page: Page) => page.evaluate(() => {
  const found: string[] = []
  const walker = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement!
    const { width, height, right } = parent.getBoundingClientRect()
    const size = parseFloat(getComputedStyle(parent).fontSize)
    if (!walker.currentNode.textContent!.trim() || width <= 1 || height <= 1 || right < 0 || size >= 0.0219 * innerHeight) continue
    if (!parent.checkVisibility() || parent.closest('[data-testid="presenter-toolbar"], .sr-only, .select-none')) continue
    found.push(`${size}px: ${walker.currentNode.textContent}`)
  }
  return found
})

async function expectNames(fields: Locator, count: number) {
  await expect(fields).toHaveCount(count)
  expect(await fields.evaluateAll(els => els.filter(el =>
    el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1,
  ).map(el => [el.textContent, el.clientWidth, el.scrollWidth, el.clientHeight, el.scrollHeight]))).toEqual([])
}

for (const viewport of [phone, laptop, projector]) {
  for (const beamer of viewport === phone ? [false] : [false, true]) {
    const role = beamer ? "beamer" : "host"
    test(`25 ranks on ${role} at ${viewport.width}`, async ({ page }) => {
      const leaderboard = players(25)
      const oldLeaderboard = [...leaderboard.slice(3), ...leaderboard.slice(0, 3)]
      await openStage(page, viewport, {
        leaderboard: leaderboard.map((p, i) => i === 0 ? { ...p, achievements: ["first_correct"] } : p),
        oldLeaderboard,
      }, { status: "SHOW_LEADERBOARD", beamer })
      const table = page.getByTestId("leaderboard-table")
      await expect(page.getByTestId("leaderboard-banner-slot").getByRole("status")).toBeVisible()
      const first = table.getByTestId("leaderboard-row-DZ-Alessandra")
      await expect(first.getByRole("status")).toBeVisible()
      await shoot(page, `leaderboard-${role}`)
      await expectVisible(table.locator("../h2"))
      await expectVisible(first)
      if (viewport !== phone) expect(await tooSmall(page)).toEqual([])
      if (!beamer) {
        if (viewport === phone) await expectNames(table.locator('span[title^="DZ-"]'), 3)
        await table.evaluate(el => el.scrollTo(0, el.scrollHeight))
        await expectVisible(table.getByTestId("leaderboard-row-Spielerin 25"))
        await expect(page.getByText(/^und \d+ weitere(?: Person)?$/)).toBeHidden()
        await shoot(page, `leaderboard-end-${role}`)
      } else {
        const hint = page.getByText(/^und \d+ weitere(?: Person)?$/)
        await expectVisible(hint)
        const visibleRows = table.locator("[data-ranking-row]:visible")
        await expect(visibleRows.last()).toBeInViewport({ ratio: 1 })
        const remaining = leaderboard.length - await visibleRows.count()
        expect(remaining).toBeGreaterThan(0)
        await expect(hint).toHaveText(remaining === 1 ? "und 1 weitere Person" : `und ${remaining} weitere`)
      }
    })
  }
}

test("NB22 the projector heading clears the top edge without losing a ranking row", async ({ page }) => {
  const leaderboard = players(25)
  await openStage(page, projector, { leaderboard, oldLeaderboard: leaderboard }, {
    beamer: true, status: "SHOW_LEADERBOARD",
  })
  const table = page.getByTestId("leaderboard-table")
  const heading = table.locator("../h2")
  const rows = table.locator("[data-ranking-row]:visible")
  await expect(page.getByTestId("ranking-more")).toContainText(/und \d+ weitere/)
  expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(12)
  await expect(rows).toHaveCount(12)
  await expect(rows.last()).toBeInViewport({ ratio: 1 })
})

test("a departing player cannot leave a clipped row on the projector", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const oldLeaderboard = players(16)
  const leaderboard = oldLeaderboard.filter((_, index) => index !== 2)
  await openStage(page, projector, { leaderboard, oldLeaderboard }, {
    status: "SHOW_LEADERBOARD", beamer: true,
  })
  const table = page.getByTestId("leaderboard-table")
  const departed = table.getByTestId("leaderboard-row-DZ-Harald")
  await expect(departed).toHaveCount(1)
  await expect(departed).toHaveCount(0)
  const visibleRows = table.locator("[data-ranking-row]:visible")
  await expect(visibleRows.last()).toBeInViewport({ ratio: 1 })
  const remaining = leaderboard.length - await visibleRows.count()
  expect(remaining).toBeGreaterThan(0)
  await expect(page.getByText(/^und \d+ weitere(?: Person)?$/)).toHaveText(
    remaining === 1 ? "und 1 weitere Person" : `und ${remaining} weitere`,
  )
})

for (const viewport of [phone, { width: 820, height: 1180 }]) {
  test(`overall standings keep names distinct at ${viewport.width}`, async ({ page }) => {
    await openStage(page, viewport, { ...finished(10), terminalView: "recap_leaderboard" })
    await shoot(page, "overall")
    await expectNames(page.getByTestId("final-standings").locator('span[title^="DZ-"]'), 3)
  })
}

for (const status of ["SHOW_LEADERBOARD", "FINISHED"]) {
  test(`multiword names use the full line on ${status}`, async ({ page }) => {
    const username = "Mia Zimmermann-Keller"
    const leaderboard = players(12)
    leaderboard[0].username = username
    await openStage(page, { width: 768, height: 1024 }, status === "SHOW_LEADERBOARD"
      ? { leaderboard, oldLeaderboard: [...leaderboard.slice(1), leaderboard[0]] }
      : { ...finished(12), top: leaderboard, terminalView: "recap_leaderboard" },
    { status })
    const name = page.locator("span[title]").getByText(username, { exact: true })
    await expect(name).toHaveCSS("white-space", "nowrap")
    await expect(name).toHaveCSS("text-overflow", "ellipsis")
    await page.setViewportSize({ width: 639, height: 1024 })
    await expect(name).toHaveCSS("-webkit-line-clamp", "2")
  })
}

test("a tall round recap starts at the title and scrolls to the controls", async ({ page }) => {
  await openStage(page, phone, {
    roundRecap: [{ key: "fastest_finger", winnerName: names[0], value: 1500 }],
  }, { status: "SHOW_ROUND_RECAP" })
  const recap = page.getByTestId("recap-sequence")
  await shoot(page, "recap")
  await expectVisible(recap.getByRole("heading"))
  await recap.evaluate(el => el.scrollTo(0, el.scrollHeight))
  await expectVisible(recap.getByRole("button"))
  await shoot(page, "recap-end")
})

for (const viewport of [phone, { width: 390, height: 844 }, { width: 440, height: 956 }, laptop, projector]) {
  test(`all podium columns and sticker actions at ${viewport.width}`, async ({ page }) => {
    const data = finished(10)
    data.top[2].username = "DZ-Harald Zimmermann"
    const top = data.top.map((player, i) => i < 3 ? { ...player, achievements: ["first_correct"] } : player)
    await openStage(page, viewport, { ...data, top })
    const podium = page.getByTestId("podium")
    const buttons = podium.getByRole("button", { name: "Sticker erstellen" })
    await expect(buttons).toHaveCount(3)
    await expect(podium.getByRole("img", { name: /first correct|Erster Treffer/ })).toHaveCount(3)
    await shoot(page, "podium")
    if (viewport === projector) expect(await tooSmall(page)).toEqual([])
    if (viewport === laptop) {
      expect(await podium.locator("h2").evaluate(el =>
        Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)))).toBe(2)
    }
    for (const player of data.top.slice(0, 3)) {
      for (const text of [player.username, String(player.points)]) {
        const field = podium.getByText(text, { exact: true }).and(page.locator(':not([aria-hidden="true"] *)'))
        await expect(field).toHaveCount(1)
        await expectVisible(field)
      }
    }
    const pedestals = await buttons.evaluateAll(els => els.map(el => {
      const { top, bottom } = el.parentElement!.getBoundingClientRect()
      return { top, overflow: el.getBoundingClientRect().bottom - bottom }
    }))
    expect(pedestals.map(({ overflow }) => Math.max(0, Math.round(overflow)))).toEqual([0, 0, 0])
    await expectVisible(buttons)
    const [silver, gold, bronze] = pedestals
    expect(gold.top).toBeLessThan(silver.top)
    expect(silver.top).toBeLessThan(bronze.top)
  })
}

for (const viewport of [phone, projector]) {
  test(`confetti flies across the whole podium at ${viewport.width}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await openStage(page, viewport, finished(10))
    const canvas = page.locator("body > canvas")
    await expect(canvas).toHaveCount(1, { timeout: 15_000 })
    // Paper seen so far in the left, middle and right third of the screen.
    const seen = await canvas.evaluate(async (el: HTMLCanvasElement) => {
      const thirds = [0, 0, 0]
      const copy = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
      for (const end = performance.now() + 1800; performance.now() < end;) {
        copy.canvas.width = innerWidth
        copy.canvas.height = innerHeight
        copy.drawImage(el, 0, 0)
        for (const i of [0, 1, 2]) {
          const width = Math.floor(innerWidth / 3)
          const { data } = copy.getImageData(i * width, 0, width, innerHeight)
          let painted = 0
          for (let p = 3; p < data.length; p += 4) if (data[p]) painted++
          thirds[i] = Math.max(thirds[i], painted)
        }
        await new Promise(requestAnimationFrame)
      }
      return thirds
    })
    await shoot(page, "podium-confetti")
    for (const painted of seen) expect(painted).toBeGreaterThan(300)
    await expect(canvas).toHaveCount(0, { timeout: 6000 })
  })
}

test("a long winner name is capped at two lines", async ({ page }) => {
  const data = finished(3)
  data.top[0].username = "W".repeat(20)
  await openStage(page, phone, data)
  const name = page.getByTestId("podium-winner-name").getByText(data.top[0].username)
  expect(await name.evaluate(el => {
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
    return Math.round(el.getBoundingClientRect().height / lineHeight)
  })).toBe(2)
})

test("tied players share a podium level", async ({ page }) => {
  const data = finished(3)
  data.top[2].points = data.top[1].points
  const top = data.top.map(player => ({ ...player, achievements: ["first_correct"] }))
  await openStage(page, laptop, { ...data, top })
  const buttons = page.getByTestId("podium").getByRole("button", { name: "Sticker erstellen" })
  await expect(buttons).toHaveCount(3)
  const [left, centre, right] = await buttons.evaluateAll(els =>
    els.map(el => el.parentElement!.getBoundingClientRect().top))
  expect(centre).toBeLessThan(left)
  expect(left).toBeCloseTo(right, 0)
})

for (const count of [3, 10]) {
  test(`spotlight centres on first place with ${count} people`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.clock.install()
    await openStage(page, laptop, finished(count))
    const spot = page.locator(".spotlight")
    const winner = page.getByTestId("podium-winner-name").locator("..")
    await spot.waitFor()
    await expect.poll(() => winner.evaluate(el => Number(getComputedStyle(el).opacity)),
      { intervals: [50] }).toBeGreaterThan(0.99)
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 100)))
    await spot.evaluate(el => {
      const animation = el.getAnimations()[0]
      animation.pause()
      animation.currentTime = 1600
    })
    for (const viewport of [laptop, projector]) {
      await page.setViewportSize(viewport)
      await page.clock.runFor(32)
      await shoot(page, `spotlight-${count}`)
      const centre = (target: Locator) => target.evaluate(el => {
        const rect = el.getBoundingClientRect()
        return rect.left + rect.width / 2
      })
      expect.soft(Math.abs(await centre(spot) - await centre(winner))).toBeLessThanOrEqual(8)
    }
  })
}

const teams = ["red", "blue", "green", "yellow"].map((teamId, i) =>
  ({ teamId, points: 25000 - i * 500, playerCount: 3 }))

test("four teams still leave the individual ranking reachable on the phone", async ({ page }) => {
  const leaderboard = players(25)
  await openStage(page, phone, {
    leaderboard, oldLeaderboard: leaderboard, teamStandings: teams,
  }, { status: "SHOW_LEADERBOARD" })
  const table = page.getByTestId("leaderboard-table")
  await shoot(page, "teams")
  await expectVisible(page.getByTestId("team-leaderboard").getByRole("heading"))
  await table.evaluate(el => el.scrollTo(0, el.scrollHeight))
  await expectVisible(table.getByTestId("leaderboard-row-Spielerin 25"))
})

for (const viewport of [{ width: 1280, height: 720 }, laptop]) {
  test(`four teams leave the individual ranking scrollable for the host at ${viewport.width}`, async ({ page }) => {
    const oldLeaderboard = players(16)
    const leaderboard = [{ ...oldLeaderboard[0], achievements: ["first_correct"] }, ...oldLeaderboard.slice(1)]
    await openStage(page, viewport, { leaderboard, oldLeaderboard, teamStandings: teams }, {
      status: "SHOW_LEADERBOARD",
    })
    const table = page.getByTestId("leaderboard-table")
    await expectVisible(table.getByTestId("team-leaderboard").getByRole("heading"))
    await expect(table).toHaveCSS("overflow-y", "auto")
    await expect(table).toHaveCSS("scrollbar-width", "thin")
    // The scroll handle must stand out from the cream stage, not match its tint.
    expect(await table.evaluate(el => {
      const ctx = document.createElement("canvas").getContext("2d")!
      ctx.fillStyle = getComputedStyle(el).scrollbarColor.replace(/ (?:rgba\(0, 0, 0, 0\)|transparent)$/, "")
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      return (r * 2 + g * 5 + b) / 8
    })).toBeLessThan(170)
    await table.evaluate(el => el.scrollTo(0, el.scrollHeight))
    await expectVisible(table.getByTestId("leaderboard-row-Spielerin 16"))
  })
}

for (const status of ["SHOW_LEADERBOARD", "FINISHED"]) {
  for (const viewport of [{ width: 1280, height: 720 }, laptop, { width: 1600, height: 900 }]) {
    test(`the host sees whole rows on ${status} at ${viewport.width} and the rest after scrolling`, async ({ page }) => {
      const leaderboard = players(25)
      await openStage(page, viewport, status === "SHOW_LEADERBOARD"
        ? { leaderboard, oldLeaderboard: leaderboard }
        : finished(25), { status })
      const hint = page.getByTestId("ranking-more")
      await expect(hint).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await shoot(page, `host-${status}`)
      const rows = page.locator("[data-ranking-row]")
      const shown = page.locator("[data-ranking-row]:visible")
      const count = await shown.count()
      expect(count).toBeGreaterThan(4)
      for (const row of await shown.all()) await expect(row).toBeInViewport({ ratio: 1 })
      expect(await hint.textContent()).toContain(String(await rows.count() - count))
      await rows.first().evaluate((row) => {
        let scroller = row.parentElement!
        while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement!
        scroller.scrollTo(0, scroller.scrollHeight)
      })
      // Scrolling stops at whole pixels, the rows do not.
      await expect(rows.last()).toBeInViewport({ ratio: 0.98 })
      await expect(hint).toHaveCount(0)
    })
  }

  test(`the hint for more players keeps its height on a 4K projector on ${status}`, async ({ page }) => {
    const leaderboard = players(60)
    await openStage(page, { width: 3840, height: 2160 }, status === "SHOW_LEADERBOARD"
      ? { leaderboard, oldLeaderboard: leaderboard }
      : finished(60), { status, beamer: true })
    const hint = page.getByTestId("ranking-more")
    await expect(hint).not.toBeEmpty()
    // Longer than any translation. Wrapping would make the hint taller, shrink the
    // list, change the number in the hint, and start over.
    const sizes = await hint.evaluate((el: HTMLElement) => ["", "und 188 weitere Person"].map(text => {
      el.textContent = text
      const range = document.createRange()
      range.selectNodeContents(el)
      return [el.offsetHeight, range.getBoundingClientRect().width <= el.clientWidth]
    }))
    expect(sizes).toEqual(sizes.map(() => [48, true]))
  })
}

for (const count of [2, 3, 4]) test(`${count} teams move beside the projector ranking when fewer than five rows fit below`, async ({ page }) => {
  const oldLeaderboard = players(16)
  const leaderboard = [{ ...oldLeaderboard[0], achievements: ["first_correct"] }, ...oldLeaderboard.slice(1)]
  await openStage(page, { width: 1280, height: 720 }, { leaderboard, oldLeaderboard, teamStandings: teams.slice(0, count) }, {
    status: "SHOW_LEADERBOARD", beamer: true,
  })
  const table = page.getByTestId("leaderboard-table")
  const teamPanel = table.getByTestId("team-leaderboard")
  const rows = table.locator("[data-ranking-row]:visible")
  await expect(rows.nth(4)).toBeInViewport({ ratio: 1 })
  await expect(rows.last()).toBeInViewport({ ratio: 1 })
  const teamBox = (await teamPanel.boundingBox())!
  expect((await rows.first().boundingBox())!.x).toBeGreaterThanOrEqual(teamBox.x + teamBox.width)
  await page.setViewportSize(projector)
  await expect.poll(async () => {
    const teams = (await teamPanel.boundingBox())!
    return (await rows.first().boundingBox())!.y - teams.y - teams.height
  }).toBeGreaterThanOrEqual(0)
})

const small = [{ width: 1024, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 657 }, laptop]

// A paired screen without the host's FINISHED status, for example after a reload,
// builds the podium from the server's envelope. That one carries no ranking list.
const classicFinale = (data: ReturnType<typeof finished>, teamStandings: object[]) => ({
  mode: "classic", terminalView: "final_results",
  resultsProjection: { displayResults: data.top, teamStandings },
})

for (const viewport of [...small, projector]) {
  const size = `${viewport.width}x${viewport.height}`

  for (const envelope of [false, true]) test(`the projector podium${envelope ? " from the envelope" : ""} shows the points of the winners and of four teams at ${size}`, async ({ page }) => {
    const data = finished(30)
    for (const [i, username] of ["Maximilian von G.", "Anna-Katharina M.", "Alessandra-Sophie"].entries()) data.top[i].username = username
    const teamStandings = teams.map(team => ({ ...team, points: team.points + 7 }))
    await openStage(page, viewport, envelope ? classicFinale(data, teamStandings) : { ...data, teamStandings }, { beamer: true })
    const podium = page.getByTestId("podium")
    await expect(podium.getByText(String(teamStandings[3].points))).toBeVisible()
    await shoot(page, `r93j-podest-teams${envelope ? "-umschlag" : ""}-${viewport.height}`)
    for (const { points } of data.top.slice(0, 3)) await expectVisible(podium.getByText(String(points), { exact: true }))
    for (const { points } of teamStandings) await expect(podium.getByText(String(points), { exact: true })).toBeInViewport({ ratio: 1 })
    const rows = podium.locator("[data-ranking-row]:visible")
    if (envelope) return expect(rows).toHaveCount(0)
    expect(await rows.count()).toBeGreaterThan(0)
    await expect(rows.last()).toBeInViewport({ ratio: 1 })
    await expect(podium.getByTestId("ranking-more")).toHaveText(`und ${27 - await rows.count()} weitere`)
  })
}

// 960×540 is a Full HD projector at 200 % scaling, below the `lg` layout.
for (const viewport of [...small, projector, { width: 960, height: 540 }, { width: 1280, height: 600 }, { width: 700, height: 500 }]) {
  const size = `${viewport.width}x${viewport.height}`

  for (const count of [10, 30, 36, 40]) {
    test(`the projector names everyone or says how many are missing of ${count} at ${size}`, async ({ page }) => {
      await openStage(page, viewport, { ...finished(count), terminalView: "recap_leaderboard" }, { beamer: true })
      const standings = page.getByTestId("final-standings")
      await shoot(page, `r93j-gesamt-${count}-${viewport.height}`)
      const rows = standings.getByRole("listitem")
      await expectVisible(rows)
      const missing = count - await rows.count()
      // A class of 30 fits from 960×540, the largest one from 1366×657.
      if (viewport.width >= 960) expect(await rows.count()).toBeGreaterThanOrEqual(Math.min(count, viewport.height < 657 ? 30 : 36))
      const hint = standings.getByText(/^und \d+ weitere$/)
      if (missing) {
        await expectVisible(hint)
        await expect(hint).toHaveText(`und ${missing} weitere`)
      } else await expect(hint).toHaveCount(0)
      expect(await standings.getByRole("list").evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
      // Neighbouring lines of a narrow row may not touch.
      expect(await rows.first().evaluate(el => el.clientHeight - parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(0)
      expect(await tooSmall(page)).toEqual([])
    })
  }
}

test("the projector counts whole rows after the leader has changed", async ({ page }) => {
  const data = { ...finished(40), terminalView: "recap_leaderboard" }
  await openStage(page, { width: 960, height: 540 }, data, { beamer: true })
  const standings = page.getByTestId("final-standings")
  const rows = standings.getByRole("listitem")
  await expect(rows.first()).toContainText(names[0])
  const [first, second, ...others] = data.top
  await update(page, { ...data, top: [{ ...first, username: second.username }, { ...second, username: first.username }, ...others] })
  await expect(rows.first()).toContainText(names[1])
  // The observer reports the new height. It has to measure a row that is still there.
  await page.setViewportSize({ width: 960, height: 400 })
  const hint = standings.getByText(/^und \d+ weitere$/)
  await expect(async () => {
    await expectVisible(rows)
    await expectVisible(hint)
    await expect(hint).toHaveText(`und ${40 - await rows.count()} weitere`, { timeout: 500 })
  }).toPass({ timeout: 5000 })
  await shoot(page, "r94e-fuehrungswechsel-400")
})

// Below the `lg` layout: SVGA, and Full HD at 200 % scaling. The last one is a display held upright.
for (const viewport of [{ width: 800, height: 600 }, { width: 960, height: 540 }, { width: 390, height: 844 }]) {
  for (const status of ["SHOW_LEADERBOARD", "FINISHED"]) {
    for (const withTeams of [false, true]) {
      test(`a small projector says how many of 36 are missing on ${status}${withTeams ? " with teams" : ""} at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        const leaderboard = players(36)
        // Points of a team never equal those of a winner.
        const teamStandings = withTeams ? teams.map(team => ({ ...team, points: team.points + 7 })) : undefined
        await openStage(page, viewport, status === "FINISHED"
          ? { ...finished(36), teamStandings }
          : { leaderboard, oldLeaderboard: leaderboard, teamStandings }, { status, beamer: true })
        const hint = page.getByTestId("ranking-more")
        await expect(hint).toHaveText(/^und \d+ weitere$/)
        await expect(hint).toBeInViewport({ ratio: 1 })
        await shoot(page, `r94e-${status}${withTeams ? "-teams" : ""}-${viewport.height}`)
        const rows = page.locator("[data-ranking-row]:visible")
        const count = await rows.count()
        // A podium with four teams leaves no room for further names on the smallest screens.
        if (!(withTeams && status === "FINISHED")) expect(count).toBeGreaterThanOrEqual(4)
        for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 })
        await expect(hint).toHaveText(`und ${(status === "FINISHED" ? 33 : 36) - count} weitere`)
        if (status === "SHOW_LEADERBOARD") return
        for (const { username, points } of leaderboard.slice(0, 3)) {
          for (const text of [username, String(points)]) await expectVisible(page.getByTestId("podium").getByText(text, { exact: true }))
        }
      })
    }
  }
}

// SVGA: the last name just fits without the hint, one more needs it.
for (const [status, fits, shownWithHint] of [["SHOW_LEADERBOARD", 8, 7], ["FINISHED", 10, 6]] as const) {
  test(`the hint takes no name of ${fits} on ${status} that would fit without it`, async ({ page }) => {
    const data = (count: number) => status === "FINISHED"
      ? finished(count)
      : { leaderboard: players(count), oldLeaderboard: players(count) }
    const hint = page.getByTestId("ranking-more")
    const rows = page.locator("[data-ranking-row]:visible")
    // The podium itself takes the first three.
    const listed = (count: number) => status === "FINISHED" ? count - 3 : count

    await openStage(page, { width: 800, height: 600 }, data(fits), { status, beamer: true })
    await expect(rows).toHaveCount(listed(fits))
    await expect(hint).toBeEmpty()
    for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 })
    await shoot(page, `r94e-grenzfall-${status}-${fits}`)

    await update(page, data(fits + 1), status)
    await expect(hint).toHaveText(`und ${listed(fits + 1) - shownWithHint} weitere`)
    await expect(rows).toHaveCount(shownWithHint)
    await expect(hint).toBeInViewport({ ratio: 1 })
    await shoot(page, `r94e-grenzfall-${status}-${fits + 1}`)

    await update(page, data(fits), status)
    await expect(rows).toHaveCount(listed(fits))
    await expect(hint).toBeEmpty()
  })
}

test("the hint takes no name of the overall standings that would fit without it", async ({ page }) => {
  const data = (count: number) => ({ ...finished(count), terminalView: "recap_leaderboard" })
  await openStage(page, { width: 960, height: 540 }, data(30), { beamer: true })
  const standings = page.getByTestId("final-standings")
  const rows = standings.getByRole("listitem")
  const hint = standings.getByText(/^und \d+ weitere/)
  let count = 30
  while (await hint.count() === 0 && count < 60) {
    await expect(rows).toHaveCount(count)
    await expectVisible(rows)
    await update(page, data(++count))
    await expect(standings.getByText(`Spielerin ${count}`, { exact: true }).or(hint)).toBeVisible()
  }
  await shoot(page, "r94e-grenzfall-gesamt")
  await expect(hint).toContainText(`und ${count - await rows.count()} weitere`)
  await expectVisible(rows)
  await expectVisible(hint)
  // One more row per column would not have fitted either, not even in place of the hint.
  expect(await standings.evaluate((el) => {
    const list = el.querySelector("ol")!
    const row = list.querySelector("li")!
    const height = row.lastElementChild!.getBoundingClientRect().height + row.offsetHeight - row.clientHeight
    const gap = parseFloat(getComputedStyle(list).rowGap)
    const bottom = el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).paddingBottom)
    return Math.floor((bottom - list.getBoundingClientRect().top + gap) / (height + gap)) * 2
  })).toBeLessThan(count)
})

for (const [name, status, data] of [
  ["leaderboard", "SHOW_LEADERBOARD", { leaderboard: players(8), oldLeaderboard: players(8) }],
  ["podium", "FINISHED", finished(10)],
  ["overall standings", "FINISHED", { ...finished(32), terminalView: "recap_leaderboard" }],
] as const) {
  test(`the hint of the ${name} never switches back and forth at the limit`, async ({ page }) => {
    await openStage(page, { width: 800, height: 600 }, data, { status, beamer: true })
    const states = new Set<boolean>()
    for (let height = 600; height >= 480; height -= 1) {
      await page.setViewportSize({ width: 800, height })
      const seen = await page.evaluate(async () => {
        const frame = () => new Promise(requestAnimationFrame)
        const texts: string[] = []
        // Two frames for the observer and the new layout, then nothing may change any more.
        for (let i = 0; i < 8; i += 1) {
          await frame()
          // The podium stays in the page behind the overall standings, without a box.
          const text = [...document.querySelectorAll("p")].filter((el) => el.getClientRects().length)
            .map((el) => el.textContent!).find((t) => /^und \d+ weitere/.test(t)) ?? ""
          if (i >= 2) texts.push(text)
        }
        return [...new Set(texts)]
      })
      expect(seen, `${height}px`).toHaveLength(1)
      states.add(seen[0] !== "")
    }
    // Both sides of the limit were on screen.
    expect(states.size).toBe(2)
  })
}

test("the host still scrolls to the last of 40 in the overall standings", async ({ page }) => {
  await openStage(page, laptop, { ...finished(40), terminalView: "recap_leaderboard" })
  const rows = page.getByTestId("final-standings").getByRole("listitem")
  await expect(rows).toHaveCount(40)
  await rows.last().scrollIntoViewIfNeeded()
  await expectVisible(rows.last())
})

const finale = (mode: string, count: number) => ({
  mode, terminalView: "final_results",
  resultsProjection: {
    displayResults: players(12),
    teamStandings: teams.slice(0, count).map((team, index) => mode === "flowerBattle"
      ? { ...team, growthStage: 8 - index, rank: index + 1 }
      : team),
    ...(mode === "flowerBattle" && count > 0 && { winnerTeamIds: [teams[0].teamId] }),
  },
})

async function checkRadii(page: Page, target: Locator, name: string) {
  for (const radius of ["2px", "36px"]) {
    await page.evaluate(r => document.documentElement.style.setProperty("--radius-theme", r), radius)
    await shoot(page, `${name}-${radius}`)
    expect.soft(await target.evaluate(el => getComputedStyle(el).borderRadius)).toBe(radius)
  }
}

for (const mode of ["flowerBattle", "pyramidClimb"]) {
  for (const lang of ["de", "fr"]) {
    test(`${mode} shows all four team names in ${lang} at 375`, async ({ page }) => {
      await openStage(page, phone, finale(mode, 4), { lang })
      const names = page.getByTestId("finale-container").locator("li span[title]")
      await shoot(page, `${mode}-${lang}`)
      await expect(names.last()).toHaveText(lang === "fr" ? "Jaune" : "Gelb")
      await expectNames(names, 4)
    })
  }

  test(`${mode} follows the theme radius`, async ({ page }) => {
    await openStage(page, { width: 390, height: 844 }, finale(mode, 4), { beamer: true })
    await checkRadii(page, page.getByRole("listitem").first(), mode)
  })

  for (const viewport of [laptop, projector]) {
    for (const count of [2, 4]) {
      test(`${mode} centres ${count} teams at ${viewport.width}`, async ({ page }) => {
        await openStage(page, viewport, finale(mode, count), { beamer: true })
        const list = page.getByTestId("finale-container").getByRole("list")
        await expect(list.getByRole("listitem")).toHaveCount(count)
        await shoot(page, `${mode}-${count}`)
        const imbalance = await list.evaluate(el => {
          const { top, bottom } = el.getBoundingClientRect()
          const above = el.firstElementChild!.getBoundingClientRect().top - top
          const below = bottom - el.lastElementChild!.getBoundingClientRect().bottom
          return Math.abs(above - below)
        })
        expect.soft(imbalance).toBeLessThanOrEqual(8)
        expect.soft(await tooSmall(page)).toEqual([])
        await expectLargePoints(page, "25000")
      })
    }
  }

  test(`${mode} keeps the first of 12 players reachable`, async ({ page }) => {
    await openStage(page, laptop, finale(mode, 0), { beamer: true })
    const list = page.getByTestId("finale-container").getByRole("list")
    await expectVisible(list.getByRole("listitem").first())
    await list.evaluate(el => el.scrollTo(0, el.scrollHeight))
    await expectVisible(list.getByRole("listitem").last())
  })
}

for (const viewport of [phone, { width: 1280, height: 720 }, projector]) {
  for (const beamer of [false, true]) {
    for (const lang of ["de", "en", "es", "fr", "it", "zh"]) {
      for (const mode of ["pyramidClimb", "flowerBattle"]) test(`${mode} ranking rule leaves room for four teams on ${beamer ? "beamer" : "host"} at ${viewport.width} in ${lang}`, async ({ page }) => {
        await openStage(page, viewport, finale(mode, 4), { beamer, lang })
        const stage = page.getByTestId("finale-container")
        await shoot(page, `${mode}-rule-${beamer ? "beamer" : "host"}-${lang}`)
        await expectVisible(stage.locator("header p"))
        const rows = stage.getByRole("listitem")
        await expect(rows).toHaveCount(4)
        await expectVisible(rows)
        expect(await stage.getByRole("list").evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
      })
    }
  }
}

async function expectLargePoints(page: Page, text: string) {
  const points = page.getByTestId("finale-container").getByText(text, { exact: true })
  expect(await points.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(32)
}

test("deep-sea scores are legible on the projector", async ({ page }) => {
  await openStage(page, projector, finale("deepSeaEscape", 0), { beamer: true })
  await shoot(page, "deep-sea")
  await expectLargePoints(page, "24000")
  await expectNames(page.getByTestId("finale-container").locator("li span[title]"), 12)
})

for (const viewport of [laptop, projector]) test(`the last row can read teams, plant cards and pauses at ${viewport.width}`, async ({ page }) => {
  const leaderboard = players(8)
  for (const [status, data] of [
    ["SHOW_LEADERBOARD", { leaderboard, oldLeaderboard: leaderboard, teamStandings: teams }],
    ["FINISHED", { ...finished(26), terminalView: "recap_leaderboard" }],
    ["PAUSED", {}],
    ["plant", { teamName: "Grün", teamKey: "green", growthStage: 4, sunPoints: 12, effects: [] }],
  ] as const) {
    await openStage(page, viewport, data, { status, beamer: true })
    expect.soft(await tooSmall(page), status).toEqual([])
  }
})

test("the plant card follows the theme radius", async ({ page }) => {
  await openStage(page, { width: 390, height: 844 }, {
    teamKey: "blue", teamName: "blue", growthStage: 6, sunPoints: 2,
  }, { status: "plant" })
  await checkRadii(page, page.getByTestId("plant-team-card"), "plant")
})
