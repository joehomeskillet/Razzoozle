// Layout and keyboard checks for question text, answer rows and accepted answers.
import { expect, test, type Locator, type Page } from "@playwright/test"
import {
  TITLE,
  base,
  box,
  choice,
  expectAddFocus,
  expectFieldErrorMessage,
  expectFormCardsMatch,
  expectFormFocusOutline,
  expectInside,
  expectReadableError,
  expectTouchSize,
  forms,
  four,
  laptop,
  openFixture,
  openList,
  phones,
  registerEditorFixture,
  saveButton,
  shoot,
  slider,
  slides,
  tablets,
  type AddFocusEntry,
  type FieldCase,
} from "./editorFixture"

if (process.env.EDITOR_MATH_WEBKIT) test.use({ browserName: "webkit" })
registerEditorFixture()

const questionText = (page: Page) => page.getByRole("textbox", { name: "Fragetext", exact: true })
const chooseType = async (page: Page, type: string) => {
  await page.getByTestId("question-type-trigger").click()
  await page.getByTestId(`question-type-option-${type}`).click()
}

const help = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const savedQuestion = async (page: Page) => {
  await saveButton(page).click()
  // Every save of this fixture ends in a conflict.
  await page.getByRole("alertdialog").getByRole("button", { name: "Weiter bearbeiten" }).click()
  return page.evaluate(() => (window as unknown as {
    lastQuizUpdate: () => { questions: Record<string, unknown>[] }
  }).lastQuizUpdate().questions[0])
}
/** The app sets it on the body, and it is wider than the one of the fixture. */
const useAppFont = (page: Page) => page.evaluate(async () => {
  document.body.classList.add("font-display")
  await document.fonts.ready
})
/** Everything a person can read: the text of the page and what stands in its fields. */
const visibleText = (page: Page) => page.evaluate(() => [
  document.body.innerText,
  ...Array.from(document.querySelectorAll<HTMLInputElement>("input, textarea"), (field) => field.value),
].join("\n"))

test("the estimate editor saves a decimal comma as a decimal number", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [{ ...slider, max: 200, step: 0.5 }, four],
  })
  const correct = page.locator('input[name="correct"]')
  await expect(correct).toHaveAttribute("inputmode", "decimal")
  expect((await box(correct)).height).toBe(44)
  await correct.fill("")
  await correct.pressSequentially("12,")
  await expect(correct).toHaveValue("12,")
  await expect(correct).toHaveAttribute("aria-invalid", "true")
  await correct.press("ControlOrMeta+s")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { lastQuizUpdate: () => unknown }).lastQuizUpdate())).toBeUndefined()
  await correct.pressSequentially("5")
  await correct.press("ArrowUp")
  await expect(correct).toHaveValue("13")
  await correct.press("ArrowDown")
  await expect(correct).toHaveValue("12,5")
  await correct.press("ControlOrMeta+s")
  await expect(page.getByRole("alertdialog")).toBeVisible()
  const saved = await page.evaluate(() => (window as unknown as {
    lastQuizUpdate: () => { questions: { correct?: number }[] }
  }).lastQuizUpdate().questions[0])
  expect(saved.correct).toBe(12.5)
  await page.getByRole("alertdialog").getByRole("button", { name: "Weiter bearbeiten" }).click()
  await slides(page).nth(1).click()
  await slides(page).first().click()
  await expect(correct).toHaveValue("12,5")
})

test("fraction_without_latex", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [{ ...four, question: "" }] })
  const question = questionText(page)
  await question.click()
  await page.keyboard.type("Berechne ")
  await help(page, "Formel").click()
  await help(page, "Bruch").click()
  await page.keyboard.type("3")
  await page.keyboard.press("Tab")
  await page.keyboard.type("4")
  await expect(page.getByText("So sieht es aus")).toBeVisible()
  await expect(page.locator(".mfrac .frac-line")).toBeVisible()
  await shoot(page, "formula-help")
  await help(page, "Einfügen").click()
  await expect(question).toBeFocused()
  await expect(question).toHaveValue("Berechne 3/4")
  await question.blur()
  await expect(question.locator("..").locator(".mfrac .frac-line")).toBeVisible()
  await shoot(page, "formula-in-question")
  expect(await visibleText(page)).not.toMatch(/\\\(|\\frac/)
  expect(await savedQuestion(page)).toMatchObject({ question: "Berechne \\(\\frac{3}{4}\\)" })
  await question.focus()
  await page.keyboard.press("Control+z")
  await expect(question).toHaveValue("Berechne ")
})

