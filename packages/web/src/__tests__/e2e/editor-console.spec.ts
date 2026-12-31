import tailwindcss from "@tailwindcss/vite"
import { expect, test, type Page } from "@playwright/test"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "vite"
import { cleanQuizzes, editQuiz, quizListPath } from "../../../../../e2e/helpers/editor"
import errors from "../../locales/en/errors.json" with { type: "json" }

const fixtureOrigin = "https://te7-fixture.invalid"
let scripts: Map<string, string>
let styles: Map<string, string>
let css: string
let scriptPath: string
test.beforeAll(async () => {
  const entry = "virtual:editor-console-fixture"
  const result = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": entry,
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(new URL("../../../../common/src", import.meta.url)),
      },
    },
    plugins: [{
      name: entry,
      resolveId: (id) => id === entry ? "\0" + entry : undefined,
      load(id) {
        if (id !== "\0" + entry) return
        return `
          import { createElement as el, useEffect, useState } from "react"
          import { createRoot } from "react-dom/client"
          import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider, useRouterState } from "@tanstack/react-router"
          import { EVENTS } from "@razzoozle/common/constants"
          import Toaster from "@razzoozle/web/components/Toaster"
          import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
          import { ActionFooterHostProvider, ActionFooterHostSlot } from "@razzoozle/web/features/manager/contexts/action-footer-host-context"
          import ConfigAI from "@razzoozle/web/features/manager/components/configurations/ai/ConfigAI"
          import ConfigSelectQuizz from "@razzoozle/web/features/manager/components/configurations/ConfigSelectQuizz"
          import CatalogPickerModal from "@razzoozle/web/features/quizz/components/CatalogPickerModal"
          import PrintCredentialsDialog from "@razzoozle/web/features/manager/components/configurations/schueler/PrintCredentialsDialog"
          import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
          import i18n from "@razzoozle/web/i18n"
          import "@razzoozle/web/index.css"

          const classroom = { id: 7, name: "Long class name ".repeat(12), active: true }
          const students = ["Ada Example", "Lin Example"].map((displayName, id) =>
            ({ id, displayName, active: true, classes: [classroom] }))
          const quiz = { id: "one", subject: "Geography", questionCount: 2 }
          const second = { ...quiz, id: "two", subject: "History", updatedAt: "2026-12-26T12:00:00Z" }
          const cleanup = location.pathname === ${JSON.stringify(quizListPath)}
          const base = { quizz: location.pathname === "/empty" ? [] : [quiz, second], results: [], submissions: [], klassenEnabled: !cleanup && location.pathname !== "/teacher" }
          const listeners = new Map()
          const reply = (event, data) => {
            for (const callback of listeners.get(event) ?? []) callback(data)
          }
          const socket = {
            connected: true,
            onAny() {},
            on(event, callback) {
              if (!listeners.has(event)) listeners.set(event, new Set())
              listeners.get(event).add(callback)
            },
            off(event, callback) { listeners.get(event)?.delete(callback) },
            emit(event, id) {
              setTimeout(() => {
                if (event === EVENTS.AI.GET_SETTINGS) reply(EVENTS.AI.SETTINGS, {
                  text: {
                    activeProvider: location.pathname === "/no-ai" ? "off" : "test",
                    providers: [{ id: "test", label: "Test provider", kind: "openai-compatible", keyConfigured: location.pathname !== "/teacher" }],
                  },
                  image: { activeProvider: "off", providers: [] },
                })
                if (event === EVENTS.USER.GET_AI_KEY_STATUS) reply(EVENTS.USER.AI_KEY_STATUS, { test: true })
                if (event === EVENTS.CATALOG.LIST) reply(EVENTS.CATALOG.DATA, [
                  { id: "sample", question: { question: "Where is Zurich?", type: "choice" }, tags: ["Geography"] }
                ])
                if (event === EVENTS.CLASS.LIST) reply(EVENTS.CLASS.DATA, [classroom])
                if (event === EVENTS.CLASS.GET_PINS) reply(EVENTS.CLASS.PINS_DATA, {
                  classId: classroom.id,
                  pins: students.map(({ id }) => ({ studentId: id, pin: "🐱🐶🎈🍏", active: true }))
                })
                if (event === EVENTS.QUIZZ.SAVE) {
                  window.__savedQuizzes = [...(window.__savedQuizzes ?? []), id]
                  reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "imported-quiz" })
                }
                if (event === EVENTS.QUIZZ.DUPLICATE) {
                  reply(EVENTS.QUIZZ.DUPLICATE_SUCCESS, { sourceId: quiz.id })
                  reply(EVENTS.MANAGER.CONFIG, { ...base, quizz: [quiz, second, { ...quiz, id: "copy", subject: "Geography copy" }] })
                }
                if (event === EVENTS.QUIZZ.SET_ARCHIVED) reply(EVENTS.MANAGER.CONFIG,
                  { ...base, quizz: [{ ...quiz, archived: true }, second] })
                if (event === EVENTS.QUIZZ.DELETE) {
                  if (id === second.id) return reply(EVENTS.QUIZZ.ERROR, "errors:assignments.hasAssignments")
                  reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: quiz.id })
                  reply(EVENTS.MANAGER.CONFIG, { ...base, quizz: [second] })
                }
              }, 20)
            },
          }
          export const useSocket = () => ({ socket, isConnected: true })
          export const getClientId = () => "editor-console-fixture"
          export const useEvent = (event, callback) => useEffect(() => {
            socket.on(event, callback)
            return () => socket.off(event, callback)
          }, [event, callback])

          function App() {
            const [config, setConfig] = useState(base)
            useEvent(EVENTS.MANAGER.CONFIG, setConfig)
            const { pathname: path, href } = useRouterState({ select: state => state.location })
            const [picked, setPicked] = useState(null)
            let view = el(ConfigSelectQuizz)
            if (path === "/print") view = el(PrintCredentialsDialog, { open: true, onOpenChange() {}, students, classes: [classroom] })
            if (path === "/manager/config/ai") view = el(ConfigAI)
            if (path.startsWith("/manager/quizz/") || path === "/manager/config/profile") {
              view = el("output", { "data-testid": "destination" }, href)
            }
            if (path === "/catalog") view = picked
              ? el("output", null, picked.question)
              : el(CatalogPickerModal, { open: true, existing: [], onClose() {}, onPick: questions => setPicked(questions[0]) })
            if (cleanup) view = el("div", { role: "tabpanel", "aria-label": i18n.t("manager:tabs.quiz") }, view)
            return el(ConfigProvider, { data: config },
              el(ActionFooterHostProvider, { variant: "compact" }, view, el(ActionFooterHostSlot)))
          }
          await i18n.changeLanguage(cleanup || location.pathname === "/empty" ? "de" : "en")
          await i18n.loadNamespaces(["errors", "game", "manager", "quizz"])
          useManagerStore.setState({ role: location.pathname === "/teacher" ? "user" : "admin" })
          const rootRoute = createRootRoute()
          const routes = [
            "/quizzes", "/empty", "/teacher", "/no-ai", "/catalog", "/play", "/print",
            "/manager/config/$tab", "/manager/quizz/$quizzId",
          ].map(path => createRoute({ getParentRoute: () => rootRoute, path, component: App }))
          const router = createRouter({
            routeTree: rootRoute.addChildren(routes),
            history: createMemoryHistory({ initialEntries: [location.pathname] }),
          })
          await router.load()
          createRoot(document.getElementById("root")).render([el(RouterProvider, { router, key: "app" }), el(Toaster, { key: "toasts" })])
        `
      },
    }, tailwindcss()],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: ["chrome100", "ios16.0"],
      rolldownOptions: { input: entry },
    },
  })
  if (!("output" in result)) throw new Error("Expected a Vite bundle")
  const bundle = result.output.find((asset) => asset.type === "chunk" && asset.facadeModuleId === "\0" + entry)
  const cssAssets = result.output.flatMap((asset) =>
    asset.type === "asset" && asset.fileName.endsWith(".css") ? [asset] : [])
  styles = new Map(cssAssets.map((asset) => [`/${asset.fileName}`, String(asset.source)]))
  css = cssAssets.map((asset) => String(asset.source)).join("\n")
  if (!bundle || cssAssets.length === 0) throw new Error("Missing fixture JavaScript or CSS")
  scripts = new Map(result.output.flatMap((asset) =>
    asset.type === "chunk" ? [[`/${asset.fileName}`, asset.code]] : []))
  scriptPath = `/${bundle.fileName}`
})

