// Layout and short ways of every manager page with classes switched off, in the real app
// without a server (plan 03, task 28). The ways through a whole game need a server:
// e2e/manager-paths.spec.ts. Set MANAGER_SHOTS_DIR to keep pictures.
import { join } from "node:path"
import { readFile } from "node:fs/promises"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { mergeAchievementsConfig } from "../../../../common/src/achievements"
import { EVENTS } from "../../../../common/src/constants"
import type { GameResult, GameSummary } from "../../../../common/src/types/game"
import type { ManagerConfig } from "../../../../common/src/types/manager"
import type { MediaMeta } from "../../../../common/src/types/media"
import { DEFAULT_THEME } from "../../../../common/src/types/theme"
import type { AssignmentSummary } from "../../../../common/src/validators/assignment"
import common from "../../locales/de/common.json" with { type: "json" }
import manager from "../../locales/de/manager.json" with { type: "json" }
import managerEs from "../../locales/es/manager.json" with { type: "json" }
import managerFr from "../../locales/fr/manager.json" with { type: "json" }
import managerZh from "../../locales/zh/manager.json" with { type: "json" }
import errors from "../../locales/de/errors.json" with { type: "json" }
import { fillChoice, saveButton, titleField } from "../../../../../e2e/helpers/editor"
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
  visibility: index ? "global" : "own",
  usage: index === 2 ? [{ quizId: "q", quizTitle: "Rechnen", questionIndex: 1, questionLabel: "Halb" }] : [],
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
  started: true, managerConnected: true, createdAt: Date.parse(day(0)),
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
  id: index + 1, username, role: ["admin", "lehrkraft", "user", "user"][index], active: index < 3, created_at: day(index),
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
const openPage = (page: Page, tab: string, { viewport }: Pick<Device, "viewport"> = laptop,
  { data = config, role = "admin", language = "de", files = media, accounts = users, query = "" } = {}) => {
  const view: Ansicht = {
    id: tab, name: tab, audience: "presenter", path: `/manager/config/${tab}${query}`, content: [],
    shows: '[role="tabpanel"] h1', settle: 500,
    beforeOpen: async () => {
      await page.addInitScript(([role, gameReplies]) => {
        sessionStorage.setItem("razzoozle_auth_state", JSON.stringify({ token: "fixture", role, username: "Test" }))
        const counter = Object.assign(window as { clicks?: number }, { gameReplies })
        // One press each, also on a label. Opening a page and typing do not count.
        if (counter.clicks === undefined) addEventListener("pointerdown", () => { counter.clicks! += 1 }, true)
        counter.clicks = 0
      }, [role, { [EVENTS.MEDIA.LIST]: files, [EVENTS.USER.GET_AI_KEY_STATUS]: { status: { [provider.id]: true } } }] as const)
    },
    act: async (_page, { receive }) => {
      await page.route("**/api/users", (route) => route.fulfill({ json: accounts }))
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
const receiveEvent = (page: Page, event: string, ...args: unknown[]) => page.evaluate(([event, args]) => {
  (window as unknown as { game: Game }).game.receive(event, ...args)
}, [event, args] as const)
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
  // The split create button has two adjoining halves for one primary action.
  const actions = filled.filter(el => !el.matches('[data-testid="quizz-create-btn"] + div > [aria-haspopup="menu"]'))
  // In the catalog the header and the selected question each have a primary action.
  const detail = scope.querySelector("#catalog-heading") && scope.querySelector(".workspace-detail")
  for (const group of detail ? [actions.filter(el => detail.contains(el)), actions.filter(el => !detail.contains(el))] : [actions]) {
    if (group.length > 1) found.push(`${group.length} filled buttons: ${group.map(name).join(", ")}`)
  }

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
  play: [],
  running: [],
  results: [],
  catalog: [],
  media: [],
  submissions: [],
  achievements: ["achievements-reset-btn", "achievements-save-btn"],
  design: ["design-reset-btn", "design-save-btn"],
  gamemode: [],
  ai: ["config-ai-save-btn"],
  users: [],
  profile: ["profile-reset-btn", "profile-save-btn"],
}

const more = async (page: Page, action: string) => {
  await first(page, manager.quizz.moreActions)
  await page.getByRole("menuitem", { name: action, exact: true }).click()
}
const resultAction = async (page: Page, action: string, index = 0) => {
  const row = page.locator(".workspace-row").nth(index)
  await row.getByRole("button", { name: new RegExp(`^${manager.quizz.moreActions}`) }).click()
  await page.getByRole("menuitem", { name: new RegExp(`^${action} ·`) }).click()
}
/** Row actions end with the name of their row. */
const first = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) }).first().click()
const tick = (page: Page) => page.getByRole("tabpanel").getByRole("checkbox").nth(1).check({ force: true })

const selectResult = async (page: Page) => {
  await first(page, manager.result.open.split("{{name}}")[0] + NAMES[0])
  await expect.poll(() => sent(page, EVENTS.RESULTS.GET)).toEqual([result.id])
  await page.evaluate(([event, data]) => {
    (window as unknown as { game: { receive: (event: string, data: unknown) => void } }).game.receive(event, data)
  }, [EVENTS.RESULTS.DATA, result] as const)
}

/** Opens the analysis for the selected result. */
const openResult = async (page: Page) => {
  await selectResult(page)
  await button(page, manager.result.openAnalysis).click()
}

/** Every window a page opens. The picture has the name of its view in the draft, where there is one. */
const createFrom = async (page: Page, action: string) => {
  await button(page, manager.quizList.createMenu).click()
  await page.getByTestId(action).click()
}

