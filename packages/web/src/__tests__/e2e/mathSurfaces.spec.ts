import { expect, test, type Locator, type Page } from "@playwright/test"
import { ANSICHTEN } from "./fixtures/ansichten"
import { app, buildApp, open, serve, SIZES } from "./fixtures/app"
import { choice, ensureEditorBundle, hill, laptop, openFixture } from "./editorFixture"

const fraction = String.raw`\(\frac{3}{4}\)`
const oversized = String.raw`\(\rule{20em}{20em}\)`
const price = `Preis ${fraction} Franken`
const question = `Wie viel ist ${fraction}?`
const answers = ["A", "B", "C", "D"].map((letter) => `${letter}: ${fraction}`)
const quiz = { ...choice, question, answers, solutions: [0] }
const view = (id: string) => ANSICHTEN.find((entry) => entry.id === id)!

async function formulas(scope: Locator, count: number) {
  await expect(scope.locator(".katex:visible")).toHaveCount(count)
  await expect(scope).not.toContainText("\\(", { useInnerText: true })
  await expect(scope.locator('[alt*="\\\\("], [aria-label*="\\\\("]')).toHaveCount(0)
  await expect(scope.locator('[role="math"][aria-label="3/4"]:visible')).toHaveCount(count)
}

async function insideTiles(tiles: Locator, count: number) {
  await expect(tiles).toHaveCount(count)
  for (const tile of await tiles.all()) {
    const fits = await tile.evaluate((el) => {
      const frame = el.getBoundingClientRect()
      return [...el.querySelectorAll(".katex")].map((formula) => {
        const box = formula.getBoundingClientRect()
        return box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1
      })
    })
    expect(fits).toEqual([true])
  }
}

async function inlineBadgeFormula(badge: Locator) {
  const formula = badge.getByRole("math")
  await expect(formula).toBeVisible()
  expect(await formula.evaluate((element) => ({
    inlineTextFlow: !getComputedStyle(element.parentElement!).display.includes("flex"),
    before: element.previousSibling?.textContent,
    after: element.nextSibling?.textContent,
  }))).toEqual({ inlineTextFlow: true, before: "Preis ", after: " Franken" })
}

async function openStage(page: Page, id: string, data: object, shows = '[role="math"]') {
  const fixture = view(id)
  await open(page, {
    ...fixture, audience: "display", data: { ...fixture.data, ...data },
    shows, settle: 0, content: [],
  }, "", SIZES.presenter)
}

