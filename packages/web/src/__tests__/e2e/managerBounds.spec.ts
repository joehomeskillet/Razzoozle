// Layout and short ways of every manager page with classes switched off, in the real app
// without a server (plan 03, task 28). The ways through a whole game need a server:
// e2e/manager-paths.spec.ts. Set MANAGER_SHOTS_DIR to keep pictures.
import { join } from "node:path"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { mergeAchievementsConfig } from "../../../../common/src/achievements"
import { EVENTS } from "../../../../common/src/constants"
import type { GameResult, GameSummary } from "../../../../common/src/types/game"
import type { ManagerConfig } from "../../../../common/src/types/manager"
import type { MediaMeta } from "../../../../common/src/types/media"
import { DEFAULT_THEME } from "../../../../common/src/types/theme"
import manager from "../../locales/de/manager.json" with { type: "json" }
import managerEs from "../../locales/es/manager.json" with { type: "json" }
import managerFr from "../../locales/fr/manager.json" with { type: "json" }
import type { Ansicht, Game } from "./fixtures/ansichten"
import { buildApp, open, SIZES } from "./fixtures/app"

const LONG = "Tiere im Wasser und am Meer mit Bonusfragen für schnelle Rechnerinnen und Rechner"
const NAMES = ["Schweizer Geografie", LONG, "Bruchrechnen", "Römer in Helvetien", "Wetter und Klima", "Musikinstrumente"]
const day = (index: number) => `2026-12-${20 + index}T10:15:00Z`

const question = {
  type: "choice" as const, question: "Wie heisst die Bundesstadt der Schweiz?",
  answers: ["Zürich", "Bern", "Genf", "Basel"], solutions: [1], time: 20, cooldown: 5,
}
const media: MediaMeta[] = NAMES.map((name, index) => ({
  id: `media-${index}`, filename: `${name}.svg`, url: "/media/karte.svg", size: 20_480, type: "image",
  category: "questions", source: "upload", uploadedAt: day(index), width: 800, height: 500,
}))
const config: ManagerConfig = {
  quizz: [...NAMES, "Alte Kantone"].map((subject, index) => ({
    id: `quiz-${index}`, subject, questionCount: 6 + index, updatedAt: day(index), archived: index === NAMES.length,
  })),
  results: NAMES.map((subject, index) => ({ id: `result-${index}`, subject, date: day(index), playerCount: 20 + index })),
  submissions: NAMES.slice(0, 3).map((name, index) => ({
    id: `submission-${index}`, submittedBy: "Lena", submittedAt: day(index), status: "pending", version: 0, question: name,
  })),
  achievements: mergeAchievementsConfig(undefined),
  klassenEnabled: false, teamMode: true, endScreenModes: "full,top3,private",
  experienceModesEnabled: "classic,pyramidclimb,deepseaescape,flowerbattle",
  textAiConfigured: true, imageAiConfigured: true, submitToken: "demo",
}
const running: GameSummary = {
  gameId: "game-1", inviteCode: "123450", subject: "Kantone", playerCount: 12,
  started: true, managerConnected: true, createdAt: Date.parse(day(0)) / 1000,
}
const CHILDREN = ["Lena", "Jonas", "Mia", "Elif", "Noah", "Amir", "Sofia", "Luca", "Anna", "Leon", "Zoé", "Nico"]
const result: GameResult = {
  id: "result-0", subject: NAMES[0], date: day(0),
  players: CHILDREN.map((username, index) => ({ username, playerId: username, points: 9400 - index * 310, rank: index + 1 })),
  questions: Array.from({ length: 6 }, (_, index) => ({
    ...question,
    question: `${index + 1}. ${question.question}`,
    playerAnswers: CHILDREN.map((playerName, child) => {
      const answerId = (child + index) % 5 === 0 ? 0 : 1
      return { playerName, playerId: playerName, answerId, responseMs: 1800 + child * 400, correct: answerId === 1 }
    }),
  })),
}
const provider = { id: "openai", label: "OpenAI", kind: "openai-compatible", model: "gpt-6.1", keyConfigured: true }
const users = ["Test", "lehrerin.muster", "aushilfe", "archiv"].map((username, index) => ({
  id: index + 1, username, role: index ? "user" : "admin", active: index < 3, created_at: day(index),
}))