const WINDOWS: { tab: string; name: string; role?: string; act: (page: Page) => Promise<unknown> }[] = [
  { tab: "play", name: "optionen", act: (page) => page.getByTestId("play-options-btn").click() },
  { tab: "running", name: "spiel-beenden", act: async (page) => {
    await first(page, running.subject)
    if (page.viewportSize()!.width <= 960) {
      await expect(page.getByRole("dialog", { name: manager.runningGames.details })).toContainText("123 450")
    }
    await first(page, manager.runningGames.end)
    await expect(page.getByRole("alertdialog").getByRole("button", { name: "Abbrechen" })).toBeFocused()
  } },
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
  { tab: "results", name: "teilen", act: (page) => resultAction(page, manager.result.share.action) },
  { tab: "results", name: "ergebnis-loeschen", act: (page) => resultAction(page, manager.result.delete) },
  { tab: "play", name: "vorlagen", act: (page) => createFrom(page, "quizz-template-btn") },
  { tab: "play", name: "import", act: (page) => createFrom(page, "quizz-import-btn") },
  { tab: "play", name: "import-vorschau", act: async (page) => {
    await createFrom(page, "quizz-import-btn")
    const chooser = page.waitForEvent("filechooser")
    await button(page, manager.quizz.chooseFile).click()
    await (await chooser).setFiles({ name: "fragen.csv", mimeType: "text/csv", buffer: Buffer.from(csv) })
    await expect(page.getByRole("dialog")).toContainText(manager.quizz.csv.fix_other.replace("{{count}}", "6"))
  } },
  { tab: "play", name: "quiz-loeschen", act: (page) => more(page, manager.quizz.delete) },
  // An admin goes to the page «KI» instead.
  { tab: "play", name: "quiz-mit-ki", role: "lehrkraft", act: (page) => createFrom(page, "quizz-ai-btn") },
  { tab: "catalog", name: "katalog-frage", act: (page) => button(page, manager.catalog.addManual).click() },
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

for (const tab of ["achievements", "ai"] as const) {
  test(`N332: ${tab} protects edits until saved or discarded`, async ({ page }) => {
    await openPage(page, tab)
    const field = page.locator(tab === "ai" ? "#ai-model-input" : "#ach-name-streak_3")
    const goToQuiz = () => page.getByRole("navigation").getByRole("tab", { name: manager.tabs.quiz }).click()
    const dialog = page.getByRole("alertdialog")
    const reloadIsBlocked = () => page.evaluate(() =>
      !window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    )

    await field.fill("Entwurf")
    expect(await reloadIsBlocked()).toBe(true)
    await goToQuiz()
    await expect(dialog).toHaveAccessibleName(manager.editor.leaveTitle)
    await dialog.getByRole("button", { name: common.cancel }).click()
    await expect(field).toHaveValue("Entwurf")

    const saveEvent = tab === "ai" ? EVENTS.AI.SET_SETTINGS : EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG
    await page.evaluate(([event, value]) => {
      Object.assign((window as unknown as { gameReplies: Record<string, unknown> }).gameReplies, { [event]: value })
    }, [saveEvent, tab === "ai"
      ? { text: { activeProvider: provider.id, providers: [{ ...provider, model: "Entwurf" }] },
          image: { activeProvider: "", providers: [] } }
      : true] as const)
    await page.getByTestId(tab === "ai" ? "config-ai-save-btn" : "achievements-save-btn").click()
    expect(await reloadIsBlocked()).toBe(false)
    await goToQuiz()
    await expect(page).toHaveURL(/\/manager\/config\/play$/)

    await page.evaluate(() => window.history.back())
    await expect(page).toHaveURL(new RegExp(`/manager/config/${tab}$`))
    if (tab === "ai") {
      await expect(page.getByText(common.loading, { exact: true })).toBeVisible()
      await CONTENT.ai((event, ...args) => receiveEvent(page, event, ...args))
      await page.locator("#ai-api-key").fill("example-key")
    } else {
      await field.fill("Verwerfen")
    }
    expect(await reloadIsBlocked()).toBe(true)
    await goToQuiz()
    await dialog.getByRole("button", { name: manager.editor.discard }).click()
    await expect(page).toHaveURL(/\/manager\/config\/play$/)
    expect(await reloadIsBlocked()).toBe(false)
  })
}

test("N332: clearing the instance AI key requires confirmation", async ({ page }) => {
  await openPage(page, "ai")
  const clear = button(page, manager.ai.clearKey)
  await clear.click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toBeVisible()
  expect(await sent(page, EVENTS.AI.SET_KEY)).toEqual([])
  await dialog.getByRole("button", { name: common.cancel }).click()
  expect(await sent(page, EVENTS.AI.SET_KEY)).toEqual([])
  await clear.click()
  await dialog.getByRole("button", { name: manager.ai.clearKey }).click()
  expect(await sent(page, EVENTS.AI.SET_KEY)).toEqual([{ providerId: provider.id, key: "" }])
  await receiveEvent(page, EVENTS.AI.SETTINGS, {
    text: { activeProvider: provider.id, providers: [{ ...provider, keyConfigured: false }] },
    image: { activeProvider: "", providers: [] },
  })
  await expect(clear).toBeDisabled()
})

test("N332: a teacher opens the newly generated quiz directly from the dialog", async ({ page }) => {
  await openPage(page, "play", laptop, { role: "lehrkraft" })
  await createFrom(page, "quizz-ai-btn")
  await CONTENT.ai((event, ...args) => receiveEvent(page, event, ...args))
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel(manager.ai.generate.topic, { exact: true }).fill("Geografie")
  await dialog.getByRole("button", { name: manager.ai.generate.quiz, exact: true }).click()
  const [request] = await sent(page, EVENTS.AI.GENERATE_QUIZ) as { requestId: string }[]
  await receiveEvent(page, EVENTS.AI.QUIZ_GENERATED, {
    requestId: request.requestId, quizz: { subject: "Geografie", questions: [question] },
  })
  await expect.poll(() => sent(page, EVENTS.QUIZZ.SAVE)).toHaveLength(1)
  await receiveEvent(page, EVENTS.QUIZZ.SAVE_SUCCESS, { id: "generated-quiz", updatedAt: day(0) })
  const link = dialog.getByRole("link", { name: manager.ai.generate.openInEditor })
  await expect(link).toHaveAttribute("href", "/manager/quizz/generated-quiz")
  await link.click()
  await expect(page).toHaveURL(/\/manager\/quizz\/generated-quiz$/)
  await expect(dialog).toHaveCount(0)
})

test("N312: editing AI settings clears the connection result and explains the test lock", async ({ page }) => {
  await openPage(page, "ai", phone)
  const testConnection = button(page, manager.ai.test)
  await testConnection.click()
  await receiveEvent(page, EVENTS.AI.TEST_RESULT, { ok: true, message: "manager:ai.testOk" })
  await expect(page.getByText(manager.ai.testOk, { exact: true }).first()).toBeVisible()

  const model = page.getByLabel(manager.ai.model, { exact: true })
  await model.fill("edited-model")
  await expect(page.getByText(manager.ai.testOk, { exact: true })).toHaveCount(0)
  await expect(testConnection).toBeDisabled()
  await expect(testConnection).toHaveAccessibleDescription(manager.ai.testNeedsSave)
  await expect(page.getByText(manager.ai.testNeedsSave, { exact: true })).toBeVisible()

  await model.fill(provider.model)
  await expect(testConnection).toBeEnabled()
  await expect(page.getByText(manager.ai.testNeedsSave, { exact: true })).toHaveCount(0)
})

/** The views of the design draft (Ansichten/Desktop, Tablet, Mobil) with its numbers, filled with the same subjects. */
const REFERENCE = (() => {
  const topics = [
    ["Python Basics", 6, "rz:computer"], ["Tiere im Regenwald", 12, "rz:animals"], ["Geometrische Formen", 8, "rz:geometry"],
    ["Unser Sonnensystem", 10, "rz:space"], ["Chemie im Alltag", 15, "rz:lab"], ["Instrumente erkennen", 9, "rz:music"],
    ["Das alte Rom", 14, "rz:history"], ["Wortarten erkennen", 11, "rz:books"],
  ] as const
  const planet = { ...question, question: "Welcher Planet wird auch der rote Planet genannt?", answers: ["Venus", "Mars", "Jupiter", "Merkur"] }
  const texts = [planet.question, "Wie viele Stücke hat eine perfekte Pizza?", "Wie heisst die Hauptstadt von Kanada?", "Der Tukan gehört zu den Säugetieren.",
    "Welches chemische Symbol steht für Gold?", "Wie viele Seiten hat ein Sechseck?"]
  const proposals = [["Bei wie viel Grad Celsius gefriert Wasser?", "Blitzfuchs", "science"],
    ["In welchem Jahr landeten Menschen erstmals auf dem Mond?", "Weltraumfan", "history"],
    ["Welcher Fluss fliesst durch Bern?", "Aarefisch", "geography"], ["Was bedeutet die Abkürzung CPU?", "Pixelpanda", "technology"]] as const
  const data: ManagerConfig = {
    ...config,
    quizz: [...topics.map(([subject, questionCount, cover], index) => ({
      id: `quiz-${index}`, subject, questionCount, cover, updatedAt: `2026-12-${30 - index * 2}T10:15:00Z`,
    })), { id: "quiz-8", subject: "Mathematik im Alltag", questionCount: 8, updatedAt: "2026-12-02T10:15:00Z", archived: true }],
    results: topics.map(([subject], index) => ({ id: `result-${index}`, subject, date: `2026-12-${30 - index}T09:35:00Z`, playerCount: 20 - index })),
    submissions: proposals.map(([text, submittedBy], index) => ({
      id: `submission-${index}`, submittedBy, submittedAt: `2026-12-${30 - index}T10:15:00Z`, status: "pending", version: 0, question: text,
    })),
  }
  const accounts = ["Test", "lehrperson-5a", "team-natur", "kurs-it", "lehrperson-6b", "vertretung-4a", "testgruppe"].map((username, index) => ({
    id: index + 1, username, role: ["admin", "lehrkraft", "lehrkraft", "user", "lehrkraft", "lehrkraft", "user"][index],
    active: index < 5, created_at: day(index % 6),
  }))
  const files = topics.map(([name], index) => ({ ...media[2], id: `media-${index}`, filename: `${name}.svg`, usage: index % 3 ? [] : media[2].usage }))
  const push = async (page: Page, event: string, value: unknown) => { await receiveEvent(page, event, value) }
  const games = topics.slice(1, 4).map(([subject], index) => ({
    ...running, gameId: `game-${index}`, subject, inviteCode: ["314827", "691247", "472095"][index], playerCount: [18, 12, 21][index], started: index !== 1, own: index === 0,
  }))
  const catalog = (page: Page) => push(page, EVENTS.CATALOG.DATA, texts.map((text, index) => ({
    id: `entry-${index}`, question: { ...planet, question: text }, tags: ["Sonnensystem"],
    source: ["manual", "submission", "editor", "manual", "ai", "manual"][index], addedAt: day(5 - index), canEdit: index !== 2,
  })))
  const review = (page: Page) => push(page, EVENTS.MANAGER.SUBMISSIONS_DATA, data.submissions.map((entry, index) => ({
    ...entry, category: proposals[index][2],
    question: { ...question, question: entry.question, answers: ["0 °C", "10 °C", "−10 °C", "100 °C"], solutions: [0] },
  })))
  const row = (page: Page, index = 0) => page.locator(".workspace-row").nth(index).getByRole("button").first().click()
  const analysis = async (page: Page) => {
    await row(page)
    await push(page, EVENTS.RESULTS.DATA, { ...result, id: "result-0", subject: topics[0][0], date: data.results[0].date })
  }
  const openAnalysis = async (page: Page) => {
    await analysis(page)
    await button(page, manager.result.openAnalysis).click()
  }
  const target = async (page: Page, name: string) => {
    await review(page)
    await page.getByRole("button", { name: manager.submissions.editor.target, exact: true }).click()
    await page.getByRole("dialog").getByRole("button", { name, exact: true }).first().click()
  }
  type View = { name: string; tab: string; role?: string; act?: (page: Page) => Promise<unknown>; only?: "Desktop" | "Mobil" }
  const views: View[] = [
    { name: "01-Quiz", tab: "play", act: (page) => page.getByTestId("quizz-row-quiz-0").click() },
    { name: "02-Laufende-Spiele", tab: "running", act: (page) => push(page, EVENTS.MANAGER.GAMES_DATA, games) },
    { name: "03-Ergebnisse", tab: "results", only: "Mobil" },
    { name: "03-Ergebnisse", tab: "results", act: analysis, only: "Desktop" },
    { name: "04-Fragenkatalog", tab: "catalog", act: catalog },
    { name: "05-Medien", tab: "media" },
    { name: "06-Vorschlaege", tab: "submissions", act: review },
    { name: "07-Spielvorgaben", tab: "gamemode" },
    { name: "08-Nutzerverwaltung", tab: "users" },
    { name: "01-Quiz-Details", tab: "play", only: "Mobil", act: async (page) => {
      await page.getByTestId("quizz-row-quiz-0").click()
      await page.getByTestId("play-sheet-btn").click()
    } },
    { name: "02-Laufende-Spiele-Details", tab: "running", only: "Mobil", act: async (page) => {
      await push(page, EVENTS.MANAGER.GAMES_DATA, games)
      await row(page)
    } },
    { name: "03-Ergebnisse-Details", tab: "results", only: "Mobil", act: analysis },
    { name: "04-Fragenkatalog-Details", tab: "catalog", only: "Mobil", act: async (page) => {
      await catalog(page)
      await row(page)
    } },
    { name: "05-Medien-Details", tab: "media", only: "Mobil", act: (page) => page.getByRole("article").first().getByRole("button").click() },
    { name: "06-Vorschlaege-Details", tab: "submissions", only: "Mobil", act: async (page) => {
      await review(page)
      await page.locator("#submission-open-submission-0").click()
    } },
    { name: "08-Nutzerverwaltung-Details", tab: "users", only: "Mobil", act: (page) => page.getByTestId("user-select-2").click() },
    { name: "09-Navigation", tab: "play", only: "Mobil", act: (page) => button(page, manager.aria.openNav).click() },
    { name: "10-Spielwelten", tab: "gamemode", only: "Mobil", act: (page) => page.getByTestId("gamemode-worlds").click() },
    { name: "11-Aktive-Partie", tab: "running", only: "Mobil", act: async (page) => {
      await push(page, EVENTS.MANAGER.GAMES_DATA, games)
      await row(page)
      await button(page, manager.runningGames.end).click()
    } },
    { name: "09-Spielwelten", tab: "gamemode", only: "Desktop", act: (page) => page.getByTestId("gamemode-worlds").click() },
    { name: "10-Keine-Spiele", tab: "running", only: "Desktop", act: (page) => push(page, EVENTS.MANAGER.GAMES_DATA, []) },
    { name: "11-Auswertung", tab: "results", only: "Desktop", act: openAnalysis },
    { name: "12-Namen-ausblenden", tab: "results", only: "Desktop", act: async (page) => {
      await openAnalysis(page)
      await button(page, manager.resultView.hideNames).click()
      await page.getByRole("dialog").getByText(manager.resultView.byPerson, { exact: true }).click()
    } },
    { name: "13-Ergebnis-teilen", tab: "results", only: "Desktop", act: async (page) => {
      await analysis(page)
      await page.getByRole("complementary").getByRole("button", { name: manager.resultView.share }).click()
    } },
    { name: "14-Neue-Frage", tab: "catalog", only: "Desktop", act: async (page) => {
      await catalog(page)
      await page.getByTestId("catalog-create-btn").click()
    } },
    { name: "15-Medien-loeschen", tab: "media", only: "Desktop", act: async (page) => {
      await button(page, manager.media.select).click()
      for (const index of [0, 1]) await page.getByRole("article").nth(index).click()
      await page.getByRole("toolbar").getByRole("button", { name: manager.bulk.deleteSelected }).click()
    } },
    { name: "16-Genehmigung", tab: "submissions", only: "Desktop", act: (page) => target(page, manager.submissions.editor.catalog) },
    { name: "17-Ablehnung", tab: "submissions", only: "Desktop", act: async (page) => {
      await review(page)
      await page.getByRole("button", { name: manager.submissions.rejectMenu }).click()
      await page.getByRole("menuitem", { name: manager.submissions.reasons.other }).click()
    } },
    { name: "18-Schlussbild", tab: "gamemode", only: "Desktop", act: (page) => page.getByTestId("gamemode-endScreen").click() },
    { name: "19-Konten-Auswahl", tab: "users", only: "Desktop", act: async (page) => {
      await button(page, manager.users.select).click()
      for (const name of [/lehrperson-5a/, /team-natur/]) await page.getByRole("checkbox", { name }).click()
    } },
    { name: "20-Konto-anlegen", tab: "users", only: "Desktop", act: (page) => page.getByTestId("users-create-btn").click() },
    { name: "21-Quiz-Aktionen", tab: "play", only: "Desktop", act: async (page) => {
      await page.getByTestId("quizz-row-quiz-0").click()
      await page.getByRole("button", { name: new RegExp(`^${manager.quizz.moreActions}.*Regenwald`) }).click()
    } },
    { name: "22-Quiz-Optionen", tab: "play", only: "Desktop", act: (page) => page.getByTestId("play-options-btn").click() },
    { name: "23-Quiz-Mehrfachauswahl", tab: "play", only: "Desktop", act: async (page) => {
      await page.getByTestId("quiz-select").click()
      for (const index of [1, 2]) await page.getByTestId(`quizz-row-quiz-${index}`).click()
    } },
    { name: "24-Verwaltungsmenue", tab: "play", only: "Desktop", act: (page) => button(page, manager.tabs.adminMenu.label).click() },
    { name: "25-Laufendes-Spiel-beenden", tab: "running", only: "Desktop", act: async (page) => {
      await push(page, EVENTS.MANAGER.GAMES_DATA, games)
      await button(page, manager.runningGames.end).click()
    } },
    { name: "26-Quiz-Archiv", tab: "play", only: "Desktop", act: (page) => page.getByRole("tab", { name: /^Archiv/ }).click() },
    { name: "27-Rolle-Lehrperson", tab: "play", role: "lehrkraft", only: "Desktop" },
    { name: "28-Medien-Auswahl", tab: "media", only: "Desktop", act: async (page) => {
      await button(page, manager.media.select).click()
      for (const index of [0, 3]) await page.getByRole("article").nth(index).click()
    } },
    { name: "29-Quiz-Einstieg", tab: "play", only: "Desktop" },
    { name: "31-Frage-Leserechte", tab: "catalog", only: "Desktop", act: async (page) => {
      await catalog(page)
      await row(page, 2)
    } },
    { name: "32-Lehrperson-loeschen", tab: "users", only: "Desktop", act: async (page) => {
      await page.getByTestId("user-select-2").click()
      await button(page, manager.users.delete).click()
    } },
    { name: "33-Vorschlag-ins-Quiz", tab: "submissions", only: "Desktop", act: (page) => target(page, topics[0][0]) },
    { name: "34-Ergebnisse-ohne-Treffer", tab: "results", only: "Desktop", act: (page) => page.locator("#results-search").fill("Informatik 9B") },
  ]
  return { data, accounts, files, views }
})()

for (const [group, width, height] of [["Desktop", 1440, 960], ["Laptop", 1366, 768], ["Tablet", 768, 1024], ["Mobil", 390, 844], ["Klein", 360, 640]] as const) {
  const { data, accounts, files, views } = REFERENCE
  for (const { name, tab, role, act, only } of views) {
    if (only && (only === "Desktop") !== width > 960) continue
    // The draft has one picture per page for the tablet.
    if (group === "Tablet" && only && name !== "03-Ergebnisse") continue
    test(`reference ${group} ${name}`, async ({ page }) => {
      test.skip(!process.env.MANAGER_SHOTS_DIR, "Set MANAGER_SHOTS_DIR to capture comparisons")
      await openPage(page, tab, { viewport: { width, height } }, { data, accounts, files, ...(role && { role }) })
      await act?.(page)
      await settle(page)
      await page.screenshot({ path: join(process.env.MANAGER_SHOTS_DIR!, group, `${name}.png`) })
    })
  }
}

test("M018 mobile export keeps the result sheet open", async ({ page }) => {
  await openPage(page, "results", phone)
  await selectResult(page)
  const exportButton = button(page, manager.resultView.export)
  await exportButton.click()
  const menu = page.getByRole("menu")
  const separator = menu.getByRole("menuitemradio", { name: manager.resultView.comma })
  await separator.click()
  await expect(separator).toHaveAttribute("aria-checked", "true")
  await expect(page.locator('[role="dialog"] .workspace-detail')).toBeVisible()
  const download = page.waitForEvent("download")
  await menu.getByRole("menuitem", { name: manager.resultView.exportJson }).click()
  await download
  await expect(exportButton).toBeVisible()
})

test("M018 export inside the analysis responds to keyboard input", async ({ page }) => {
  await openPage(page, "results")
  await openResult(page)
  const exportButton = page.getByRole("dialog").getByRole("button", { name: manager.resultView.export })
  await exportButton.focus()
  await page.keyboard.press("ArrowDown")
  const firstItem = page.getByRole("menuitem", { name: manager.resultView.exportTable })
  await expect(firstItem).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("menuitem", { name: manager.resultView.exportAnswers })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(exportButton).toBeFocused()
})

test("M018 delete warnings include users and admins with no teacher selected", async ({ page }) => {
  await openPage(page, "users", laptop, {
    accounts: [...users, { id: 5, username: "zweiter-admin", role: "admin", active: true, created_at: day(4) }],
  })
  const dialog = page.getByRole("alertdialog")
  for (const id of [3, 5]) {
    await page.getByTestId(`user-select-${id}`).click()
    await button(page, manager.users.delete).click()
    await expect(dialog).toContainText(manager.users.deleteConfirmCascade, { timeout: 1000 })
    await page.keyboard.press("Escape")
  }
  await button(page, "Auswählen").click()
  await page.getByRole("checkbox", { name: /aushilfe/ }).check()
  await page.getByRole("checkbox", { name: /zweiter-admin/ }).check()
  await page.getByRole("toolbar").getByRole("button", { name: manager.bulk.deleteSelected }).click()
  await expect(dialog).toContainText(manager.users.deleteConfirmCascade)
})

for (const device of [phone, laptop]) {
  test(`M018 media preview fits tall images and keeps small images at natural size at ${device.name}`, async ({ page }) => {
    const dimensions = [[900, 1600], [1024, 1024], [80, 40]]
    const files = dimensions.map(([width, height], index) => ({
      ...media[index], width, height,
      url: "data:image/svg+xml," + encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`,
      ),
    }))
    await openPage(page, "media", device, { files })
    for (const [index, [width, height]] of dimensions.entries()) {
      await page.getByRole("article", { name: NAMES[index] }).getByRole("button").click()
      await button(page, manager.media.preview).click()
      const preview = page.getByRole("dialog", { name: NAMES[index] })
      const image = preview.getByRole("img", { name: NAMES[index] })
      await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(width)
      await settle(page)
      const box = (await image.boundingBox())!
      const body = (await preview.locator("[data-dialog-body]").boundingBox())!
      expect.soft(box.height).toBeLessThanOrEqual(body.height)
      expect.soft(box.width / box.height).toBeCloseTo(width / height, 1)
      if (width === 80) expect.soft(box.width).toBe(width)
      await preview.locator("[data-dialog-close-button]").click()
      await expect(preview).toHaveCount(0)
      if (device === phone) {
        const sheet = page.getByRole("dialog", { name: manager.media.sheetTitle })
        await sheet.locator("[data-dialog-close-button]").click()
        await expect(sheet).toHaveCount(0)
      }
    }
  })
}

test("M020: a second label waits for the answer to the first and keeps the focus", async ({ page }) => {
  const files = media.slice(0, 2).map((file) => ({ ...file, labelIds: [3] }))
  await openPage(page, "media", laptop, { data: { ...config, klassenEnabled: true }, files })
  const names = ["Algebra", "Brüche", "Geometrie"]
  await receiveEvent(page, EVENTS.LABEL.DATA, { labels: names.map((name, index) => ({ id: index + 1, name, color: "blue" })) })
  const detail = page.locator(".workspace-detail")
  const group = detail.getByRole("group", { name: manager.labels.assignLabel })
  const add = detail.getByRole("combobox", { name: manager.labels.addLabel })
  const remove = detail.getByRole("button", { name: common.removeLabelNamed.replace("{{name}}", "Geometrie") })
  const chip = (name: string) => group.getByText(name, { exact: true })
  const requests = async () => (await sent(page, EVENTS.LABEL.ASSIGN) as { entityId: string; labelIds: number[] }[])
    .map(({ entityId, labelIds }) => [entityId, labelIds])
  const first = [files[0].id, [3, 1]]
  await add.click()
  await page.getByRole("option", { name: "Algebra" }).click()
  await expect.poll(requests).toEqual([first])

  const expectLocked = async () => {
    await expect(group).toHaveAttribute("aria-busy", "true")
    for (const control of [add, remove]) {
      await expect(control).toHaveAttribute("aria-disabled", "true")
      // Playwright waits for controls that are aria-disabled.
      await control.click({ force: true })
      await expect(control).toBeFocused()
      await page.keyboard.press("Enter")
      await page.keyboard.press("b")
      await expect(control).toBeFocused()
    }
    await expect(page.getByRole("listbox")).toHaveCount(0)
    expect(await requests()).toEqual([first])
  }
  await expect(chip("Algebra")).toHaveCount(0)
  await expectLocked()
  // The other file waits as well.
  await page.getByRole("article").nth(1).getByRole("button").click()
  await expect(detail).toContainText(files[1].filename)
  await expectLocked()
  await page.getByRole("article").first().getByRole("button").click()
  await expect(detail).toContainText(files[0].filename)

  // The page asks for the list again after the answer.
  await page.evaluate(([event, files]) => {
    Object.assign((window as unknown as { gameReplies: Record<string, unknown> }).gameReplies, { [event]: files })
  }, [EVENTS.MEDIA.LIST, [{ ...files[0], labelIds: [3, 1] }, files[1]]] as const)
  await receiveEvent(page, EVENTS.LABEL.ASSIGNED, { entityType: "media", entityId: files[0].id, labelIds: [3, 1] })
  await expect(chip("Algebra")).toBeVisible()
  await expect(group).toHaveAttribute("aria-busy", "false")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await remove.click()
  await expect.poll(requests).toEqual([first, [files[0].id, [1]]])
  // A refusal leaves what the server has.
  await receiveEvent(page, EVENTS.LABEL.ERROR, { message: "errors:label.assignFailed" })
  await expect(group).toHaveAttribute("aria-busy", "false")
  await expect(chip("Geometrie")).toBeVisible()
  await expect(remove).toBeFocused()
})

for (const [tab, entityType, entityId] of [
  ["play", "quizz", "quiz-0"], ["classes", "class", "1"], ["catalog", "catalog", "entry-0"],
] as const) {
  test(`a label removed first stays away when a second follows at once (${tab})`, async ({ page }) => {
    const quizz = config.quizz.map((quiz, index) => index ? quiz : { ...quiz, labelIds: [1, 2, 3] })
    await openPage(page, tab, laptop, { data: { ...config, klassenEnabled: true, quizz } })
    // A quiz takes its labels from the answer, the other two from the list that follows it.
    const list = (labelIds: number[]) => tab === "classes"
      ? receiveEvent(page, EVENTS.CLASS.DATA, [{ id: 1, name: "3a", createdAt: day(0), studentCount: 2, active: true, labelIds }])
      : receiveEvent(page, EVENTS.CATALOG.DATA, [{ id: "entry-0", question, tags: [], source: "manual", addedAt: day(0), canEdit: true, labelIds }])
    if (tab !== "play") await list([1, 2, 3])
    await receiveEvent(page, EVENTS.LABEL.DATA, { labels: ["Algebra", "Brüche", "Geometrie", "Statistik"]
      .map((name, index) => ({ id: index + 1, name, color: "blue" })) })
    const remove = (name: string) => button(page, common.removeLabelNamed.replace("{{name}}", name))
    const add = page.getByRole("combobox", {
      name: tab === "classes" ? manager.labels.assignTitle : manager.labels.assignLabel, exact: true,
    }).first()
    const requests = () => sent(page, EVENTS.LABEL.ASSIGN)
    const first = { entityType, entityId, labelIds: [2, 3] }

    await remove("Algebra").click()
    await expect.poll(requests).toEqual([first])
    const expectLocked = async () => {
      // Playwright waits for controls that are aria-disabled.
      await remove("Brüche").click({ force: true })
      expect(await requests()).toEqual([first])
      await expect(remove("Brüche")).toHaveAttribute("aria-disabled", "true")
      await expect(add).toBeDisabled()
    }
    await expectLocked()
    await receiveEvent(page, EVENTS.LABEL.ASSIGNED, first)
    if (tab !== "play") {
      await expectLocked()
      await list([3, 2])
    }
    await expect(remove("Algebra")).toHaveCount(0)
    await expect(add).toBeEnabled()
    await remove("Brüche").click()
    await expect.poll(requests).toEqual([first, { ...first, labelIds: [3] }])

    // A refusal leaves what the server has and lets the next change through.
    await receiveEvent(page, EVENTS.LABEL.ERROR, { message: "errors:label.assignFailed" })
    await expect(remove("Brüche")).toBeVisible()
    await add.click()
    await page.getByRole("option", { name: "Statistik" }).click()
    await expect.poll(async () => (await requests()).length).toBe(3)
    await expect(add).toBeDisabled()
  })
}

for (const destination of ["existing trigger", "new trigger", "trigger in the sheet", "preview", "another file"] as const) {
  test(`M034: focus after confirming a media label removal (${destination})`, async ({ page }) => {
    const file = { ...media[0], labelIds: destination === "existing trigger" ? [1] : [1, 2] }
    const device = destination === "trigger in the sheet" ? phone : laptop
    await openPage(page, "media", device, { data: { ...config, klassenEnabled: true }, files: [file, media[1]] })
    if (device === phone) await page.getByRole("article", { name: NAMES[0] }).getByRole("button").click()
    await receiveEvent(page, EVENTS.LABEL.DATA, { labels: [
      { id: 1, name: "Algebra", color: "blue" },
      { id: 2, name: "Geometrie", color: "blue" },
    ] })
    const detail = page.locator(".workspace-detail")
    const group = detail.getByRole("group", { name: manager.labels.assignLabel })
    const add = group.getByRole("combobox", { name: manager.labels.addLabel })
    const remove = group.getByRole("button", { name: common.removeLabelNamed.replace("{{name}}", "Algebra") })
    await expect(add).toHaveCount(destination === "existing trigger" ? 1 : 0)
    await remove.press("Enter")
    const labelIds = file.labelIds.filter(id => id !== 1)
    const response = { entityType: "media", entityId: file.id, labelIds }
    await expect.poll(() => sent(page, EVENTS.LABEL.ASSIGN)).toEqual([response])
    await expect(remove).toBeFocused()

    const other = destination === "preview"
      ? detail.getByRole("button", { name: manager.media.preview })
      : page.getByRole("article", { name: NAMES[1] }).getByRole("button")
    if (destination === "preview") await other.focus()
    if (destination === "another file") {
      await other.click()
      await expect(detail).toContainText(media[1].filename)
    }
    await page.evaluate(([event, files]) => {
      Object.assign((window as unknown as { gameReplies: Record<string, unknown> }).gameReplies, { [event]: files })
    }, [EVENTS.MEDIA.LIST, [{ ...file, labelIds }, media[1]]] as const)
    await receiveEvent(page, EVENTS.LABEL.ASSIGNED, response)
    await expect(group).toHaveAttribute("aria-busy", "false")
    await expect(remove).toHaveCount(0)
    await expect(destination === "preview" || destination === "another file" ? other : add).toBeFocused()
  })
}

test("M020: the selection panel speaks of no files where none are listed", async ({ page }) => {
  for (const tab of ["results", "catalog"]) {
    await openPage(page, tab, laptop, { language: "zh" })
    await button(page, managerZh.result.select).click()
    const detail = page.locator(".workspace-detail")
    await expect(detail, tab).toContainText(managerZh.bulk.selectionHint)
    await expect(detail, tab).not.toContainText("文件")
  }
})

test("keeps media labels at their confirmed values and describes read-only files", async ({ page }) => {
  await openPage(page, "media", phone, {
    data: { ...config, klassenEnabled: true },
    files: [media[0], { ...media[1], canDelete: false }],
  })
  const receive = (event: string, data: unknown) => page.evaluate(([event, data]) => {
    (window as unknown as { game: { receive: (event: string, data: unknown) => void } }).game.receive(event, data)
  }, [event, data] as const)
  const sheet = page.getByRole("dialog", { name: manager.media.sheetTitle })
  await page.getByRole("article").nth(1).getByRole("button").click()
  await expect(sheet).toContainText(manager.media.readOnlyHint)
  await page.keyboard.press("Escape")

  await receive(EVENTS.LABEL.DATA, { labels: [{ id: 7, name: "Geometrie", color: "blue" }] })
  await page.getByRole("article").first().getByRole("button").click()
  const labels = sheet.getByRole("combobox", { name: manager.labels.addLabel })
  await expect(labels).toHaveText("Fach")
  await labels.click()
  await page.getByRole("option", { name: "Geometrie" }).click()
  await expect.poll(() => sent(page, EVENTS.LABEL.ASSIGN)).toEqual([
    { entityType: "media", entityId: media[0].id, labelIds: [7] },
  ])
  await receive(EVENTS.LABEL.ERROR, { message: "errors:label.assignFailed" })
  await expect(labels).toBeVisible()
  await expect(sheet.getByText("Geometrie", { exact: true })).toHaveCount(0)
})

test("running games keep the selected ID across filters and refresh, and lose a vanished end target", async ({ page }) => {
  await openPage(page, "running")
  const receive = (games: GameSummary[]) => page.evaluate(([event, data]) => {
    (window as unknown as { game: Game }).game.receive(event, data)
  }, [EVENTS.MANAGER.GAMES_DATA, games] as const)
  const other = { ...running, gameId: "game-2", inviteCode: "012345", started: false, managerConnected: false }
  const refresh = button(page, manager.runningGames.refresh)
  await receive([])
  await expect(page.getByText(manager.runningGames.emptyHeadline)).toBeVisible()
  await refresh.click()
  await receive([other, running])
  const lobby = page.getByRole("tab", { name: /Warteraum 1/ })
  await lobby.click()
  await expect(page.getByRole("button", { name: /Kantone/ })).toHaveCount(1)
  await page.getByRole("tab", { name: /Alle 2/ }).click()
  const row = page.getByRole("button", { name: /Kantone.*012 345/ })
  await row.click()
  await refresh.click()
  await receive([running, other])
  await expect(row).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("complementary")).toContainText("012 345")
  await expect(page.getByRole("complementary")).toContainText(manager.runningGames.hostOffline)
  await expect(page).toHaveURL(/\/manager\/config\/running/)
  await button(page, manager.runningGames.end).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("012 345")
  await receive([running])
  await expect(dialog).toHaveCount(0)
  expect(await sent(page, EVENTS.MANAGER.END_GAME)).toEqual([])
  await page.getByRole("tab", { name: /Warteraum 0/ }).click()
  await button(page, manager.runningGames.resetFilters).click()
  await expect(page.getByRole("tab", { name: /Alle 1/ })).toHaveAttribute("aria-selected", "true")
})

test("N302: cancelling an end confirmation keeps the running-game sheet and restores focus", async ({ page }) => {
  await openPage(page, "running", phone)
  const other = { ...running, gameId: "game-2", subject: "Geografie" }
  await receiveEvent(page, EVENTS.MANAGER.GAMES_DATA, [running, other])

  const row = page.getByRole("button", { name: /Kantone/ })
  const sheet = page.getByRole("dialog", { name: manager.runningGames.details })
  const end = sheet.getByRole("button", { name: manager.runningGames.end, exact: true })
  const dialog = page.getByRole("alertdialog", { name: manager.runningGames.endTitle })
  const cancel = dialog.getByRole("button", { name: common.cancel })
  await row.click()

  await end.click()
  await cancel.click()
  await expect(dialog).toHaveCount(0)
  await expect(sheet).toContainText("123 450")
  await expect(end).toBeFocused()

  await end.press("Enter")
  await expect(cancel).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(sheet).toBeVisible()
  await expect(end).toBeFocused()
  expect(await sent(page, EVENTS.MANAGER.END_GAME)).toEqual([])

  // Deliver Escape as soon as the confirmation takes focus, before another render can settle it.
  await page.evaluate(() => {
    document.addEventListener("focusin", function dismiss(event) {
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.closest('[role="alertdialog"]')) return
      document.removeEventListener("focusin", dismiss)
      target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })
  })
  await end.press("Enter")
  await expect(dialog).toHaveCount(0)
  await expect(sheet).toBeVisible()
  await expect(end).toBeFocused()

  await end.click()
  await expect(cancel).toBeFocused()
  await page.evaluate(([event, games]) => {
    const { game } = window as unknown as { game: Game }
    game.receive(event, games)
    game.receive(event, games)
  }, [EVENTS.MANAGER.GAMES_DATA, [other]] as const)
  await expect(dialog).toHaveCount(0)
  await expect(sheet).toHaveCount(0)
  expect(await sent(page, EVENTS.MANAGER.END_GAME)).toEqual([])

  await page.evaluate(event => {
    Object.assign((window as unknown as { gameReplies: Record<string, unknown> }).gameReplies, { [event]: true })
  }, EVENTS.MANAGER.END_GAME)
  const otherRow = page.getByRole("button", { name: /Geografie/ })
  await otherRow.click()
  await end.click()
  await dialog.getByRole("button", { name: manager.runningGames.end, exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(sheet).toHaveCount(0)
  await expect(otherRow).toBeFocused()
  expect(await sent(page, EVENTS.MANAGER.END_GAME)).toEqual([{ gameId: other.gameId }])
})

test("N302: returning from the assignment report focuses the row that opened it", async ({ page }) => {
  const assignment: AssignmentSummary = {
    id: "a".repeat(32), quizzId: "quiz-1", quizSubject: "Kantone", classId: 1, className: "6a",
    state: "open", createdAt: Date.parse(day(0)), deadline: null, maxAttempts: null,
    showSolutions: false, questionCount: 1, maxScore: 1, rosterCount: 0, submittedCount: 0, attemptCount: 0,
  }
  // Identical titles make sure focus follows the ID of the second assignment.
  const other = { ...assignment, id: "b".repeat(32), className: "6b" }
  await openPage(page, "results", phone, { data: { ...config, klassenEnabled: true } })
  await page.route("**/api/assignment", route => route.fulfill({ json: { assignments: [assignment, other] } }))
  await page.route(`**/api/assignment/${other.id}/results`, route => route.fulfill({
    json: { assignment: other, questions: [], students: [] },
  }))

  const tab = page.getByRole("group", { name: manager.tabs.results })
  await tab.getByRole("button", { name: manager.assignments.listTitle }).click()
  const row = page.getByRole("button", { name: /Kantone.*6b/ })
  await row.click()

  const back = button(page, manager.assignments.listTitle).filter({ has: page.locator(".lucide-chevron-left") })
  await expect(back).toBeFocused()
  await back.press("Enter")
  await expect(row).toBeFocused()
})

test("users M12 excludes self, warns about hidden teachers and keeps only unsuccessful selections", async ({ page }) => {
  await openPage(page, "users")
  const requests: number[][] = []
  await page.route("**/api/users/bulk-delete", route => {
    requests.push(route.request().postDataJSON().ids)
    return route.fulfill({ json: { succeeded: [2], skipped: [{ id: 3, reason: "skipped" }], failed: [{ id: 4, reason: "failed" }] } })
  })
  const select = button(page, "Auswählen")
  await expect(select).toBeVisible()
  await select.click()
  const own = page.getByRole("checkbox", { name: /Test/ })
  await expect(own).toBeDisabled()
  await page.getByTestId("users-select-all").click()
  await expect(own).not.toBeChecked()
  await page.locator("#users-search").fill("archiv")
  const bar = page.getByRole("toolbar")
  const ask = bar.getByRole("button", { name: manager.bulk.deleteSelected })
  await ask.click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("lehrerin.muster, aushilfe, archiv")
  await expect(dialog).toContainText("2 ausgeblendet")
  await expect(dialog).toContainText(manager.users.deleteConfirmCascade)
  await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(ask).toBeFocused()
  expect(requests).toEqual([])
  await ask.click()
  await dialog.getByRole("button", { name: manager.bulk.deleteSelected }).click()
  await expect(page.getByText("1 erfolgreich, 1 übersprungen, 1 fehlgeschlagen")).toBeVisible()
  expect(requests).toEqual([[2, 3, 4]])
  await page.locator("#users-search").clear()
  await expect(page.getByRole("checkbox", { name: /lehrerin/ })).not.toBeChecked()
  for (const name of [/aushilfe/, /archiv/]) await expect(page.getByRole("checkbox", { name })).toBeChecked()
})

test("users details follow visible accounts and copy only the name suggestion and role", async ({ page }) => {
  await openPage(page, "users")
  const details = page.getByRole("complementary", { name: "Kontodetails" })
  await expect(details).toContainText("Mein Konto")
  await expect(details).toContainText(manager.users.cannot_modify_own_account)
  for (const name of [manager.users.copyUser, manager.users.disable, manager.users.delete]) {
    await expect(details.getByRole("button", { name, exact: true })).toBeDisabled()
  }
  await expect(details.getByRole("button", { name: manager.users.resetPassword })).toBeEnabled()
  await page.getByRole("combobox", { name: manager.users.roleFilter }).selectOption("lehrkraft")
  await expect(details).toContainText("lehrerin.muster")
  await button(page, manager.users.copyUser).click()
  await expect(page.getByRole("dialog", { name: manager.users.copyUser })).toBeVisible()
  await expect(page.locator("#create-user-username")).toHaveValue("lehrerin.muster-kopie")
  await expect(page.locator("#create-user-role")).toHaveValue("lehrkraft")
  expect(await page.locator("#create-user-password").evaluate((field: HTMLInputElement) => !field.value)).toBe(true)
  await page.keyboard.press("Escape")
  await page.getByRole("combobox", { name: manager.users.statusFilter }).selectOption("inactive")
  await expect(details).toHaveCount(0)
  await button(page, "Filter zurücksetzen").click()
  await expect(details).toContainText("Mein Konto")
})

test("returns focus to the rejected username and keeps mobile details during an account refresh", async ({ page }) => {
  await openPage(page, "users", phone)
  await page.route("**/api/users", route => route.fulfill({ status: 409 }))
  await page.getByTestId("users-create-btn").click()
  const username = page.locator("#create-user-username")
  await username.fill(users[0].username)
  await page.locator("#create-user-password").fill("test-password-only")
  await page.keyboard.press("Enter")
  await expect(username).toHaveAttribute("aria-invalid", "true")
  await expect(username).toBeFocused()
  await page.keyboard.press("Escape")

  await page.getByTestId("user-select-2").click()
  const sheet = page.getByRole("dialog", { name: manager.users.details })
  let finishRefresh = () => {}
  const refreshing = new Promise<void>(resolve => { finishRefresh = resolve })
  try {
    await page.route("**/api/users/2/disable", route => route.fulfill({ status: 204 }))
    await page.route("**/api/users", async route => {
      await refreshing
      await route.fulfill({ json: users.map(user => user.id === 2 ? { ...user, active: false } : user) })
    })
    const request = page.waitForRequest(req => new URL(req.url()).pathname === "/api/users" && req.method() === "GET")
    await sheet.getByRole("button", { name: manager.users.disable }).click()
    await request
    await expect(sheet).toContainText("lehrerin.muster")
  } finally {
    finishRefresh()
  }
  await expect(sheet.getByRole("button", { name: manager.users.enable })).toBeEnabled()
})

test("users warn before deleting a teacher and restore focus when disabling hides the account", async ({ page }) => {
  await openPage(page, "users")
  await page.getByRole("combobox", { name: manager.users.statusFilter }).selectOption("active")
  await page.getByTestId("user-select-2").click()
  await button(page, manager.users.delete).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("lehrerin.muster")
  await expect(dialog).toContainText(manager.users.deleteConfirmCascade)
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await page.route("**/api/users/2/disable", route => route.fulfill({ status: 204 }))
  await page.route("**/api/users", route => route.fulfill({
    json: users.map(user => user.id === 2 ? { ...user, active: false } : user),
  }))
  await button(page, manager.users.disable).click()
  await expect(page.getByTestId("user-select-1")).toBeVisible()
  await expect(page.getByTestId("user-select-2")).toHaveCount(0)
  await expect(page.locator("#users-heading:focus, .workspace-row button:focus")).toHaveCount(1)
})

test("M020: the sheet closes when disabling hides its account and never shows another one", async ({ page }) => {
  await openPage(page, "users", phone)
  await page.getByRole("combobox", { name: manager.users.statusFilter }).selectOption("active")
  await page.getByTestId("user-select-2").click()
  const sheet = page.getByRole("dialog", { name: manager.users.details })
  await expect(sheet).toContainText("lehrerin.muster")
  await page.route("**/api/users/2/disable", route => route.fulfill({ status: 204 }))
  await page.route("**/api/users", route => route.fulfill({
    json: users.map(user => user.id === 2 ? { ...user, active: false } : user),
  }))
  await sheet.getByRole("button", { name: manager.users.disable }).click()
  await expect(page.getByTestId("user-select-2")).toHaveCount(0)
  await expect(sheet).toHaveCount(0)
  await expect(page.locator("#users-heading:focus, .workspace-row button:focus")).toHaveCount(1)
  // Opening an account afterwards works as before.
  await page.getByTestId("user-select-3").click()
  await expect(sheet).toContainText("aushilfe")
})

for (const [width, height] of [[1440, 960], [768, 1024], [390, 844]]) {
  test(`result workspace at ${width}×${height}`, async ({ page }) => {
    const device = { name: `${width}x${height}`, viewport: { width, height }, target: 44 }
    await openPage(page, "results", device)
    await shoot(page, "liste", device)
    await selectResult(page)
    const detail = page.getByRole(width > 960 ? "complementary" : "dialog", { name: manager.result.analysis })
    await expect(detail).toContainText("75")
    await settle(page)
    expect(await findings(page, 44)).toEqual([])
    await shoot(page, "details", device)
    if (width === 390) {
      const share = detail.getByRole("button", { name: manager.resultView.share })
      await share.click()
      await page.getByRole("alertdialog").getByRole("button", { name: "Abbrechen" }).click()
      await expect(share).toBeFocused()
    }
    await detail.getByRole("button", { name: manager.result.openAnalysis }).click()
    await settle(page)
    await shoot(page, "auswertung", device)
    if (width === 1440) {
      await button(page, manager.resultView.hideNames).click()
      await page.getByText(manager.resultView.byPerson, { exact: true }).click()
      await expect(page.getByText("Person 1", { exact: true })).toBeVisible()
      await shoot(page, "namen-ausblenden", device)
      await page.getByRole("dialog").getByRole("button", { name: manager.resultView.share }).click()
      await expect(page.getByRole("alertdialog")).toContainText(manager.result.shareHiddenHint)
      await settle(page)
      await shoot(page, "teilen", device)
      await button(page, "Abbrechen").click()
      await page.getByRole("dialog").getByRole("button", { name: manager.result.aria.close }).click()
      await page.locator("#results-search").fill("Informatik 9B")
      await expect(page.getByText(manager.result.noResults)).toBeVisible()
      await shoot(page, "ohne-treffer", device)
    }
  })
}

test("M010 U1/U2: one keyboard choice, one start action and reachable last row at every width", async ({ page }) => {
  await openPage(page, "play")
  const row = (index: number) => page.getByTestId(`quizz-row-quiz-${index}`)
  const lobby = page.getByTestId("quizz-start-btn")
  await expect(lobby).toBeDisabled()
  await row(5).focus()
  await page.keyboard.press("ArrowDown")
  await expect(row(4)).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(row(4)).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("menu")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(row(4).locator("xpath=ancestor::*[contains(@class,'workspace-row')]").locator('[aria-haspopup="menu"]')).toBeFocused()
  for (const [width, height] of [[1440, 960], [768, 1024], [390, 844], [360, 640], [320, 640], [960, 768], [961, 768], [1366, 768], [1920, 1080]]) {
    const device = { name: `${width}x${height}`, viewport: { width, height }, target: width <= 960 ? 44 : 24 }
    await page.setViewportSize(device.viewport)
    await expect(page.locator("#quiz-heading")).toHaveCSS("font-size", width >= 960 ? "30px" : "24px")
    await expect(page.getByTestId("play-sheet-btn")).toHaveCount(width <= 960 ? 1 : 0)
    await expect(lobby).toHaveCount(1)
    await expect(lobby).toBeEnabled()
    await settle(page)
    await page.getByRole("tabpanel").first().evaluate(panel => { panel.scrollTop = 0 })
    await shoot(page, "nachher-auswahl", device)
    expect.soft(await findings(page, device.target), device.name).toEqual([])
    await row(0).scrollIntoViewIfNeeded()
    await expect(row(0)).toBeInViewport({ ratio: 1 })
    if (width <= 960) {
      await page.getByTestId("play-sheet-btn").click()
      await expect(page.getByTestId("play-options-btn")).toBeVisible()
      await expect(lobby).toHaveCount(1)
      await settle(page)
      await shoot(page, "nachher-details", device)
      await page.keyboard.press("Escape")
      await expect(page.getByTestId("play-sheet-btn")).toBeFocused()
    }
    await row(5).scrollIntoViewIfNeeded()
  }
  expect(await sent(page, EVENTS.GAME.CREATE)).toEqual([])
})

test("M010B P2: a refused start announces the reason in the open sheet", async ({ page }) => {
  await openPage(page, "play", phone)
  await page.getByTestId("quizz-row-quiz-4").click()
  await page.getByTestId("play-sheet-btn").click()
  const sheet = page.getByRole("dialog", { name: manager.quizList.prepare })
  const start = sheet.getByTestId("quizz-start-btn")
  await start.click()
  await expect.poll(() => sent(page, EVENTS.GAME.CREATE)).toHaveLength(1)
  await receiveEvent(page, EVENTS.GAME.ERROR_MESSAGE, "errors:quizz.notFound")
  await expect(sheet.getByRole("alert")).toHaveText(errors.quizz.notFound)
  await expect(sheet.getByRole("alert")).toBeInViewport()
  await expect(start).toBeFocused()
  await settle(page)
  await shoot(page, "Start-abgelehnt", phone)
})

for (const device of [laptop, phone]) {
  test(`M020: a refused start shows its reason although the list is scrolled at ${device.name}`, async ({ page }) => {
    const quizz = Array.from({ length: 24 }, (_, index) => ({ id: `quiz-${index}`, subject: `Quiz ${index}`, questionCount: 6, updatedAt: day(index % 6) }))
    await openPage(page, "play", device, { data: { ...config, quizz } })
    await page.locator('[data-testid^="quizz-row-"]').last().click()
    const panel = page.getByRole("tabpanel").first()
    await expect.poll(() => panel.evaluate((node) => node.scrollTop)).toBeGreaterThan(200)
    await page.getByTestId("quizz-start-btn").click()
    await expect.poll(() => sent(page, EVENTS.GAME.CREATE)).toHaveLength(1)
    await receiveEvent(page, EVENTS.GAME.ERROR_MESSAGE, "errors:quizz.notFound")
    // Exactly one, for the eye and for screen readers.
    const alert = page.getByRole("alert").filter({ hasText: errors.quizz.notFound })
    await expect(alert).toHaveCount(1)
    await expect(alert).toBeInViewport({ ratio: 1 })
  })
}

test("M010B P2: a held start can resume the own game from the open sheet", async ({ page }) => {
  const device = { viewport: { width: 960, height: 768 }, name: "960x768", target: 44 }
  await openPage(page, "play", device, { query: "?again=quiz-4" })
  await expect(page).toHaveURL(/\/manager\/config\/play$/)
  await page.getByTestId("play-sheet-btn").click()
  const sheet = page.getByRole("dialog", { name: manager.quizList.prepare })
  await receiveEvent(page, EVENTS.MANAGER.GAMES_DATA, [{ ...running, own: true }])
  await expect(sheet.getByRole("alert")).toContainText(running.subject)
  const resume = sheet.getByRole("button", { name: manager.play.resume })
  await expect(resume).toBeFocused()
  await expect(resume).toBeInViewport()
  expect(await sent(page, EVENTS.GAME.CREATE)).toEqual([])
  await settle(page)
  await shoot(page, "Start-zurueckgehalten", device)
  await resume.click()
  await expect(page).toHaveURL(/\/party\/manager\/game-1$/)
})

for (const action of ["delete", "archive"] as const) {
  test(`M010B P2: rejected ${action} keeps focus in the quiz search`, async ({ page }) => {
    await openPage(page, "play")
    await more(page, manager.quizz[action])
    if (action === "delete") {
      await page.getByRole("alertdialog").getByRole("button", { name: "Löschen", exact: true }).click()
    }
    await expect.poll(() => sent(page, action === "delete" ? EVENTS.QUIZZ.DELETE : EVENTS.QUIZZ.SET_ARCHIVED)).toHaveLength(1)
    const [key, reason] = action === "delete"
      ? ["errors:assignments.hasAssignments", errors.assignments.hasAssignments]
      : ["errors:quizz.notFound", errors.quizz.notFound]
    await receiveEvent(page, EVENTS.QUIZZ.ERROR, key)
    await expect(page.getByText(reason, { exact: false })).toBeVisible()
    const search = page.getByRole("textbox", { name: manager.quizz.search })
    await search.click()
    await page.keyboard.type("Wetter")
    await expect(search).toBeFocused()
    await expect(search).toHaveValue("Wetter")
  })
}

test("M010B: a saved new quiz has a return anchor without taking focus during search", async ({ page }) => {
  await openPage(page, "play")
  const search = page.getByRole("textbox", { name: manager.quizz.search })
  await search.fill(NAMES[4])
  const create = page.getByTestId("quizz-create-btn")
  const save = async (subject: string, id: string, event: typeof EVENTS.QUIZZ.SAVE | typeof EVENTS.QUIZZ.UPDATE) => {
    await titleField(page).fill(subject)
    await saveButton(page).click()
    await expect.poll(() => sent(page, event)).toHaveLength(1)
    const [{ requestId }] = await sent(page, event) as { requestId: string }[]
    const updated = { id, subject, questionCount: 1, updatedAt: day(6) }
    await receiveEvent(page, event === EVENTS.QUIZZ.SAVE ? EVENTS.QUIZZ.SAVE_SUCCESS : EVENTS.QUIZZ.UPDATE_SUCCESS,
      { id, updatedAt: updated.updatedAt, requestId })
    await receiveEvent(page, EVENTS.MANAGER.CONFIG, { ...config, quizz: [...config.quizz, updated] })
    await expect(page).toHaveURL(new RegExp(`/manager/quizz/${id}$`))
    await page.getByTestId("editor-exit").click()
  }

  await create.click()
  await fillChoice(page)
  await save("Vulkane", "new-quiz", EVENTS.QUIZZ.SAVE)
  await expect(search).toHaveValue(NAMES[4])
  const show = button(page, manager.quizList.show)
  const row = page.getByTestId("quizz-row-new-quiz")
  await expect(row).toHaveCount(0)
  await show.click()
  await expect(row).toBeFocused()
  await expect(row).toHaveAttribute("aria-pressed", "false")

  await search.fill("Vulkane")
  const load = (id: unknown) =>
    receiveEvent(page, EVENTS.QUIZZ.DATA, { id, subject: "Vulkane", questions: [question], updatedAt: day(6) })
  // An unanswered request from saving would hold the next one back.
  const earlier = await sent(page, EVENTS.QUIZZ.GET)
  for (const id of earlier) await load(id)
  const asked = async () => (await sent(page, EVENTS.QUIZZ.GET)).slice(earlier.length)
  await button(page, "«Vulkane» bearbeiten").click()
  await expect.poll(asked).toEqual(["new-quiz"])
  await load("new-quiz")
  await expect(titleField(page)).toBeVisible()
  expect(await asked()).toEqual(["new-quiz"])
  await save("Gesteine", "new-quiz", EVENTS.QUIZZ.UPDATE)
  await expect(show).toBeVisible()
  await search.clear()
  await expect(row).toContainText("Gesteine")
  await expect(search).toBeFocused()
  expect(await sent(page, EVENTS.GAME.CREATE)).toEqual([])
})

test("M010B: the empty quiz list offers creation", async ({ page }) => {
  await openPage(page, "play", phone, { data: { ...config, quizz: [] } })
  const list = page.getByRole("region", { name: manager.quizList.title }).last()
  await list.getByRole("button", { name: manager.quizz.create }).click()
  await expect(page).toHaveURL(/\/manager\/quizz\/?$/)
})

test("M010B: Escape from the template picker returns to the create menu button", async ({ page }) => {
  await openPage(page, "play", phone)
  await createFrom(page, "quizz-template-btn")
  await expect(page.getByTestId("template-picker")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(button(page, manager.quizList.createMenu)).toBeFocused()
})

test("M010B: compact quiz metadata and angular class filters", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T12:00:00Z"))
  const quizz = config.quizz.map(q => ({ ...q, labelIds: q.id === "quiz-5" ? [1] : [] }))
  await openPage(page, "play", phone, { data: { ...config, klassenEnabled: true, quizz } })
  await receiveEvent(page, EVENTS.LABEL.DATA, { labels: [{ id: 1, name: "Naturkunde", color: "teal" }] })
  const filter = button(page, "Naturkunde")
  const marker = filter.locator('span[aria-hidden="true"]')
  const chip = page.getByText("Naturkunde", { exact: true }).filter({ has: page.getByRole("button") })
  for (const viewport of [SIZES.player, { width: 360, height: 640 }, SIZES.presenter]) {
    await page.setViewportSize(viewport)
    await shoot(page, "quiz-labels", { viewport, name: `${viewport.width}x${viewport.height}`, target: 44 })
  }
  await expect.soft(filter).toHaveCSS("border-top-left-radius", "4px")
  await expect.soft(marker).toHaveCSS("border-top-left-radius", "4px", { timeout: 1000 })
  await expect.soft(chip).toHaveCSS("border-top-left-radius", "4px")
  for (const width of [390, 640, 641]) {
    await page.setViewportSize({ width, height: 844 })
    const meta = page.getByTestId("quizz-row-quiz-4").locator("span[title]").locator("..")
    const { text, height, lineHeight } = await meta.evaluate(node => ({
      text: (node as HTMLElement).innerText, height: node.getBoundingClientRect().height,
      lineHeight: Number.parseFloat(getComputedStyle(node).lineHeight),
    }))
    expect.soft(text).toMatch(width <= 640 ? /^10 Fragen · Do, 24\. Dez\.$/ : /bearbeitet/)
    if (width === 390) expect.soft(height).toBeLessThanOrEqual(lineHeight)
  }
})

test("M010 L1–L3: filters clear the start ID, bulk confirmation retains hidden names", async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 960 }, { width: 768, height: 1024 }, SIZES.player]) {
    const device = { viewport, name: `${viewport.width}x${viewport.height}`, target: 44 }
    await openPage(page, "play", device)
    const row = (index: number) => page.getByTestId(`quizz-row-quiz-${index}`)
    const search = page.getByRole("textbox", { name: manager.quizz.search })
    const lobby = page.getByTestId("quizz-start-btn")
    await expect(lobby).toBeDisabled()
    await shoot(page, "nachher-play", device)
    await row(5).click()
    await search.fill(NAMES[4])
    await expect(row(5)).toHaveCount(0)
    await search.clear()
    await expect(lobby).toBeDisabled()
    await row(4).click()
    await page.getByTestId("quiz-select").click()
    await expect(lobby).toHaveCount(0)
    await expect(page.getByTestId("quizz-create-btn")).toBeDisabled()
    await row(5).click()
    await row(4).click()
    await search.fill(NAMES[4])
    await expect(page.getByRole("toolbar")).toContainText("1 ausgeblendet")
    await page.getByTestId("quizz-select-all").click({ force: true })
    await expect(row(4)).toHaveAttribute("aria-checked", "false")
    await page.getByTestId("quizz-select-all").click({ force: true })
    await shoot(page, "nachher-auswahl-loeschen", device)
    await button(page, manager.bulk.deleteSelected).click()
    const preview = page.getByRole("alertdialog")
    for (const name of [NAMES[4], NAMES[5], "1 ausgeblendet"]) await expect(preview).toContainText(name)
    await page.keyboard.press("Escape")
    await expect(row(4)).toHaveAttribute("aria-checked", "true")
    await page.getByTestId("quiz-select").click()
    await expect(row(4)).toHaveAttribute("aria-pressed", "true")
    await search.fill("Alte")
    await button(page, manager.quizList.archiveHits_one.replace("{{count}}", "1")).click()
    await expect(lobby).toHaveCount(0)
    await shoot(page, "nachher-archiv", device)
    expect(await sent(page, EVENTS.QUIZZ.DELETE)).toEqual([])
    expect(await sent(page, EVENTS.GAME.CREATE)).toEqual([])
  }
})

test("game defaults M11 keep the confirmed values and preview only unlocked worlds", async ({ page }) => {
  const data = { ...config, endScreenModes: "top3,private", experienceModesEnabled: "classic,flowerbattle" }
  const receive = (event: string, value: unknown) => page.evaluate(([name, payload]) => {
    (window as unknown as { game: Game }).game.receive(name, payload)
  }, [event, value] as const)
  const writes = () => sent(page, EVENTS.MANAGER.SET_GAME_CONFIG)
  const preview = page.getByRole("complementary", { name: manager.gameMode.preview })
  const saved = page.getByText(manager.gameMode.autoSaved, { exact: true })
  await openPage(page, "gamemode", laptop, { data })
  await expect(saved).toHaveCount(0)
  await expect(page.getByTestId("gamemode-teams").locator("img")).toHaveCount(4)
  await page.locator("#setting-lobby-locked-switch").click()
  await page.locator("#setting-low-latency-switch").click()
  await expect(preview).toContainText(manager.gameMode.locked)
  expect(await writes()).toEqual([{ joinLocked: true }])
  const confirmed = { ...data, joinLocked: true, lowLatencyEnabled: false }
  await receive(EVENTS.MANAGER.CONFIG, confirmed)
  expect(await writes()).toEqual([{ joinLocked: true }, { lowLatencyEnabled: true }])
  await expect(page.locator("#setting-low-latency-switch")).toBeChecked()
  await expect(saved).toHaveCount(0)
  await receive(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.saveFailed")
  await expect(page.locator("#setting-lobby-locked-switch")).toBeChecked()
  await expect(page.locator("#setting-low-latency-switch")).not.toBeChecked()
  await expect(saved).toHaveCount(0)
  await page.getByTestId("gamemode-worlds").click()
  const worlds = page.getByTestId("gamemode-world-list").locator("button[aria-pressed]")
  await expect(worlds).toHaveCount(2)
  await worlds.last().click()
  await expect(preview.getByRole("heading")).toHaveText(manager.gameMode.flowerBattle.name)
  expect(await writes()).toHaveLength(2)
  await page.setViewportSize(phone.viewport)
  await expect(preview.getByRole("heading")).toHaveText(manager.gameMode.flowerBattle.name)
  expect(await findings(page, 44)).toEqual([])
  await page.getByTestId("gamemode-endScreen").click()
  await page.locator("#setting-end-screen-top3-switch").click()
  const persisted = { ...confirmed, endScreenModes: "private" }
  await receive(EVENTS.MANAGER.CONFIG, persisted)
  await expect(saved).toBeVisible()
  const last = page.locator("#setting-end-screen-private-switch")
  await expect(last).toBeDisabled()
  await expect(last).toHaveAccessibleDescription(new RegExp(manager.gameMode.endScreenMinOneActive))
  // Press the disabled switch without waiting for Playwright to see it enabled.
  await last.click({ force: true })
  await expect(last).toBeChecked()
  expect((await writes()).slice(2)).toEqual([{ endScreenModes: "private" }])
  await openPage(page, "gamemode", phone, { data: persisted })
  await expect(saved).toHaveCount(0)
  await expect(page.locator("#setting-lobby-locked-switch")).toBeChecked()
  await expect(page.locator("#setting-low-latency-switch")).not.toBeChecked()
  await preview.getByRole("button", { name: manager.gameMode.myQuizzes }).click()
  await expect(page).toHaveURL(/\/manager\/config\/play$/)
  await page.getByTestId("play-sheet-btn").click()
  await page.getByTestId("play-options-btn").click()
  await expect(page.getByTestId("experience-mode-select").locator("option:enabled")).toHaveText([
    manager.selectQuizz.experienceMode.options.classic.name,
    manager.selectQuizz.experienceMode.options.flower_battle.name,
  ])
  await expect(page.getByTestId("endscreen-select")).toHaveCount(0)
})

test("M020: saving a default moves no switch and shows its state in the row", async ({ page }) => {
  for (const device of [laptop, phone]) {
    await openPage(page, "gamemode", device)
    const places = () => page.getByRole("switch").evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility()).map((node) => node.getBoundingClientRect().top))
    const before = await places()
    const row = page.locator("#setting-lobby-locked")
    await row.getByRole("switch").click()
    await expect(row.getByRole("status")).toBeVisible()
    expect(await places()).toEqual(before)
    await receiveEvent(page, EVENTS.MANAGER.CONFIG, { ...config, joinLocked: true })
    await expect(row.getByRole("status")).toHaveText(manager.design.saved)
    expect(await places()).toEqual(before)
    // The state covers no text of its row.
    const status = (await row.getByRole("status").boundingBox())!
    const text = (await page.locator("#setting-lobby-locked-desc").boundingBox())!
    expect(status.y).toBeGreaterThanOrEqual(text.y + text.height)
  }
  await page.setViewportSize({ width: 768, height: 1024 })
  const preview = page.getByRole("complementary", { name: manager.gameMode.preview })
  const [card, picture] = await Promise.all([preview.locator(".workspace-detail").boundingBox(), preview.locator("img").boundingBox()])
  expect(picture!.y - card!.y, "the picture starts at the upper edge").toBeLessThanOrEqual(2)
})

test("M020: headings keep their button beside them and rows keep one line of details on a phone", async ({ page }) => {
  test.slow()
  for (const [tab, testId] of [["play", "quizz-create-btn"], ["catalog", "catalog-create-btn"], ["media", "media-upload-btn"], ["running", ""], ["submissions", ""]]) {
    await openPage(page, tab, phone)
    const heading = (await page.getByRole("heading", { level: 1 }).boundingBox())!
    const name = tab === "running" ? manager.runningGames.refresh : manager.submissions.submitLink
    const action = (await (testId ? page.getByTestId(testId) : button(page, name)).boundingBox())!
    expect(action.y, tab).toBeLessThan(heading.y + heading.height)
  }
  // The way into the selection stands beside the tabs, not below them.
  for (const tab of ["catalog", "media", "submissions"]) {
    await openPage(page, tab, phone)
    const tabs = (await page.getByRole("tablist").last().boundingBox())!
    const select = (await button(page, "Auswählen").boundingBox())!
    expect(select.y, tab).toBeLessThan(tabs.y + tabs.height)
  }
  await openPage(page, "running", phone)
  const lines = await page.locator(".workspace-row").first().getByText(/PIN/).last().evaluate((node) =>
    node.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(node).lineHeight))
  expect(lines).toBeLessThanOrEqual(1.1)
  await openPage(page, "play", { viewport: { width: 768, height: 1024 } })
  await page.getByTestId("quizz-row-quiz-0").click()
  const start = page.getByTestId("quizz-start-btn")
  await expect(start).toHaveCSS("text-decoration-line", "none")
  expect((await start.boundingBox())!.height, "the label of the main action stays on one line").toBe(44)
})

test("M020: every list enters and leaves the selection with the same words", async ({ page }) => {
  test.slow()
  for (const tab of ["play", "results", "catalog", "media", "submissions", "users"]) {
    await openPage(page, tab)
    const panel = page.getByRole("tabpanel").first()
    await panel.getByRole("button", { name: "Auswählen", exact: true }).click()
    await expect(page.getByRole("checkbox").first(), tab).toBeVisible()
    await panel.getByRole("button", { name: "Abbrechen", exact: true }).click()
    await expect(page.getByRole("checkbox"), tab).toHaveCount(0)
    await expect(panel.getByRole("button", { name: "Auswählen", exact: true }), tab).toBeVisible()
  }
})

test("M020: the list keeps its width with a choice, without one and without hits", async ({ page }) => {
  for (const [tab, search] of [["results", "#results-search"], ["catalog", "#catalog-search"], ["media", "#media-search"], ["users", "#users-search"]]) {
    await openPage(page, tab)
    const field = page.locator(search)
    const width = (await field.boundingBox())!.width
    if (tab === "results") await selectResult(page)
    expect((await field.boundingBox())!.width, tab).toBe(width)
    await field.fill("ohne Treffer")
    await expect(page.locator(".workspace-row, article")).toHaveCount(0)
    expect((await field.boundingBox())!.width, tab).toBe(width)
  }
})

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

    test("catalog details show the solution and return to the same filtered question", async ({ page }) => {
      await openPage(page, "catalog", device)
      const search = page.locator("#catalog-search")
      await search.fill("Bruch")
      const row = page.getByTestId("catalog-row-entry-2").getByRole("button")
      await row.click()
      const detail = page.locator(".workspace-detail")
      await expect(detail.getByRole("heading")).toHaveText(NAMES[2])
      await expect(detail.getByText("Bern", { exact: true }).locator("..")).toContainText(manager.resultView.correct)
      await expect(detail.getByText("Zürich", { exact: true }).locator("..")).not.toContainText(manager.resultView.correct)
      await expect(detail).toContainText("Geografie")
      await expect(detail).toContainText(manager.catalog.source.manual)
      // The sheet slides in. Its targets are measured where they stay.
      await settle(page)
      expect(await findings(page, target)).toEqual([])
      await detail.getByRole("button", { name: manager.catalog.edit }).click()
      const editor = page.getByRole("dialog", { name: manager.catalogPage.edit })
      await expect(editor).toBeVisible()
      await expect(editor.locator("#catalog-tags")).toHaveValue("Geografie")
      await editor.getByText("Abbrechen", { exact: true }).click()
      await expect(editor).toHaveCount(0)
      await expect(detail.getByRole("button", { name: manager.catalog.edit })).toBeFocused()
      await detail.getByRole("button", { name: manager.catalog.delete }).click()
      const confirm = page.getByRole("alertdialog")
      await expect(confirm).toContainText(NAMES[2])
      await settle(page)
      await shoot(page, "katalog-loeschen", device)
      expect(await hiddenActions(confirm)).toEqual([])
      expect(await findings(page, target)).toEqual([])
      await page.keyboard.press("Escape")
      await expect(confirm).toHaveCount(0)
      if (width <= 960) {
        await page.keyboard.press("Escape")
        await expect(row).toBeFocused()
      }
      await expect(search).toHaveValue("Bruch")
      await expect(row).toHaveAttribute("aria-pressed", "true")
    })

    test("media details, preview and deletion stay on the same file", async ({ page }) => {
      await openPage(page, "media", device)
      await expect(page.getByTestId("media-upload-btn")).toBeInViewport({ ratio: 1 })
      const row = page.getByRole("article", { name: NAMES[2] }).getByRole("button")
      await row.click()
      const detail = page.locator(".workspace-detail")
      await expect(detail).toContainText(manager.media.scope.global)
      await expect(detail).toContainText("800 × 500 px")
      await expect(detail).toContainText("Rechnen")
      await settle(page)
      await shoot(page, "medien-info", device)
      expect(await findings(page, target)).toEqual([])
      const preview = button(page, manager.media.preview)
      await preview.click()
      const dialog = page.getByRole("dialog", { name: NAMES[2] })
      await expect(dialog.getByRole("img", { name: NAMES[2] })).toBeVisible()
      await settle(page)
      expect(await hiddenActions(dialog)).toEqual([])
      expect(await findings(page, target)).toEqual([])
      await page.keyboard.press("Escape")
      await expect(preview).toBeFocused()
      const remove = button(page, manager.media.delete)
      await remove.click()
      const confirm = page.getByRole("alertdialog")
      await expect(confirm).toContainText(NAMES[2])
      await expect(confirm).toContainText(manager.media.usage.deleteWarning)
      await expect(confirm.getByRole("button", { name: "Abbrechen" })).toBeFocused()
      await settle(page)
      await shoot(page, "medien-loeschen", device)
      expect(await hiddenActions(confirm)).toEqual([])
      expect(await findings(page, target)).toEqual([])
      await page.keyboard.press("Escape")
      await expect(remove).toBeFocused()
      if (width <= 960) {
        await page.keyboard.press("Escape")
        await expect(row).toBeFocused()
      }
      await expect(row).toHaveAttribute("aria-pressed", "true")
      expect(await sent(page, EVENTS.MEDIA.DELETE)).toEqual([])
    })

    for (const [tab, bar] of Object.entries(BARS)) {
      test(`${tab} keeps its action bar and fits, with every window`, async ({ page }) => {
        await openPage(page, tab, device)
        // A chosen quiz enables the main action.
        if (tab === "play") await page.getByTestId("quizz-row-quiz-5").click()
        await settle(page)
        await shoot(page, tab, device)

        const actions = page.getByTestId("action-footer-compact").getByRole("button")
        if (tab === "users") await expect(page.getByTestId("users-create-btn")).toBeInViewport({ ratio: 1 })
        expect(await actions.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")))).toEqual(bar)
        if (bar.length) {
          const box = (await page.getByTestId("action-footer-compact").boundingBox())!
          expect(height - box.y - box.height, "the bar stands at the lower edge, 12px of padding below").toBe(12)
          for (const action of await actions.all()) await expect(action).toBeInViewport({ ratio: 1 })
        }
        expect.soft(await findings(page, target), tab).toEqual([])

        const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog"))
        for (const { name, role, act } of WINDOWS.filter((window) => window.tab === tab)) {
          await test.step(name, async () => {
            if (role) await openPage(page, tab, device, { role })
            const nested = name === "optionen" && width <= 960
            if (nested) await page.getByTestId("play-sheet-btn").click()
            await act(page)
            await expect(dialog).toHaveCount(1)
            if (nested) await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(2)
            await settle(page)
            await shoot(page, name, device)

            const box = (await dialog.last().boundingBox())!
            // From size m on a window fills the phone (interface S5).
            if (width < 640 && box.width === width) expect.soft(box, name).toEqual({ x: 0, y: 0, width, height })
            else expect.soft(box.height, name).toBeLessThanOrEqual(height - 64)
            expect.soft(await hiddenActions(dialog.last()), name).toEqual([])
            expect.soft(await findings(page, target), name).toEqual([])
            await page.keyboard.press("Escape")
            const resultSheet = tab === "results" && ["ergebnis", "fragen", "blatt"].includes(name)
            const underlyingTitle = resultSheet ? manager.result.analysis
              : nested ? manager.quizList.prepare
                : name === "spiel-beenden" ? manager.runningGames.details : null
            if (width <= 960 && underlyingTitle) {
              await expect(dialog).toHaveAccessibleName(underlyingTitle)
              await page.keyboard.press("Escape")
            }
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

    for (const tab of ["results", "play", "catalog", "media", "users"]) {
      test(`the first tick moves nothing in ${tab}`, async ({ page }) => {
        await openPage(page, tab, device)
        if (tab === "catalog" || tab === "users" || tab === "media") await button(page, manager[tab].select).click()
        if (tab === "results") await button(page, manager.result.select).click()
        if (tab === "play") await page.getByTestId("quiz-select").click()
        // An entry is the largest box around one tick box.
        const entries = () => page.getByRole("tabpanel").first().evaluate((panel) => {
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
        if (tab === "users") await page.getByRole("checkbox", { name: /lehrerin/ }).click()
        else if (tab === "play") await page.getByTestId("quizz-row-quiz-5").click()
        else await tick(page)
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
  await page.getByTestId("quizz-row-quiz-5").click()
  await page.getByTestId("quizz-start-btn").click()
  expect(await sent(page, EVENTS.GAME.CREATE)).toEqual([
    expect.objectContaining({ selectedModes: expect.objectContaining({ endScreen: "top3" }) }),
  ])
})

test("sharing a result requires confirmation from the list and the analysis", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  const copied = () => page.evaluate(() => navigator.clipboard.readText())
  await openPage(page, "results")
  await resultAction(page, manager.result.share.action)
  await button(page, manager.resultView.shareAction).click()
  await expect.poll(copied).toContain("/r/result-0")
  expect(await clicks(page)).toBe(3)
  await shoot(page, "meldungen", laptop)

  await page.evaluate(() => navigator.clipboard.writeText(""))
  await openPage(page, "results")
  await openResult(page)
  await button(page, manager.resultView.share).click()
  await button(page, manager.resultView.shareAction).click()
  await expect.poll(copied).toContain("/r/result-0")
  expect(await clicks(page)).toBe(4)
})

test.describe("result workspace behaviour", () => {
  test.use({ timezoneId: "America/Los_Angeles" })

  test("keeps the latest preview, local day and person navigation, and masks all exports", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    const subject = "Python Basics"
    const date = "2026-12-31T08:35:00Z"
    const late = { id: "late", subject, date, playerCount: 20 }
    const early = { ...late, id: "early", date: "2026-12-31T07:35:00Z" }
    const dateOnly = { ...config.results[0], date: "2026-12-31" }
    const players = Array.from({ length: 20 }, (_, i) => ({ username: `Learner ${i}`, rank: i + 1, points: 20 - i }))
    const answer = { ...question, playerAnswers: [
      ...players.slice(0, 14).map(({ username }, i) => ({
        playerName: username, answerId: i < 12 ? 1 : 0, correct: i < 12,
      })),
      { playerName: "Former participant", playerId: "departed", answerId: 1, correct: true },
    ] }
    const receive = (data: GameResult) => page.evaluate(([event, data]) => {
      (window as unknown as { game: { receive: (event: string, data: unknown) => void } }).game.receive(event, data)
    }, [EVENTS.RESULTS.DATA, data] as const)

    const quizz = [{ ...config.quizz[0], subject, cover: "/media/karte.svg" }]
    await openPage(page, "results", laptop, { data: { ...config, quizz, results: [early, late, dateOnly] } })
    const rows = page.getByRole("button", { name: /Ergebnis für «Python Basics/ })
    const covers = () => page.locator(".workspace-row img").evaluateAll((images) => images.map((image) => image.getAttribute("src")))
    const before = await covers()
    expect(before.slice(0, 2)).toEqual(["/media/karte.svg", "/media/karte.svg"])
    const detail = page.getByRole("complementary", { name: manager.result.analysis })
    await rows.nth(0).click()
    await rows.nth(1).click()
    await receive({ ...early, players: [], questions: [] })
    await expect.poll(() => sent(page, EVENTS.RESULTS.GET)).toEqual([early.id, late.id])
    await receive({ ...late, quizId: config.quizz[0].id, players, questions: [answer] })
    await receive({ ...early, players: [], questions: [] })
    await expect(detail).toContainText(/60\s*%/)
    await expect(detail).toContainText("0,6 / 1")
    // No picture changes with the choice or with the answer.
    expect(await covers()).toEqual(before)

    const dateFilter = page.locator("#results-date")
    const titleFilter = page.locator("#results-search")
    await dateFilter.fill("2026-12-31")
    const dateOnlyRow = page.getByRole("button", { name: /Ergebnis für «Schweizer Geografie/ })
    await expect(dateOnlyRow).toBeVisible()
    await titleFilter.fill("Python")
    await expect(dateOnlyRow).toHaveCount(0)
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText("31. Dez. 2026, 00:35")

    await detail.getByRole("button", { name: manager.result.openAnalysis }).click()
    const analysis = page.getByRole("dialog")
    await expect(analysis).toContainText("14/20")
    await expect(analysis).toContainText(/60\s*%/)
    await expect(analysis.getByRole("cell", { name: "Former participant", exact: true })).toBeVisible()
    await analysis.getByText(manager.resultView.byPerson, { exact: true }).click()
    await expect(analysis).toContainText("im Schnitt 0,6 von 1 richtig")
    await analysis.getByRole("button", { name: manager.resultView.hideNames }).click()
    await analysis.getByRole("button", { name: "Person 1", exact: true }).click()
    await expect(page).toHaveURL(/result=late.*view=personen.*person=/)
    await page.goBack()
    await expect(analysis.getByRole("button", { name: "Person 1", exact: true })).toBeVisible()
    await page.goBack()
    await expect(analysis).toHaveCount(0)
    await expect(dateFilter).toHaveValue("2026-12-31")
    await expect(titleFilter).toHaveValue("Python")

    for (const item of [manager.resultView.exportTable, manager.resultView.exportAnswers, manager.resultView.exportJson]) {
      await detail.getByRole("button", { name: manager.resultView.export }).click()
      const pending = page.waitForEvent("download")
      await page.getByRole("menuitem", { name: item }).click()
      const contents = await readFile(await (await pending).path(), "utf8")
      expect(contents).toContain("Person 1")
      expect(contents).not.toContain("Learner 0")
    }
    await page.evaluate(() => navigator.clipboard.writeText(""))
    await detail.getByRole("button", { name: manager.resultView.share }).click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Abbrechen" }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("")
  })
})

test("requires the exact German phrase for a complete deletion from 20 results", async ({ page }) => {
  const results = Array.from({ length: 20 }, (_, i) => ({
    id: `result-${i}`, subject: `Quiz ${i + 1}`, date: day(i % 6), playerCount: 1,
  }))
  await openPage(page, "results", laptop, { data: { ...config, results } })
  await button(page, manager.result.select).click()
  await page.getByTestId("results-select-all").check()
  await page.getByTestId("results-bulk-toolbar").getByRole("button", { name: "Löschen", exact: true }).click()
  const dialog = page.getByRole("alertdialog")
  const input = dialog.getByTestId("results-bulk-confirm-input")
  const confirm = dialog.getByRole("button", { name: "Löschen", exact: true })
  await expect(dialog).toContainText("Quiz 20 ·")
  await expect(confirm).toBeDisabled()
  await input.fill("Alle löschen")
  await expect(confirm).toBeDisabled()
  expect(await sent(page, EVENTS.RESULTS.BULK_DELETE)).toEqual([])
  await input.fill("ALLE LÖSCHEN")
  await confirm.click()
  await expect.poll(() => sent(page, EVENTS.RESULTS.BULK_DELETE)).toEqual([{ ids: results.map(({ id }) => id) }])
})

test("S1: two presses open one lobby and only the own answer leads there", async ({ page }) => {
  await openPage(page, "play")
  const start = page.getByTestId("quizz-start-btn")
  await expect(start).toBeDisabled()
  await page.getByTestId("quizz-row-quiz-4").click()
  await start.dblclick()
  const orders = async () => await sent(page, EVENTS.GAME.CREATE) as { quizzId: string; requestId: string }[]
  await expect.poll(orders).toEqual([expect.objectContaining({ quizzId: "quiz-4" })])
  const [{ requestId }] = await orders()
  await receiveEvent(page, EVENTS.MANAGER.GAME_CREATED, { gameId: "foreign", inviteCode: "111111", requestId: "someone-else" })
  await expect(page).toHaveURL(/\/manager\/config\/play$/)
  await receiveEvent(page, EVENTS.MANAGER.GAME_CREATED, { gameId: "game-9", inviteCode: "222222", requestId })
  await expect(page).toHaveURL(/\/party\/manager\/game-9$/)
  expect(await orders()).toHaveLength(1)
})

test("M02/S5: switching class management off leaves no label filter, assignment or class behind", async ({ page }) => {
  const quizz = config.quizz.map((quiz) => ({ ...quiz, labelIds: quiz.id === "quiz-4" ? [1] : [] }))
  await openPage(page, "play", laptop, { data: { ...config, klassenEnabled: true, quizz } })
  await receiveEvent(page, EVENTS.LABEL.DATA, { labels: [{ id: 1, name: "Naturkunde", color: "teal" }] })
  await receiveEvent(page, EVENTS.CLASS.DATA, [{ id: 7, name: "Klasse 5a", active: true, createdAt: day(0) }])
  const rows = page.locator('[data-testid^="quizz-row-"]')
  await button(page, "Naturkunde").click()
  await expect(rows).toHaveCount(1)
  await page.getByTestId("quizz-row-quiz-4").click()
  await expect(page.getByTestId("play-assignment-btn")).toBeVisible()
  await page.getByTestId("play-options-btn").click()
  await page.getByTestId("play-klassen-mode").locator('input[value="on"]').locator("..").click()
  await page.getByTestId("class-select").selectOption({ label: "Klasse 5a" })
  await page.getByTestId("play-options-apply-btn").click()
  const summary = page.getByTestId("play-summary")
  await expect(summary).toContainText(manager.play.short.classList)
  await receiveEvent(page, EVENTS.MANAGER.CONFIG, { ...config, klassenEnabled: false, quizz })
  await expect(rows).toHaveCount(NAMES.length)
  await expect(page.getByText("Naturkunde")).toHaveCount(0)
  await expect(page.getByTestId("play-assignment-btn")).toHaveCount(0)
  await expect(page.getByTestId("quizz-row-quiz-4")).toHaveAttribute("aria-pressed", "true")
  await expect(summary).not.toContainText(manager.play.short.classList)
  await page.getByTestId("quizz-start-btn").click()
  await expect.poll(() => sent(page, EVENTS.GAME.CREATE)).toEqual([expect.not.objectContaining({ classId: expect.anything() })])
})

// 683 × 384 is 1366 × 768 at 200 % zoom.
const WIDTHS = [[1366, 768], [1920, 1080], [961, 768], [960, 768], [768, 1024], [683, 384], [390, 844], [320, 640]] as const
for (const tab of ["play", "running", "results", "catalog", "media", "submissions", "gamemode", "users"]) {
  test(`M13: ${tab} keeps its choice and covers no action from 1920 px to 200 % zoom`, async ({ page }) => {
    // French has the longest words.
    await openPage(page, tab, laptop, { language: "fr" })
    const choice = page.locator('.workspace-row button[aria-pressed], article button[aria-pressed]')
    const chosen = () => choice.evaluateAll((nodes) => nodes.findIndex((node) => node.getAttribute("aria-pressed") === "true"))
    const choices = await choice.count()
    if (choices > 1) await choice.nth(1).click()
    const expected = await chosen()
    for (const [width, height] of WIDTHS) {
      await page.setViewportSize({ width, height })
      await settle(page)
      expect.soft(await findings(page, width <= 960 ? 44 : 24), `${width}x${height}`).toEqual([])
      expect.soft(await chosen(), `${width}x${height}`).toBe(expected)
      // Two lines of buttons would hide the whole list at 200 % zoom.
      if (tab === "play" && width >= 640 && width <= 960) {
        expect.soft((await page.getByTestId("action-footer-actions-zone").boundingBox())!.height, `${width}x${height}`).toBeLessThan(80)
      }
      // No window opens because of the width.
      await expect(page.getByRole("dialog")).toHaveCount(0)
    }
    if (choices === 0) return
    // At 200 % the focus stays in view all the way down the list.
    await page.setViewportSize({ width: 683, height: 384 })
    await choice.first().focus()
    for (let i = 1; i < choices; i++) {
      await page.keyboard.press("ArrowDown")
      if (tab !== "media") await expect(choice.nth(i)).toBeFocused()
      await expect(page.locator(":focus")).toBeInViewport({ ratio: 0.9 })
    }
  })
}

test("M14: changing pages doubles no request and carries no details along", async ({ page }) => {
  await openPage(page, "results")
  const navigation = page.getByRole("navigation")
  const visit = (key: "quiz" | "running" | "results" | "catalog" | "media" | "submissions") =>
    navigation.getByRole("tab", { name: new RegExp(`^${manager.tabs[key]}`) }).click()
  for (let round = 0; round < 2; round++) {
    for (const key of ["quiz", "running", "catalog", "media", "submissions", "results"] as const) {
      await visit(key)
      await expect(page.locator('[role="tabpanel"] h1')).toHaveCount(1)
    }
  }
  // One request per visit, in the order of the visits. «Quiz» looks for the own running game.
  const { LIST_GAMES } = EVENTS.MANAGER
  const round = [LIST_GAMES, LIST_GAMES, EVENTS.CATALOG.LIST, EVENTS.MEDIA.LIST]
  expect(await page.evaluate((events) => (window as unknown as { game: { sent: [string][] } }).game.sent
    .map(([event]) => event).filter((event) => events.includes(event)), round as string[])).toEqual([...round, ...round])

  // A result still on its way must not turn up on another page, nor its window after Back.
  await page.locator("#results-search").fill("Bruch")
  await page.locator(".workspace-row").getByRole("button").first().click()
  await visit("catalog")
  await receiveEvent(page, EVENTS.RESULTS.DATA, { ...result, id: "result-2", subject: NAMES[2] })
  await expect(page.getByText(manager.result.openAnalysis)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/manager\/config\/results/)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator(".workspace-row")).toHaveCount(NAMES.length)

  // Behind a window nothing can be reached.
  await resultAction(page, manager.result.delete)
  const question = page.getByRole("alertdialog")
  await expect(question).toBeVisible()
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab")
    await expect(question.locator(":focus")).toHaveCount(1)
  }
  for (const target of [page.locator("#results-search"), page.locator("nav [role=tab]").first()]) {
    await expect(target).toHaveCSS("pointer-events", "none")
  }
})

for (const tab of ["play", "results", "users"]) {
  for (const language of ["de", "en", "es", "fr", "it", "zh"]) {
    test(`reference Sprachen ${tab} ${language}`, async ({ page }) => {
      test.skip(!process.env.MANAGER_SHOTS_DIR, "Set MANAGER_SHOTS_DIR to capture comparisons")
      const { data, accounts } = REFERENCE
      for (const [width, height] of [[1366, 768], [683, 384], [390, 844]]) {
        await openPage(page, tab, { viewport: { width, height } }, { data, accounts, language })
        await settle(page)
        await page.screenshot({ path: join(process.env.MANAGER_SHOTS_DIR!, "Sprachen", `${tab}-${language}-${width}.png`) })
      }
    })
  }
}

test("an archived quiz comes back two clicks after the search", async ({ page }) => {
  await openPage(page, "play")
  await page.getByRole("textbox", { name: manager.quizz.search }).fill("Alte Kantone")
  await button(page, manager.quizList.archiveHits_one.replace("{{count}}", "1")).click()
  await first(page, manager.quizz.unarchive)
  expect(await clicks(page)).toBe(2)
  expect(await sent(page, EVENTS.QUIZZ.SET_ARCHIVED)).toEqual([{ id: "quiz-6", archived: false }])
})