async function open(page: Page, path: string) {
  page.on("pageerror", (error) => console.error(error))
  await page.route("**/*", (route) =>
    route.request().url() === `${fixtureOrigin}${path}`
      ? route.fulfill({ contentType: "text/html", body: `<!doctype html><style>${css}</style><div id="root" class="console-shell"><div id="decoration">Decoration</div></div><script type="module" src="${scriptPath}"></script>` })
      : route.abort(),
  )
  await page.route("**/assets/*.js", (route) => {
    const script = scripts.get(new URL(route.request().url()).pathname)
    return script === undefined ? route.abort() : route.fulfill({
      contentType: "application/javascript",
      body: script,
    })
  })
  await page.route("**/assets/*.css", (route) => {
    const sheet = styles.get(new URL(route.request().url()).pathname)
    return sheet === undefined ? route.abort() : route.fulfill({
      contentType: "text/css",
      body: sheet,
    })
  })
  await page.goto(`${fixtureOrigin}${path}`)
}

async function capture(page: Page, name: string) {
  const dir = process.env.ED4_SCREENSHOTS
  if (dir) await page.screenshot({ path: join(dir, name), animations: "disabled" })
}

async function captureQuizDialog(page: Page, name: string) {
  const dir = process.env.M014_SCREENSHOTS
  if (!dir) return
  const original = page.viewportSize()
  for (const [width, height] of [[1366, 768], [390, 844]]) {
    await page.setViewportSize({ width, height })
    await page.screenshot({ path: join(dir, `${name}-${width}x${height}.png`), animations: "disabled" })
  }
  if (original) await page.setViewportSize(original)
}

const createMenu = (page: Page) => page.locator('[data-testid="quizz-create-btn"] + div > button')
const createFrom = async (page: Page, testId: string) => {
  await createMenu(page).click()
  await page.getByTestId(testId).click()
}

test("empty quiz list opens import help first and returns focus on Escape at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await open(page, "/empty")
  await expect(page.getByText("Noch kein Quiz. Erstelle dein erstes.")).toBeVisible()
  const trigger = createMenu(page)
  await expect(trigger).toHaveAccessibleName("Weitere Möglichkeiten zum Erstellen")
  let pickers = 0
  page.on("filechooser", () => pickers++)
  await trigger.press("Enter")
  await page.getByTestId("quizz-import-btn").press("Enter")
  const dialog = page.getByRole("dialog")
  const choose = dialog.getByRole("button", { name: "Datei wählen" })
  await expect(choose).toBeFocused()
  expect(pickers).toBe(0)
  await expect(trigger).toHaveAttribute("aria-expanded", "false")
  await expect(dialog).toContainText("JSON")
  await expect(dialog).toContainText("CSV")
  await expect(dialog).toContainText("Richtig")
  await expect(dialog.getByRole("textbox")).toHaveCount(0)
  await expect(dialog.locator(".button-primary")).toHaveText("Datei wählen")
  const sample = dialog.getByRole("link", { name: "Beispieldatei" })
  await expect(sample).toContainClass("button-secondary")
  await expect(sample).toBeInViewport({ ratio: 1 })
  await expect(choose).toBeInViewport({ ratio: 1 })
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await capture(page, "import-help-360.png")
  await captureQuizDialog(page, "import")
  const download = page.waitForEvent("download")
  await sample.click()
  expect((await download).suggestedFilename()).toBe("quiz.csv")
  expect(pickers).toBe(0)
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute("aria-expanded", "false")
})