test("a formula goes to the answer with the cursor and can be changed or removed there", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [{ ...four, answers: ["Leise", "Laut", "Ist \\(\\sum_{i}\\)", "Hell"] }],
  })
  const second = page.getByTestId("answer-input-1")
  await second.press("End")
  await help(page, "Formel").click()
  await help(page, "Mal").click()
  await expect(second).toHaveValue("Laut·")
  await help(page, "Wurzel").click()
  await page.keyboard.type("x^")
  await expect(page.getByText("Diese Formel lässt sich nicht darstellen.")).toBeVisible()
  await expect(help(page, "Einfügen")).toBeDisabled()
  await page.keyboard.type("2+")
  // With an open formula, the signs belong to its field.
  await help(page, "Pi").click()
  await expect(page.getByLabel("Unter der Wurzel")).toHaveValue("x^2+π")
  await expect(page.getByText("Diese Formel lässt sich nicht darstellen.")).toHaveCount(0)
  await page.keyboard.press("Enter")
  await expect(second).toHaveValue("Laut·√(x²+π)")

  await page.keyboard.press("ArrowLeft")
  await help(page, "Formel ändern").click()
  await expect(page.getByLabel("Unter der Wurzel")).toHaveValue("x^2+π")
  await page.getByLabel("Unter der Wurzel").fill("9")
  await help(page, "Einfügen").click()
  await expect(second).toHaveValue("Laut·√9")
  await page.keyboard.press("ArrowLeft")
  await help(page, "Formel entfernen").click()
  await expect(second).toHaveValue("Laut·")

  // Somebody else's formula cannot be taken apart, only taken out.
  const third = page.getByTestId("answer-input-2")
  await third.press("End")
  await page.keyboard.press("ArrowLeft")
  await expect(help(page, "Formel ändern")).toHaveCount(0)
  await help(page, "Formel entfernen").click()
  await expect(third).toHaveValue("Ist ")
})

