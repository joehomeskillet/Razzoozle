import { mkdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

import { assignmentCreateRequestValidator } from "../../../../common/src/validators/assignment"

const WEB_ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const SHOTS = process.env.R9W2_SHOTS_DIR
const ORIGIN = "https://quiz.example.test"
const examples = JSON.parse(await readFile(new URL("../../../../common/src/contracts/assignment-examples.json", import.meta.url), "utf8")) as typeof import("../../../../common/src/contracts/assignment-examples.json")
const summary = examples.create.success[0].body
const LONG_CLASS = "Sekundarschule Musterhausen, Klasse 1b, Mathematik Niveau A"
const entry = "assignment-dialogs-fixture"
const files = new Map<string, { contentType: string; body: string | Buffer }>()

test.use({ locale: "de-CH", timezoneId: "Europe/Zurich" })

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const bundle = await build({
    root: WEB_ROOT,
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(new URL("../../../../common/src", import.meta.url)),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry) return `\0${id}`
          if (id.endsWith("/contexts/socket-context")) return "\0assignment-test-socket"
          if (id.endsWith("/contexts/config-context")) return "\0assignment-test-config"
        },
        load(id) {
          if (id === "\0assignment-test-socket") return `
            import { useEffect } from "react"
            import { EVENTS } from "@razzoozle/common/constants"
            const classroom = { id: ${summary.classId}, name: location.search.includes("long") ? ${JSON.stringify(LONG_CLASS)} : ${JSON.stringify(summary.className)}, active: true }
            const empty = { id: 12, name: "Klasse ohne aktive Kinder", active: true }
            const students = [
              { id: 1, displayName: "Mia Keller", active: true, classes: [classroom] },
              { id: 2, displayName: "Mia Keller", active: true, classes: [classroom] },
              { id: 3, displayName: "Ada Keller", active: false, classes: [empty] },
            ]
            const listeners = new Map()
            const socket = { connected: true, on(event, handler) {
              if (!listeners.has(event)) listeners.set(event, new Set())
              listeners.get(event).add(handler)
            }, emit(event, id) {
              const response = {
                [EVENTS.CLASS.LIST]: [EVENTS.CLASS.DATA, [classroom, empty]],
                [EVENTS.CLASS.LIST_ALL_STUDENTS]: [EVENTS.CLASS.ALL_STUDENTS_DATA, { students }],
                [EVENTS.QUIZZ.GET]: [EVENTS.QUIZZ.DATA, { id, questions: [
                  { question: "Was ist ½ + ¼?", type: "choice" },
                  { question: "Wie sicher fühlst du dich?", type: "poll" },
                ].filter(question => !location.search.includes("unscored") || question.type === "poll") }],
              }[event]
              if (response) queueMicrotask(() => listeners.get(response[0])?.forEach(handler => handler(response[1])))
            } }
            export const useSocket = () => ({ socket, isConnected: true })
            export const useEvent = (event, handler) => useEffect(() => {
              socket.on(event, handler)
              return () => listeners.get(event).delete(handler)
            }, [event, handler])
          `
          if (id === "\0assignment-test-config") return `
            const config = {
              quizz: [{ id: ${JSON.stringify(summary.quizzId)}, subject: ${JSON.stringify(summary.quizSubject)}, questionCount: 2 }],
              klassenEnabled: true,
            }
            export const useConfig = () => config
          `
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
            import manager from "/src/locales/de/manager.json"
            import errors from "/src/locales/de/errors.json"
            import ConfigSelectQuizz from "/src/features/manager/components/configurations/ConfigSelectQuizz"
            import { ActionFooterHostProvider, ActionFooterHostSlot } from "/src/features/manager/contexts/action-footer-host-context"
            const i18n = createInstance()
            await i18n.init({ lng: "de", resources: { de: { common, manager, errors } }, ns: ["common", "manager", "errors"] })
            const rootRoute = createRootRoute()
            const router = createRouter({
              routeTree: rootRoute.addChildren([
                createRoute({ getParentRoute: () => rootRoute, path: "/manager/config/$tab", component: ConfigSelectQuizz }),
              ]),
              history: createMemoryHistory({ initialEntries: ["/manager/config/play"] }),
            })
            createRoot(document.getElementById("root")).render(createElement(
              I18nextProvider, { i18n }, createElement(
                ActionFooterHostProvider, { activeKey: "play", footerPolicy: "optional", variant: "compact" },
                createElement("main", { className: "flex flex-1 flex-col p-4" }, createElement(RouterProvider, { router })),
                createElement(ActionFooterHostSlot),
              ),
            ))
          `
        },
      },
    ],
    build: {
      write: false,
      target: ["chrome100", "ios16"],
      cssCodeSplit: false,
      rolldownOptions: { input: entry },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected one in-memory layout build")
  const tags: string[] = []
  for (const file of bundle.output) {
    const js = file.fileName.endsWith(".js")
    const css = file.fileName.endsWith(".css")
    if (file.type === "chunk" && file.isEntry) tags.push(`<script type="module" src="/${file.fileName}"></script>`)
    if (css) tags.push(`<link rel="stylesheet" href="/${file.fileName}">`)
    const source = file.type === "chunk" ? file.code : file.source
    files.set(`/${file.fileName}`, {
      contentType: js ? "text/javascript" : css ? "text/css" : "application/octet-stream",
      body: typeof source === "string" ? source : Buffer.from(source),
    })
  }
  files.set("/", {
    contentType: "text/html",
    body: `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width">${tags.join("")}</head><body><div id="root" class="console-shell flex min-h-dvh flex-col bg-surface-2"></div></body></html>`,
  })
  if (SHOTS) await mkdir(SHOTS, { recursive: true })
})

