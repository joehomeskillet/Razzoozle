// Submission decisions use the test server. The start-options and template
// cases below use an in-memory console fixture.
// Set DP16_SHOTS_DIR to keep the screenshots.
import { expect, test, type Browser, type Page, type Route } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { button, chooseType, cleanCatalog, cleanQuizzes, fillChoice, login, newQuiz, openSavedQuiz, saveQuiz, searchCatalog } from "./helpers/editor"

const origin = "https://console-fixture.invalid"
const phone = { width: 375, height: 667 }
const largePhone = { width: 390, height: 844 }
const maxPhone = { width: 440, height: 956 }
const tablet = { width: 820, height: 1180 }
const desktop = { width: 1366, height: 768 }
// These need a worker of their own, so they stand outside the groups. The run signs in.
test.use({ trace: "off", screenshot: "off", video: "off" })
const web = fileURLToPath(new URL("../packages/web/", import.meta.url))
const entry = fileURLToPath(new URL("./fixtures/console-harness.tsx", import.meta.url))
let html = ""
let script = ""

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const fromWeb = (path: string) => import(new URL(`../packages/web/node_modules/${path}`, import.meta.url).href)
  const { build } = await fromWeb("vite/dist/node/index.js")
  const { default: tailwind } = await fromWeb("@tailwindcss/vite/dist/index.mjs")
  const bundle = await build({
    root: web,
    configFile: false,
    envDir: false,
    logLevel: "error",
    plugins: [tailwind()],
    define: { __APP_VERSION__: '"e2e"' },
    resolve: {
      alias: {
        "@razzoozle/web": join(web, "src"),
        "@razzoozle/common": join(web, "../common/src"),
      },
      dedupe: ["react", "react-dom", "@tanstack/react-router"],
    },
    build: {
      write: false,
      copyPublicDir: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  let css = ""
  for (const file of bundle.output) {
    if (file.type === "chunk") script += file.code
    else if (file.fileName.endsWith(".css")) css += String(file.source)
  }
  html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>`
})

async function open(page: Page, viewport: typeof phone, path: string, lang = "de", templates?: (route: Route) => Promise<void>) {
  await page.setViewportSize(viewport)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript((value) => localStorage.setItem("i18nextLng", value), lang)
  await page.route("**/*", (route) => {
    const url = route.request().url()
    if (url === origin + path) return route.fulfill({ contentType: "text/html", body: html })
    if (url === origin + "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
    if (url === origin + "/api/templates" || url.startsWith(origin + "/api/templates/")) {
      if (templates) return templates(route)
      return route.fulfill({ status: 404, body: "Template not found" })
    }
    return route.abort()
  })
  await page.goto(origin + path)
}

async function shoot(page: Page, name: string) {
  const directory = process.env.DP16_SHOTS_DIR
  if (!directory) return
  await page.evaluate(() => document.fonts.ready.then(() => {}))
  const { width, height } = page.viewportSize()!
  await page.screenshot({ path: join(directory, `${name}-${width}x${height}.png`), animations: "disabled" })
}

const longQuiz = "Grundlagen der Schweizer Geografie für die 5. und 6. Klasse, Wiederholung vor den Ferien"
const question = {
  question: "Welche Stadt ist die Bundesstadt der Schweiz?",
  answers: ["Zürich", "Bern", "Genf", "Basel"],
  solutions: [1],
  time: 20,
  cooldown: 5,
}
const reviewPath = "/manager/config/submissions"
const caseName = () => "E029 " + randomUUID().slice(0, 8)
const rowFor = (page: Page, title: string) => page.getByTestId(/^submission-row-/).filter({ hasText: title })

async function getSubmitLink(page: Page) {
  await page.goto(reviewPath)
  await button(page, "Link zum Einreichen").click()
  const share = page.getByRole("dialog", { name: "Link zum Einreichen" })
  const url = await share.getByRole("link").getAttribute("href")
  if (!url) throw new Error("Submission link unavailable")
  await page.keyboard.press("Escape")
  await expect(share).toBeHidden()
  return url
}

async function sendProposals(browser: Browser, url: string, titles: string[]) {
  // A fresh browser context represents one learner and submits at most three.
  for (let index = 0; index < titles.length; index += 3) {
    const context = await browser.newContext()
    try {
      await context.addInitScript(() => localStorage.setItem("i18nextLng", "de"))
      const guest = await context.newPage()
      for (const title of titles.slice(index, index + 3)) {
        await guest.goto(url)
        // Wide windows show the whole form. The first type, one right answer, is open.
        const field = (path: string) => guest.locator(`[data-issue-path="${path}"]`).first()
        await field("question").fill(title)
        await field("answers.0").fill("4")
        await field("answers.1").fill("2")
        await field("solutions.0").click()
        await guest.locator("#submit-submitted-by").fill("Mia")
        await guest.locator("#submit-category").selectOption("geography")
        await button(guest, "Frage einreichen").click()
        await expect(button(guest, "Weitere Frage einreichen")).toBeVisible()
      }
    } finally {
      await context.close()
    }
  }
}

type SavedQuestion = { question: string; type?: string; acceptedAnswers?: string[]; media?: { type: string; url: string }; submittedBy?: string }
function receive<T>(page: Page, event: string) {
  const received: T[] = []
  page.on("websocket", (connection) => connection.on("framereceived", ({ payload }) => {
    if (typeof payload !== "string" || !payload.startsWith("42" + JSON.stringify([event]).slice(0, -1) + ",")) return
    const [, value] = JSON.parse(payload.slice(2)) as [string, T]
    received.push(value)
  }))
  return received
}

async function chooseTarget(page: Page, name: string) {
  await page.getByRole("button", { name: /^Übernehmen in/ }).last().click()
  await page.getByRole("dialog").last().getByRole("button", { name, exact: true }).first().click()
}

test.describe("review proposals on the test server", () => {
  test.use({ viewport: desktop })
  test.setTimeout(180_000)
  test.beforeEach(async ({ page }) => login(page))

  test("ten_into_one_quiz_in_ten_clicks", async ({ page, browser }) => {
    const prefix = caseName()
    const titles = Array.from({ length: 10 }, (_, index) => prefix + " Frage " + (index + 1) + "?")
    const receiveQuiz = receive<{ questions: SavedQuestion[] }>(page, "quizz:data")
    await newQuiz(page, prefix)
    await fillChoice(page, prefix + " Ausgangsfrage?")
    await saveQuiz(page)
    try {
      await sendProposals(browser, await getSubmitLink(page), titles)
      await page.reload()
      await expect(rowFor(page, titles.at(-1)!)).toBeVisible()
      const expectedOrder = await page.getByTestId(/^submission-row-/)
        .filter({ hasText: prefix }).getByRole("button").evaluateAll((rows) => rows.map((row) => row.getAttribute("aria-label")!))
      expect(expectedOrder).toHaveLength(10)
      await rowFor(page, expectedOrder[0]).getByRole("button").click()
      await chooseTarget(page, prefix)
      // Choosing the target does not change the status of any submission.
      for (const title of expectedOrder) {
        await expect(rowFor(page, title).getByRole("button", { name: title, exact: true })).toHaveAttribute("aria-current", "true")
        await page.getByTestId("submission-approve").click()
        await expect(rowFor(page, title).getByRole("button", { name: "Rückgängig" })).toBeVisible()
      }
      await openSavedQuiz(page, prefix)
      const saved = receiveQuiz.at(-1)?.questions
      expect(saved?.slice(1).map(({ question }) => question)).toEqual(expectedOrder)
    } finally {
      await cleanQuizzes(page, prefix)
    }
  })

  for (const status of ["approve", "reject"] as const) {
    test("undo_brings_it_back (" + status + ", second tab)", async ({ page, browser, context }) => {
      const prefix = caseName()
      const title = prefix + " Lässt sich der Entscheid zurücknehmen?"
      if (status === "approve") {
        await newQuiz(page, prefix)
        await fillChoice(page, prefix + " Ausgangsfrage?")
        await saveQuiz(page)
      }
      const second = await context.newPage()
      await login(second)
      try {
        await sendProposals(browser, await getSubmitLink(page), [title])
        await page.reload()
        const decide = async (selectDestination: boolean) => {
          await rowFor(page, title).getByRole("button", { name: title, exact: true }).click()
          if (status === "approve") {
            if (selectDestination) await chooseTarget(page, prefix)
            await page.getByTestId("submission-approve").click()
          } else {
            await button(page, "Ablehnen …").click()
            await page.getByRole("menuitem", { name: "Gibt es schon" }).click()
          }
          await expect(rowFor(page, title).getByRole("button", { name: "Rückgängig" })).toBeVisible()
        }
        await decide(true)
        await rowFor(page, title).getByRole("button", { name: "Rückgängig" }).click()
        await expect(rowFor(page, title).getByRole("button", { name: title, exact: true })).toBeVisible()
        await decide(false)
        await second.goto(reviewPath)
        await second.getByRole("tab", { name: status === "approve" ? /^Übernommen/ : /^Abgelehnt/ }).click()
        await rowFor(second, title).getByRole("button", { name: title, exact: true }).click()
        if (status === "approve") await expect(rowFor(second, title).getByRole("link")).toHaveText(prefix)
        else await expect(rowFor(second, title)).toContainText("Gibt es schon")
        await button(second, "Wieder öffnen").click()
        await second.getByRole("tab", { name: /^Offen/ }).click()
        await expect(rowFor(second, title)).toBeVisible()
        if (status === "approve") {
          const quizData = receive<{ questions: SavedQuestion[] }>(second, "quizz:data")
          await openSavedQuiz(second, prefix)
          expect(quizData.at(-1)?.questions.map(({ question }) => question)).toEqual([prefix + " Ausgangsfrage?"])
        }
      } finally {
        await second.close()
        if (status === "approve") await cleanQuizzes(page, prefix)
      }
    })
  }

  for (const target of ["quiz", "catalog"] as const) {
    test("edited_question_lands_in_the_" + target, async ({ page, browser }) => {
      const prefix = caseName()
      const title = prefix + " Welche Farbe hat Schnee?"
      const quizData = receive<{ questions: SavedQuestion[] }>(page, "quizz:data")
      const catalogData = receive<{ question: SavedQuestion; tags?: string[] }[]>(page, "catalog:data")
      if (target === "quiz") {
        await newQuiz(page, prefix)
        await fillChoice(page, prefix + " Ausgangsfrage?")
        await saveQuiz(page)
      }
      try {
        await sendProposals(browser, await getSubmitLink(page), [title])
        await page.reload()
        await rowFor(page, title).getByRole("button").click()
        await chooseTarget(page, target === "quiz" ? prefix : "Katalog")
        await expect(rowFor(page, title).getByRole("button", { name: "Rückgängig" })).toHaveCount(0)
        await page.getByTestId("submission-edit").click()
        const editor = page.getByRole("dialog", { name: /Vorschlag von/ })
        await chooseType(page, "Freitext")
        await editor.getByRole("textbox", { name: "Richtige Antwort 1" }).fill("weiss")
        await editor.getByRole("textbox", { name: "Name im Spiel" }).fill("Mia Muster")
        await page.getByTestId("media-upload").click()
        const upload = page.getByRole("dialog", { name: "Medien hinzufügen" })
        await upload.getByRole("button", { name: "Datei vom Gerät" }).click()
        const image = await page.evaluate(() => {
          const canvas = document.createElement("canvas")
          canvas.width = 64
          canvas.height = 64
          return canvas.toDataURL("image/png").split(",")[1]
        })
        await upload.locator('input[type="file"]').setInputFiles({
          name: "snow.png", mimeType: "image/png", buffer: Buffer.from(image, "base64"),
        })
        await expect(editor.locator("img").first()).toBeVisible()
        const savedImage = await editor.locator("img").first().getAttribute("src")
        await editor.getByRole("button", { name: "Übernehmen", exact: true }).click()
        await expect(editor).toBeHidden()
        await expect(rowFor(page, title).getByRole("button", { name: "Rückgängig" })).toBeVisible()
        const expected = { question: title, type: "type-answer", acceptedAnswers: ["weiss"],
          submittedBy: "Mia Muster", media: { type: "image", url: savedImage } }
        if (target === "quiz") {
          await openSavedQuiz(page, prefix)
          expect(quizData.at(-1)?.questions.at(-1)).toMatchObject(expected)
        } else {
          await searchCatalog(page, title)
          // The catalog is for other quizzes too, so the server leaves the name out.
          const { submittedBy: _, ...unnamed } = expected
          const entry = () => catalogData.flat().find((item) => item.question.question === title)
          await expect.poll(entry).toMatchObject({ question: unnamed, tags: expect.arrayContaining(["geography"]) })
          expect(entry()!.question).not.toHaveProperty("submittedBy")
        }
      } finally {
        if (target === "quiz") await cleanQuizzes(page, prefix)
        else if (await page.getByTestId(/^catalog-row-/).filter({ hasText: title }).count()) await cleanCatalog(page, title)
      }
    })
  }
})

for (const viewport of [phone, largePhone, maxPhone, tablet, desktop]) {
  for (const lang of ["de", "fr"]) {
    test(`start options stay inside the dialog at ${viewport.width}px (${lang})`, async ({ page }) => {
      await open(page, viewport, "/manager/config/play", lang)
      await page.getByTestId("quizz-row-quiz-1").click()
      if (await page.getByTestId("play-sheet-btn").isVisible()) await page.getByTestId("play-sheet-btn").click()
      await page.getByTestId("play-options-btn").click()
      const panel = page.getByTestId("play-options-panel")
      // With the class list on, its row joins the longest labels.
      await panel.getByTestId("play-klassen-mode").locator('input[value="on"]').locator("..").click()
      await expect(panel.getByTestId("class-select")).toBeVisible()
      await shoot(page, `options-${lang}`)

      const size = await panel.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
      expect(size.scroll).toBeLessThanOrEqual(size.client)
      const dialog = (await panel.boundingBox())!
      for (const id of ["experience-mode-select", "class-select", "select-quizz-participant-cap-select"]) {
        const field = (await panel.getByTestId(id).boundingBox())!
        // 2px focus ring plus 2px offset.
        expect(field.x + field.width + 4, id).toBeLessThanOrEqual(dialog.x + dialog.width)
        expect(field.height, id).toBeGreaterThanOrEqual(44)
      }
    })
  }
}

for (const viewport of [largePhone, desktop]) {
  test(`unknown template explains itself once at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport, "/manager/template/unknown", "fr")
    await expect(page.getByText("Impossible de charger les modèles")).toHaveCount(1)
    await expect(page.getByText("Failed to get template")).toHaveCount(0)
    await shoot(page, "template-missing")
  })
}

