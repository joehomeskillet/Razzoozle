import tailwindcss from "@tailwindcss/vite"
import { expect, test, type Page } from "@playwright/test"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "vite"
import errors from "../../locales/en/errors.json" with { type: "json" }

let scripts: Map<string, string>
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
          import ConfigManageQuizz from "@razzoozle/web/features/manager/components/configurations/quizzes/ConfigManageQuizz"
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
          const base = { quizz: location.pathname === "/empty" ? [] : [quiz, second], results: [], submissions: [], klassenEnabled: true }
          const listeners = new Map()
          const reply = (event, data) => {
            for (const callback of listeners.get(event) ?? []) callback(data)
          }
          const socket = {
            connected: true,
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
            const path = useRouterState({ select: state => state.location.pathname })
            const [picked, setPicked] = useState(null)
            let view = el(ConfigManageQuizz)
            if (path === "/print") view = el(PrintCredentialsDialog, { open: true, onOpenChange() {}, students, classes: [classroom] })
            if (path === "/play") view = el(ConfigSelectQuizz)
            if (path === "/manager/config/ai") view = el(ConfigAI)
            if (path.startsWith("/manager/quizz/") || path === "/manager/config/profile") {
              view = el("output", { "data-testid": "destination" }, path)
            }
            if (path === "/catalog") view = picked
              ? el("output", null, picked.question)
              : el(CatalogPickerModal, { open: true, onClose() {}, onPick: setPicked })
            return el(ConfigProvider, { data: config },
              el(ActionFooterHostProvider, { variant: "compact" }, view, el(ActionFooterHostSlot)))
          }
          await i18n.changeLanguage(location.pathname === "/empty" ? "de" : "en")
          await i18n.loadNamespaces(["errors", "game"])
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
  const styles = result.output.flatMap((asset) =>
    asset.type === "asset" && asset.fileName.endsWith(".css") ? [String(asset.source)] : [])
  if (!bundle || styles.length === 0) throw new Error("Missing fixture JavaScript or CSS")
  scripts = new Map(result.output.flatMap((asset) =>
    asset.type === "chunk" ? [[`/${asset.fileName}`, asset.code]] : []))
  scriptPath = `/${bundle.fileName}`
  css = styles.join("\n")
})

async function open(page: Page, path: string) {
  page.on("pageerror", (error) => console.error(error))
  await page.route("**/*", (route) =>
    route.request().url() === `https://te7-fixture.invalid${path}`
      ? route.fulfill({ contentType: "text/html", body: '<div id="root" class="console-shell"><div id="decoration">Decoration</div></div>' })
      : route.abort(),
  )
  await page.route("**/assets/*.js", (route) => {
    const script = scripts.get(new URL(route.request().url()).pathname)
    return script === undefined ? route.abort() : route.fulfill({
      contentType: "application/javascript",
      body: script,
    })
  })
  await page.goto(`https://te7-fixture.invalid${path}`)
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", url: scriptPath })
}

async function capture(page: Page, name: string) {
  const dir = process.env.ED4_SCREENSHOTS
  if (dir) await page.screenshot({ path: join(dir, name), animations: "disabled" })
}

test("empty quiz list opens import help first and returns focus on Escape at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await open(page, "/empty")
  await expect(page.getByText("Noch kein Quiz erstellt")).toBeVisible()
  const trigger = page.getByTestId("quizz-import-btn")
  await expect(trigger).toHaveAccessibleName("Importieren")
  let pickers = 0
  page.on("filechooser", () => pickers++)
  await trigger.press("Enter")
  const dialog = page.getByRole("dialog")
  const choose = dialog.getByRole("button", { name: "Datei wählen" })
  await expect(choose).toBeFocused()
  expect(pickers).toBe(0)
  await expect(trigger).toHaveAttribute("aria-expanded", "true")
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
  const trigger = page.getByTestId("quizz-import-btn")
  await trigger.click()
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
  await expect(dialog.getByRole("textbox")).toBeFocused()
  await expect(dialog.getByRole("alert")).toHaveCount(0)
  await expect(dialog.getByText(/Invalid or incomplete JSON/)).toHaveCount(0)
  expect(await panel?.evaluate(node => node.isConnected)).toBe(true)
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(choose).toBeFocused()
  await expect(dialog.getByRole("textbox")).toHaveCount(0)
})