const loadPlay = async (page: Page, query = "") => {
  await page.clock.setFixedTime(new Date("2027-01-11T11:00:00Z"))
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) return route.abort()
    return route.fulfill(files.get(url.pathname) ?? { status: 404 })
  })
  await page.goto(ORIGIN + "/" + query)
}

const selectQuiz = async (page: Page) => {
  await page.getByTestId(`quizz-row-${summary.quizzId}`).click()
  if (await page.getByTestId("play-sheet-btn").isVisible()) await page.getByTestId("play-sheet-btn").click()
}

const openCreate = async (page: Page) => {
  if (!await page.getByTestId("play-assignment-btn").isVisible()) await selectQuiz(page)
  await page.getByTestId("play-assignment-btn").click()
  const dialog = page.getByRole("dialog", { name: "Als Auftrag austeilen" })
  await expect(dialog.getByLabel("Klasse", { exact: true })).toHaveValue("")
  await expect(dialog.getByRole("button", { name: "Auftrag erstellen" })).toBeEnabled()
  return dialog
}

test("validates inline fields and reports duplicate names and unscored questions", async ({ page }) => {
  await loadPlay(page)
  const dialog = await openCreate(page)
  const submit = dialog.getByRole("button", { name: "Auftrag erstellen" })
  const classroom = dialog.getByLabel("Klasse", { exact: true })
  const date = dialog.getByLabel("Datum", { exact: true })
  const time = dialog.getByLabel("Uhrzeit", { exact: true })
  await expect(date).toHaveValue("2027-01-18")
  await expect(time).toHaveValue("18:00")
  await expect(dialog.getByLabel("Versuche je Person")).toHaveValue("1")
  await expect(dialog.getByRole("switch")).toBeChecked()
  await expect(dialog.getByText("1 Frage ohne Bewertung zählt nicht zur Punktzahl.")).toBeVisible()
  await expect(dialog.getByText("Wie sicher fühlst du dich?")).toBeVisible()

  await submit.click()
  await expect(classroom).toHaveAccessibleDescription("Wähle eine Klasse.")
  await classroom.selectOption("12")
  await submit.click()
  await expect(classroom).toHaveAccessibleDescription("In dieser Klasse ist noch keine Person.")
  await classroom.selectOption(String(summary.classId))
  await expect(dialog.getByText("Zwei Lernende heissen gleich: Mia Keller.")).toBeVisible()

  await date.fill("2027-01-10")
  await submit.click()
  await expect(date).toHaveAccessibleDescription("Die Frist muss in der Zukunft liegen.")
  await date.fill("2027-03-28")
  await time.fill("02:30")
  await submit.click()
  await expect(time).toHaveAccessibleDescription("Diese Uhrzeit gibt es an diesem Tag nicht.")
})

