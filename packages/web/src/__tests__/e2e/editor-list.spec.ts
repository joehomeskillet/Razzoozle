// Layout and interaction checks for the editor question rail / list.
import { expect, test, type Page } from "@playwright/test"
import {
  TITLE,
  base,
  box,
  choice,
  deck,
  dropPin,
  laptop,
  openFixture,
  openList,
  openSettings,
  quizTitle,
  registerEditorFixture,
  saveButton,
  shoot,
  slider,
  slides,
  tablets,
  textRect,
} from "./editorFixture"

registerEditorFixture()

const rowMenu = (page: Page, n: number) => page.getByRole("button", { name: `Aktionen für Frage ${n}` })
const rowAction = async (page: Page, n: number, name: string | RegExp) => {
  await openList(page)
  await slides(page).nth(n - 1).hover()
  await rowMenu(page, n).click()
  await page.getByRole("menuitem", { name }).click()
}

test("one_tab_stop between save and the question text", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: Array.from({ length: 28 }, (_, index) => ({ ...choice, question: `Frage ${index + 1}` })),
  })
  await saveButton(page).focus()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("button", { name: "Frage hinzufügen", exact: true })).toBeFocused()
  await slides(page).first().focus()
  await page.keyboard.press("Tab")
  const title = page.getByRole("textbox", { name: "Fragetext", exact: true })
  if (!(await title.evaluate((field) => document.activeElement === field))) await page.keyboard.press("Tab")
  await expect(title).toBeFocused()
})