test("quiz import stays open on cancellation and retries unreadable files in place", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await open(page, "/quizzes")
  const trigger = createMenu(page)
  await createFrom(page, "quizz-import-btn")
  const dialog = page.getByRole("dialog")
  const choose = dialog.getByRole("button", { name: "Choose file" })
  await expect(choose).toBeFocused()
  const panel = await dialog.elementHandle()
  const pick = async () => {
    const picker = page.waitForEvent("filechooser")
    await choose.click()
    return picker
  }
  await (await pick()).setFiles([])
  await expect(choose).toBeFocused()
  await (await pick()).setFiles({
    name: "quiz.json", mimeType: "application/json", buffer: Buffer.from([0xff]),
  })
  await expect(dialog.getByRole("alert")).toHaveText("Could not read file")
  await expect(choose).toBeInViewport({ ratio: 1 })
  await (await pick()).setFiles({
    name: "quiz.json", mimeType: "application/json", buffer: Buffer.from("{"),
  })
  await expect(dialog.getByText(/Invalid or incomplete JSON/)).toBeVisible()
  await (await pick()).setFiles({
    name: "quiz.csv", mimeType: "text/csv", buffer: Buffer.from("question,answer1,answer2,correctIndex\nCapital?,Bern,Paris,0"),
  })
  await expect(dialog.getByText("Capital?")).toBeVisible()
  await expect(dialog.getByLabel("Quiz title")).toBeFocused()
  await expect(dialog.getByRole("alert")).toHaveCount(0)
  await expect(dialog.getByText(/Invalid or incomplete JSON/)).toHaveCount(0)
  expect(await panel?.evaluate(node => node.isConnected)).toBe(true)
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()
  await createFrom(page, "quizz-import-btn")
  await expect(choose).toBeFocused()
  await expect(dialog.getByRole("textbox")).toHaveCount(0)
})

test("12 imported questions share one scroll area, with the title and errors beside them", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 600 })
  await open(page, "/teacher")
  await createFrom(page, "quizz-import-btn")
  const dialog = page.getByRole("dialog")
  const picker = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Choose file" }).click()
  await (await picker).setFiles({
    name: "quiz.csv", mimeType: "text/csv",
    buffer: Buffer.from(["question,answer1,answer2,correctIndex",
      ...Array.from({ length: 12 }, (_, i) => `Question ${i + 1}?,Yes,No,0`), ",Yes,No,0", '"Open?,Yes,No,0'].join("\n")),
  })
  await expect(dialog.getByRole("heading", { name: "Import quiz" })).toBeVisible()
  await expect.poll(async () => (await dialog.boundingBox())?.width).toBe(896)
  const questions = dialog.getByRole("listitem").filter({ hasText: /Question \d+\?/ })
  await expect(questions).toHaveCount(12)
  await expect(questions).toHaveText(Array.from({ length: 12 }, (_, i) => `Question ${i + 1}?Yes (Correct) · No`))
  const list = dialog.locator("ol")
  await expect(list).toHaveCount(1)
  await expect(list).toHaveCSS("list-style-type", "decimal")
  const scrollAreas = await dialog.evaluate(panel => [panel, ...panel.querySelectorAll("*")]
    .filter(node => ["auto", "scroll"].includes(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight)
    .length)
  expect(scrollAreas).toBe(1)
  const title = dialog.getByLabel("Quiz title")
  const error = dialog.getByText(/Line 15:/)
  const before = (await title.boundingBox())!
  const errorBefore = (await error.boundingBox())!
  expect((await list.boundingBox())!.x).toBeGreaterThan(before.x + before.width)
  await dialog.getByTestId("quizz-csv-confirm").scrollIntoViewIfNeeded()
  await questions.last().scrollIntoViewIfNeeded()
  await expect(questions.last()).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByTestId("quizz-csv-confirm")).toBeInViewport({ ratio: 1 })
  expect((await title.boundingBox())!.y).toBeCloseTo(before.y, 0)
  expect((await error.boundingBox())!.y).toBeCloseTo(errorBefore.y, 0)

  const tenth = questions.nth(9)
  await expect(tenth).toContainText("Question 10?")
  const markerSpace = await tenth.evaluate((item) => {
    const marker = document.createElement("span")
    marker.textContent = "10. "
    marker.style.whiteSpace = "pre"
    item.append(marker)
    const width = marker.getBoundingClientRect().width
    marker.remove()
    const text = document.createRange()
    text.selectNodeContents(item.firstChild!)
    return text.getBoundingClientRect().left - item.parentElement!.getBoundingClientRect().left - width
  })
  expect(markerSpace).toBeGreaterThanOrEqual(0)
})

test("quiz creation paths fit the header and share an editable import preview", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/quizzes")
  const create = page.getByTestId("quizz-create-btn")
  await expect(create).toBeVisible()
  await capture(page, "quiz-list.png")

  const trigger = createMenu(page)
  const preview = page.getByRole("dialog")
  const choose = preview.getByRole("button", { name: "Choose file" })
  await createFrom(page, "quizz-import-btn")
  await expect(choose).toBeFocused()
  await expect(choose).toBeInViewport({ ratio: 1 })
  await expect(preview.getByRole("link", { name: "Sample file" })).toBeInViewport({ ratio: 1 })
  await expect(preview).toContainText("correctIndex")
  await capture(page, "import-help.png")
  const csv = page.waitForEvent("filechooser")
  await choose.press("Enter")
  await (await csv).setFiles({
    name: "Geography.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("question,answer1,answer2,correctIndex\nFirst?,Yes,No,0\nSecond?,Yes,No,1\nThird?,Yes,No,0\n,Yes,No,0"),
  })
  await expect(preview.getByLabel("Quiz title")).toHaveValue("Geography")
  await capture(page, "import.png")
  await expect(preview.getByText("First?")).toBeVisible()
  await expect(preview.getByText("Second?")).toBeVisible()
  await expect(preview.getByText("Third?")).toBeVisible()
  await expect(preview.getByTestId("import-fix-line-5")).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  const dialogBox = (await preview.boundingBox())!
  expect(dialogBox.x).toBeGreaterThanOrEqual(0)
  expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(390)
  expect(await preview.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  expect(await preview.locator("[data-dialog-body]").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await capture(page, "import-390.png")
  await page.setViewportSize({ width: 1366, height: 768 })
  const sample = preview.getByRole("link", { name: "Sample file" })
  const download = page.waitForEvent("download")
  await sample.click()
  expect((await download).suggestedFilename()).toBe("quiz.csv")
  await preview.getByRole("button", { name: "Cancel" }).click()

  await expect(trigger).toBeFocused()
  await createFrom(page, "quizz-import-btn")
  const json = page.waitForEvent("filechooser")
  await choose.click()
  await (await json).setFiles({
    name: "geography.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      subject: "JSON quiz",
      questions: [{ question: "The JSON question?", type: "choice", answers: ["Yes", "No"], solutions: [0] }],
    })),
  })
  await expect(preview.getByRole("textbox")).toHaveValue("JSON quiz")
  await expect(preview.getByText("The JSON question?")).toBeVisible()
  await capture(page, "import-json.png")
  await preview.getByRole("button", { name: "Cancel" }).click()
  await expect(preview).toBeHidden()

  const secondary = ["template", "import", "ai"].map((name) => page.getByTestId(`quizz-${name}-btn`))
  for (const [width, height] of [[1366, 768], [1536, 864], [375, 667], [390, 844], [440, 956]]) {
    await page.setViewportSize({ width, height })
    await trigger.click()
    for (const button of secondary) {
      await expect(button).toBeVisible()
      await expect(button).toHaveText(/\S/)
      expect((await button.boundingBox())?.width).toBeGreaterThanOrEqual(44)
    }
    await page.keyboard.press("Escape")
    await expect(trigger).toBeFocused()
    await expect(create).toBeVisible()
    const box = (await create.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    await capture(page, `quiz-list-${width}.png`)
  }
})

