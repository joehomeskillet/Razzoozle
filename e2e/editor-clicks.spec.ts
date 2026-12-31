import { randomUUID } from "node:crypto"
import { expect, test as base, type Page } from "@playwright/test"
import {
  answerField,
  button,
  cleanCatalog,
  cleanQuizzes,
  correctMark,
  fillChoice,
  login,
  newQuiz,
  openQuizListWithClasses,
  openSavedQuiz,
  questionField,
  quizListPath,
  saveQuiz,
  slide,
  titleField,
} from "./helpers/editor"

const letters = ["A", "B", "C", "D"]
const answerTexts = ["Bern", "Zürich", "Basel", "Luzern"]
const prompts = Array.from({ length: 6 }, (_, index) => `Testfrage ${index + 1}`)
const questionRows = (page: Page) => page
  .getByRole("complementary", { name: "Fragen", exact: true })
  .getByRole("button", { name: /^Frage \d+$/ })

const test = base.extend<{
  quizData: { title: string; sourceTitle: string; catalogEntries: string[] }
}>({
  quizData: async ({ page }, use) => {
    await login(page)
    await page.addInitScript(() => {
      const count = (kind: string) => {
        const key = `e025:${kind}`
        sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key)) + 1))
      }
      // A label may forward its click to the input. Count the physical press once.
      document.addEventListener("pointerdown", (event) => {
        if (event.isTrusted && event.pointerType === "mouse" && event.button === 0) count("clicks")
      }, true)
      document.addEventListener("keydown", (event) => {
        if (event.isTrusted && !event.repeat && !["Control", "Meta", "Shift", "Alt"].includes(event.key)) count("keys")
      }, true)
    })

    const id = randomUUID()
    const title = `E025 ${id}`
    const sourceTitle = `Quelle ${id}`
    const catalogEntries: string[] = []
    try {
      await use({ title, sourceTitle, catalogEntries })
    } finally {
      page.on("dialog", (dialog) => dialog.accept())
      try {
        for (const prompt of catalogEntries) await cleanCatalog(page, prompt)
      } finally {
        await cleanQuizzes(page, title)
        await cleanQuizzes(page, sourceTitle)
      }
    }
  },
})

// Keep the login session and credentials out of artifacts.
test.use({ trace: "off", screenshot: "off", video: "off" })
test.setTimeout(60_000)

const inputCount = (page: Page, kind: "clicks" | "keys") =>
  page.evaluate((key) => Number(sessionStorage.getItem(key)), `e025:${kind}`)

async function expectClickBudget(page: Page, start: number, limit: number) {
  const clicks = await inputCount(page, "clicks") - start
  expect(clicks).toBeGreaterThan(0)
  expect(clicks).toBeLessThanOrEqual(limit)
}

async function addChoice(page: Page) {
  await button(page, "Frage hinzufügen").click()
  await page.getByTestId("question-type-option-choice").click()
  await expect(page.getByTestId("question-type-list")).toBeHidden()
  await expect(questionField(page)).toHaveValue("")
}

test("creates and saves a six-question quiz in at most 25 mouse clicks", async ({ page, quizData }) => {
  await page.goto(quizListPath)
  const start = await inputCount(page, "clicks")
  await page.getByTestId("quizz-create-btn").click()
  await titleField(page).click()
  await page.keyboard.insertText(quizData.title)

  for (const [index, prompt] of prompts.entries()) {
    if (index > 0) await addChoice(page)
    await questionField(page).click()
    await page.keyboard.insertText(prompt)
    // Enter advances through the answer fields while entering text.
    for (const [answer, letter] of letters.entries()) {
      await page.keyboard.press("Enter")
      await expect(answerField(page, letter)).toBeFocused()
      await page.keyboard.insertText(answerTexts[answer])
    }
    await correctMark(page, "A").click()
  }
  await saveQuiz(page)
  await expectClickBudget(page, start, 25)

  await openSavedQuiz(page, quizData.title)
  await expect(questionRows(page)).toHaveCount(6)
  for (const [index, prompt] of prompts.entries()) {
    await expect(slide(page, index + 1)).toContainText(prompt)
  }
})

