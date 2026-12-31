import { mkdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { assignmentPatchRequestValidator } from "../../../../common/src/validators/assignment"
import manager from "../../locales/de/manager.json" with { type: "json" }

const SHOTS = process.env.R9W3_SHOTS_DIR
const origin = "https://quiz.example.test"
const examples = JSON.parse(await readFile(new URL("../../../../common/src/contracts/assignment-examples.json", import.meta.url), "utf8")) as typeof import("../../../../common/src/contracts/assignment-examples.json")
const report = examples.results.success[0].body
const summary = { ...report.assignment, rosterCount: 3, attemptCount: 3 }
const closed = { ...summary, id: "b".repeat(32), state: "closed", deadline: Date.UTC(2027, 0, 15, 14), quizSubject: "Wortarten" }
const unavailable = {
  ...summary, id: "c".repeat(32), state: "unavailable", deadline: null, classId: null,
  rosterCount: 0, submittedCount: 0, quizSubject: "Ein Reisebericht aus den Schweizer Alpen",
}
const assignments = [summary, closed, unavailable]
const [mia] = report.students
const [first] = mia.attempts
const details = {
  ...report, assignment: summary,
  questions: [{ ...report.questions[0], type: "slider" }, report.questions[1]],
  students: [
    { ...mia, attemptsUsed: 2, attempts: [
      { ...first, score: 600, correctCount: 0, partialCount: 1, answers: [{ questionIndex: 0, points: 600, correct: false }] },
      { ...first, attemptId: 20, number: 2, score: 600, submittedAt: first.submittedAt + 1000,
        answers: [first.answers[1], { questionIndex: 0, points: 600, correct: true }] },
    ] },
    { ...mia, studentId: 8, displayName: "Anna Berger", state: "not_started", attemptsUsed: 0, attempts: [] },
    { ...mia, studentId: 9, displayName: "Ben Kunz", state: "started", attemptsUsed: 0, attempts: [], lockedUntil: Date.UTC(2027, 0, 18, 16, 5) },
  ],
}

test.use({ locale: "de-CH", timezoneId: "Europe/Zurich" })

const files = new Map<string, { contentType: string; body: string | Buffer }>()

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const entry = "assignment-results-fixture"
  const bundle = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(new URL("../../../../common/src", import.meta.url)),
      },
    },
    plugins: [tailwindcss(), {
      name: entry,
      enforce: "pre",
      resolveId(id) {
        if (id === entry || id.endsWith("/contexts/socket-context") || id.endsWith("/contexts/config-context")) return `\0${id}`
      },
      load(id) {
        if (id.endsWith("/contexts/socket-context")) return `
          const socket = { on() {}, emit() {}, connected: true }
          export const useSocket = () => ({ socket, isConnected: true })
          export const useEvent = () => {}
        `
        if (id.endsWith("/contexts/config-context")) return "export const useConfig = () => ({ results: [], klassenEnabled: true })"
        if (id !== `\0${entry}`) return
        return `
          import "/src/index.css"
          import "@fontsource-variable/rubik/wght.css"
          import { createElement } from "react"
          import { createRoot } from "react-dom/client"
          import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
          import { createInstance } from "i18next"
          import { I18nextProvider } from "react-i18next"
          import common from "/src/locales/de/common.json"
          import game from "/src/locales/de/game.json"
          import manager from "/src/locales/de/manager.json"
          import errors from "/src/locales/de/errors.json"
          import ConfigResults from "/src/features/manager/components/configurations/ConfigResults"
          import { ApiExplorerCard } from "/src/features/manager/components/configurations/ConfigDev/ApiExplorerCard"
          import { LogsCard } from "/src/features/manager/components/configurations/ConfigDev/LogsCard"
          import { ObservabilityCard } from "/src/features/manager/components/configurations/ConfigDev/ObservabilityCard"
          import { SelectConsoleTabProvider } from "/src/features/manager/contexts/select-console-tab"
          const i18n = createInstance()
          await i18n.init({ lng: "de", resources: { de: { common, game, manager, errors } }, ns: ["common", "game", "manager", "errors"] })
          const rootRoute = createRootRoute()
          const router = createRouter({
            routeTree: rootRoute.addChildren([
              createRoute({ getParentRoute: () => rootRoute, path: "/manager/config/$tab", component: ConfigResults }),
            ]),
            history: createMemoryHistory({ initialEntries: ["/manager/config/results"] }),
          })
          const withToken = url => url
          const view = location.pathname === "/developer"
            ? [createElement(ObservabilityCard, { key: "observability", isConnected: true, games: [], displays: [], snapshot: null, now: 0, withToken }),
               createElement(ApiExplorerCard, { key: "api", apiInfo: null, withToken }),
               createElement(LogsCard, { key: "logs", withToken })]
            : createElement(SelectConsoleTabProvider, { onSelect: key => document.body.dataset.tab = key }, createElement(RouterProvider, { router }))
          createRoot(document.getElementById("root")).render(createElement(I18nextProvider, { i18n }, view))
        `
      },
    }],
    build: { write: false, target: ["chrome100", "ios16"], cssCodeSplit: false, rolldownOptions: { input: entry } },
  })
  if (!("output" in bundle)) throw new Error("Expected one in-memory layout build")
  const tags: string[] = []
  for (const file of bundle.output) {
    const css = file.fileName.endsWith(".css")
    if (file.type === "chunk" && file.isEntry) tags.push(`<script type="module" src="/${file.fileName}"></script>`)
    if (css) tags.push(`<link rel="stylesheet" href="/${file.fileName}">`)
    const source = file.type === "chunk" ? file.code : file.source
    files.set(`/${file.fileName}`, {
      contentType: file.fileName.endsWith(".js") ? "text/javascript" : css ? "text/css" : "application/octet-stream",
      body: typeof source === "string" ? source : Buffer.from(source),
    })
  }
  files.set("/", {
    contentType: "text/html",
    body: `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width">${tags.join("")}</head><body><main id="root" class="console-shell flex min-h-dvh flex-col bg-surface-2 p-4 sm:p-6"></main></body></html>`,
  })
  files.set("/developer", files.get("/")!)
  if (SHOTS) await mkdir(SHOTS, { recursive: true })
})

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-01-18T16:00:00Z"))
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === "/api/assignment") return route.fulfill({ json: { assignments } })
    if (url.pathname === `/api/assignment/${summary.id}/results`) return route.fulfill({ json: details })
    return route.fulfill(files.get(url.pathname) ?? { status: 404 })
  })
  await page.goto(origin)
})

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const openList = async (page: Page) => {
  await expect(button(page, "Spiele")).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText("Noch keine Ergebnisse")).toBeVisible()
  await button(page, "Aufträge").click()
}
const menuAction = async (page: Page, index: number, name: string) => {
  await button(page, "Weitere Optionen").nth(index).click()
  await page.getByRole("menuitem", { name, exact: true }).click()
}