function templateApi() {
  const questions = [question, { ...question, question: "Zweite Frage" }, { ...question, question: "Dritte Frage" }]
  const meta = { id: "geography", name: "Geografie", category: "custom", tags: [], description: "" }
  let saved = { ...meta, questions }
  let version = 1
  const attempts: (string | undefined)[] = []
  const revision = () => `"revision-${version}"`
  return {
    read: () => saved,
    attempts,
    route: async (route: Route) => {
      if (new URL(route.request().url()).pathname === "/api/templates") {
        return route.fulfill({ json: [{ ...saved, questions: undefined, canUse: true, questionCount: saved.questions.length, revision: revision() }] })
      }
      if (route.request().method() === "PUT") {
        const match = route.request().headers()["if-match"]
        attempts.push(match)
        if (match !== revision()) return route.fulfill({ status: 409, body: "errors:quizz.conflict" })
        saved = { ...saved, ...route.request().postDataJSON() }
        version++
      }
      return route.fulfill({ headers: { ETag: revision() }, json: saved })
    },
  }
}

test("renames the same template twice in the open picker", async ({ page }) => {
  const api = templateApi()
  await open(page, desktop, "/manager/config/play", "de", api.route)
  await page.locator('[data-testid="quizz-create-btn"] + div > button').click()
  await page.getByTestId("quizz-template-btn").click()
  const row = page.getByTestId("template-row-geography")
  for (const name of ["Geografie Schweiz", "Schweizer Geografie"]) {
    await row.getByRole("button", { name: "Weitere Optionen" }).click()
    await page.getByTestId("template-rename-geography").click()
    await page.locator("#template-name").fill(name)
    await page.getByTestId("template-save-btn").click()
    await expect.poll(() => api.attempts.length).toBe(name === "Geografie Schweiz" ? 1 : 2)
  }
  expect(api.attempts).toEqual(['"revision-1"', '"revision-2"'])
  expect(api.read().name).toBe("Schweizer Geografie")
  await expect(row).toContainText("Schweizer Geografie")
})