test("fix_two_rows_and_import_fifteen", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/empty")
  await createFrom(page, "quizz-import-btn")
  const dialog = page.getByRole("dialog")
  const picker = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Datei wählen" }).click()

  const csvRows = [
    "Frage;Antwort 1;Antwort 2;Antwort 3;Antwort 4;Richtig;Zeit",
    "1. Wo liegt Zürich?;Schweiz;Österreich;;;1;20",
    "",
    '"2. Mehrzeilige\nFrage über Grösse?";Klein;Gross;;;2;20',
    "3. Hauptstadt?;Wien;Berlin;Bern;Paris;3;20",
    "4. Fluss durch die Schweiz?;Rhein;Donau;Elbe;Oder;5;20",
    "5. Fünfte Frage?;Ja;Nein;;;1;20",
    "6. Sechste Frage?;Ja;Nein;;;2;20",
    "7. Siebte Frage?;Ja;Nein;;;1;20",
    "8. Achte Frage?;Ja;Nein;;;2;20",
    "9. Neunte Frage?;Ja;Nein;;;1;20",
    "10. Zehnte Frage?;Eins;;;;1;20",
    "11. Elfte Frage?;Ja;Nein;;;2;20",
    "12. Zwölfte Frage?;Ja;Nein;;;1;20",
    "13. Dreizehnte Frage?;Ja;Nein;;;2;20",
    "14. Vierzehnte Frage?;Ja;Nein;;;1;20",
    "15. Berechne \\(\\frac{3}{4}\\)?;5$;\\(\\frac{3}{4}\\);;;2;20",
  ].join("\n")

  await (await picker).setFiles({
    name: "Umlaute.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csvRows, "latin1"),
  })

  await expect(dialog.getByText("2 Zeilen brauchen eine Korrektur")).toBeVisible()
  await expect(dialog.getByText("2 Zeilen werden nicht importiert")).toBeVisible()
  const confirm = dialog.getByTestId("quizz-csv-confirm")
  await expect(confirm).toHaveText("13 Fragen importieren")

  // First rejected row is line 7 (because of blank line + multiline cell) and gets initial focus.
  const firstFix = dialog.getByTestId("import-fix-line-7")
  await expect(firstFix.getByRole("checkbox").first()).toBeFocused()
  await capture(page, "import-fix-1366x768.png")

  // Fix line 7 by checking the third answer (Bern).
  await firstFix.getByRole("checkbox").nth(2).check()
  await expect(firstFix.getByText("Zeile 7 stimmt jetzt")).toBeVisible()
  await expect(dialog.getByText("1 Zeile braucht eine Korrektur")).toBeVisible()
  await expect(dialog.getByText("1 Zeile wird nicht importiert")).toBeVisible()
  await expect(confirm).toHaveText("14 Fragen importieren")

  // Fix line 13 (10th question, missing answer 2).
  const secondFix = dialog.getByTestId("import-fix-line-13")
  await secondFix.getByLabel("Antwort 2", { exact: true }).fill("Zwei")
  await expect(secondFix.getByText("Zeile 13 stimmt jetzt")).toBeVisible()
  await expect(dialog.getByText(/wird nicht importiert|werden nicht importiert/)).toHaveCount(0)
  await expect(confirm).toHaveText("15 Fragen importieren")
  await expect(dialog.locator("ol .katex")).toHaveCount(2)

  // "Andere Datei wählen" asks first; without a new file the corrections stay.
  const otherPicker = page.waitForEvent("filechooser")
  await dialog.getByTestId("quizz-csv-other-file").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Verwerfen" }).click()
  await (await otherPicker).setFiles([])
  await expect(confirm).toHaveText("15 Fragen importieren")

  // Also check narrow 390x844 layout with fixed/open rows.
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  expect(await dialog.locator("[data-dialog-body]").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await capture(page, "import-fix-390x844.png")

  await page.setViewportSize({ width: 1366, height: 768 })
  await confirm.click()
  await expect(dialog).toBeHidden()
  await expect.poll(() =>
    page.evaluate(() => (window as unknown as { __savedQuizzes?: { subject: string; questions: { question: string; solutions?: number[] }[] }[] }).__savedQuizzes),
  ).toHaveLength(1)
  const saved = await page.evaluate(() => (window as unknown as { __savedQuizzes?: { subject: string; questions: { question: string; solutions?: number[] }[] }[] }).__savedQuizzes)
  expect(saved![0]!.questions).toHaveLength(15)
  expect(saved![0]!.questions.map((q) => q.question.slice(0, 3))).toEqual([
    "1. ", "2. ", "3. ", "4. ", "5. ", "6. ", "7. ", "8. ", "9. ", "10.", "11.", "12.", "13.", "14.", "15.",
  ])
  expect(saved![0]!.questions[0]).toMatchObject({
    question: "1. Wo liegt Zürich?",
    answers: ["Schweiz", "Österreich"],
  })
  expect(saved![0]!.questions[1]!.question).toContain("Grösse")
  expect(saved![0]!.questions[3]!.solutions).toEqual([2])
  expect(saved![0]!.questions[9]).toMatchObject({ answers: ["Eins", "Zwei"], solutions: [0] })
})