const section = (page: Page, title: string) => page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) })
const singleDivider = async (container: Locator, list: Locator) => {
  await expect(container.locator(":scope > div").first()).toHaveCSS("border-bottom-width", "1px")
  await expect.soft(list).toHaveCSS("border-top-width", "0px", { timeout: 1000 })
  await expect(list.locator(":scope > div").first()).toHaveCSS("border-bottom-width", "1px")
}
const textLeft = (text: Locator) => text.evaluate(node => {
  const range = document.createRange()
  range.selectNodeContents([...node.childNodes].find(child => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) ?? node)
  return range.getBoundingClientRect().left
})

test("uses one divider and aligns assignment report rows and keyboard targets", async ({ page }) => {
  await openList(page)
  const list = section(page, manager.assignments.listTitle)
  await singleDivider(list, list.locator(":scope > div").nth(1))
  await page.getByRole("button", { name: /Bruchrechnen/ }).press("Enter")
  const students = section(page, manager.assignments.students)
  const questions = section(page, manager.assignments.questions)
  for (const group of [students, questions]) await singleDivider(group, group.locator(":scope > div").nth(1))

  const back = button(page, manager.assignments.listTitle).last()
  const refresh = button(page, manager.assignments.refresh)
  const learner = students.getByRole("button", { name: /Ben Kunz/ })
  const question = questions.getByText(`1. ${report.questions[0].title}`, { exact: true })
  const left = (await refresh.boundingBox())!.x
  expect.soft((await back.locator("svg").boundingBox())!.x).toBe(left)
  expect.soft((await learner.locator("svg").boundingBox())!.x).toBe(left)
  expect.soft(await textLeft(question)).toBe(left)
  expect.soft(await textLeft(students.getByText("Ben Kunz", { exact: true })))
    .toBe(await textLeft(students.getByText(manager.assignments.started, { exact: true })))
  expect(await textLeft(question)).toBe(await textLeft(questions.getByText("1 von 1 richtig", { exact: true })))
  for (const control of [back, learner]) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await control.focus()
    await expect(control).toBeFocused()
    await expect(control).toHaveCSS("outline-style", "solid")
    await expect(control).toHaveCSS("outline-width", "2px")
    await expect(control).toHaveCSS("outline-offset", "-2px")
  }
})