test("fixed rows keep their order on a double click", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const rows = slides(page)
  const order = await rows.evaluateAll((entries) => entries.map((entry) => entry.id))
  const heights = () => rows.evaluateAll((entries) => entries.map((entry) => entry.getBoundingClientRect().height))
  expect(await heights()).toEqual(Array(deck.length).fill(52))
  const third = await box(rows.nth(2))
  await page.mouse.dblclick(196, third.y + third.height * 0.75)
  await expect(rows.nth(2)).toHaveAttribute("aria-current", "true")
  expect(await rows.evaluateAll((entries) => entries.map((entry) => entry.id))).toEqual(order)
  expect(await heights()).toEqual(Array(deck.length).fill(52))
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 1536, height: 864 }, { width: 390, height: 844 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`question rail at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
    await expect(slides(page)).toHaveCount(deck.length)
    await shoot(page, `liste-${size}`)
    await expect(page.getByTestId("editor-preview")).toBeInViewport({ ratio: 1 })
    await page.keyboard.press("Tab")
    await expect(page.getByTestId("editor-exit")).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(page.locator("#quiz-cover-trigger")).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(quizTitle(page)).toBeFocused()
    await openList(page)
    await expect(slides(page).nth(5)).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole("button", { name: "Frage hinzufügen" })).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole("button", { name: "Aus Katalog", exact: true })).toBeInViewport({ ratio: 1 })
    await expect(slides(page).first()).toContainText("Eine richtige Antwort · 20 s")
    await expect(slides(page).nth(1)).toContainText("Wahr oder falsch · 20 s")
  })
}

test.describe("question rail touch", () => {
  test.use({ hasTouch: true })
  test("a second tap on a newly opened card cannot delete it", async ({ page }) => {
    await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
    const third = slides(page).nth(2)
    const card = await box(third)
    const tap = () => page.touchscreen.tap(card.x + card.width / 2, card.y + card.height / 2)
    await tap()
    await expect(third).toHaveAttribute("aria-current", "true")
    await tap()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(third).toHaveAttribute("aria-current", "true")
  })
})

test("question rail moves to a chosen position via the menu", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  await rowAction(page, 1, /Verschieben/)
  const dialog = page.getByRole("dialog", { name: "Frage verschieben" })
  const position = dialog.getByLabel("Neue Position")
  await expect(position).toBeFocused()
  await position.selectOption({ label: "3" })
  await dialog.getByRole("button", { name: "Verschieben", exact: true }).click()
  await expect(slides(page).nth(2)).toContainText("Hauptstadt")
  await expect(slides(page).nth(2)).toBeFocused()
})

test("question rail Ctrl+Z undoes a move without editing the last answer", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const answer = page.getByTestId("answer-input-3")
  await answer.press("End")
  await page.keyboard.type(" neu")
  await expect(answer).toHaveValue("Genf neu")
  await slides(page).first().press("Alt+ArrowDown")
  await expect(slides(page).nth(1)).toContainText("Hauptstadt")
  await page.keyboard.press("Control+z")
  await expect(answer).toHaveValue("Genf neu")
  await expect(slides(page).first()).toContainText("Hauptstadt")
  await expect(slides(page).nth(1)).toContainText("Rhein")
  await page.keyboard.press("Control+z")
  await expect(answer).toHaveValue("Genf neu")
  await answer.focus()
  await page.keyboard.press("Control+z")
  await expect(answer).not.toHaveValue("Genf neu")
})

test("question rail Cmd+Z undoes duplication and deletion", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const order = await slides(page).allTextContents()
  await rowAction(page, 1, "Verdoppeln")
  await expect(slides(page)).toHaveCount(deck.length + 1)
  await page.keyboard.press("Meta+z")
  expect(await slides(page).allTextContents()).toEqual(order)
  await rowAction(page, 1, "Löschen")
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click()
  await expect(slides(page)).toHaveCount(deck.length - 1)
  await page.keyboard.press("Meta+z")
  expect(await slides(page).allTextContents()).toEqual(order)
})

test("dragging the question text reorders without selecting text", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const start = await textRect(slides(page).first().locator("p").first())
  const end = await box(slides(page).nth(2))
  const x = start.left + 4
  await page.mouse.move(x, (start.top + start.bottom) / 2)
  await page.mouse.down()
  await page.mouse.move(x, end.y + end.height / 2, { steps: 20 })
  // The dragged row, and only this one, has an edge in ink.
  const dragged = page.locator("[data-rfd-draggable-id]").filter({ hasText: "Hauptstadt" })
  const framed = () => page.locator("[data-rfd-draggable-id]").evaluateAll((rows) => rows
    .filter((row) => getComputedStyle(row).outlineStyle === "solid").map((row) => row.textContent))
  await expect(dragged).toHaveCSS("outline", `${await dragged.evaluate((row) => {
    const probe = row.ownerDocument.body.appendChild(document.createElement("i"))
    probe.style.color = "var(--ink)"
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  })} solid 2px`)
  expect(await framed()).toEqual([await dragged.textContent()])
  await page.mouse.up()
  await expect(slides(page).first()).toContainText("Rhein")
  await expect(slides(page).nth(2)).toContainText("Hauptstadt")
  expect(await framed()).toEqual([])
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("")
})

for (const question of [{ ...deck[3], question: "Bildfrage" }, { ...dropPin, question: "Bildfrage" }]) {
  test(`dragging a ${question.type} thumbnail reorders the question`, async ({ page }) => {
    await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [question, ...deck.slice(0, 2)] })
    const image = slides(page).first().locator("img")
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    const start = await box(image)
    const end = await box(slides(page).nth(2))
    const x = start.x + start.width / 2
    await page.mouse.move(x, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, end.y + end.height / 2, { steps: 20 })
    await page.mouse.up()
    await expect(slides(page).nth(2)).toContainText("Bildfrage")
    await expect(slides(page).nth(2).locator("img")).toHaveJSProperty("draggable", false)
  })
}

test("question rail moves a focused card by keyboard and opens it with Enter", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const second = slides(page).nth(1)
  await slides(page).first().focus()
  await page.keyboard.press("End")
  await expect(slides(page).last()).toBeFocused()
  await page.keyboard.press("Home")
  await expect(slides(page).first()).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(second).toBeFocused()
  await page.keyboard.press("Alt+ArrowDown")
  const third = slides(page).nth(2)
  await expect(third).toBeFocused()
  await expect(third).toContainText("Rhein")
  await expect(slides(page).first()).toHaveAttribute("aria-current", "true")
  await third.press("Enter")
  await expect(third).toHaveAttribute("aria-current", "true")
})

test("question rail error jumps focus the term and clear fixed questions", async ({ page }) => {
  const pair = {
    ...base,
    question: "Was gehört zusammen?",
    type: "matching",
    leftItems: [{ label: "", options: ["Bern", "Paris"], correctIndex: 0 }],
  }
  await openFixture(page, laptop, "renderShell", {
    subject: "Rund um die Schweiz",
    questions: [deck[0], pair, { ...choice, question: "" }, deck[1], { ...choice, solutions: [] }],
  })
  await saveButton(page).click()
  await expect(page.getByTestId("matching-label-0")).toBeVisible()
  await shoot(page, "fehler")
  await expect(page.getByTestId("matching-label-0")).toBeFocused()
  const band = page.getByRole("alert").filter({ hasText: "unvollständig" })
  await expect(band).toHaveText("3 Fragen sind unvollständig: 2, 3, 5")
  await expect(slides(page).nth(1)).toHaveAccessibleDescription(/Nicht spielbereit/)
  await page.getByTestId("matching-label-0").fill("Schweiz")
  await expect(band).toHaveText("2 Fragen sind unvollständig: 3, 5")
  await expect(slides(page).nth(1)).not.toHaveAccessibleDescription(/Nicht spielbereit/)
  await band.getByRole("button", { name: "Frage 3" }).press("Enter")
  await expect(page.getByRole("textbox", { name: "Fragetext", exact: true })).toBeFocused()
})

test("question rail delete and undo from the keyboard", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
  const first = slides(page).first()
  await first.focus()
  await page.keyboard.press("Tab")
  await expect(rowMenu(page, 1)).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.press("End")
  await expect(page.getByRole("menuitem", { name: "Löschen" })).toBeFocused()
  await page.keyboard.press("Enter")
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click()
  await expect(slides(page)).toHaveCount(deck.length - 1)
  await shoot(page, "geloescht")
  await page.getByRole("button", { name: "Rückgängig" }).press("Enter")
  await expect(first).toContainText("Hauptstadt")
  await expect(first).toBeFocused()
})

test("question rail multi selection cannot empty a quiz", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck.slice(0, 2) })
  await slides(page).first().click({ modifiers: ["Control"] })
  await slides(page).nth(1).click({ modifiers: ["Control"] })
  await shoot(page, "mehrfach")
  await expect(page.getByRole("toolbar").getByRole("button", { name: "Löschen" })).toBeDisabled()
  await expect(page.getByText("Mindestens eine Frage muss bleiben")).toBeVisible()
  await expect(page.getByRole("checkbox", { name: "Alle auswählen" })).toBeChecked()
  await expect(page.getByRole("checkbox", { name: "Frage 2 auswählen" })).toBeChecked()
})

test("Shift-click selects a range from the open question", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  await slides(page).nth(1).click()
  await slides(page).nth(3).click({ modifiers: ["Shift"] })
  await expect(page.getByRole("toolbar")).toHaveAccessibleName("3 ausgewählt")
  await expect(page.getByRole("checkbox", { name: "Frage 1 auswählen" })).not.toBeChecked()
  await expect(page.getByRole("checkbox", { name: "Frage 2 auswählen" })).toBeChecked()
  await expect(page.getByRole("checkbox", { name: "Frage 4 auswählen" })).toBeChecked()
})

test("bulk settings can be undone with Ctrl+Z outside a text field", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  await slides(page).first().click({ modifiers: ["Control"] })
  await slides(page).nth(1).click({ modifiers: ["Control"] })
  const trigger = page.getByRole("button", { name: "Zeit oder Punkte ändern" })
  await trigger.click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("spinbutton", { name: "Antwortzeit" }).fill("45")
  await dialog.getByRole("combobox", { name: "Punkte" }).selectOption("double")
  await dialog.getByRole("button", { name: "Übernehmen" }).click()
  await expect(trigger).toBeFocused()
  await expect(slides(page).first()).toContainText("45 s")
  await expect(slides(page).nth(1)).toContainText("45 s")
  await expect(page.getByRole("combobox", { name: "Punkte" })).toHaveValue("double")
  const undo = page.getByRole("button", { name: "Rückgängig", exact: true })
  await expect(undo).toBeVisible()

  const answer = page.getByTestId("answer-input-3")
  await answer.press("End")
  await page.keyboard.type("s")
  await expect(answer).toHaveValue("Genfs")
  await page.keyboard.press("Control+z")
  await expect(answer).toHaveValue("Genf")
  await expect(slides(page).first()).toContainText("45 s")

  await trigger.focus()
  await page.keyboard.press("Control+z")
  await expect(undo).toBeHidden()
  await expect(slides(page).first()).toContainText("20 s")
  await expect(slides(page).nth(1)).toContainText("20 s")
  await expect(page.getByRole("combobox", { name: "Punkte" })).toHaveValue("normal")
})

test("bulk settings stay open on a no-op and report only changed questions", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [deck[0], { ...deck[1], time: 45 }, deck[2]],
    toasts: true,
  })
  await slides(page).first().click({ modifiers: ["Control"] })
  await slides(page).nth(1).click({ modifiers: ["Control"] })
  await page.getByRole("button", { name: "Zeit oder Punkte ändern" }).click()
  const dialog = page.getByRole("dialog")
  const apply = dialog.getByRole("button", { name: "Übernehmen" })
  await dialog.getByRole("combobox", { name: "Punkte" }).selectOption("normal")
  await apply.click()
  await expect(dialog.getByRole("status")).toHaveText("Es gab nichts zu ändern.")
  await expect(page.getByText(/Einstellungen für .* übernommen/)).toHaveCount(0)

  await dialog.getByRole("spinbutton", { name: "Antwortzeit" }).fill("45")
  await expect(dialog.getByText("Es gab nichts zu ändern.")).toBeHidden()
  await apply.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText("Einstellungen für 1 Frage übernommen")).toBeVisible()
  await expect(slides(page).first()).toContainText("45 s")
  await expect(slides(page).nth(2)).toContainText("20 s")
})

test("Ctrl+S saves nothing behind an open window or menu", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const saved = () => page.evaluate(() => !!(window as unknown as { lastQuizUpdate: () => unknown }).lastQuizUpdate())
  await slides(page).first().click({ modifiers: ["Control"] })
  await slides(page).nth(1).click({ modifiers: ["Control"] })
  await page.getByRole("button", { name: "Zeit oder Punkte ändern" }).click()
  const time = page.getByRole("dialog").getByRole("spinbutton", { name: "Antwortzeit" })
  await time.fill("45")
  await page.keyboard.press("Control+s")
  expect(await saved()).toBe(false)
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(time).toHaveValue("45")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await rowMenu(page, 1).click()
  await expect(page.getByRole("menu")).toBeVisible()
  await page.keyboard.press("Control+s")
  expect(await saved()).toBe(false)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)

  await page.keyboard.press("Control+s")
  await expect.poll(saved).toBe(true)
})

test("a duplicated question keeps the focus once the menu is gone", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  await slides(page).first().focus()
  await page.keyboard.press("Tab")
  await expect(rowMenu(page, 1)).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("menuitem", { name: "Verdoppeln" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(slides(page)).toHaveCount(deck.length + 1)
  await expect(page.getByRole("menu")).toHaveCount(0)
  // The menu gives the focus back a moment after it has closed.
  await page.waitForTimeout(100)
  await expect(slides(page).nth(1)).toHaveAttribute("aria-current", "true")
  expect(await slides(page).nth(1).evaluate((el) => el === document.activeElement)).toBe(true)

  // Without a copy, the focus goes back to the button of the menu.
  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await page.waitForTimeout(100)
  await expect(rowMenu(page, 2)).toBeFocused()
})

test("the question menu outlines the action chosen with the keyboard", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  await slides(page).first().focus()
  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  const menu = page.getByRole("menu")
  const primary = await menu.evaluate((el) => {
    const probe = el.appendChild(document.createElement("div"))
    probe.style.color = "var(--color-primary)"
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  })
  for (const name of ["Verschieben", "Verdoppeln", "In Katalog übernehmen", "Löschen"]) {
    const item = menu.getByRole("menuitem", { name })
    await expect(item).toBeFocused()
    await expect(item).toHaveCSS("outline", `${primary} solid 2px`)
    // Inside the item, where the edge of the menu cannot cut it off.
    await expect(item).toHaveCSS("outline-offset", "-2px")
    if (name === "Verdoppeln") await shoot(page, "menue-fokus")
    await page.keyboard.press("ArrowDown")
  }
})

for (const viewport of [laptop, { width: 390, height: 844 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`eight-question editor and bulk settings at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: "Rund um die Schweiz",
      questions: [...deck, { ...dropPin, question: "Wo liegt der Gipfel?" }],
    })
    await expect(slides(page)).toHaveCount(8)
    await shoot(page, `editor-${size}`)
    await openList(page)

    await slides(page).first().click({ modifiers: ["Control"] })
    await slides(page).nth(1).click({ modifiers: ["Control"] })
    await slides(page).first().scrollIntoViewIfNeeded()
    await expect(page.getByRole("toolbar", { name: "2 ausgewählt" })).toBeVisible()
    await shoot(page, `mehrfachauswahl-${size}`)

    await page.getByRole("button", { name: "Zeit oder Punkte ändern" }).click()
    const dialog = page.getByRole("dialog", { name: "2 Fragen gemeinsam ändern" })
    await expect(dialog).toBeInViewport({ ratio: 1 })
    await dialog.getByRole("spinbutton", { name: "Antwortzeit" }).fill("45")
    await dialog.getByRole("combobox", { name: "Punkte" }).selectOption("double")
    await shoot(page, `zeit-oder-punkte-${size}`)
  })
}