test("only_row_becomes_valid", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "/empty")
  await createFrom(page, "quizz-import-btn")
  const dialog = page.getByRole("dialog")
  const picker = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Datei wählen" }).click()
  const formula = String.raw`\(\frac{3}{4}\)`
  await (await picker).setFiles({
    name: "Einzel.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`Frage;Antwort 1;Antwort 2;Richtig\nBerechne ${formula};5$;${formula};5`),
  })

  await expect(dialog.getByText("1 Zeile braucht eine Korrektur")).toBeVisible()
  await expect(dialog.getByText("1 Zeile wird nicht importiert")).toBeVisible()
  const confirm = dialog.getByTestId("quizz-csv-confirm")
  await expect(confirm).toHaveText("0 Fragen importieren")
  await expect(confirm).toBeDisabled()
  await expect(dialog.getByLabel("Frage", { exact: true })).toHaveValue(`Berechne ${formula}`)
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  expect(await dialog.locator("[data-dialog-body]").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await capture(page, "import-single-390x844.png")

  await dialog.getByRole("checkbox").nth(1).check()
  await expect(dialog.getByText("Zeile 2 stimmt jetzt")).toBeVisible()
  await expect(confirm).toHaveText("1 Frage importieren")
  await expect(confirm).toBeEnabled()
  await expect(dialog.locator("ol .katex")).toHaveCount(2)

  await confirm.click()
  await expect.poll(() =>
    page.evaluate(() => (window as unknown as { __savedQuizzes?: { questions: { question: string; solutions?: number[] }[] }[] }).__savedQuizzes),
  ).toHaveLength(1)
  const saved = await page.evaluate(() => (window as unknown as { __savedQuizzes?: { questions: { question: string; solutions?: number[] }[] }[] }).__savedQuizzes)
  expect(saved![0]!.questions).toHaveLength(1)
  expect(saved![0]!.questions[0]).toMatchObject({ question: `Berechne ${formula}`, solutions: [1] })
})

test("wide formula in wrong answer fits dialog body at 390x844 and multiline edits keep line breaks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "/empty")
  await createFrom(page, "quizz-import-btn")
  const dialog = page.getByRole("dialog")
  const picker = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Datei wählen" }).click()

  const wideFormula = String.raw`\(\frac{a+b+c+d+e+f+g+h+i+j+k+l+m+n+o+p}{1+2+3+4+5+6+7+8+9+10+11+12+13+14}\)`
  const csv = [
    "Frage;Antwort 1;Antwort 2;Richtig;Zeit",
    `Breit?;Richtig;${wideFormula};1;20`,
    `"Zeile 1\nZeile 2";"Richtig\nA";Nein;1;500`,
  ].join("\n")
  await (await picker).setFiles({
    name: "Breit.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  })

  await expect(dialog.locator("ol .katex")).toHaveCount(1)
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  expect(await dialog.locator("[data-dialog-body]").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)

  const questionBox = dialog.getByLabel("Frage", { exact: true })
  await expect(questionBox).toHaveValue("Zeile 1\nZeile 2")
  await questionBox.focus()
  await page.keyboard.press("Control+End")
  await page.keyboard.type("!")
  const answer1Box = dialog.getByLabel("Antwort 1", { exact: true })
  await expect(answer1Box).toHaveValue("Richtig\nA")
  await answer1Box.focus()
  await page.keyboard.press("Control+End")
  await page.keyboard.type("!")
  await dialog.getByLabel("Zeit", { exact: true }).fill("20")
  await dialog.getByTestId("quizz-csv-confirm").click()

  await expect.poll(() =>
    page.evaluate(() => (window as unknown as { __savedQuizzes?: { questions: { question: string; answers?: string[] }[] }[] }).__savedQuizzes),
  ).toHaveLength(1)
  await expect(dialog).toBeHidden()
  const saved = await page.evaluate(() => (window as unknown as { __savedQuizzes?: { questions: { question: string; answers?: string[] }[] }[] }).__savedQuizzes)
  expect(saved![0]!.questions[1]).toMatchObject({
    question: "Zeile 1\nZeile 2!",
    answers: ["Richtig\nA!", "Nein"],
  })
})

test("unfixable-only CSV stays in preview with skipped message and disabled import", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "/empty")
  await createFrom(page, "quizz-import-btn")
  const dialog = page.getByRole("dialog")
  const picker = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Datei wählen" }).click()
  await (await picker).setFiles({
    name: "Kaputt.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('Frage;Antwort 1;Antwort 2;Richtig\n"Offen?;Ja;Nein;1'),
  })

  await expect(dialog.getByLabel("Titel des Quiz", { exact: true })).toHaveValue("Kaputt")
  await expect(dialog.getByText(/Zeile 2:/)).toBeVisible()
  await expect(dialog.getByText("1 Zeile wird nicht importiert")).toBeVisible()
  const confirm = dialog.getByTestId("quizz-csv-confirm")
  await expect(confirm).toHaveText("0 Fragen importieren")
  await expect(confirm).toBeDisabled()
  expect(await dialog.locator("[data-dialog-body]").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
})

test("choosing an oversized replacement file preserves row corrections", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/empty")
  await createFrom(page, "quizz-import-btn")
  const dialog = page.getByRole("dialog")
  const picker = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Datei wählen" }).click()
  await (await picker).setFiles({
    name: "Start.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Frage;Antwort 1;Antwort 2;Richtig\nLücke?;Ja;Nein;5"),
  })

  await dialog.getByRole("checkbox").nth(1).check()
  await expect(dialog.getByText("Zeile 2 stimmt jetzt")).toBeVisible()

  const otherPicker = page.waitForEvent("filechooser")
  await dialog.getByTestId("quizz-csv-other-file").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Verwerfen" }).click()
  await (await otherPicker).setFiles({
    name: "ZuGross.csv",
    mimeType: "text/csv",
    buffer: Buffer.alloc(256 * 1024 + 10, "x"),
  })

  await expect(dialog.getByRole("alert")).toContainText("zu gross")
  await expect(dialog.getByText("Zeile 2 stimmt jetzt")).toBeVisible()
  await expect(dialog.getByTestId("quizz-csv-confirm")).toHaveText("1 Frage importieren")
})