test("a second tab editing the same template shows a conflict and keeps the first save", async ({ page, context }) => {
  const api = templateApi()
  const second = await context.newPage()
  const path = "/manager/template/geography"
  await Promise.all([open(page, desktop, path, "de", api.route), open(second, desktop, path, "de", api.route)])
  await expect(page.locator("#quizz-subject-input")).toHaveValue("Geografie")
  await expect(second.locator("#quizz-subject-input")).toHaveValue("Geografie")

  await page.locator("#quizz-subject-input").fill("Erster Stand")
  await page.locator("#question-text").fill("Welche Stadt ist die Schweizer Bundesstadt?")
  await page.getByRole("button", { name: "Speichern", exact: true }).click()
  await expect(page.getByText("Vorlage gespeichert")).toBeVisible()
  const saved = api.read()
  expect(saved.name).toBe("Erster Stand")
  expect(saved.questions).toHaveLength(3)
  expect(saved.questions[0].question).toBe("Welche Stadt ist die Schweizer Bundesstadt?")

  await second.locator("#quizz-subject-input").fill("Zweiter Stand")
  await second.locator("#question-text").fill("Welche Stadt liegt am Rhein?")
  await second.getByRole("button", { name: "Speichern", exact: true }).click()
  await expect.poll(() => api.attempts).toEqual(['"revision-1"', '"revision-1"'])
  expect(api.read()).toEqual(saved)
  const conflict = second.getByRole("alertdialog", { name: "Vorlage wurde zwischenzeitlich geändert" })
  await expect(conflict).toBeVisible()
  await expect(second.locator("#quizz-subject-input")).toHaveValue("Zweiter Stand")
  await conflict.getByRole("button", { name: "Anderen Stand ansehen" }).click()
  await expect(second.locator("#quizz-subject-input")).toHaveValue("Erster Stand")
  await expect(second.getByRole("button", { name: "Wiederherstellen" })).toBeVisible()
  await expect(second.locator("#question-text")).toHaveValue(saved.questions[0].question)
  expect(api.read()).toEqual(saved)
})