test.describe("live math surfaces", () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000)
    await buildApp()
  })

  test("stage choice: question, four tiles and plain image alt", async ({ page }) => {
    await openStage(page, "18", { question, answers }, '[data-testid="answer-btn-0"]')
    await formulas(page.locator("body"), 5)
    await expect(page.getByAltText("Wie viel ist 3/4?")).toBeVisible()
    await insideTiles(page.locator('[data-testid^="answer-btn-"]'), 4)
  })

  test("stage and phone choice keep date prefixes and multiplication signs", async ({ page }) => {
    const question = "1. Aufgabe: 5*3*2 = ?"
    const answers = ["1. August", "14. August", "2) rot", "- 5"]
    await openStage(page, "18", { question, answers }, '[data-testid="answer-btn-0"]')
    await expect(page.getByRole("heading", { name: question, exact: true })).toBeVisible()
    for (const [index, answer] of answers.entries()) {
      await expect(page.getByTestId(`answer-btn-${index}`)).toContainText(answer)
    }

    const sizes = [{ width: 375, height: 667 }, SIZES.player, { width: 440, height: 956 }]
    const phone = view("16")
    await open(page, {
      ...phone, audience: "player", data: { ...phone.data, question, answers },
      shows: '[data-testid="answer-btn-0"]', settle: 0, content: [],
    }, "", sizes[0])
    for (const size of sizes) {
      await page.setViewportSize(size)
      await expect(page.getByTestId("question-text")).toHaveAccessibleName(question)
      for (const [index, answer] of answers.entries()) {
        await expect(page.getByTestId(`answer-btn-${index}`)).toHaveAccessibleName(`${"ABCD"[index]} ${answer}`)
      }
    }
  })

  test("stage reveal: question and all visible choice tiles fit during reveal", async ({ page }) => {
    await openStage(page, "36", { question, answers, solutions: [0] }, '[data-testid="response-tiles"]')
    const tiles = page.getByTestId("response-tiles")
    await formulas(page.locator("body"), 5)
    await insideTiles(tiles.locator("[data-tile]"), 4)
  })

  test("stage matching: term, option and solution pair", async ({ page }) => {
    const matchItems = [{ label: `Ein Teil ${fraction}`, options: [fraction, "5$"] }]
    await openStage(page, "30", { question, matchItems }, '[data-testid="slot-board"]')
    await formulas(page.locator("body"), 3)
    await openStage(page, "36", {
      type: "matching", question, correctMatchPairs: [[matchItems[0].label, fraction]],
    }, "h2")
    await formulas(page.locator("body"), 3)
  })

  test("stage matching: restored game with legacy solution text", async ({ page }) => {
    await openStage(page, "36", {
      type: "matching", question, correctMatches: [fraction], correctAnswer: `Ein Teil → ${fraction}`,
    }, "h2")
    await formulas(page.locator("body"), 2)
  })

  test("stage blanks: both sentence segments and choices", async ({ page }) => {
    await openStage(page, "29", {
      question, segments: [`Links ${fraction}`, `rechts ${fraction}`],
      slotOptions: [[fraction, "5$"]],
    }, '[data-testid="slot-board"]')
    await formulas(page.locator("body"), 4)
  })

  test("stage sentence builder: bank and correct sentence", async ({ page }) => {
    const correctChunks = ["Das ergibt", fraction]
    await openStage(page, "26", { question, shuffledChunks: correctChunks }, "h2")
    await formulas(page.locator("body"), 2)
    await openStage(page, "39", { question, correctChunks }, "h2")
    await formulas(page.locator("body"), 2)
  })

  test("stage sequencing: bank and correct order", async ({ page }) => {
    const items = [{ id: "one", label: fraction }, { id: "two", label: "5$" }]
    await openStage(page, "28", { question, shuffledItems: items }, "h2")
    await formulas(page.locator("body"), 2)
    await openStage(page, "36", { type: "sequencing", question, items, correctOrder: ["one", "two"] }, "h2")
    await formulas(page.locator("body"), 2)
  })

  test("stage free text: accepted answer and submitted answer", async ({ page }) => {
    await openStage(page, "38", {
      question, acceptedAnswers: [price], matchMode: "normalized",
      textResponses: { [price]: 1, [price.toLowerCase()]: 1, [oversized]: 1 },
    }, "h2")
    const responses = page.locator("[data-ranking-row]")
    await expect(responses.getByText(oversized, { exact: true })).toBeVisible()
    await expect(responses.getByText(price.toLowerCase(), { exact: true })).toBeVisible()
    await expect(responses.getByRole("math")).toHaveCount(1)
    await expect(page.getByRole("math")).toHaveCount(3)
  })

  for (const [type, id] of [["brainstorm", "41b"], ["word-cloud", "41a"]]) {
    test(`stage ${type}: submitted text stays literal`, async ({ page }) => {
      await openStage(page, id, { question: "Was fällt dir ein?", textResponses: { [oversized]: 1 } }, "h2")
      await expect(page.getByText(oversized, { exact: true })).toBeVisible()
      await expect(page.getByRole("math")).toHaveCount(0)
    })
  }

  test("stage lesson: title and second line", async ({ page }) => {
    await openStage(page, "34", { question, answers: ["Erste Zeile", `Zweite Zeile: ${fraction}`] }, "h2")
    await formulas(page.locator("body"), 2)
  })

  test("study: question and correct solution", async ({ page }) => {
    await page.setViewportSize(SIZES.player)
    await serve(page)
    await page.route("**/api/quizz/math/study", (route) => route.fulfill({
      json: { subject: "Math", questions: [quiz] },
    }))
    await page.goto("https://contrast.invalid/quizz/math/study")
    await formulas(page.getByTestId("study-page"), 2)
  })

  test("live phone choice formulas at 390 × 844", async ({ page }) => {
    await open(page, {
      ...view("16"), audience: "player", data: { ...view("16").data, question, answers },
      shows: '[data-testid="question-text"]',
    }, "", SIZES.player)
    await formulas(page.locator("body"), 5)
  })

  test("live phone result formulas at 390 × 844", async ({ page }) => {
    await open(page, {
      ...view("36"), audience: "player", status: "SHOW_RESULT",
      data: { type: "choice", correctAnswer: answers[0], message: "game:correct", correct: true, points: 100 },
      shows: '[data-testid="answer-result"]',
    }, "", SIZES.player)
    await formulas(page.getByTestId("answer-result"), 1)
  })

  test("solo phone question and verdict at 390 × 844", async ({ page }) => {
    await page.setViewportSize(SIZES.player)
    await serve(page)
    await page.route("**/api/quizz/math/solo", (route) => route.fulfill({
      json: { subject: "Math", questions: [{ ...quiz, cooldown: 0 }] },
    }))
    await page.route("**/api/quizz/math/check-answer", (route) => route.fulfill({
      json: { correct: true, points: 100, correctAnswer: answers[0] },
    }))
    await page.goto("https://contrast.invalid/quizz/math/solo")
    await page.getByRole("textbox").fill("Ada")
    await page.getByRole("textbox").press("Enter")
    await formulas(page.locator("body"), 5)
    // Stay inside the first tile in both layouts as the fractions change the column count.
    await page.getByTestId("solo-choice-tile-0").click({ position: { x: 36, y: 36 } })
    // The verdict names the answer once more and reads it out.
    await expect(page.getByTestId("solo-note")).toBeVisible()
    await formulas(page.locator("body"), 7)
  })
})