test("corrections of an import are only thrown away after a question", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/empty")
  await createFrom(page, "quizz-import-btn")
  const dialog = page.getByRole("dialog")
  const picker = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Datei wählen" }).click()
  await (await picker).setFiles({
    name: "Start.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Frage;Antwort 1;Antwort 2;Richtig\nLücke?;Ja;Nein;5"),
  })
  await dialog.getByRole("checkbox").nth(1).check()
  const title = dialog.getByLabel("Titel des Quiz", { exact: true })
  await title.fill("Wasser")

  const question = page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen" })
  const cancel = dialog.getByRole("button", { name: "Abbrechen", exact: true })
  const otherFile = dialog.getByTestId("quizz-csv-other-file")
  let choosers = 0
  page.on("filechooser", () => { choosers += 1 })
  for (const [leave, focus] of [
    [() => page.mouse.click(5, 5), title],
    [() => page.keyboard.press("Escape"), title],
    [() => cancel.click(), cancel],
    [() => otherFile.click(), otherFile],
  ] as const) {
    await title.focus()
    await leave()
    await expect(question).toBeVisible()
    await capture(page, "import-discard-1366x768.png")
    await question.getByRole("button", { name: "Abbrechen" }).click()
    await expect(question).toHaveCount(0)
    await expect(title).toHaveValue("Wasser")
    await expect(dialog.getByText("Zeile 2 stimmt jetzt")).toBeVisible()
    await expect(focus).toBeFocused()
  }
  expect(choosers).toBe(0)

  await page.keyboard.press("Escape")
  await question.getByRole("button", { name: "Verwerfen" }).click()
  await expect(question).toHaveCount(0)
  await expect(dialog).toHaveCount(0)

  // Without changes the window closes at once.
  await createFrom(page, "quizz-import-btn")
  const again = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Datei wählen" }).click()
  await (await again).setFiles({
    name: "Neu.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Frage;Antwort 1;Antwort 2;Richtig\nLücke?;Ja;Nein;5"),
  })
  await expect(title).toHaveValue("Neu")
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(question).toHaveCount(0)
})

test("Quiz ohne updatedAt steht zuletzt und zeigt kein Datum", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-27T12:00:00Z"))
  await open(page, "/quizzes")
  const titles = page.getByTestId(/^quizz-row-/)
  await expect(page.locator("#quizz-sort")).toHaveValue("updated-desc")
  await expect(titles).toHaveText(["History2 questions · edited yesterday", "Geography2 questions"])
  await expect(titles.first().getByTitle(/December 26, 2026, \d+:\d+/)).toBeVisible()
  await page.locator("#quizz-sort").selectOption("name-asc")
  await expect(titles).toHaveText([/Geography/, /History/])
  await page.locator("#quizz-sort").selectOption("updated-desc")
  await expect(titles).toHaveText([/History/, /Geography/])
  await titles.first().press("Enter")
  await expect(titles.first()).toHaveAttribute("aria-pressed", "true")
  await titles.first().press("ArrowRight")
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("destination")).toHaveText("/manager/quizz/two")
})

test("einziger Treffer im Archiv: Knopf statt leerer Seite, ein Klick zeigt die Zeile", async ({ page }) => {
  await open(page, "/teacher")
  await page.getByRole("button", { name: /^More options/ }).last().click()
  await page.getByRole("menuitem", { name: "Archive", exact: true }).click()
  await expect(page.getByRole("tab", { name: /^Archive/ })).toBeVisible()
  const hits = page.getByRole("button", { name: "1 match in the archive" })
  await expect(hits).toHaveCount(0)
  await page.locator("#play-quizz-search").fill("Geography")
  await expect(hits).toBeVisible()
  await expect(page.getByText("No matches", { exact: true })).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 320 })
  await hits.click()
  await expect(page.getByRole("tab", { name: /^Archive/ })).toHaveAttribute("aria-selected", "true")
  await page.getByTestId("quizz-row-one").scrollIntoViewIfNeeded()
  await expect(page.getByTestId("quizz-row-one")).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole("button", { name: "Play", exact: true })).toHaveCount(0)
})