for (const viewport of [laptop, { width: 390, height: 844 }]) {
  test(`answer A stays in place through delete, type change and undo at ${viewport.width}px`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE,
      questions: [choice, { ...choice, question: "Wie heisst diese Stadt?" }],
    })
    const answer = page.getByTestId("answer-input-0")
    await expect(answer).toBeVisible()
    // Opening the type control can scroll the mobile canvas. Measure its layout
    // position in the canvas, independent of where that control was scrolled.
    const answerY = () => answer.evaluate((input) => {
      let y = input.getBoundingClientRect().y
      for (let parent = input.parentElement; parent; parent = parent.parentElement) y += parent.scrollTop
      return y
    })
    const y = await answerY()
    const expectSameY = async () => expect.poll(answerY).toBeCloseTo(y, 0)

    await rowAction(page, 1, "Löschen")
    await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click()
    await expect(slides(page)).toHaveCount(1)
    const undo = page.getByRole("button", { name: "Rückgängig", exact: true })
    if (viewport.width < 768) {
      await slides(page).first().click()
      await expect(undo).toBeInViewport({ ratio: 1 })
    }
    await expectSameY()
    await undo.click()
    await expect(slides(page)).toHaveCount(2)
    await expectSameY()

    await openSettings(page)
    await page.getByTestId("question-type-trigger").click()
    await page.getByTestId("question-type-option-boolean").click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Typ wechseln" }).click()
    await expect(answer).toHaveValue("Wahr")
    await expectSameY()
    await undo.click()
    await expect(answer).toHaveValue(choice.answers[0])
    await expectSameY()
  })
}