test("expanded import preview leaves room for double-digit question numbers", async ({ page }) => {
  await open(page, "/quizzes")
  await page.getByTestId("quizz-import-btn").click()
  const dialog = page.getByRole("dialog")
  const picker = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Choose file" }).click()
  await (await picker).setFiles({
    name: "quiz.csv", mimeType: "text/csv",
    buffer: Buffer.from(["question,answer1,answer2,correctIndex",
      ...Array.from({ length: 12 }, (_, i) => `Question ${i + 1}?,Yes,No,0`)].join("\n")),
  })
  await dialog.locator("summary").click()
  const tenth = dialog.locator("details ol > li").nth(7)
  await tenth.scrollIntoViewIfNeeded()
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

test("quiz creation paths fit the footer and share an editable import preview", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "/quizzes")
  const create = page.getByTestId("quizz-create-btn")
  await expect(create).toBeVisible()
  await capture(page, "quiz-list.png")

  const trigger = page.getByTestId("quizz-import-btn")
  const preview = page.getByRole("dialog")
  const choose = preview.getByRole("button", { name: "Choose file" })
  await trigger.click()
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
  await expect(preview.getByRole("textbox")).toHaveValue("Geography")
  await capture(page, "import.png")
  await expect(preview.getByText("First?")).toBeVisible()
  await expect(preview.getByText("Second?")).toBeVisible()
  await expect(preview.getByText("Third?")).toBeHidden()
  await expect(preview.getByText(/Line 5:/)).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  const dialogBox = (await preview.boundingBox())!
  expect(dialogBox.x).toBeGreaterThanOrEqual(0)
  expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(390)
  await capture(page, "import-390.png")
  await page.setViewportSize({ width: 1366, height: 768 })
  const sample = preview.getByRole("link", { name: "Sample file" })
  const download = page.waitForEvent("download")
  await sample.click()
  expect((await download).suggestedFilename()).toBe("quiz.csv")
  await preview.locator("summary").click()
  await expect(preview.getByText("Third?")).toBeVisible()
  await preview.getByRole("button", { name: "Cancel" }).click()

  await expect(trigger).toBeFocused()
  await trigger.click()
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
  for (const button of secondary) await expect(button.locator("[data-footer-label]")).toBeVisible()
  await page.setViewportSize({ width: 1536, height: 864 })
  for (const button of secondary) await expect(button.locator("[data-footer-label]")).toBeVisible()
  await capture(page, "quiz-list-1536.png")
  for (const [width, height] of [[375, 667], [390, 844], [440, 956]]) {
    await page.setViewportSize({ width, height })
    for (const button of secondary) {
      await expect(button.locator("[data-footer-label]")).toBeHidden()
      expect((await button.boundingBox())?.width).toBeGreaterThanOrEqual(44)
    }
    await expect(create.locator("[data-footer-label]")).toBeVisible()
    const box = (await create.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    await capture(page, `quiz-list-${width}.png`)
  }
})

test("last edited sorts dated quizzes first while the default stays A–Z", async ({ page }) => {
  await open(page, "/quizzes")
  const titles = page.getByRole("region", { name: "Quiz", exact: true })
    .getByRole("button", { name: /^(Geography|History)$/ })
  await expect(titles).toHaveText([/Geography/, /History/])
  await page.locator("#quizz-sort").selectOption("updated-desc")
  await expect(titles).toHaveText([/History/, /Geography/])
  await titles.first().press("Enter")
  await expect(page.getByTestId("destination")).toHaveText("/manager/quizz/two")
})

test("deleting a template keeps the picker open with the remaining rows", async ({ page }) => {
  await open(page, "/quizzes")
  await page.route("**/api/templates", (route) => route.fulfill({
    json: ["Places", "History"].map((name) => ({
      id: name, name, category: "custom", description: "", tags: [], questionCount: 2, canUse: true,
    })),
  }))
  await page.route("**/api/templates/Places", (route) => route.fulfill({ status: 204 }))
  await page.getByTestId("quizz-template-btn").click()
  const row = page.getByTestId("template-row-Places")
  await row.locator('[aria-haspopup="menu"]').click()
  await page.getByTestId("template-delete-Places").click()
  const confirm = page.getByRole("alertdialog")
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
  await page.getByTestId("quizz-template-btn").click()
  const row = page.getByTestId("template-row-places")
  await expect(row.getByRole("button", { name: "Use", exact: true })).toHaveText(/Use/)
  await expect(page.getByRole("dialog").getByRole("button", { name: "All categories" })).toHaveCount(0)
  await capture(page, "templates.png")
  await row.getByText("Geography", { exact: true }).click()
  const title = page.getByLabel("Quiz title", { exact: true })
  await expect(title).toBeFocused()
  await expect(title).toHaveValue("Places")
  expect(requests).toEqual([])
  await capture(page, "template-title.png")
  await title.fill("New places quiz")
  await title.press("Enter")
  await expect(page.getByTestId("destination")).toHaveText("/manager/quizz/new-quiz")
  expect(requests).toEqual([{ templateId: "places", subject: "New places quiz" }])
})

test("the AI action shows the whole-quiz generator when a provider is ready", async ({ page }) => {
  await open(page, "/quizzes")
  await page.getByTestId("quizz-ai-btn").click()
  await expect(page.locator("#ai-quiz-topic")).toBeVisible()
  expect((await page.locator("#ai-quiz-topic").boundingBox())!.y)
    .toBeLessThan((await page.locator("#ai-text-provider").boundingBox())!.y)
  await capture(page, "ki-bereit.png")
})

test("the AI action explains missing setup and moves focus to the provider", async ({ page }) => {
  await open(page, "/no-ai")
  await page.getByTestId("quizz-ai-btn").click()
  await expect(page.getByText("AI has not been set up for quizzes yet.")).toBeVisible()
  await page.getByRole("button", { name: "Set up AI" }).click()
  await expect(page.locator("#ai-text-provider")).toBeFocused()
  await capture(page, "ki-einrichten.png")
})

test("teachers can open the same generator with a personal provider key", async ({ page }) => {
  await open(page, "/teacher")
  await page.getByTestId("quizz-ai-btn").click()
  const dialog = page.getByRole("dialog")
  await dialog.locator("#ai-quiz-topic").fill("Zurich")
  await expect(dialog.getByRole("button", { name: /generate quiz/i })).toBeEnabled()
})

test("catalog rows have a short insert action", async ({ page }) => {
  await open(page, "/catalog")
  const insert = page.getByRole("button", { name: "Insert", exact: true })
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
  expect(Math.abs(rowBox.x - searchBox.x)).toBeLessThanOrEqual(1)
  await page.getByTestId("quizz-row-one").click()
  await page.getByTestId("play-options-btn").click()
  await page.getByTestId("play-klassen-mode").locator("input[value=on]").check()
  const select = page.getByTestId("class-select")
  await select.selectOption("7")
  const panel = page.getByRole("dialog")
  for (const [width, height] of [[820, 1180], [375, 667], [390, 844], [440, 956]]) {
    await page.setViewportSize({ width, height })
    const dialogBox = (await panel.boundingBox())!
    const selectBox = (await select.boundingBox())!
    expect(selectBox.x + selectBox.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width)
  }
})

test("explains why a quiz with assignments cannot be deleted", async ({ page }) => {
  await open(page, "/quizzes")
  await page.getByRole("button", { name: "More options" }).last().click()
  await page.getByRole("menuitem", { name: "Delete quiz" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
  const message = page.getByText(errors.assignments.hasAssignments, { exact: true })
  await expect(message).toBeVisible()
  await expect(page.getByText("History", { exact: true })).toBeVisible()
  for (const [width, height] of [[390, 844], [1366, 768]]) {
    await page.setViewportSize({ width, height })
    await expect(message).toBeInViewport({ ratio: 1 })
    await capture(page, `quiz-assignments-${width}.png`)
  }
})

for (const action of ["Duplicate", "Archive", "Delete"]) {
  test(`the quiz list has keyboard focus after ${action.toLowerCase()}`, async ({ page }) => {
    await open(page, "/quizzes")
    if (action === "Duplicate") {
      await page.getByRole("button", { name: "Duplicate “Geography”" }).press("Enter")
    } else {
      await page.getByRole("button", { name: "More options" }).first().press("Enter")
      await page.getByRole("menuitem", { name: action === "Delete" ? "Delete quiz" : action, exact: true }).press("Enter")
    }
    let dangerButton = false
    if (action !== "Archive") {
      const confirm = page.getByRole("alertdialog").getByRole("button", { name: action, exact: true })
      dangerButton = (await confirm.getAttribute("class"))?.split(" ").includes("bg-button-danger") ?? false
      await confirm.press("Enter")
    }
    if (action === "Duplicate") await expect(page.getByText("Geography copy", { exact: true })).toBeVisible()
    else await expect(page.getByText("Geography", { exact: true })).toBeHidden()

    await expect(page.getByRole("region", { name: "Quiz", exact: true })).toBeFocused()
    if (action === "Duplicate") expect(dangerButton).toBe(false)
    await page.keyboard.press("Tab")
    await expect(page.getByRole("region", { name: "Quiz", exact: true }).locator(":focus")).toHaveCount(1)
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