const templates = NAMES.map((name, index) => ({
  id: `template-${index}`, name, category: "custom", tags: [], description: "", canUse: true, questionCount: 6 + index, revision: '"1"',
}))
// Every third row lacks the right answer.
const csv = ["Frage,Antwort 1,Antwort 2,Richtig", ...Array.from({ length: 18 }, (_, index) =>
  `Was gibt ${index} plus 1?,${index + 1},${index + 2},${index % 3 ? 1 : ""}`)].join("\n")

const phone = { name: "390x844", viewport: SIZES.player, use: { hasTouch: true, isMobile: true }, target: 44 }
const laptop = { name: "1366x768", viewport: SIZES.presenter, use: {}, target: 24 }
type Device = Pick<typeof phone, "name" | "viewport" | "target">

/** One page of the manager, filled like after a few weeks of use. */
const openPage = (page: Page, tab: string, { viewport }: Pick<Device, "viewport"> = laptop, { data = config, role = "admin", language = "de" } = {}) => {
  const view: Ansicht = {
    id: tab, name: tab, audience: "presenter", path: `/manager/config/${tab}`, content: [],
    shows: '[role="tabpanel"] h1', settle: 500,
    beforeOpen: async () => {
      await page.addInitScript(([role, gameReplies]) => {
        sessionStorage.setItem("razzoozle_auth_state", JSON.stringify({ token: "fixture", role, username: "Test" }))
        const counter = Object.assign(window as { clicks?: number }, { gameReplies })
        // One press each, also on a label. Opening a page and typing do not count.
        if (counter.clicks === undefined) addEventListener("pointerdown", () => { counter.clicks! += 1 }, true)
        counter.clicks = 0
      }, [role, { [EVENTS.MEDIA.LIST]: media, [EVENTS.USER.GET_AI_KEY_STATUS]: { status: { [provider.id]: true } } }] as const)
    },
    act: async (_page, { receive }) => {
      await page.route("**/api/users", (route) => route.fulfill({ json: users }))
      await page.route("**/api/templates", (route) => route.fulfill({ json: templates }))
      await receive(EVENTS.MANAGER.CONFIG, data)
      await page.locator('[role="tabpanel"] h1').waitFor()
      await (CONTENT[tab]?.(receive))
    },
  }
  return open(page, view, "", viewport, language)
}

/** What the server sends to this page only. */
const CONTENT: Record<string, (receive: Game["receive"]) => Promise<unknown>> = {
  running: (receive) => receive(EVENTS.MANAGER.GAMES_DATA, [running]),
  catalog: (receive) => receive(EVENTS.CATALOG.DATA, NAMES.map((name, index) => ({
    id: `entry-${index}`, question: { ...question, question: name }, tags: ["Geografie"], source: "manual", addedAt: day(index), canEdit: true,
  }))),
  submissions: (receive) => receive(EVENTS.MANAGER.SUBMISSIONS_DATA, config.submissions.map((entry) => ({
    ...entry, question: { ...question, question: entry.question },
  }))),
  ai: (receive) => receive(EVENTS.AI.SETTINGS, {
    text: { activeProvider: provider.id, providers: [provider] }, image: { activeProvider: "", providers: [] },
  }),
  profile: (receive) => receive(EVENTS.USER.EXTERNAL_PROVIDERS, { providers: [provider] }),
}

const settle = (page: Page) => page.evaluate(() =>
  Promise.all(document.getAnimations().map(({ finished }) => finished.catch(() => {}))))
const clicks = (page: Page) => page.evaluate(() => (window as unknown as { clicks: number }).clicks)
const sent = (page: Page, event: string) => page.evaluate((event) =>
  (window as unknown as { game: { sent: [string, unknown][] } }).game.sent.filter(([name]) => name === event).map(([, payload]) => payload), event)
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true })