test("uses one divider per developer row boundary", async ({ page }) => {
  await page.goto(`${origin}/developer`)
  const { api, logs, observability } = manager.dev
  const logSection = section(page, logs.title)
  const apiSection = section(page, api.title)
  const healthSection = section(page, observability.title)
  await singleDivider(logSection, logSection.locator(":scope > div").nth(1))
  await singleDivider(apiSection, apiSection.locator(":scope > div > div").filter({ has: page.getByRole("button", { name: api.schema }) }))
  const healthLists = healthSection.locator(":scope > div:nth-child(2) > div")
  await singleDivider(healthSection, healthLists.first())
  for (const group of await healthLists.all()) {
    await expect.soft(group).toHaveCSS("border-top-width", "0px", { timeout: 1000 })
  }
})

test("shares the saved link and confirms close and delete with the attempt count", async ({ page }) => {
  await openList(page)
  await menuAction(page, 0, "Austeilen")
  const share = page.getByRole("dialog", { name: "Auftrag austeilen" })
  await expect(share).toContainText(`${origin}/quizz/${summary.quizzId}/assignment/${summary.id}`)
  await button(page, "Fertig").click()
  await expect(button(page, "Weitere Optionen").first()).toBeFocused()

  const writes: string[] = []
  await page.route(`**/api/assignment/${summary.id}`, async (route) => {
    const method = route.request().method()
    writes.push(method)
    if (method === "PATCH") {
      expect(route.request().postDataJSON()).toEqual({ closeNow: true })
      if (writes.length === 1) return route.fulfill({ status: 500, json: { error: "internal" } })
      return route.fulfill({ json: { ...summary, state: "closed", deadline: Date.UTC(2027, 0, 18, 16) } })
    }
    return route.fulfill({ status: 204 })
  })
  await menuAction(page, 0, "Jetzt schliessen")
  const confirm = page.getByRole("alertdialog")
  await expect(confirm).toHaveAccessibleName("Auftrag jetzt schliessen?")
  await confirm.getByRole("button", { name: "Abbrechen" }).click()
  expect(writes).toEqual([])
  await menuAction(page, 0, "Jetzt schliessen")
  await confirm.getByRole("button", { name: "Schliessen" }).click()
  await expect(page.getByRole("alert")).toBeFocused()
  await button(page, "Nochmals versuchen").press("Enter")
  await expect(page.getByText("Geschlossen", { exact: true })).toHaveCount(2)
  await expect(button(page, "Weitere Optionen").first()).toBeFocused()
  await menuAction(page, 0, "Löschen")
  await expect(confirm).toHaveAccessibleName("Auftrag löschen?")
  await expect(confirm).toContainText("3 Versuche")
  await expect(confirm).toContainText("Bruchrechnen 1 · Klasse 4b")
  expect(writes).toEqual(["PATCH", "PATCH"])
  await confirm.getByRole("button", { name: "Löschen" }).click()
  await expect(page.getByText("Bruchrechnen 1")).toHaveCount(0)
  expect(writes).toEqual(["PATCH", "PATCH", "DELETE"])
})