for (const viewport of [laptop, { width: 820, height: 1180 }, { width: 390, height: 844 }]) {
  test(`the open formula help stays inside the question card at ${viewport.width}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE,
      questions: [{ ...four, question: "Wie viel ist ein halber Kuchen und noch ein Viertel?", answers: ["\\(\\frac{3}{4}\\)", "\\(\\frac{2}{6}\\)", "\\(\\frac{1}{8}\\)", "1"] }],
    })
    await useAppFont(page)
    await questionText(page).press("End")
    await help(page, "Formel").click()
    await help(page, "Bruch").click()
    await page.keyboard.type("1")
    await page.keyboard.press("Tab")
    await page.keyboard.type("4")
    const card = questionText(page).locator("../..")
    await expect(card.locator(".mfrac .frac-line")).toBeVisible()
    await expectInside(card)
    await expectTouchSize(card.getByRole("group", { name: "Formel" }).getByRole("button"))
    await shoot(page, `formula-help-${viewport.width}x${viewport.height}`)
  })
}

test("fractions in the fields are as large as the text and keep the height of the row", async ({ page }) => {
  const fractions = ["\\frac{3}{4}", "\\frac{x+1}{2 \\text{km}}", "\\frac{x^2}{y_1}"].map((tex) => `\\(${tex}\\)`)
  const answers = [...fractions, "Leise"]
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [
      { ...four, question: `Ist ${fractions[0]}`, answers },
      { ...base, type: "fill-blank", segments: [`Ist ${fractions[0]} die`, "?"], slots: [{ options: ["Hälfte", "Mitte"], correctIndex: 0 }] },
    ],
  })
  await useAppFont(page)
  const smallest = (row: Locator) => row.locator(".mfrac").first().evaluate((fraction) => Math.min(
    ...Array.from(fraction.querySelectorAll(".mord"), (part) =>
      // Exponents and indices may be smaller.
      part.childElementCount === 0 && part.textContent && !part.closest(".msupsub") ? parseFloat(getComputedStyle(part).fontSize) : Infinity),
  ))
  for (const [index] of answers.entries()) {
    const row = page.getByTestId(`answer-input-${index}`).locator("..")
    if (index < fractions.length) {
      await expect(row.locator(".mfrac .frac-line")).toBeVisible()
      expect(await smallest(row)).toBeGreaterThanOrEqual(14)
    }
    expect((await box(row)).height).toBe(44)
  }
  await shoot(page, "fractions")
  expect(await smallest(questionText(page).locator(".."))).toBeGreaterThanOrEqual(14)
  expect(await savedQuestion(page)).toMatchObject({ answers })

  await slides(page).nth(1).click()
  const sentence = page.locator("[data-editor-fields] textarea").first().locator("..")
  await expect(sentence.locator(".mfrac .frac-line")).toBeVisible()
  expect(await smallest(sentence)).toBeGreaterThanOrEqual(14)
  await shoot(page, "fractions-gaps")
})

test("a formula goes to the field it was started in, whatever was clicked since", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [four, { ...base, type: "micro-lesson", answers: ["Leise", "Laut"] }],
  })
  const [first, second] = [page.getByTestId("answer-input-0"), page.getByTestId("answer-input-1")]
  const start = async () => {
    await help(page, "Formel").click()
    await help(page, "Bruch").click()
    await page.keyboard.type("3")
  }
  await first.press("Home")
  await start()
  await second.selectText()
  await page.getByLabel("Nenner").fill("4")
  await help(page, "Einfügen").click()
  await expect(first).toHaveValue("3/4Leise")
  await expect(first).toBeFocused()
  await expect(second).toHaveValue("Laut")
  await expect(help(page, "Bruch")).toHaveCount(0)

  // More text in the same field moves the place along.
  await second.press("End")
  await start()
  await second.press("End")
  await page.keyboard.type(" oder ")
  await page.getByLabel("Nenner").fill("4")
  await help(page, "Einfügen").click()
  await expect(second).toHaveValue("Laut oder 3/4")

  // Another question or a removed line leaves no place to write to.
  await second.press("End")
  await start()
  await slides(page).nth(1).click()
  await expect(help(page, "Bruch")).toHaveCount(0)
  await expect(first).toHaveValue("Leise")
  await second.press("End")
  await start()
  await page.getByRole("button", { name: "Zeile entfernen" }).last().click()
  await expect(help(page, "Bruch")).toHaveCount(0)
  await expect(first).toHaveValue("Leise")
  await expect(questionText(page)).toHaveValue(base.question)
  await slides(page).first().click()
  await expect(second).toHaveValue("Laut oder 3/4")
})

/** Goes back to the formula help the way a keyboard user does. */
const shiftTabToHelp = async (page: Page) => {
  const button = help(page, "Formel")
  for (let step = 0; step < 12 && !(await button.evaluate((el) => el === document.activeElement)); step += 1) {
    await page.keyboard.press("Shift+Tab")
  }
  await expect(button).toBeFocused()
}
const typeFraction = async (page: Page) => {
  await expect(help(page, "Bruch")).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.type("3")
  await page.keyboard.press("Tab")
  await page.keyboard.type("4")
  await expect(page.getByRole("group", { name: "Formel", exact: true }).locator(".mfrac .frac-line")).toBeVisible()
  await page.keyboard.press("Enter")
}

test("Shift+Tab to the formula help keeps the answer it started from", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [four] })
  const [first, second] = [page.getByTestId("answer-input-0"), page.getByTestId("answer-input-1")]
  await second.press("End")
  await shiftTabToHelp(page)
  await page.keyboard.press("Enter")
  await page.keyboard.press("Tab")
  await typeFraction(page)
  await expect(second).toHaveValue("Laut3/4")
  await expect(second).toBeFocused()
  await expect(first).toHaveValue("Leise")

  // Whoever turns back in a field means that field, even without typing there.
  await questionText(page).press("End")
  for (let step = 0; step < 12 && !(await first.evaluate((el) => el === document.activeElement)); step += 1) {
    await page.keyboard.press("Tab")
  }
  await expect(first).toBeFocused()
  await shiftTabToHelp(page)
  await page.keyboard.press("Enter")
  await help(page, "Pi").click()
  await expect(first).toHaveValue(/π/)
  await expect(questionText(page)).toHaveValue(four.question)
  await expect(second).toHaveValue("Laut3/4")
})

test("Shift+Tab past somebody else's formula keeps the focus on the formula button", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [{ ...four, answers: ["\\(x+1\\)", "Laut", "Ist \\(x+1\\)", "Hell"] }],
  })
  const [first, second, third] = [0, 1, 2].map((index) => page.getByTestId(`answer-input-${index}`))
  const shiftTabToButton = async () => {
    for (let step = 0; step < 12 && !(await page.evaluate(() => document.activeElement!.matches("button"))); step += 1) {
      await page.keyboard.press("Shift+Tab")
    }
    await expect(help(page, "Formel")).toBeFocused()
  }
  // The first answer is all formula, and Tab selects it on the way.
  await second.press("End")
  await shiftTabToButton()
  await expect(help(page, "Formel entfernen")).toHaveCount(0)
  await page.keyboard.press("Enter")
  await page.keyboard.press("Tab")
  await typeFraction(page)
  await expect(second).toHaveValue("Laut3/4")
  await expect(first).toHaveValue("x+1")

  // The other way round, the formula left behind can be taken out.
  await third.press("End")
  await page.keyboard.press("ArrowLeft")
  await shiftTabToButton()
  await page.keyboard.press("Shift+Tab")
  await expect(help(page, "Formel entfernen")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(third).toHaveValue("Ist ")
  await expect(first).toHaveValue("x+1")
})

test("Alt+F opens the formula help for the field with the cursor", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [four] })
  const [first, second] = [page.getByTestId("answer-input-0"), page.getByTestId("answer-input-1")]
  await second.press("Home")
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Alt+f")
  await expect(page.getByText("Alt+F", { exact: false })).toBeVisible()
  await expect(help(page, "Formel")).toHaveAttribute("aria-keyshortcuts", "Alt+F")
  await shoot(page, "formula-help-shortcut")
  await typeFraction(page)
  await expect(second).toHaveValue("L3/4aut")

  // On a formula, it leads to its parts.
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("Alt+f")
  await expect(page.getByLabel("Zähler")).toBeFocused()
  await expect(page.getByLabel("Zähler")).toHaveValue("3")

  // Back in the same field, it returns to what is already typed.
  await page.getByLabel("Zähler").fill("5")
  await second.focus()
  await page.keyboard.press("Alt+f")
  await expect(page.getByLabel("Zähler")).toBeFocused()
  await expect(page.getByLabel("Zähler")).toHaveValue("5")

  // What was started for one answer must not end up in another one.
  await first.press("End")
  await page.keyboard.press("Alt+f")
  await expect(page.getByLabel("Zähler")).toHaveCount(0)
  await typeFraction(page)
  await expect(first).toHaveValue("Leise3/4")
  await expect(second).toHaveValue("L3/4aut")

  // Fields without formulas leave the key alone.
  await page.locator("#quizz-subject-input").press("Alt+f")
  await expect(page.locator("#quizz-subject-input")).toBeFocused()
})

test("Escape closes the formula help before the catalog window", async ({ page }) => {
  await openFixture(page, laptop, "renderCatalog")
  const catalog = page.getByRole("dialog")
  const answer = page.getByTestId("answer-input-0")
  await answer.fill("Drei")
  // From its own button, from its fields and from the field it writes to.
  for (const leave of [
    async () => {},
    async () => {
      await help(page, "Bruch").click()
      await expect(page.getByLabel("Zähler")).toBeFocused()
    },
    async () => { await answer.click() },
  ]) {
    await help(page, "Formel").click()
    await leave()
    await page.keyboard.press("Escape")
    await expect(help(page, "Bruch")).toHaveCount(0)
    await expect(help(page, "Formel")).toBeFocused()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(catalog).toBeVisible()
  }
  await page.keyboard.press("Escape")
  await expect(page.getByRole("alertdialog")).toBeVisible()
})

test("Escape closes the formula help first with the cursor in somebody else's formula", async ({ page }) => {
  await openFixture(page, laptop, "renderCatalog")
  const answer = page.getByTestId("answer-input-0")
  await answer.fill("\\(x+1\\)")
  await expect(answer).toHaveValue("x+1")
  await help(page, "Formel").click()
  await answer.press("End")
  await page.keyboard.press("ArrowLeft")
  await expect(help(page, "Formel entfernen")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(help(page, "Bruch")).toHaveCount(0)
  await expect(help(page, "Formel")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("alertdialog")).toBeVisible()
})

test.describe("on a phone without a mouse", () => {
  test.use({ hasTouch: true, isMobile: true })
  test("the formula help names its shortcut for a connected keyboard", async ({ page }) => {
    await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [four] })
    expect(await page.evaluate(() => matchMedia("(any-pointer: fine)").matches)).toBe(false)
    await help(page, "Formel").click()
    await expect(page.getByText("Im Textfeld öffnet Alt+F die Formelhilfe.")).toBeVisible()
    await expectInside(questionText(page).locator("../.."))
    await shoot(page, "formula-help-shortcut-390x844")
  })
})

test("undo never reaches into another question with the same text", async ({ page }) => {
  const half = "\\(\\frac{1}{2}\\)"
  const same = { ...four, question: `Wie viel ist ${half}`, answers: [half, "Laut", "Dumpf", "Hell"] }
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [{ ...same, question: "Wie viel ist ", answers: ["", "Laut", "Dumpf", "Hell"] }, same],
  })
  const fields = [questionText(page), page.getByTestId("answer-input-0")]
  for (const field of fields) {
    await field.press("End")
    await help(page, "Formel").click()
    await help(page, "Bruch").click()
    await page.keyboard.type("1")
    await page.keyboard.press("Tab")
    await page.keyboard.type("2")
    await help(page, "Einfügen").click()
  }
  await slides(page).nth(1).click()
  for (const field of fields) {
    await field.focus()
    await page.keyboard.press("Control+z")
  }
  await expect(fields[0]).toHaveValue("Wie viel ist 1/2")
  await expect(fields[1]).toHaveValue("1/2")
  await slides(page).first().click()
  await expect(fields[0]).toHaveValue("Wie viel ist 1/2")
  await expect(fields[1]).toHaveValue("1/2")
})

test("a long question text keeps its height in the next question with the same text", async ({ page }) => {
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS) as (...args: string[]) => boolean
    CSS.supports = (...args: string[]) => args[0] !== "field-sizing" && supports(...args)
  })
  const question = { ...four, question: "Wie klingt Stille? ".repeat(12).trim() }
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [question, question] })
  const height = () => questionText(page).evaluate((field) => field.style.height)
  const measured = await height()
  expect(parseFloat(measured)).toBeGreaterThan(100)
  await openList(page)
  await slides(page).nth(1).click()
  await expect(slides(page).nth(1)).toHaveAttribute("aria-current", "true")
  await expect.poll(height).toBe(measured)
})

test("entries and parts of a sentence take formulas too", async ({ page }) => {
  const root = "\\(\\sqrt{9}\\)"
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [
      { ...base, type: "sequencing", items: [{ id: "a", label: root }, { id: "b", label: "Vier" }], correctOrder: ["a", "b"] },
      { ...base, type: "sentence-builder", chunks: [root, "ist drei"] },
    ],
  })
  const insertPi = async () => {
    await help(page, "Formel").click()
    await help(page, "Hochzahl").click()
    await help(page, "Pi").click()
    await page.keyboard.press("Tab")
    await page.keyboard.type("2")
    await page.keyboard.press("Enter")
  }
  const entry = page.getByTestId("sequencing-item-1")
  await entry.press("End")
  await insertPi()
  await expect(entry).toHaveValue("Vierπ²")
  expect(await visibleText(page)).not.toMatch(/\\\(|\\sqrt/)
  expect(await savedQuestion(page)).toMatchObject({ items: [{ label: root }, { label: "Vier\\({π}^{2}\\)" }] })

  await slides(page).nth(1).click()
  const sentence = page.getByTestId("sentence-builder-sentence")
  await expect(sentence).toHaveValue("√9 ist drei")
  await sentence.press("End")
  await insertPi()
  await help(page, "In Bausteine teilen").click()
  await expect(page.getByPlaceholder("Baustein", { exact: true })).toHaveCount(3)
  await expect(page.getByPlaceholder("Baustein", { exact: true }).last()).toHaveValue("dreiπ²")
  expect(await visibleText(page)).not.toMatch(/\\\(|\\sqrt/)
})

test("formula_help_in_every_type", async ({ page }) => {
  test.setTimeout(90_000)
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [{ ...choice, question: "", answers: ["", "", "", ""], solutions: [] }],
    klassenEnabled: false,
  })
  const options = page.getByTestId(/^question-type-option-/)
  const trigger = page.getByTestId("question-type-trigger")
  await trigger.click()
  await expect(options).toHaveCount(15)
  const types = await options.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")!))
  await page.keyboard.press("Escape")
  for (const type of types) {
    await test.step(type, async () => {
      await trigger.click()
      await page.getByTestId(type).click()
      const field = await box(questionText(page))
      const button = await box(help(page, "Formel"))
      expect(button.y).toBeGreaterThanOrEqual(field.y + field.height)
      expect(button.y).toBeLessThan(field.y + field.height + 16)
      expect(button.x + button.width).toBeGreaterThan(field.x + field.width - 32)
    })
  }
})

test("price_stays_text", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [{ ...four, question: "" }] })
  const price = "Kostet 5$ oder 10$?"
  const question = questionText(page)
  await question.click()
  await page.keyboard.type(price)
  await expect(question).toHaveValue(price)
  await question.blur()
  await expect(question.locator("..").locator("[aria-hidden=true]")).toHaveText(price)
  expect(await savedQuestion(page)).toMatchObject({ question: price })
})

test("four_rows_at_768", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [four] })
  await useAppFont(page)
  await shoot(page, "four-rows")
  const rows = [0, 1, 2, 3].map((index) => page.getByTestId(`answer-input-${index}`))
  for (const part of [questionText(page), page.getByTestId("question-media-card"), ...rows]) {
    await expect(part).toBeInViewport({ ratio: 1 })
  }
  expect(await page.getByTestId("answer-input-0").evaluate((field) => {
    let scroller = field.parentElement
    while (scroller && getComputedStyle(scroller).overflowY !== "auto") scroller = scroller.parentElement
    return scroller!.scrollHeight - scroller!.clientHeight
  })).toBe(0)
  const marks = page.getByRole("radio")
  await expect(marks).toHaveCount(4)
  for (const [index, row] of rows.entries()) {
    const field = await box(row)
    const mark = await box(marks.nth(index).locator(".."))
    if (index > 0) expect(field.y).toBeGreaterThan((await box(rows[index - 1])).y + 40)
    expect(mark.x).toBeGreaterThan(field.x + field.width)
    expect([mark.width, mark.height, mark.y]).toEqual([177, 44, field.y])
    await expect(marks.nth(index).locator("..")).toHaveText(index === 0 ? "Richtig" : "Als richtig markieren")
  }
})

test("true or false has two fields side by side, on a phone below each other", async ({ page }) => {
  const question = { ...choice, type: "boolean", answers: ["Wahr", "Falsch"] }
  for (const { width, height } of [laptop, ...phones]) {
    await openFixture(page, { width, height }, "renderEditor", question)
    await shoot(page, `boolean-${width}`)
    const [first, second] = [await box(page.getByTestId("answer-input-0")), await box(page.getByTestId("answer-input-1"))]
    await expect(page.getByTestId(/^answer-input-/)).toHaveCount(2)
    if (width >= 640) expect([second.y, second.x > first.x + first.width]).toEqual([first.y, true])
    else expect([second.x, second.y > first.y + first.height]).toEqual([first.x, true])
  }
})

for (const viewport of [{ width: 820, height: 1180 }, { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`answer fields are wide enough to read at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderEditor", {
      ...choice,
      answers: ["Winterschlaf", "Gemeinde", "Stille", "Lärm"],
    })
    const first = page.getByTestId("answer-input-0")
    await first.scrollIntoViewIfNeeded()
    await shoot(page, `choice-${size}`)
    expect((await box(first)).width).toBeGreaterThanOrEqual(180)
    expect((await box(page.getByTestId("answer-input-1"))).y).toBeGreaterThan((await box(first)).y + 40)
  })
}