const shoot = async (page: Page, name: string, device: Device) => {
  const dir = process.env.MANAGER_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}-${device.name}.png`) })
}

/** Everything in the page, or in the window on top of it, that breaks a rule of the manager. */
const findings = (page: Page, minimum: number) => page.evaluate((minimum) => {
  const CONTROLS = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="menuitem"]'
  const dialog = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]')].at(-1)
  // The preview of the design is a picture made of real parts.
  const live = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[aria-hidden="true"]')
  const scope = dialog ?? document.querySelector("main")!
  const name = (el: Element) => (el.getAttribute("aria-label") || el.textContent?.trim() || el.id || el.outerHTML).slice(0, 60)
  const found: string[] = []

  for (const el of [document.documentElement, ...scope.querySelectorAll('[role="tabpanel"], [data-dialog-body]'), ...(dialog ? [dialog] : [])]) {
    if (el.scrollWidth > el.clientWidth) found.push(`${el.tagName} is ${el.scrollWidth - el.clientWidth}px too wide`)
  }

  const primary = scope.appendChild(document.createElement("i"))
  primary.style.color = "var(--color-primary)"
  const filled = [...scope.querySelectorAll("button:not([role])")].filter((el) =>
    live(el) && getComputedStyle(el).backgroundColor === getComputedStyle(primary).color)
  primary.remove()
  if (filled.length > 1) found.push(`${filled.length} filled buttons: ${filled.map(name).join(", ")}`)

  for (const control of scope.querySelectorAll<HTMLElement>(CONTROLS)) {
    if (!live(control)) continue
    // A label carries the hit area of its field.
    const target = control.matches("input") ? control.closest("label") ?? control : control
    target.scrollIntoView({ block: "center", inline: "nearest" })
    const { left, right, top, bottom, width, height } = target.getBoundingClientRect()
    if (left < 0 || right > innerWidth) found.push(`${name(target)} leaves the screen`)
    if (Math.min(width, height) >= minimum) continue
    // The surface may reach beyond the box.
    const [x, y, reach] = [(left + right) / 2, (top + bottom) / 2, minimum / 2 - 1]
    const hit = [[-reach, 0], [reach, 0], [0, -reach], [0, reach]].every(([dx, dy]) =>
      target.contains(document.elementFromPoint(x + dx, y + dy)))
    if (!hit) found.push(`${name(target)} is ${Math.round(width)}x${Math.round(height)}`)
  }
  for (const el of scope.querySelectorAll('[role="tabpanel"], [data-dialog-body]')) el.scrollTop = 0
  return found
}, minimum)

/** Buttons beside the scrolling part of a window that are not in full view. At least one must be there. */
const hiddenActions = (dialog: Locator) => dialog.evaluate((node) => {
  const scrolls = (el: Element) => el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)
  const fixed = [...node.querySelectorAll("button")].filter((button) => {
    for (let el = button.parentElement; el && el !== node.parentElement; el = el.parentElement) if (scrolls(el)) return false
    return button.checkVisibility()
  })
  if (fixed.length === 0) return ["the whole window scrolls"]
  return fixed.filter((button) => {
    const { left, right, top, bottom } = button.getBoundingClientRect()
    return left < 0 || right > innerWidth || top < 0 || bottom > innerHeight
  }).map((button) => button.textContent || button.getAttribute("aria-label"))
})

/** The action bar of release 9.3, page by page. */
const BARS: Record<string, string[]> = {
  play: ["play-copy-btn", "play-copy-study-btn", "play-options-btn", "quizz-start-btn"],
  running: [],
  results: [],
  quiz: ["quizz-template-btn", "quizz-import-btn", "quizz-ai-btn", "quizz-create-btn"],
  catalog: ["catalog-create-btn"],
  media: ["media-upload-btn"],
  submissions: [],
  achievements: ["achievements-reset-btn", "achievements-save-btn"],
  design: ["design-reset-btn", "design-save-btn"],
  gamemode: [],
  ai: ["config-ai-save-btn"],
  users: ["users-create-btn"],
  profile: ["profile-reset-btn", "profile-save-btn"],
}

const more = async (page: Page, action: string) => {
  await button(page, manager.quizz.moreActions).first().click()
  await page.getByRole("menuitem", { name: action, exact: true }).click()
}
/** Row actions end with the name of their row. */
const first = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) }).first().click()
const tick = (page: Page) => page.getByRole("tabpanel").getByRole("checkbox").nth(1).check({ force: true })

/** Opens the first result and lets the server answer. */
const openResult = async (page: Page) => {
  await first(page, manager.result.open.split("{{name}}")[0] + NAMES[0])
  await page.evaluate(([event, data]) => {
    (window as unknown as { game: { receive: (event: string, data: unknown) => void } }).game.receive(event, data)
  }, [EVENTS.RESULTS.DATA, result] as const)
}

/** Every window a page opens. The picture has the name of its view in the draft, where there is one. */
const WINDOWS: { tab: string; name: string; role?: string; act: (page: Page) => Promise<unknown> }[] = [
  { tab: "play", name: "optionen", act: (page) => page.getByTestId("play-options-btn").click() },
  { tab: "running", name: "spiel-beenden", act: (page) => first(page, manager.runningGames.end) },
  { tab: "results", name: "ergebnis", act: async (page) => {
    await openResult(page)
    await page.getByRole("dialog").getByText(manager.resultView.byPerson, { exact: true }).click()
  } },
  { tab: "results", name: "fragen", act: async (page) => {
    await openResult(page)
    await page.getByRole("dialog").getByText(manager.resultView.byQuestion, { exact: true }).click()
  } },
  { tab: "results", name: "blatt", act: async (page) => {
    await openResult(page)
    await button(page, "Mia").click()
  } },
  { tab: "results", name: "teilen", act: (page) => first(page, manager.result.share.action) },
  { tab: "results", name: "ergebnis-loeschen", act: (page) => first(page, manager.result.delete) },
  { tab: "quiz", name: "vorlagen", act: (page) => page.getByTestId("quizz-template-btn").click() },
  { tab: "quiz", name: "import", act: (page) => page.getByTestId("quizz-import-btn").click() },
  { tab: "quiz", name: "import-vorschau", act: async (page) => {
    await page.getByTestId("quizz-import-btn").click()
    const chooser = page.waitForEvent("filechooser")
    await button(page, manager.quizz.chooseFile).click()
    await (await chooser).setFiles({ name: "fragen.csv", mimeType: "text/csv", buffer: Buffer.from(csv) })
    await expect(page.getByRole("dialog")).toContainText(manager.quizz.csv.fix_other.replace("{{count}}", "6"))
  } },
  { tab: "quiz", name: "quiz-loeschen", act: (page) => more(page, manager.quizz.delete) },
  // An admin goes to the page «KI» instead.
  { tab: "quiz", name: "quiz-mit-ki", role: "lehrkraft", act: (page) => page.getByTestId("quizz-ai-btn").click() },
  { tab: "catalog", name: "katalog-frage", act: (page) => page.getByTestId("catalog-create-btn").click() },
  { tab: "catalog", name: "katalog-loeschen", act: (page) => first(page, manager.catalog.delete) },
  { tab: "media", name: "medien-info", act: (page) => first(page, manager.media.details) },
  { tab: "media", name: "medien-loeschen", act: (page) => first(page, manager.media.delete) },
  { tab: "achievements", name: "trophaeen-zuruecksetzen", act: (page) => page.getByTestId("achievements-reset-btn").click() },
  { tab: "design", name: "design-zuruecksetzen", act: (page) => page.getByTestId("design-reset-btn").click() },
  { tab: "users", name: "nutzer-anlegen", act: (page) => page.getByTestId("users-create-btn").click() },
  { tab: "profile", name: "schluessel-loeschen", act: (page) => first(page, manager.profile.aiKeys.remove) },
]

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})
test.beforeEach(() => test.setTimeout(90_000))

test("the play options preview follows the selected world and preserves locked choices", async ({ page }) => {
  await openPage(page, "play")
  await page.getByTestId("play-options-btn").click()
  const select = page.getByTestId("experience-mode-select")
  const image = page.locator("#play-experience-mode-label img")
  const sizes = []
  const sources = []
  for (const key of ["classic", "pyramid_climb", "deep_sea_escape", "flower_battle"] as const) {
    await select.selectOption(key)
    await expect(image).toHaveCount(1)
    await expect(image).toHaveAttribute("alt", "")
    await expect(image).toHaveAttribute("loading", "lazy")
    await expect(select).toHaveAccessibleDescription(key === "classic" ? "" : manager.selectQuizz.experienceMode.options[key].description)
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
    const { width, height } = (await image.boundingBox())!
    expect(width / height).toBeCloseTo(16 / 9)
    sizes.push(height)
    sources.push(await image.getAttribute("src"))
    await shoot(page, `spieloptionen-${key}`, laptop)
  }
  expect(new Set(sizes).size).toBe(1)
  expect(new Set(sources).size).toBe(4)
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await image.boundingBox())!.height).toBeLessThan(sizes[0]!)
  await image.scrollIntoViewIfNeeded()
  await shoot(page, "spieloptionen-flower_battle", phone)

  await openPage(page, "play", laptop, { data: { ...config, experienceModesEnabled: "classic,pyramidclimb" } })
  await page.getByTestId("play-options-btn").click()
  await expect(select.locator('option[value="deep_sea_escape"]')).toBeDisabled()
  await expect(select).toHaveValue("classic")
  expect(await image.getAttribute("src")).toBe(sources[0])
})

for (const [language, { design }] of Object.entries({ de: manager, fr: managerFr, es: managerEs })) {
  test(`Design fits at 1366 × 768 with the character controls and branding hint (${language})`, async ({ page }) => {
    await openPage(page, "design", laptop, { language })
    await expect(page.locator("html")).toHaveAttribute("lang", language)
    const panel = page.getByRole("tabpanel")
    const characters = page.getByTestId("design-characters")
    const hint = panel.getByText(design.charactersWithLogo)
    const checkFit = async () => {
      await expect(characters).toBeInViewport({ ratio: 1 })
      await expect.poll(() => panel.evaluate((node) => node.scrollHeight - node.clientHeight)).toBe(0)
    }

    await expect(characters.getByRole("radio", { name: design.modes.full })).toBeChecked()
    await checkFit()
    await shoot(page, `design-figuren-${language}`, laptop)

    await page.evaluate(([event, data]) => {
      (window as unknown as { game: { receive: (event: string, data: unknown) => void } }).game.receive(event, data)
    }, [EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, logo: "/theme/school.svg" }] as const)
    await expect(hint).toBeInViewport({ ratio: 1 })
    await expect(characters.getByRole("radio", { name: design.modes.off })).toBeChecked()
    await checkFit()
    await shoot(page, `design-figuren-logo-${language}`, laptop)

    await characters.getByText(design.modes.reduced, { exact: true }).click()
    await expect(characters.getByRole("radio", { name: design.modes.reduced })).toBeChecked()
    await expect(page.getByTestId("design-save-btn")).not.toHaveAttribute("aria-disabled", "true")
    await expect(hint).toHaveCount(0)
    await checkFit()
  })
}

for (const { use, ...device } of [laptop, phone]) {
  test.describe(device.name, () => {
    test.use(use)
    const { viewport: { width, height }, target } = device

    for (const [tab, bar] of Object.entries(BARS)) {
      test(`${tab} keeps its action bar and fits, with every window`, async ({ page }) => {
        await openPage(page, tab, device)
        // A chosen quiz enables the main action.
        if (tab === "play") await page.getByRole("radiogroup", { name: manager.quizz.startGame }).getByRole("radio").first().click()
        await settle(page)
        await shoot(page, tab, device)

        const actions = page.getByTestId("action-footer-compact").getByRole("button")
        expect(await actions.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")))).toEqual(bar)
        if (bar.length) {
          const box = (await page.getByTestId("action-footer-compact").boundingBox())!
          expect(height - box.y - box.height, "the bar stands at the lower edge, 12px of padding below").toBe(12)
          for (const action of await actions.all()) await expect(action).toBeInViewport({ ratio: 1 })
        }
        const broken = await findings(page, target)
        // One filled button per proposal until the page is rebuilt with 10.3.1 (plan 04, task 29).
        expect.soft(tab === "submissions" ? broken.filter((finding) => !finding.includes("filled buttons")) : broken, tab).toEqual([])

        const dialog = page.locator('[role="dialog"], [role="alertdialog"]')
        for (const { name, role, act } of WINDOWS.filter((window) => window.tab === tab)) {
          await test.step(name, async () => {
            if (role) await openPage(page, tab, device, { role })
            await act(page)
            await expect(dialog).toHaveCount(1)
            await settle(page)
            await shoot(page, name, device)

            const box = (await dialog.boundingBox())!
            // From size m on a window fills the phone (interface S5).
            if (width < 640 && box.width === width) expect.soft(box, name).toEqual({ x: 0, y: 0, width, height })
            else expect.soft(box.height, name).toBeLessThanOrEqual(height - 64)
            expect.soft(await hiddenActions(dialog), name).toEqual([])
            expect.soft(await findings(page, target), name).toEqual([])
            await page.keyboard.press("Escape")
            await expect(dialog).toHaveCount(0)
          })
        }
      })
    }

    test("the navigation and an empty list fit", async ({ page }) => {
      await openPage(page, "results", device, { data: { ...config, results: [] } })
      await shoot(page, "leer", device)
      expect(await findings(page, target)).toEqual([])
      await button(page, device.name === phone.name ? manager.aria.openNav : manager.tabs.adminMenu.label).click()
      const menu = page.locator('[role="dialog"], [role="menu"]')
      await expect(menu).toBeVisible()
      await settle(page)
      await shoot(page, "navigation", device)
      expect(await findings(page, target)).toEqual([])
    })

    for (const tab of ["results", "quiz", "catalog", "media", "users"]) {
      test(`the first tick moves nothing in ${tab}`, async ({ page }) => {
        await openPage(page, tab, device)
        // An entry is the largest box around one tick box.
        const entries = () => page.getByRole("tabpanel").evaluate((panel) => {
          const ticks = 'input[type="checkbox"], [role="checkbox"]'
          return [...panel.querySelectorAll(ticks)].slice(1).map((tick) => {
            let entry = tick
            while (entry.parentElement!.querySelectorAll(ticks).length === 1) entry = entry.parentElement!
            const { x, y, width, height } = entry.getBoundingClientRect()
            return { x, y, width, height }
          })
        })
        await settle(page)
        const before = await entries()
        expect(before.length).toBeGreaterThan(2)
        await tick(page)
        await expect(page.getByRole("toolbar")).toBeVisible()
        await settle(page)
        await shoot(page, `auswahl-${tab}`, device)
        expect(await entries()).toEqual(before)
        expect.soft(await findings(page, target)).toEqual([])
      })
    }
  })
}

test("three places at the end: one click, none for the next game", async ({ page }) => {
  await openPage(page, "play")
  const endScreen = page.getByTestId("start-sheet-end-screen")
  await endScreen.getByText(manager.gameMode.endScreenMode.top3, { exact: true }).click()
  expect(await clicks(page)).toBe(1)

  // Another day: the same browser, a new visit.
  await openPage(page, "play")
  await expect(endScreen.getByRole("radio", { name: manager.gameMode.endScreenMode.top3 })).toBeChecked()
  expect(await clicks(page)).toBe(0)
  await page.getByRole("radiogroup", { name: manager.quizz.startGame }).getByRole("radio").first().click()
  await page.getByTestId("quizz-start-btn").click()
  expect(await sent(page, EVENTS.GAME.CREATE)).toEqual([
    expect.objectContaining({ selectedModes: expect.objectContaining({ endScreen: "top3" }) }),
  ])
})

test("sharing a result takes two clicks from the list and three from the result", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  const copied = () => page.evaluate(() => navigator.clipboard.readText())
  await openPage(page, "results")
  await first(page, manager.result.share.action)
  await button(page, manager.resultView.shareAction).click()
  await expect.poll(copied).toContain("/r/result-0")
  expect(await clicks(page)).toBe(2)
  await shoot(page, "meldungen", laptop)

  await page.evaluate(() => navigator.clipboard.writeText(""))
  await openPage(page, "results")
  await openResult(page)
  await button(page, manager.resultView.share).click()
  await button(page, manager.resultView.shareAction).click()
  await expect.poll(copied).toContain("/r/result-0")
  expect(await clicks(page)).toBe(3)
})

test("an archived quiz comes back two clicks after the search", async ({ page }) => {
  await openPage(page, "quiz")
  await page.getByRole("textbox", { name: manager.quizz.search }).fill("Alte Kantone")
  await button(page, manager.quizList.archiveHits_one.replace("{{count}}", "1")).click()
  await button(page, manager.quizz.unarchive).click()
  expect(await clicks(page)).toBe(2)
  expect(await sent(page, EVENTS.QUIZZ.SET_ARCHIVED)).toEqual([{ id: "quiz-6", archived: false }])
})