test("question rail adds after the open question with keyboard focus", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
  const add = page.getByRole("button", { name: "Frage hinzufügen", exact: true })
  const title = page.getByRole("textbox", { name: "Fragetext", exact: true })
  await expect(add).toHaveAttribute("title", "Frage hinzufügen (Strg+Enter)")
  await page.keyboard.press("Control+Enter")
  await expect(page.getByTestId("question-type-list")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("question-type-list")).toBeHidden()
  await title.press("Control+Enter")
  await expect(page.getByTestId("question-type-list")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(title).toBeFocused()
  await title.press("Meta+Enter")
  await expect(page.getByTestId("question-type-list")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(title).toBeFocused()
  await add.press("Enter")
  await page.getByTestId("question-type-option-boolean").press("Enter")
  await expect(slides(page)).toHaveCount(deck.length + 1)
  await shoot(page, "neu")
  await expect(title).toBeFocused()
  await expect(page.getByTestId("answer-input-0")).toHaveValue("Wahr")
  await expect(slides(page).nth(1)).toHaveAttribute("aria-current", "true")
})

test("question rail restores the previous type", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
  await page.getByTestId("question-type-trigger").click()
  await page.getByTestId("question-type-option-boolean").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Typ wechseln" }).click()
  await expect(page.getByTestId("answer-input-0")).toHaveValue("Wahr")
  await shoot(page, "typ")
  await page.getByRole("button", { name: "Rückgängig" }).press("Enter")
  await expect(page.getByTestId("answer-input-1")).toHaveValue("Bern")
})