const holdDeletes = async (page: Page, status: number) => {
  const held: (() => void)[] = []
  await page.route("**/api/assignment/*", async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback()
    await new Promise<void>((resolve) => held.push(resolve))
    return route.fulfill(status === 204 ? { status } : { status, json: { error: "internal" } })
  })
  return async () => {
    await expect.poll(() => held.length).toBe(1)
    held.pop()!()
  }
}
const confirmDelete = async (page: Page, index: number) => {
  await button(page, "Weitere Optionen").nth(index).press("Enter")
  await page.getByRole("menuitem", { name: "Löschen", exact: true }).press("Enter")
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).press("Enter")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(button(page, "Weitere Optionen").nth(index)).toBeFocused()
}

test("moves the focus to the next, then the previous row, then the heading after a deletion", async ({ page }) => {
  await openList(page)
  const answer = await holdDeletes(page, 204)
  const row = (title: string) => page.getByRole("button", { name: new RegExp(`^${title}`) })
  await confirmDelete(page, 1)
  await answer()
  await expect(row(unavailable.quizSubject)).toBeFocused()
  await confirmDelete(page, 1)
  await answer()
  await expect(row(summary.quizSubject)).toBeFocused()
  await confirmDelete(page, 0)
  await answer()
  await expect(page.getByText("Noch keine Aufträge")).toBeVisible()
  await expect(page.locator("#results-heading")).toBeFocused()
})

test("keeps the opener focused on a failed deletion and moves to the next row after retry", async ({ page }) => {
  await openList(page)
  const answer = await holdDeletes(page, 500)
  await confirmDelete(page, 1)
  await answer()
  await expect(page.getByRole("alert")).toBeVisible()
  await expect(button(page, "Weitere Optionen").nth(1)).toBeFocused()

  const retry = await holdDeletes(page, 204)
  await button(page, "Nochmals versuchen").press("Enter")
  await retry()
  await expect(page.getByText(closed.quizSubject)).toHaveCount(0)
  await expect(page.getByRole("button", { name: new RegExp(`^${unavailable.quizSubject}`) })).toBeFocused()
})

test("leaves a focus that was moved while the deletion was running", async ({ page }) => {
  await openList(page)
  const answer = await holdDeletes(page, 204)
  await confirmDelete(page, 1)
  await button(page, "Spiele").focus()
  await answer()
  await expect(page.getByText(closed.quizSubject)).toHaveCount(0)
  await expect(button(page, "Spiele")).toBeFocused()
})

test("keeps a closed deadline while changing limits, preserves a failed draft and warns before removal", async ({ page }) => {
  await openList(page)
  await menuAction(page, 1, "Auftrag ändern")
  const edit = page.getByRole("dialog")
  const attempts = edit.getByLabel("Versuche je Person")
  await attempts.selectOption("")
  let saves = 0
  await page.route(`**/api/assignment/${closed.id}`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ maxAttempts: null, showSolutions: true })
    if (++saves === 1) return route.abort()
    return route.fulfill({ json: { ...closed, maxAttempts: null } })
  })
  await button(page, "Speichern").click()
  await expect(edit.getByRole("alert")).toHaveText("Änderung konnte nicht gespeichert werden.")
  await expect(attempts).toHaveValue("")
  await button(page, "Speichern").click()
  await expect(edit).toBeHidden()
  await menuAction(page, 1, "Auftrag ändern")
  await expect(attempts).toHaveValue("")
  await edit.getByRole("radio", { name: "Keine Frist" }).check()
  await expect(edit.getByText(/Der Auftrag war geschlossen/)).toBeVisible()
})

