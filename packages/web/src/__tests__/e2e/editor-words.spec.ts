// Layout checks for the vocabulary list and word-type (wortarten) editors.
import { expect, test } from "@playwright/test"
import {
  TITLE,
  expectAddFocus,
  expectFormCardsMatch,
  expectFormFocusOutline,
  expectInside,
  expectReadableError,
  expectTouchSize,
  formSizes,
  forms,
  openFixture,
  registerEditorFixture,
  saveButton,
  shoot,
  slides,
  typeCard,
} from "./editorFixture"

registerEditorFixture()

const words = {
  type: "wortarten",
  question: "Welche Wortarten?",
  sentence: "Igel",
  tokens: ["Igel"],
  posSet: ["Nomen", "Verb"],
  solutions: [0],
  cooldown: 5,
  time: 20,
}

for (const viewport of formSizes) {
  const size = `${viewport.width}x${viewport.height}`
  test(`vokabelliste keeps every control inside its card at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderEditor", forms.vokabelliste)
    const card = typeCard(page)
    await card.scrollIntoViewIfNeeded()
    await shoot(page, `vokabelliste-${size}`)
    await expectInside(card)
    await expectTouchSize(card.locator("button"))
  })

  test(`the whole word stays readable at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderEditor", forms.wortarten)
    const word = typeCard(page).getByText("Gemeindeversammlung", { exact: true })
    await word.scrollIntoViewIfNeeded()
    await shoot(page, `wortarten-${size}`)
    expect(await word.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await expectInside(typeCard(page))
  })
}

test("the cursor lands in the new field of vokabelliste", async ({ page }) => {
  await expectAddFocus(page, ["vokabelliste", "Zeile hinzufügen", null])
})

test("the last word error is readable", async ({ page }) => {
  await expectReadableError(page, {
    name: "last word",
    questions: [words],
    error: async (p) => {
      await p.getByTestId("wortarten-editor-disable-0").click()
      return p.getByRole("alert")
    },
  })
})

test("saving with an open word list leads to its create button and an empty one to the first word", async ({ page }) => {
  const list = forms.vokabelliste
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...list, question: "" }, { ...list, vokabel: { ...list.vokabel, rows: [{ word: "", translation: "" }] } }],
  })
  const message = /Mach aus der Wortliste zuerst Fragen/
  await saveButton(page).click()
  const create = page.getByRole("button", { name: "Fragen erstellen" })
  await expect(create).toBeFocused()
  await expect(create).toHaveAccessibleDescription(message)
  await expect(create).toBeInViewport({ ratio: 1 })
  await expect(page.getByText(message).filter({ visible: true })).toBeInViewport({ ratio: 1 })

  await create.click()
  await expect(slides(page)).toHaveCount(3)
  await saveButton(page).click()
  await expect(page.getByRole("textbox", { name: "Wort", exact: true })).toBeFocused()
  await expect(page.getByText(/^Frage 3:/)).toHaveText(message)
})

const wordTypes = ["vokabelliste", "wortarten"] as const

for (const type of wordTypes) {
  test(`every control shows the same focus outline in the ${type} form`, async ({ page }) => {
    await expectFormFocusOutline(page, forms[type])
  })
}

for (const type of wordTypes) {
  test(`cards of the ${type} form match the question card`, async ({ page }) => {
    await expectFormCardsMatch(page, type, forms[type])
  })
}