test("a new question goes from its type to the text and on to the solution", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [{ ...choice, question: "", answers: ["", ""], solutions: [] }],
  })
  await chooseType(page, "type-answer")
  await expect(questionText(page)).toBeFocused()
  await expect(page.getByRole("button", { name: "Rückgängig" })).toHaveCount(0)
  await page.keyboard.type("Hauptstadt der Schweiz?")
  await page.keyboard.press("Enter")
  await page.keyboard.type("Bern")
  await expect(page.getByRole("textbox", { name: "Richtige Antwort 1" })).toHaveValue("Bern")
})

const addEntries: readonly AddFocusEntry[] = [
  ["micro-lesson", "Zeile hinzufügen", "answer-input-1"],
  ["type-answer", "Weitere Schreibweise", null],
]

for (const entry of addEntries) {
  test(`the cursor lands in the new field of ${entry[0]}`, async ({ page }) => {
    await expectAddFocus(page, entry)
  })
}

test("Enter walks from the question through the answers and never saves", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...choice, question: "", answers: ["", "", "", ""], solutions: [] }],
  })
  await page.getByRole("textbox", { name: "Fragetext", exact: true }).focus()
  await page.keyboard.type("Wie klingt Stille?")
  for (const text of ["Leise", "Laut", "Dumpf"]) {
    await page.keyboard.press("Enter")
    await page.keyboard.type(text)
  }
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("answer-input-3")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("answer-input-3")).toBeFocused()
  await expect(page.getByTestId("answer-input-1")).toHaveValue("Laut")
  await expect(page.getByTestId("question-media-card").getByRole("textbox")).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { lastQuizUpdate: () => unknown }).lastQuizUpdate())).toBeUndefined()
  // Tab goes on to the mark of the same answer.
  await page.keyboard.press("Tab")
  await expect(page.getByRole("radio", { name: "Antwort D als richtig markieren" })).toBeFocused()
})