test("keeps the lock on failure and shows a wrong verdict, missing answers and unscored attempts", async ({ page }) => {
  const attempt = { ...first, endedByDeadline: true, answers: [{ questionIndex: 0, correct: false, points: 0 }], score: 0, correctCount: 0 }
  await page.route("**/api/assignment/*/results", (route) => route.fulfill({
    json: {
      ...details, assignment: { ...summary, state: "closed", deadline: attempt.submittedAt },
      students: [details.students[2], { ...mia, attemptsUsed: 0, attempts: [attempt] }],
    },
  }))
  let unlocks = 0
  await page.route(`**/api/assignment/${summary.id}/unlock`, (route) => {
    expect(route.request().method()).toBe("POST")
    expect(route.request().postDataJSON()).toEqual({ studentId: 9 })
    if (++unlocks === 1) return route.fulfill({ status: 404, json: { error: "not_found" } })
    return route.fulfill({ status: 204 })
  })
  await openList(page)
  await page.getByRole("button", { name: /Bruchrechnen/ }).click()
  await button(page, "Entsperren").click()
  await expect(page.getByRole("alert")).toHaveText("Dieser Auftrag wurde nicht gefunden.")
  await expect(button(page, "Entsperren")).toBeEnabled()
  await page.getByRole("button", { name: /Mia Keller/ }).click()
  await expect(page.getByText("falsch", { exact: true })).toBeVisible()
  await expect(page.getByText(/Versuch 1 · .*zur Frist beendet/)).toBeVisible()
  await expect(page.getByText("—", { exact: true })).toBeVisible()
  await expect(page.getByText("0 beantwortet")).toBeVisible()
  await button(page, "Nochmals versuchen").click()
  await expect(button(page, "Entsperren")).toHaveCount(0)
  expect(unlocks).toBe(2)
  await page.route("**/api/assignment/*/results", (route) => route.fulfill({
    json: { ...report, questions: [report.questions[1]], students: [{ ...mia, attempts: [
      { ...first, score: 0, maxScore: 0, answers: [first.answers[1]] },
    ] }] },
  }))
  await button(page, "Aktualisieren").click()
  await expect(page.getByText(/Versuch 1 · .* · Abgegeben/)).toBeVisible()
  await expect(page.getByText(/%/)).toHaveCount(0)
})