for (const action of ["Löschen", "Verdoppeln"]) {
  test(`question rail opens a card with one click after: ${action}`, async ({ page }) => {
    await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
    await slides(page).nth(3).click()
    await rowAction(page, 4, action)
    if (action === "Löschen") await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.locator('[id^="slide-"][aria-current="true"]')).toBeFocused()

    const next = slides(page).filter({ hasText: "Turm" })
    const target = await box(next)
    await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
    await expect(next).toHaveAttribute("aria-current", "true")
  })
}

for (const viewport of tablets) {
  const size = `${viewport.width}x${viewport.height}`
  for (const hotspotSpace of ["frame", "image"]) {
    test(`a drop-pin slide (${hotspotSpace}) keeps its title and thumbnail at ${size}`, async ({ page }) => {
      const space = hotspotSpace === "image" ? { hotspotSpace } : {}
      await openFixture(page, viewport, "renderShell", {
        subject: TITLE,
        questions: [
          { ...dropPin, ...space },
          { ...dropPin, ...space, question: "Wo auf dem Bild versteckt sich der Igel im Winter?" },
        ],
      })
      await expect(slides(page)).toHaveCount(2)
      await openList(page)
      await expect.poll(() => slides(page).locator("img").evaluateAll((all) =>
        all.every((el) => (el as HTMLImageElement).complete))).toBe(true)
      await shoot(page, `slide-drop-pin-${hotspotSpace}-${size}`)

      const starts: number[] = []
      for (const slide of await slides(page).all()) {
        const card = await box(slide)
        const title = slide.locator("p").first()
        expect((await box(title)).height).toBeGreaterThanOrEqual(14)
        const picture = await box(slide.locator("[data-pin-space]"))
        expect(picture.width).toBeLessThanOrEqual(32)
        expect(picture.height).toBeLessThanOrEqual(32)
        expect(picture.x).toBeGreaterThanOrEqual((await box(title)).x + (await box(title)).width)
        const text = await textRect(title)
        starts.push(text.left - card.x)
      }
      expect(Math.abs(starts[0]! - starts[1]!)).toBeLessThanOrEqual(1)
    })
  }

  test(`a long question with a formula stays on one line at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE,
      questions: [{ ...slider, question: "Berechne \\(\\frac{3}{4}\\) und gib das Ergebnis auf der Skala an, nachdem du den Bruch vereinfacht hast." }],
    })
    await openList(page)
    const range = slides(page).getByText(/Berechne 3\/4/)
    await range.waitFor()
    await shoot(page, `slide-unit-${size}`)
    const frame = await box(range)
    const text = await textRect(range)
    expect(text.lines).toBe(1)
    // The box of a fallback font may be a pixel taller than its glyphs.
    expect(text.top).toBeGreaterThanOrEqual(frame.y - 1)
    expect(text.bottom).toBeLessThanOrEqual(frame.y + frame.height + 1)
  })
}