test("removing the last line by keyboard keeps the focus and can be undone", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [{ ...base, type: "micro-lesson", answers: ["Leise", "Laut", "Dumpf", "Hell"] }],
  })
  const tops = async () => (await box(page.getByTestId("answer-input-0"))).y
  const top = await tops()
  await page.getByRole("button", { name: "Zeile entfernen" }).last().focus()
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("answer-input-3")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Zeile hinzufügen" })).toBeFocused()
  await expect(page.getByText("Eintrag entfernt")).toBeVisible()
  await shoot(page, "answer-removed")
  await page.keyboard.press("Shift+Tab")
  await expect(page.getByRole("button", { name: "Rückgängig" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("answer-input-3")).toHaveValue("Hell")
  expect(await tops()).toBe(top)
})

test("marking an answer moves nothing", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...four, solutions: [] }],
  })
  const before = await box(page.getByTestId("answer-input-0"))
  await expect(page.getByText("Markiere eine Antwort als richtig.")).toBeVisible()
  await page.getByRole("radio", { name: "Antwort B als richtig markieren" }).click()
  await expect(page.getByText("Markiere eine Antwort als richtig.")).toHaveCount(0)
  expect(await box(page.getByTestId("answer-input-0"))).toEqual(before)
})

test("optional examples are folded away while they are empty", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [
      { ...base, type: "word-cloud", answers: ["", ""] },
      { ...base, type: "brainstorm", answers: ["Mehr Velos"] },
    ],
  })
  const first = page.getByTestId("answer-input-0")
  await expect(first).toBeHidden()
  await page.getByText("Beispiele (freiwillig)").click()
  await expect(first).toBeVisible()
  await slides(page).nth(1).click()
  await expect(first).toHaveValue("Mehr Velos")
  await expect(first).toBeVisible()
  await first.clear()
  await expect(first).toBeFocused()
})