test.describe("editor and result math surfaces", () => {
  test.beforeAll(async () => {
    test.setTimeout(180_000)
    await ensureEditorBundle()
  })

  test("editor: stored question and four answers hide their delimiters", async ({ page }) => {
    await openFixture(page, laptop, "renderEditor", quiz)
    await formulas(page.locator("main"), 5)
    for (const [index, answer] of answers.entries()) {
      await expect(page.getByTestId(`answer-input-${index}`)).toHaveValue(answer.replace(fraction, "3/4"))
    }
  })

  test("editor catalog picker: question and solution", async ({ page }) => {
    await openFixture(page, laptop, "renderCatalogPicker", [{ id: "math", question: quiz, tags: [] }])
    const dialog = page.getByRole("dialog")
    await formulas(dialog, 2)
    await expect(dialog.getByTestId("catalog-solution")).toHaveAttribute("title", "A: 3/4")
  })

  test("manager submission preview: question, answers and spoken image label", async ({ page }) => {
    test.setTimeout(180_000)
    if (!app.html) await buildApp()
    await openFixture(page, laptop, "renderSubmissionPreview", { ...quiz, media: hill })
    const preview = page.frameLocator("iframe")
    await formulas(preview.locator("body"), 5)
    await expect(preview.getByAltText("Wie viel ist 3/4?")).toBeVisible()
  })

  for (const [type, fields] of [
    ["type-answer", { acceptedAnswers: [price] }],
    ["sentence-builder", { chunks: [price] }],
  ] as const) {
    test(`submission preview ${type}: badge keeps spaces around its formula`, async ({ page }) => {
      await openFixture(page, laptop, "renderSubmissionPreview", { ...quiz, type, ...fields })
      await inlineBadgeFormula(page.getByTestId("badge").filter({ hasText: "Preis" }))
    })
  }

  test("stage matching board renders formulas in labels and options", async ({ page }) => {
    await openFixture(page, SIZES.player, "renderMathSlot", {
      labels: [question], slotOptions: [[fraction, "5$"]],
    })
    const board = page.getByTestId("slot-board")
    await expect(board.getByText("5$", { exact: true })).toBeVisible()
    await expect(board.getByRole("combobox")).toHaveCount(0)
    await formulas(board, 2)
  })

  test("result window: choice, multiple-select and typed answers", async ({ page }) => {
    const player = { username: "Ada", rank: 1, points: 100 }
    const scenarios = [
      { type: "choice", answer: { answerId: 0 }, count: 1, total: 6 },
      { type: "multiple-select", answer: { answerId: null, answerIds: [0, 1] }, count: 2, total: 7 },
      { type: "type-answer", answer: { answerId: null, answerText: fraction }, count: 1, total: 4 },
      { type: "sentence-builder", answer: { answerId: null, answerText: fraction }, count: 1, total: 3 },
    ]
    await openFixture(page, laptop, "renderResultModal", {
      id: "math", date: "2026-12-30", subject: "Math", players: [player],
      questions: scenarios.map(({ type, answer }) => ({
        ...quiz, type, acceptedAnswers: [fraction], chunks: [fraction],
        playerAnswers: [{ playerName: player.username, ...answer }],
      })),
    })
    const dialog = page.getByRole("dialog")
    for (const [index, { count, total }] of scenarios.entries()) {
      if (index) await dialog.getByRole("button", { name: "Nächste Frage" }).click()
      await formulas(dialog.getByRole("table"), count)
      await formulas(dialog, total)
    }
    await dialog.getByText("Nach Person", { exact: true }).click()
    await expect(dialog.getByRole("button", { name: "Frage 1: Wie viel ist 3/4?", exact: true }))
      .toHaveAttribute("title", "Wie viel ist 3/4?")
  })

  for (const type of ["type-answer", "word-cloud", "brainstorm"]) {
    test(`result window ${type}: typesets only exact authored text answers`, async ({ page }) => {
      const accepted = type === "type-answer"
      const players = ["Ada", "Ben", "Clara"].map((username, i) => ({ username, rank: i + 1, points: 0 }))
      await openFixture(page, laptop, "renderResultModal", {
        id: "math", date: "2026-12-30", subject: "Math", players,
        questions: [{
          ...quiz, type, matchMode: "normalized", acceptedAnswers: [price],
          playerAnswers: [price.toLowerCase(), price, oversized].map((answerText, i) => ({
            playerName: players[i].username, answerId: null, answerText, correct: i < 2,
          })),
        }],
      })
      const dialog = page.getByRole("dialog")
      const table = dialog.getByRole("table")
      await expect(table.getByText(oversized, { exact: true })).toBeVisible()
      await expect(dialog.getByText(oversized, { exact: true })).toHaveCount(2)
      await expect(table.getByText(price.toLowerCase(), { exact: true })).toBeVisible()
      await expect(dialog.getByText(price.toLowerCase(), { exact: true })).toHaveCount(2)
      await expect(table.getByRole("math")).toHaveCount(accepted ? 1 : 0)
      await expect(dialog.getByRole("math")).toHaveCount(accepted ? 3 : 1)
      if (accepted) await inlineBadgeFormula(dialog.getByTestId("badge").filter({ hasText: "Preis" }))
    })
  }

  test("lesson: titled image and second line", async ({ page }) => {
    await openFixture(page, laptop, "renderMathLesson", [{
      id: "math", title: question, content: `Erste Zeile\nZweite Zeile: ${fraction}`, type: "image", mediaUrl: hill.url,
    }])
    await formulas(page.getByTestId("microlesson-slide-math"), 2)
    await expect(page.getByAltText("Wie viel ist 3/4?")).toBeVisible()
  })
})