test("applies the time to all six questions in at most two mouse clicks", async ({ page, quizData }) => {
  await newQuiz(page, quizData.title)
  for (const [index, prompt] of prompts.entries()) {
    if (index > 0) await addChoice(page)
    await fillChoice(page, prompt)
  }

  const start = await inputCount(page, "clicks")
  const time = page.getByRole("spinbutton", { name: /^Antwortzeit \(/ })
  await time.click()
  await time.fill("45")
  await button(page, "Zeiten für alle Fragen übernehmen").click()
  await expect(page.getByText("Einstellungen für 6 Fragen übernommen", { exact: true })).toBeVisible()
  await expectClickBudget(page, start, 2)
  for (let index = 1; index <= prompts.length; index++) {
    await expect(slide(page, index)).toContainText(/45\s+s/)
  }
})

test("takes three catalog questions and one from another quiz in at most nine mouse clicks", async ({ page, quizData }) => {
  await newQuiz(page, quizData.sourceTitle)
  const sourcePrompts = Array.from({ length: 4 }, (_, index) => `${quizData.sourceTitle} – Frage ${index + 1}`)
  for (const [index, prompt] of sourcePrompts.entries()) {
    if (index > 0) await addChoice(page)
    await fillChoice(page, prompt)
  }
  await saveQuiz(page)
  await button(page, "Mehrere auswählen").click()
  for (let index = 1; index <= 3; index++) {
    await page.getByRole("checkbox", { name: `Frage ${index} auswählen`, exact: true }).check()
  }
  await button(page, "In Katalog übernehmen").click()
  await expect(page.getByText("3 Fragen im Katalog gespeichert", { exact: true })).toBeVisible()
  quizData.catalogEntries.push(...sourcePrompts.slice(0, 3))

  await newQuiz(page, quizData.title)
  const start = await inputCount(page, "clicks")
  await button(page, "Aus Katalog").click()
  const picker = page.getByRole("dialog", { name: "Frage übernehmen", exact: true })
  const search = picker.getByRole("textbox", { name: "Suchen", exact: true })
  await search.click()
  await search.fill(quizData.sourceTitle)
  for (const prompt of sourcePrompts.slice(0, 3)) {
    await picker.getByRole("checkbox", { name: prompt }).click()
  }
  await picker.getByRole("button", { name: "Meine Quiz", exact: true }).click()
  await picker.getByRole("button", { name: quizData.sourceTitle, exact: true }).click()
  await picker.getByRole("checkbox", { name: sourcePrompts[3] }).click()
  const insert = picker.getByTestId("picker-insert")
  await expect(insert).toHaveText("4 Fragen einfügen")
  await insert.click()

  await expect(picker).toBeHidden()
  await expectClickBudget(page, start, 9)
  await expect(questionRows(page)).toHaveCount(4)
  for (const [index, prompt] of sourcePrompts.entries()) {
    await expect(slide(page, index + 1)).toContainText(prompt)
  }
})

test("corrects two errors in a 15-question CSV and imports it in at most six mouse clicks", async ({ page, quizData }) => {
  await page.goto(quizListPath)
  const start = await inputCount(page, "clicks")
  await page.locator('[data-testid="quizz-create-btn"] + div > button').click()
  await page.getByTestId("quizz-import-btn").click()
  const preview = page.getByTestId("quizz-csv-preview")
  const fileChooser = page.waitForEvent("filechooser")
  await preview.getByRole("button", { name: "Datei wählen", exact: true }).click()
  const rejectedLines = [5, 12]
  const rows = Array.from({ length: 15 }, (_, index) =>
    `CSV-Frage ${index + 1};Ja;Nein;${rejectedLines.includes(index + 2) ? 5 : 1};20`,
  )
  await (await fileChooser).setFiles({
    name: `${quizData.title}.csv`,
    mimeType: "text/csv",
    buffer: Buffer.from(["Frage;Antwort 1;Antwort 2;Richtig;Zeit", ...rows].join("\n")),
  })

  const confirm = preview.getByTestId("quizz-csv-confirm")
  await expect(confirm).toHaveText("13 Fragen importieren")
  for (const line of rejectedLines) {
    const row = preview.getByTestId(`import-fix-line-${line}`)
    await row.getByRole("checkbox", { name: "Antwort 2 als richtig markieren", exact: true }).click()
    await expect(row.getByRole("status")).toHaveText(`Zeile ${line} stimmt jetzt`)
  }
  await expect(confirm).toHaveText("15 Fragen importieren")
  await confirm.click()
  await expect(page.getByText("Quiz importiert", { exact: true })).toBeVisible()
  await expectClickBudget(page, start, 6)

  await openSavedQuiz(page, quizData.title)
  await expect(questionRows(page)).toHaveCount(15)
  for (const line of rejectedLines) {
    await slide(page, line - 1).click()
    await expect(questionField(page)).toHaveValue(`CSV-Frage ${line - 1}`)
    await expect(correctMark(page, "B")).toBeChecked()
  }
})

test("without classes, adds and saves a four-answer question in at most ten navigation keys", async ({ page, quizData }) => {
  await openQuizListWithClasses(page, false)
  await page.getByTestId("quizz-create-btn").click()
  await titleField(page).fill(quizData.title)
  await fillChoice(page)
  const startKeys = await inputCount(page, "keys")
  const startClicks = await inputCount(page, "clicks")
  const { keyboard } = page

  await keyboard.press("Control+Enter")
  const types = page.getByTestId("question-type-list")
  await expect(types.getByRole("option")).toHaveCount(15)
  for (const type of ["mathematik", "wortarten", "vokabelliste"]) {
    await expect(types.getByTestId(`question-type-option-${type}`)).toHaveCount(0)
  }
  await expect(types.getByTestId("question-type-option-choice")).toBeFocused()
  await keyboard.press("Enter")
  await expect(types).toBeHidden()
  await expect(questionField(page)).toBeFocused()
  await keyboard.insertText("Welche Stadt ist die Bundesstadt der Schweiz?")
  await keyboard.press("Enter")

  for (const [index, letter] of letters.entries()) {
    await expect(answerField(page, letter)).toBeFocused()
    // Text entry is excluded from the navigation and command key budget.
    await keyboard.insertText(answerTexts[index])
    if (index === 0) {
      await keyboard.press("Tab")
      await expect(correctMark(page, "A")).toBeFocused()
      await keyboard.press("Space")
      await expect(correctMark(page, "A")).toBeChecked()
      await keyboard.press("Shift+Tab")
    }
    if (index < letters.length - 1) await keyboard.press("Enter")
  }
  await keyboard.press("Control+s")
  await expect(page.getByText("Quiz erfolgreich gespeichert", { exact: true })).toBeVisible()
  const keys = await inputCount(page, "keys") - startKeys
  expect(keys).toBeGreaterThan(0)
  expect(keys).toBeLessThanOrEqual(10)
  expect(await inputCount(page, "clicks")).toBe(startClicks)

  await openSavedQuiz(page, quizData.title)
  await expect(questionRows(page)).toHaveCount(2)
  await slide(page, 2).click()
  await expect(correctMark(page, "A")).toBeChecked()
  for (const [index, letter] of letters.entries()) {
    await expect(answerField(page, letter)).toHaveValue(answerTexts[index])
  }
})

test("looks at a question and returns to it in at most two mouse clicks", async ({ page, quizData }) => {
  await newQuiz(page, quizData.title)
  await fillChoice(page, prompts[0])

  const start = await inputCount(page, "clicks")
  await button(page, "Ansehen").click()
  const phone = page.frameLocator('iframe[title="Handy der Lernenden"]')
  await expect(phone.getByTestId("question-text")).toHaveText(prompts[0])
  await button(page, "Zurück zum Editor").click()
  await expect(questionField(page)).toBeFocused()
  await expect(questionField(page)).toHaveValue(prompts[0])
  await expectClickBudget(page, start, 2)
})