test("creates an unscored quiz with optional settings and displays a server field error", async ({ page }) => {
  await loadPlay(page, "?unscored")
  const dialog = await openCreate(page)
  await expect(dialog.getByText(/Dieses Quiz hat keine bewerteten Fragen/)).toBeVisible()
  await dialog.getByLabel("Klasse", { exact: true }).selectOption(String(summary.classId))
  await dialog.getByRole("radio", { name: "Keine Frist" }).check()
  await expect(dialog.getByText(/sobald du den Auftrag schliesst/)).toBeVisible()
  await dialog.getByRole("switch").click()
  await expect(dialog.getByText(/sehen die Lösungen nie/)).toBeVisible()
  await dialog.getByLabel("Versuche je Person").selectOption("")
  let requests = 0
  await page.route("**/api/assignment", async (route) => {
    const body = assignmentCreateRequestValidator.parse(route.request().postDataJSON())
    expect(body).toEqual({ ...examples.create.request.body, id: expect.stringMatching(/^[0-9a-f]{32}$/), deadline: null, maxAttempts: null, showSolutions: false })
    const refusal = examples.create.errors.find((error) => error.code === "class_inactive")!
    if (++requests === 1) return route.fulfill({ status: refusal.status, json: refusal.body })
    return route.fulfill({ json: { ...summary, id: body.id, deadline: null, maxAttempts: null, showSolutions: false, maxScore: 0 } })
  })
  const submit = dialog.getByRole("button", { name: "Auftrag erstellen" })
  await submit.click()
  await expect(dialog.getByLabel("Klasse", { exact: true })).toHaveAccessibleDescription("Diese Klasse ist deaktiviert.")
  await submit.click()
  await expect(page.getByRole("dialog", { name: "Auftrag austeilen" }).getByText("Keine Abgabefrist")).toBeVisible()
})

