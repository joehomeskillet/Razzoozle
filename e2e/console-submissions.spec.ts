// Moderation of submissions, the start options dialog and the template error in
// the real console, bundled in memory with no running server.
// Set DP16_SHOTS_DIR to keep the screenshots.
import { expect, test, type Page, type Route } from "@playwright/test"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const origin = "https://console-fixture.invalid"
const phone = { width: 375, height: 667 }
const largePhone = { width: 390, height: 844 }
const maxPhone = { width: 440, height: 956 }
const tablet = { width: 820, height: 1180 }
const desktop = { width: 1366, height: 768 }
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
const submission = {
  id: "s1",
  submittedBy: "Mia",
  submittedAt: "2026-12-24T10:00:00Z",
  status: "pending",
  question: question.question,
}

async function openSubmissions(page: Page, viewport: typeof phone, full: object = question) {
  await open(page, viewport, "/manager/config/submissions")
  await expect(page.getByRole("tabpanel")).toBeVisible()
  await page.evaluate(
    ([meta, record, subject]) => {
      const harness = window as unknown as {
        setManagerConfig: (patch: object) => void
        serverEvent: (event: string, payload: unknown) => void
      }
      harness.setManagerConfig({
        submissions: [meta],
        submitToken: "fixture-token",
        quizz: [
          { id: "quiz-1", subject: subject },
          { id: "quiz-2", subject: "Archiviertes Quiz", archived: true },
        ],
      })
      harness.serverEvent("manager:submissionsData", [{ ...(meta as object), question: record }])
    },
    [submission, full, longQuiz] as const,
  )
  await expect(page.getByRole("button", { name: "Vorschau" })).toBeVisible()
}

const panelButton = (page: Page, name: string) =>
  page.getByRole("tabpanel").getByRole("button", { name, exact: true })

for (const viewport of [phone, largePhone, maxPhone, tablet, desktop]) {
  test(`moderation at ${viewport.width}px`, async ({ page }) => {
    await openSubmissions(page, viewport)
    await panelButton(page, "Vorschau").click()

    // Console tokens only: wrong answers share one surface, the right one is marked.
    const answers = await page.getByRole("tabpanel").evaluate((panel) => {
      const probe = panel.appendChild(document.createElement("div"))
      const token = (name: string) => {
        probe.style.backgroundColor = `var(${name})`
        return getComputedStyle(probe).backgroundColor
      }
      const expected = { wrong: token("--surface"), right: token("--status-online-bg") }
      probe.remove()
      const tiles = [...panel.querySelectorAll(".grid > div")]
      return { expected, actual: tiles.map((tile) => getComputedStyle(tile).backgroundColor) }
    })
    const { wrong, right } = answers.expected
    expect(answers.actual).toEqual([wrong, right, wrong, wrong])
    await shoot(page, "preview")
    await panelButton(page, "Vorschau ausblenden").click()

    await panelButton(page, "Bearbeiten").click()
    await expect(page.getByRole("textbox", { name: "Bearbeiten" })).toBeFocused()
    await expect(panelButton(page, "Genehmigen")).toHaveCount(0)
    await expect(panelButton(page, "Ablehnen")).toHaveCount(0)
    await shoot(page, "edit")
    await panelButton(page, "Abbrechen").click()

    await panelButton(page, "Ablehnen").click()
    await expect(panelButton(page, "Ablehnen")).toHaveCount(1)
    await shoot(page, "reject")
    await panelButton(page, "Abbrechen").click()

    await panelButton(page, "Genehmigen").click()
    const target = panelButton(page, longQuiz)
    await expect(target).toBeVisible()
    await expect(panelButton(page, "Archiviertes Quiz")).toHaveCount(0)
    // The whole name is readable and stays inside its row.
    const overflow = await target.locator("span").evaluate((name) => {
      const row = name.closest("button")!.getBoundingClientRect()
      const text = name.getBoundingClientRect()
      return {
        clipped: name.scrollWidth - name.clientWidth,
        outside: Math.max(text.bottom - row.bottom, row.top - text.top, text.right - row.right),
      }
    })
    expect(overflow.clipped).toBeLessThanOrEqual(0)
    expect(overflow.outside).toBeLessThanOrEqual(0)
    await shoot(page, "approve")
  })
}

test("a confirmed rejection returns focus to the active filter", async ({ page }) => {
  await openSubmissions(page, phone)
  const active = page.getByRole("tabpanel").getByRole("button", { pressed: true, name: /Offen/ })
  await expect(active).toBeVisible()
  await panelButton(page, "Ablehnen").click()
  await panelButton(page, "Ablehnen").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Ablehnen" }).click()
  await page.evaluate((meta) => {
    const harness = window as unknown as {
      setManagerConfig: (patch: object) => void
      serverEvent: (event: string, payload: unknown) => void
    }
    const patch = { submissions: [{ ...meta, status: "rejected" }] }
    harness.setManagerConfig(patch)
    harness.serverEvent("manager:config", patch)
  }, submission)
  await expect(panelButton(page, "Ablehnen")).toHaveCount(0)
  await expect(active).toBeFocused()
})

test("sentence builder preview shows its blocks", async ({ page }) => {
  await openSubmissions(page, phone, {
    type: "sentence-builder",
    question: question.question,
    chunks: ["Bern", "ist", "die", "Bundesstadt"],
    time: 20,
    cooldown: 5,
  })
  await panelButton(page, "Vorschau").click()
  await expect(page.getByText("Bundesstadt", { exact: true })).toBeVisible()
  await shoot(page, "preview-sentence")
})

for (const viewport of [phone, tablet, desktop]) {
  test(`empty submissions offer the link at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport, "/manager/config/submissions")
    await expect(page.getByText("Keine Vorschläge", { exact: true })).toBeVisible()
    await expect(page.getByRole("tabpanel").getByRole("button", { name: "Katalog" })).toHaveCount(0)
    await shoot(page, "empty")
  })
}

for (const viewport of [phone, largePhone, maxPhone, tablet, desktop]) {
  for (const lang of ["de", "fr"]) {
    test(`start options stay inside the dialog at ${viewport.width}px (${lang})`, async ({ page }) => {
      await open(page, viewport, "/manager/config/play", lang)
      await page.getByTestId("quizz-row-quiz-1").click()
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
  await open(page, desktop, "/manager/config/quiz", "de", api.route)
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