test("the missing question error is readable", async ({ page }) => {
  await expectReadableError(page, {
    name: "missing question",
    questions: [{ ...choice, question: "" }],
    error: async (p) => {
      await saveButton(p).click()
      return p.getByText(/^Frage 1:/)
    },
  })
})

const fieldCases: readonly FieldCase[] = [
  {
    name: "missing solution",
    question: { ...choice, answers: ["Leise", "Laut", "Dumpf", "Hell"], solutions: [] },
    message: "Markiere eine Antwort als richtig.",
    field: (page) => page.getByRole("radio", { name: /Antwort A .*richtig/ }),
    fix: (page) => page.getByRole("radio", { name: /Antwort B .*richtig/ }).click(),
  },
  {
    name: "blank marked answer",
    question: { ...choice, answers: ["Leise", "Laut", "Dumpf", " "], solutions: [3] },
    message: "Die als richtig markierte Antwort D ist leer.",
    field: (page) => page.getByTestId("answer-input-3"),
    fix: (page) => page.getByTestId("answer-input-3").fill("Hell"),
  },
  {
    name: "missing accepted answer",
    question: { ...base, type: "type-answer", acceptedAnswers: [] },
    message: "Gib mindestens eine gültige Antwort an.",
    field: (page) => page.getByRole("textbox", { name: "Richtige Antwort 1" }),
    fix: (page) => page.getByRole("textbox", { name: "Richtige Antwort 1" }).fill("Leise"),
  },
  {
    name: "missing second solution",
    question: { ...choice, type: "multiple-select", answers: ["Leise", "Laut", "", " "], solutions: [0] },
    message: "Wähle mindestens zwei richtige Antworten aus.",
    field: (page) => page.getByRole("checkbox", { name: /Antwort B .*richtig/ }),
    fix: (page) => page.getByRole("checkbox", { name: /Antwort B .*richtig/ }).click(),
  },
  {
    name: "marked empty answer",
    question: { ...choice, type: "multiple-select", answers: ["Leise", "Laut", "", " "], solutions: [0, 3] },
    message: "Die als richtig markierte Antwort D ist leer.",
    field: (page) => page.getByTestId("answer-input-3"),
    fix: (page) => page.getByTestId("answer-input-3").fill("Hell"),
  },
  {
    name: "blank line",
    question: { ...choice, type: "poll", answers: ["Leise", ""], solutions: [] },
    message: "Eine Antwort darf nicht leer sein",
    field: (page) => page.getByTestId("answer-input-1"),
    fix: (page) => page.getByTestId("answer-input-1").fill("Laut"),
  },
]

for (const fieldCase of fieldCases) {
  for (const viewport of tablets) {
    const size = `${viewport.width}x${viewport.height}`
    test(`saving with a ${fieldCase.name} shows one message at the focused field at ${size}`, async ({ page }) => {
      await expectFieldErrorMessage(page, fieldCase, viewport)
    })
  }
}

test("every control shows the same focus outline in the type-answer form", async ({ page }) => {
  await expectFormFocusOutline(page, forms["type-answer"])
})

test("cards of the type-answer form match the question card", async ({ page }) => {
  await expectFormCardsMatch(page, "type-answer", forms["type-answer"])
})