for (const [width, height] of [[320, 568], [390, 844], [1366, 768]]) {
  test(`assignment states, results and reopening at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const capture = async (name: string) => {
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {})))
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${width}x${height}.png`) })
    }
    await openList(page)
    for (const label of ["Offen", "Geschlossen", "Nicht verfügbar", "Die Klasse ist deaktiviert oder gelöscht."]) {
      await expect(page.getByText(label, { exact: true })).toBeVisible()
    }
    await expect(page.getByText("1 von 3 abgegeben")).toHaveCount(2)
    await expect(page.getByText("0 von 0 abgegeben")).toBeVisible()
    await capture("list")
    await menuAction(page, 1, "Auftrag ändern")
    const edit = page.getByRole("dialog", { name: "Auftrag ändern" })
    await expect(edit.getByLabel("Datum")).toHaveValue("2027-01-15")
    await expect(edit.getByLabel("Uhrzeit")).toHaveValue("15:00")
    await expect(edit.getByText(/Der Auftrag war geschlossen/)).toHaveCount(0)
    await edit.getByLabel("Datum").fill("2027-01-17")
    await button(page, "Speichern").click()
    await expect(edit.getByLabel("Datum")).toHaveAccessibleDescription("Die Frist muss in der Zukunft liegen.")
    await edit.getByLabel("Datum").fill("2027-01-21")
    await edit.getByLabel("Versuche je Person").selectOption("5")
    await edit.getByRole("switch").click()
    await expect(edit.getByText(/Der Auftrag war geschlossen/)).toBeVisible()
    await capture("edit")
    await page.route(`**/api/assignment/${closed.id}`, async (route) => {
      expect(route.request().method()).toBe("PATCH")
      const body = assignmentPatchRequestValidator.parse(route.request().postDataJSON())
      expect(body).toEqual({ deadline: Date.UTC(2027, 0, 21, 14), maxAttempts: 5, showSolutions: false })
      return route.fulfill({ json: { ...closed, ...body, state: "open" } })
    })
    await button(page, "Speichern").click()
    await expect(edit).toBeHidden()
    await expect(page.getByText("Offen", { exact: true })).toHaveCount(2)

    await page.getByRole("button", { name: /Bruchrechnen/ }).click()
    await expect(page.getByText("Anmeldung gesperrt bis 17:05")).toBeVisible()
    await expect(page.getByText("1 von 1 richtig")).toBeVisible()
    await expect(page.getByText("1 beantwortet")).toBeVisible()
    await expect(page.getByText("60 %", { exact: true })).toBeVisible()
    await capture("detail")
    await page.getByRole("button", { name: /Mia Keller/ }).click()
    for (const text of ["teilweise", "richtig", "beantwortet"]) {
      await expect(page.getByText(text, { exact: true })).toBeVisible()
    }
    await expect(page.getByText(/Versuch 1 · Montag/)).toBeVisible()
    await expect(page.getByText(/Versuch 2 · Montag.*1 von 1 richtig/)).toBeVisible()
    await expect(page.getByText("1 · Teilweise richtig", { exact: true })).toHaveCount(1)
    await expect(page.getByText("1 · Teilweise richtig", { exact: true })).toBeVisible()
    await expect(page.getByText("falsch", { exact: true })).toHaveCount(0)
    await capture("attempts")
    await page.route(`**/api/assignment/${summary.id}/unlock`, async (route) => {
      expect(route.request().method()).toBe("POST")
      expect(route.request().postDataJSON()).toEqual({ studentId: 9 })
      return route.fulfill({ status: 204 })
    })
    await button(page, "Entsperren").click()
    await expect(page.getByText(/Anmeldung gesperrt/)).toHaveCount(0)
    const downloaded = page.waitForEvent("download")
    await button(page, "CSV herunterladen").click()
    const csv = await downloaded
    expect(csv.suggestedFilename()).toBe("auftrag-bruchrechnen-1-klasse-4b-2027-01-18.csv")
    expect(await readFile(await csv.path(), "utf8")).toContain('"Mia Keller","Abgegeben","2","600","1000","60"')
    if (SHOTS && width === 1366) await csv.saveAs(join(SHOTS, csv.suggestedFilename()))

    await page.route("**/api/assignment/*/results", (route) => route.fulfill({ status: 404, json: { error: "not_found" } }), { times: 1 })
    await button(page, "Aktualisieren").click()
    await expect(page.getByRole("alert")).toHaveText("Dieser Auftrag wurde nicht gefunden.")
    await expect(page.getByText("Mia Keller")).toBeVisible()
    await button(page, "Nochmals versuchen").click()
    await expect(page.getByRole("alert")).toHaveCount(0)
    await expect(button(page, "Entsperren")).toBeVisible()
    await button(page, "Aufträge").last().click()

    await page.route("**/api/assignment", (route) => route.abort(), { times: 1 })
    await button(page, "Aktualisieren").click()
    await expect(page.getByRole("alert")).toHaveText("Aufträge konnten nicht geladen werden.")
    await expect(page.getByText("Wortarten")).toBeVisible()
    await capture("error")
    await page.route("**/api/assignment", (route) => route.fulfill({ status: 401, json: { error: "unauthorized" } }), { times: 1 })
    await button(page, "Nochmals versuchen").click()
    await expect(page.getByRole("alert")).toHaveText("Bitte melde dich in der Konsole an.")
    await expect(page.getByText("Wortarten")).toBeVisible()
    await page.route("**/api/assignment", (route) => route.fulfill({ json: { assignments: [] } }), { times: 1 })
    await button(page, "Nochmals versuchen").click()
    await expect(page.getByText("Noch keine Aufträge")).toBeVisible()
    await capture("empty")
    await button(page, "Zur Seite Quiz").click()
    await expect(page.locator("body")).toHaveAttribute("data-tab", "play")
    await button(page, "Spiele").click()
    await expect(page.getByText("Noch keine Ergebnisse")).toBeVisible()
  })
}