for (const [width, height] of [[390, 844], [1366, 768]]) {
  test(`shows five actions and prints the handout at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (text: string) => { document.body.dataset.copied = text } },
      })
      window.print = () => { document.body.dataset.printCalled = "true" }
    })
    await loadPlay(page)
    const footer = page.getByTestId("console-action-footer-host")
    await expect(page.getByTestId("play-assignment-btn")).toHaveCount(0)
    await selectQuiz(page)
    for (const id of ["play-copy-btn", "play-copy-study-btn", "play-assignment-btn", "play-options-btn", "quizz-start-btn"]) {
      const button = page.getByTestId(id)
      await expect(button).toHaveCount(1)
      const box = (await button.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.width).toBeGreaterThanOrEqual(44)
    }
    await expect(page.getByTestId("quizz-start-btn")).toBeVisible()
    await expect(page.getByTestId("play-assignment-btn")).toBeEnabled()

    const dialog = await openCreate(page)
    await dialog.getByLabel("Klasse", { exact: true }).selectOption(String(summary.classId))
    await expect(dialog.getByText(/Mia Keller/)).toBeVisible()
    await expect(dialog).toHaveCSS("opacity", "1")
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `create-${width}x${height}.png`) })

    await page.route("**/api/assignment", async (route) => {
      const body = assignmentCreateRequestValidator.parse(route.request().postDataJSON())
      return route.fulfill({ json: { ...summary, id: body.id, deadline: body.deadline, maxAttempts: body.maxAttempts } })
    })
    await dialog.getByRole("button", { name: "Auftrag erstellen" }).click()
    const share = page.getByRole("dialog", { name: "Auftrag austeilen" })
    const qr = share.getByRole("img", { name: "QR-Code" }).locator("svg")
    await expect(qr).toBeVisible()
    await expect(qr.locator("clipPath").first()).toBeAttached()
    await expect(page.locator("svg:has(clipPath)")).toHaveCount(1)
    await expect(share).toHaveCSS("opacity", "1")
    const link = await share.getByText(new RegExp(`^${ORIGIN}/quizz/${summary.quizzId}/assignment/[0-9a-f]{32}$`)).textContent()
    await expect(share.getByText(/Wer ihn hat, sieht die Namen der Lernenden/)).toBeVisible()
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `share-${width}x${height}.png`) })

    await share.getByRole("button", { name: "Link kopieren" }).click()
    await expect(page.locator("body")).toHaveAttribute("data-copied", link!)
    await share.getByRole("button", { name: "Drucken" }).click()
    await expect(page.locator("body")).toHaveAttribute("data-print-called", "true")
    await page.emulateMedia({ media: "print" })
    const print = page.getByTestId("assignment-print")
    await expect(print).toBeVisible()
    await expect(print).toContainText("Bruchrechnen 1 · Klasse 4b")
    await expect(print).toContainText("Abgabe bis Montag")
    await expect(print).toContainText(link!)
    await expect(print.locator("svg")).toBeVisible()
    await expect(print).not.toContainText(/Mia Keller|PIN/)
    await expect(page.getByText(/Wer ihn hat, sieht die Namen der Lernenden/)).toBeHidden()
    await expect(page.getByRole("button", { name: "Drucken" })).toBeHidden()
    await expect(footer).toBeHidden()
    await page.emulateMedia({ media: "screen" })
    await share.getByRole("button", { name: "Fertig" }).click()
    await expect(share).toBeHidden()
    const trigger = page.getByTestId("play-assignment-btn")
    await expect(await trigger.count() ? trigger : page.getByTestId("play-sheet-btn")).toBeFocused()
  })
}

for (const width of [390, 700, 1366]) {
  test(`selects fill the window and a long class name cuts nothing off at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 })
    await loadPlay(page, "?long")
    const dialog = await openCreate(page)
    const classroom = dialog.getByLabel("Klasse", { exact: true })
    await classroom.selectOption({ label: LONG_CLASS })
    await expect(dialog).toHaveCSS("opacity", "1")
    for (const field of [classroom, dialog.getByLabel("Versuche je Person")]) {
      const [own, column] = await field.evaluate((node) => [node, node.parentElement!].map((el) => el.getBoundingClientRect().width))
      expect.soft(own).toBe(column)
    }
    expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
  })
}

test("waits for the QR code and prints the address once without it", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => { document.body.dataset.printCalled = "true" }
  })
  await loadPlay(page)
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route("**/*qr-code-styling*", async (route) => {
    await held
    await route.abort()
  })
  await selectQuiz(page)
  const dialog = await openCreate(page)
  await dialog.getByLabel("Klasse", { exact: true }).selectOption(String(summary.classId))
  await page.route("**/api/assignment", (route) => {
    const body = assignmentCreateRequestValidator.parse(route.request().postDataJSON())
    return route.fulfill({ json: { ...summary, id: body.id, deadline: body.deadline, maxAttempts: body.maxAttempts } })
  })
  await dialog.getByRole("button", { name: "Auftrag erstellen" }).click()

  const share = page.getByRole("dialog", { name: "Auftrag austeilen" })
  const print = share.getByRole("button", { name: "Drucken" })
  await expect(print).toHaveAttribute("aria-disabled", "true")
  await print.click({ force: true })
  await expect(page.locator("body")).not.toHaveAttribute("data-print-called", "true")

  release()
  await expect(print).toHaveAttribute("aria-disabled", "false")
  await print.click()
  await expect(page.locator("body")).toHaveAttribute("data-print-called", "true")
  await page.emulateMedia({ media: "print" })
  const address = page.getByTestId("assignment-print").getByText(new RegExp(`^${ORIGIN}/quizz/`))
  await expect(address.filter({ visible: true })).toHaveCount(1)
})