for (const width of [639, 640]) {
  test(`Auswahl bleibt auf der Liste, Bearbeiten öffnet den Editor bei ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 })
    await open(page, "/teacher")
    const row = page.getByTestId("quizz-row-two")
    await row.click()
    await expect(row).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByTestId("destination")).toHaveCount(0)
    await row.press("ArrowRight")
    await page.keyboard.press("Enter")
    if (width < 640) await page.getByTestId("edit").click()
    await expect(page.getByTestId("destination")).toHaveText("/manager/quizz/two")
  })
}

test("deleting a template keeps the picker open with the remaining rows", async ({ page }) => {
  await open(page, "/quizzes")
  await page.route("**/api/templates", (route) => route.fulfill({
    json: ["Places", "History"].map((name) => ({
      id: name, name, category: "custom", description: "", tags: [], questionCount: 2, canUse: true,
    })),
  }))
  await page.route("**/api/templates/Places", (route) => route.fulfill({ status: 204 }))
  await createFrom(page, "quizz-template-btn")
  const row = page.getByTestId("template-row-Places")
  await row.locator('[aria-haspopup="menu"]').click()
  await page.getByTestId("template-delete-Places").click()
  const confirm = page.getByRole("alertdialog")
  await expect(confirm.getByRole("heading")).toHaveText(/\?$/)
  const deleted = page.waitForRequest(request => request.method() === "DELETE")
  await confirm.getByRole("button", { name: "Delete", exact: true }).click()
  expect((await deleted).url()).toContain("/api/templates/Places")
  await expect(confirm).toHaveCount(0)
  await expect(row).toHaveCount(0)
  await expect(page.getByTestId("template-row-History")).toBeVisible()
  await expect(page.locator('[role="dialog"]:focus-within')).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("template-picker")).toHaveCount(0)
})

test("eight templates fit in two columns without scrolling at 1366 × 768", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/quizzes")
  await page.route("**/api/templates", (route) => route.fulfill({
    json: ["custom", "custom", "geografie", "math", "english", "language", "math", "deutsch"].map((category, i) => ({
      id: String(i), name: `Template ${i + 1}`, category, description: "", tags: ["Sample", "Practice"],
      questionCount: i + 1, canUse: true,
    })),
  }))
  await createFrom(page, "quizz-template-btn")
  const dialog = page.getByRole("dialog")
  const rows = dialog.getByTestId(/^template-row-/)
  await expect(rows).toHaveCount(8)
  await expect.poll(async () => (await dialog.boundingBox())?.width).toBe(1152)
  // Staggered entry animations move the rows without changing the grid.
  const bounds = await rows.evaluateAll(items => items.map(item => {
    const { offsetLeft: x, offsetTop: y } = item as HTMLElement
    return { x, y }
  }))
  expect(new Set(bounds.map(({ x }) => x)).size).toBe(2)
  expect(new Set(bounds.map(({ y }) => y)).size).toBe(4)
  for (const row of await rows.all()) {
    await expect(row).toBeInViewport({ ratio: 1 })
    await expect(row).toHaveCSS("border-bottom-width", "1px")
    await expect(row).toHaveCSS("border-top-width", "0px")
    await expect(row).toHaveCSS("border-left-width", "0px")
    await expect(row).toHaveCSS("border-right-width", "0px")
    await expect(row.getByRole("button", { name: "Use", exact: true })).toContainClass("button-secondary")
  }
  await expect(dialog.getByTestId("template-create-btn")).toBeInViewport({ ratio: 1 })
  expect(await dialog.evaluate(panel => [panel, ...panel.querySelectorAll("*")].some(node =>
    ["auto", "scroll"].includes(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight,
  ))).toBe(false)
  await captureQuizDialog(page, "template-picker")
})

test("a new template starts with name and category side by side in a single medium dialog", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/quizzes")
  await page.route("**/api/templates", route => route.fulfill({ json: [] }))
  await createFrom(page, "quizz-template-btn")
  await expect(page.getByTestId("template-create-btn")).toContainClass("button-secondary")
  await page.getByTestId("template-create-btn").click()
  const dialog = page.getByRole("dialog").filter({ has: page.getByTestId("template-meta-form") })
  await expect.poll(async () => (await dialog.boundingBox())?.width).toBe(672)
  await expect(page.locator('[role="dialog"]')).toHaveCount(1)
  const name = dialog.getByLabel(/^Name/)
  const category = dialog.getByLabel("Category")
  const nameBox = (await name.boundingBox())!
  const categoryBox = (await category.boundingBox())!
  expect(categoryBox.x).toBeGreaterThan(nameBox.x + nameBox.width)
  expect(categoryBox.y).toBe(nameBox.y)
  await captureQuizDialog(page, "template-create")
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await category.boundingBox())!.y).toBeGreaterThan((await name.boundingBox())!.y)
  await dialog.getByTestId("template-save-btn").click()
  await expect(dialog.getByRole("alert")).toHaveText("Enter a name.")
  await expect(name).toBeFocused()
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByTestId("template-picker")).toBeVisible()
})

for (const action of ["create", "rename"]) {
  test(`cancelling template ${action} returns to the loaded list without another request`, async ({ page }) => {
    await open(page, "/quizzes")
    let requests = 0
    await page.route("**/api/templates", (route) => {
      requests++
      if (requests > 1) return route.fulfill({ status: 503 })
      return route.fulfill({
        json: ["Places", "History"].map((name) => ({
          id: name, name, category: "custom", description: "", tags: [], questionCount: 2, canUse: true,
        })),
      })
    })
    await createFrom(page, "quizz-template-btn")
    const search = page.getByTestId("template-search")
    await search.fill("Places")
    const row = page.getByTestId("template-row-Places")
    if (action === "create") {
      await page.getByTestId("template-create-btn").click()
    } else {
      await row.locator('[aria-haspopup="menu"]').click()
      await page.getByTestId("template-rename-Places").click()
    }
    const picker = page.getByRole("dialog", { name: "Choose Template" })
    const meta = page.getByRole("dialog").filter({ has: page.getByTestId("template-meta-form") })
    await expect(meta).toBeVisible()
    await expect(picker).toBeHidden()
    await meta.getByRole("button", { name: "Cancel" }).click()
    await expect(meta).toHaveCount(0)
    await expect(picker).toBeVisible()
    await expect(picker.getByText("Could not load templates.")).toBeHidden()
    await expect(search).toHaveValue("Places")
    await expect(row).toBeVisible()
    await expect(page.locator('[role="dialog"]:focus-within')).toHaveCount(1)
    expect(requests).toBe(1)
  })
}

test("template rows open an editable title and the create button posts it once", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/quizzes")
  await page.route("**/api/templates", (route) => route.fulfill({
    json: [{
      id: "places", name: "Places", category: "custom", description: "",
      tags: ["Geography"], questionCount: 2, canUse: true,
    }],
  }))
  const requests: unknown[] = []
  await page.route("**/api/templates/create-from", async (route) => {
    requests.push(route.request().postDataJSON())
    await route.fulfill({ json: { id: "new-quiz" } })
  })
  await createFrom(page, "quizz-template-btn")
  const row = page.getByTestId("template-row-places")
  await expect(row.getByRole("button", { name: "Use", exact: true })).toHaveText(/Use/)
  await expect(page.getByRole("dialog").getByRole("button", { name: "All categories" })).toHaveCount(0)
  await capture(page, "templates.png")
  await row.getByText("Geography", { exact: true }).click()
  const title = page.getByLabel("Quiz title", { exact: true })
  await expect(title).toBeFocused()
  await expect(page.locator('[role="dialog"]')).toHaveCount(1)
  await expect(title).toHaveValue("Places")
  expect(await title.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd])).toEqual([0, 6])
  expect(requests).toEqual([])
  await capture(page, "template-title.png")
  await title.fill("New places quiz")
  await title.press("Enter")
  await expect(page.getByTestId("destination")).toHaveText("/manager/quizz/new-quiz")
  expect(requests).toEqual([{ templateId: "places", subject: "New places quiz" }])
})

test("the AI action shows the whole-quiz generator when a provider is ready", async ({ page }) => {
  await open(page, "/quizzes")
  await createFrom(page, "quizz-ai-btn")
  await expect(page.locator("#ai-quiz-topic")).toBeVisible()
  expect((await page.locator("#ai-quiz-topic").boundingBox())!.y)
    .toBeLessThan((await page.locator("#ai-text-provider").boundingBox())!.y)
  await capture(page, "ki-bereit.png")
})

test("the AI action explains missing setup and moves focus to the provider", async ({ page }) => {
  await open(page, "/no-ai")
  await createFrom(page, "quizz-ai-btn")
  await expect(page.getByText("AI has not been set up for quizzes yet.")).toBeVisible()
  await page.getByRole("button", { name: "Set up AI" }).click()
  await expect(page.locator("#ai-text-provider")).toBeFocused()
  await capture(page, "ki-einrichten.png")
})

test("teachers can open the same generator with a personal provider key", async ({ page }) => {
  await open(page, "/teacher")
  await createFrom(page, "quizz-ai-btn")
  const dialog = page.getByRole("dialog")
  await expect(dialog).toHaveCSS("width", "672px")
  await dialog.locator("#ai-quiz-topic").fill("Zurich")
  await expect(dialog.getByRole("button", { name: /generate quiz/i })).toBeEnabled()
  await page.keyboard.press("Escape")
  await expect(createMenu(page)).toBeFocused()
})

test("a ticked catalog question is inserted from the footer", async ({ page }) => {
  await open(page, "/catalog")
  await page.getByRole("checkbox", { name: /Where is Zurich/ }).check()
  const insert = page.getByRole("button", { name: "Insert 1 question", exact: true })
  await expect(insert).toBeVisible()
  await capture(page, "catalog.png")
  await insert.click()
  await expect(page.getByRole("status")).toHaveText("Where is Zurich?")
})

test("long class names stay inside the options dialog at 820 px and in portrait", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await open(page, "/play")
  const searchBox = (await page.locator("#play-quizz-search").boundingBox())!
  const rowBox = (await page.getByTestId("quizz-row-one").boundingBox())!
  expect(rowBox.x).toBeGreaterThanOrEqual(searchBox.x)
  await page.getByTestId("quizz-row-one").click()
  await page.getByTestId("play-sheet-btn").click()
  await page.getByTestId("play-options-btn").click()
  await page.getByTestId("play-klassen-mode").locator("input[value=on]").locator("..").click()
  const select = page.getByTestId("class-select")
  await select.selectOption("7")
  const panel = page.getByTestId("play-options-panel")
  for (const [width, height] of [[820, 1180], [375, 667], [390, 844], [440, 956]]) {
    await page.setViewportSize({ width, height })
    const dialogBox = (await panel.boundingBox())!
    const selectBox = (await select.boundingBox())!
    expect(selectBox.x + selectBox.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width)
  }
})

test("explains why a quiz with assignments cannot be deleted", async ({ page }) => {
  await open(page, "/quizzes")
  await page.getByRole("button", { name: /^More options/ }).first().click()
  await page.getByRole("menuitem", { name: "Delete quiz" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
  const message = page.getByText(`${errors.assignments.hasAssignments} · History`, { exact: true })
  await expect(message).toBeVisible()
  await expect(page.getByText("History", { exact: true })).toBeVisible()
  for (const [width, height] of [[390, 844], [1366, 768]]) {
    await page.setViewportSize({ width, height })
    await expect(message).toBeInViewport({ ratio: 1 })
    await capture(page, `quiz-assignments-${width}.png`)
  }
})

test.describe("quiz cleanup", () => {
  test.use({ baseURL: fixtureOrigin })

  test("confirms the German delete question and removes only the matching quiz", async ({ page }) => {
    await open(page, quizListPath)
    await cleanQuizzes(page, "Geography")
    await page.getByRole("textbox", { name: "Quiz suchen", exact: true }).clear()
    await expect(editQuiz(page, "Geography")).toHaveCount(0)
    await expect(editQuiz(page, "History")).toBeVisible()
  })
})

for (const action of ["Duplicate", "Archive", "Delete"]) {
  test(`the quiz list has keyboard focus after ${action.toLowerCase()}`, async ({ page }) => {
    await open(page, "/quizzes")
    const menu = page.getByRole("button", { name: "More options · Geography", exact: true })
    await menu.press("Enter")
    await page.getByRole("menuitem", { name: action === "Delete" ? "Delete quiz" : action === "Duplicate" ? "Duplicate “Geography”" : action, exact: true }).press("Enter")
    let dangerButton = false
    if (action !== "Archive") {
      const confirm = page.getByRole("alertdialog").getByRole("button", { name: action, exact: true })
      dangerButton = (await confirm.getAttribute("class"))?.split(" ").includes("bg-button-danger") ?? false
      await confirm.press("Enter")
    }
    if (action === "Duplicate") await expect(page.getByText("Geography copy", { exact: true })).toBeVisible()
    else await expect(page.getByText("Geography", { exact: true })).toBeHidden()

    if (action === "Duplicate") {
      expect(dangerButton).toBe(false)
      await expect(menu).toBeFocused()
    } else await expect(page.getByTestId("quizz-row-two")).toBeFocused()
  })
}

for (const format of ["sheets", "summary"]) {
  test(`credentials print as ${format} without the app backdrop or an extra page`, async ({ page }) => {
    await open(page, "/print")
    await page.evaluate(() => {
      window.print = () => { document.documentElement.dataset.printRequested = "true" }
    })
    await page.getByTestId(`print-format-${format}`).check()
    await page.getByRole("button", { name: "Print credentials" }).click()
    await expect(page.locator("html")).toHaveAttribute("data-print-requested", "true")
    await page.emulateMedia({ media: "print" })
    await expect(page.locator("#root")).toBeHidden()
    const printed = page.locator(format === "sheets" ? ".print-sheet" : ".print-summary")
    await expect(printed).toHaveCount(format === "sheets" ? 2 : 1)
    await expect(printed.first()).toBeVisible()
    const pdf = await page.pdf({ preferCSSPageSize: true })
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(format === "sheets" ? 2 : 1)
    await page.evaluate(() => { window.dispatchEvent(new Event("afterprint")) })
    await expect(printed.first()).toBeHidden()
  })
}
