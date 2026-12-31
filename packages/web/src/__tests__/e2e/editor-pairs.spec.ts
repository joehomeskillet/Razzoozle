// Layout and keyboard checks for pairs, gaps, sentences, sequences, drop-pin and maths.
import { expect, test, type Page } from "@playwright/test"
import {
  TITLE,
  base,
  box,
  dropPin,
  expectAddFocus,
  expectFieldErrorMessage,
  expectFormCardsMatch,
  expectFormFocusOutline,
  expectInside,
  expectReadableError,
  expectTabOrder,
  expectTouchSize,
  formSizes,
  forms,
  openFixture,
  registerEditorFixture,
  saveButton,
  shoot,
  tablets,
  typeCard,
  type AddFocusEntry,
  type ErrorCase,
  type FieldCase,
} from "./editorFixture"

registerEditorFixture()

const renderQuestion = (page: Page, question: object) =>
  openFixture(page, { width: 1366, height: 768 }, "renderShell", { subject: TITLE, questions: [{ ...base, ...question }] })

const savedQuestion = (page: Page) => page.evaluate(() =>
  (window as unknown as { lastQuizUpdate: () => { questions: object[] } | undefined }).lastQuizUpdate()?.questions[0])

test("label_fix_keeps_everything_else", async ({ page }) => {
  const leftItems = ["Tesin", "Bern"].map((label, i) => ({
    label, options: Array.from({ length: 12 }, (_, j) => `${i}-${j}`), correctIndex: i ? 3 : 11,
  }))
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE, questions: [{ ...base, type: "matching", leftItems }], unchanged: true,
  })
  const term = page.getByTestId("matching-label-0")
  const saveState = page.getByTestId("editor-save-state")
  await expect(term).toBeVisible()
  await expect(saveState).toHaveText("Alles gespeichert")
  await term.fill("Tessin")
  await expect(saveState).toHaveText("Entwurf in diesem Browser")
  await expect(page.getByText("Falsche Antworten zu «Tessin»")).toBeVisible()
  await expect(page.getByRole("button", { name: "Falsche Antwort hinzufügen" })).toHaveCount(0)
  await saveButton(page).click()
  await expect.poll(() => savedQuestion(page)).toEqual({
    ...base, type: "matching", leftItems: [{ ...leftItems[0], label: "Tessin" }, leftItems[1]],
  })
})

const sharedOptions = ["Extra", "Bern", "Thun"]
const editedOptions = ["Extra2", "Bern", "Thun"]
const ownOptions = ["Altdorf", "Flüelen"]

for (const [list, options, correctIndex, restored] of [
  ["shared", sharedOptions, 1, editedOptions],
  ["shared with the same solution", sharedOptions, 2, editedOptions],
  ["individual", ownOptions, 0, ownOptions],
] as const) {
  test(`undo pair removal after editing a distractor: ${list}`, async ({ page }) => {
    await renderQuestion(page, { type: "matching", leftItems: [
      { label: "Bern", options: sharedOptions, correctIndex: 2 },
      { label: "Uri", options, correctIndex },
    ] })
    await page.getByRole("button", { name: "Paar entfernen" }).last().click()
    await page.getByRole("textbox", { name: "Falsche Antwort 1" }).fill("Extra2")
    await page.getByRole("button", { name: "Rückgängig", exact: true }).click()
    await saveButton(page).click()
    await expect.poll(() => savedQuestion(page)).toMatchObject({ leftItems: [
      { label: "Bern", options: editedOptions, correctIndex: 2 },
      { label: "Uri", options: restored, correctIndex },
    ] })
  })
}

test("undo pair removal reuses the answer now entered as a distractor", async ({ page }) => {
  await renderQuestion(page, { type: "matching", leftItems: [
    { label: "Bern", options: sharedOptions, correctIndex: 2 },
    { label: "Uri", options: sharedOptions, correctIndex: 1 },
  ] })
  await page.getByRole("button", { name: "Paar entfernen" }).last().click()
  await page.getByRole("textbox", { name: "Falsche Antwort 1" }).fill("Bern")
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click()
  await expect(page.getByRole("textbox", { name: "Falsche Antwort 1" })).toHaveCount(0)
  await saveButton(page).click()
  await expect.poll(() => savedQuestion(page)).toMatchObject({ leftItems: [
    { label: "Bern", options: ["Bern", "Thun"], correctIndex: 1 },
    { label: "Uri", options: ["Bern", "Thun"], correctIndex: 0 },
  ] })
})

test("three_cantons_in_six_fields", async ({ page }) => {
  await renderQuestion(page, { type: "matching", leftItems: [{ label: "", options: ["", ""], correctIndex: 0 }] })
  const pairs = [["Tessin", "Bellinzona"], ["Wallis", "Sitten"], ["Uri", "Altdorf"]] as const
  await page.getByTestId("matching-label-0").click()
  for (const [i, [term, match]] of pairs.entries()) {
    if (i) await page.keyboard.press("Enter")
    await expect(page.getByTestId(`matching-label-${i}`)).toBeFocused()
    await page.keyboard.type(term)
    await page.keyboard.press("Tab")
    await expect(page.getByTestId(`matching-match-${i}`)).toBeFocused()
    await page.keyboard.type(match)
  }
  await page.keyboard.press("Control+s")
  await expect.poll(() => savedQuestion(page)).toMatchObject({
    leftItems: pairs.map(([label], correctIndex) => ({ label, options: ["Bellinzona", "Sitten", "Altdorf"], correctIndex })),
  })
})

test("a matching prefix keeps its distractor through typing and undo until an exact match blurs", async ({ page }) => {
  const options = ["4", "6", "1", "2"]
  await renderQuestion(page, {
    type: "matching",
    leftItems: ["2+2", "3+3", "3·4"].map((label, i) => ({ label, options, correctIndex: i < 2 ? i : -1 })),
  })
  const match = page.getByTestId("matching-match-2")
  const firstWrong = page.getByTestId("matching-item-0-opt-2")
  await match.press("1")
  await expect(firstWrong).toHaveValue("1")
  await match.press("2")
  await expect(match).toHaveValue("12")
  await match.press("ControlOrMeta+z")
  await expect(match).not.toHaveValue("12")
  await expect(firstWrong).toHaveValue("1")
  await match.press("ControlOrMeta+Shift+z")
  await expect(match).toHaveValue("12")
  await match.press("Tab")
  await expect(firstWrong).toHaveValue("1")
  await match.fill("1")
  await expect(firstWrong).toHaveValue("1")
  await match.press("Tab")
  await expect(firstWrong).toHaveCount(0)

  const secondWrong = page.getByTestId("matching-item-0-opt-3")
  await match.fill("2")
  await expect(secondWrong).toHaveValue("2")
  await match.press("ControlOrMeta+s")
  await expect(secondWrong).toHaveCount(0)
  await expect.poll(() => savedQuestion(page)).toMatchObject({
    leftItems: [0, 1, 2].map(correctIndex => ({ options: ["4", "6", "2"], correctIndex })),
  })
})

const selectText = async (page: Page, start: number, end: number) => {
  const sentence = page.getByRole("textbox", { name: "Ganzer Satz" })
  await sentence.focus()
  await sentence.evaluate((el: HTMLTextAreaElement, range) => el.setSelectionRange(range[0], range[1]), [start, end] as const)
}

test("editing a reopened gap renames the distractor that repeats its solution", async ({ page }) => {
  await renderQuestion(page, { type: "fill-blank", segments: ["", " und ", "."], slots: [
    { options: ["Genfersee", "Neuenburgersee"], correctIndex: 0 },
    { options: ["Genfersee", "Bodensee", "Neuenburgersee"], correctIndex: 2 },
  ] })
  await selectText(page, 1, 10)
  await page.keyboard.insertText("Genfer See")
  await saveButton(page).click()
  await expect.poll(() => savedQuestion(page)).toMatchObject({ slots: [
    { options: ["Genfer See", "Neuenburgersee"], correctIndex: 0 },
    { options: ["Genfer See", "Bodensee", "Neuenburgersee"], correctIndex: 2 },
  ] })
})

test("equal_solutions_keep_their_own_distractors", async ({ page }) => {
  const formula = "\\(f(x, y)\\)"
  const slots = [{ options: ["der", "1,5"], correctIndex: 0 }, { options: [formula, "der"], correctIndex: 1 }]
  await renderQuestion(page, { type: "fill-blank", segments: ["Heute ", " und ", "."], slots })
  const sentence = page.getByRole("textbox", { name: "Ganzer Satz" })
  await expect(sentence).toHaveValue("Heute [der] und [der].")
  await selectText(page, 0, 5)
  await page.getByRole("button", { name: "Auswahl als Lücke" }).click()
  await expect(sentence).toHaveValue("[Heute] [der] und [der].")
  const gaps = page.getByRole("group", { name: "Falsche Antworten für «der»" })
  await page.getByRole("button", { name: "Lücke entfernen" }).first().click()
  await expect(sentence).toHaveValue("Heute [der] und [der].")
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click()
  await expect(sentence).toHaveValue("[Heute] [der] und [der].")
  await gaps.first().getByRole("button", { name: "Lücke entfernen" }).click()
  await expect(sentence).toHaveValue("[Heute] der und [der].")
  await expect(gaps.getByRole("textbox")).toHaveValue("f(x, y)")
  await sentence.press("Control+z")
  await expect(sentence).toHaveValue("[Heute] [der] und [der].")
  await expect(gaps.first().getByRole("textbox")).toHaveValue("1,5")
  await expect(gaps.last().getByRole("textbox")).toHaveValue("f(x, y)")
  await saveButton(page).click()
  const expected = { type: "fill-blank", segments: ["", " ", " und ", "."], slots: [
    { options: ["Heute", "der"], correctIndex: 0 },
    { options: ["der", "1,5"], correctIndex: 0 },
    { options: [formula, "der"], correctIndex: 1 },
  ] }
  await expect.poll(() => savedQuestion(page)).toMatchObject(expected)
  await renderQuestion(page, (await savedQuestion(page))!)
  await expect(sentence).toHaveValue("[Heute] [der] und [der].")
  await expect(gaps.first().getByRole("textbox")).toHaveValue("1,5")
  await expect(gaps.last().getByRole("textbox")).toHaveValue("f(x, y)")
})

test("undo distractor removal keeps a later sentence correction", async ({ page }) => {
  const slots = [{ options: ["1,5", "zwei"], correctIndex: 1 }]
  await renderQuestion(page, { type: "fill-blank", segments: ["Das is ", "."], slots })
  await page.getByRole("button", { name: "Option 1 entfernen" }).click()
  await selectText(page, 6, 6)
  await page.keyboard.type("t")
  const undo = page.getByRole("button", { name: "Rückgängig", exact: true })
  await expect(undo).toBeVisible()
  await undo.click()
  await saveButton(page).click()
  await expect.poll(() => savedQuestion(page)).toMatchObject({ segments: ["Das ist ", "."], slots })
})

test("gap marks ignore brackets and stop at eight", async ({ page }) => {
  await renderQuestion(page, { type: "fill-blank", segments: ["", ""], slots: [{ options: ["", ""], correctIndex: 0 }] })
  const sentence = page.getByRole("textbox", { name: "Ganzer Satz" })
  await expect(sentence).toHaveValue("")
  await sentence.fill("[1] a b c d e f g h")
  const mark = page.getByRole("button", { name: "Auswahl als Lücke" })
  await mark.click()
  await expect(page.getByText("Streiche zuerst ein Wort an.")).toBeVisible()
  for (let start = 18; start >= 4; start -= 2) {
    await selectText(page, start, start + 1)
    await mark.click()
  }
  await expect(mark).toHaveCount(0)
  await expect(sentence).toHaveValue("[1] [a] [b] [c] [d] [e] [f] [g] [h]")
  await selectText(page, 5, 5)
  await sentence.press("Backspace")
  await expect(sentence).toHaveValue("[1] a [b] [c] [d] [e] [f] [g] [h]")
  await expect(mark).toBeVisible()
  await sentence.press("Control+z")
  await expect(mark).toHaveCount(0)
})

test("new false answers stay in individual fields", async ({ page }) => {
  await renderQuestion(page, { type: "fill-blank", slots: [], segments: ["Das ist eins."] })
  await selectText(page, 8, 12)
  await page.getByRole("button", { name: "Auswahl als Lücke" }).click()
  const group = page.getByRole("group", { name: "Falsche Antworten für «eins»" })
  const wrong = ["1,5", "\\(f(x, y)\\)"]
  for (const text of wrong) {
    await group.getByRole("button", { name: "Falsche Antwort hinzufügen" }).click()
    await expect(group.getByRole("textbox").last()).toBeFocused()
    await page.keyboard.insertText(text)
  }
  await saveButton(page).click()
  await expect.poll(() => savedQuestion(page)).toMatchObject({
    segments: ["Das ist ", "."], slots: [{ options: ["eins", ...wrong], correctIndex: 0 }],
  })
})

const maths = { type: "mathematik", question: "Wie viel?", correct: 1, tolerance: 0, decimals: 0, cooldown: 5, time: 20 }

for (const viewport of formSizes) {
  const size = `${viewport.width}x${viewport.height}`
  for (const type of ["sentence-builder", "sequencing", "fill-blank", "matching"] as const) {
    test(`${type} keeps every control inside its card at ${size}`, async ({ page }) => {
      await openFixture(page, viewport, "renderEditor", forms[type])
      const card = typeCard(page)
      await card.scrollIntoViewIfNeeded()
      await shoot(page, `${type}-${size}`)
      await expectInside(card)
      await expectTouchSize(card.locator("button"))
      if (type === "fill-blank" || type === "matching") await expectTouchSize(card.getByRole("textbox"))
    })
  }
}

for (const language of ["de", "fr"]) {
  for (const viewport of [{ width: 820, height: 1180 }, { width: 1024, height: 768 }, { width: 1366, height: 768 }]) {
    const size = `${viewport.width}x${viewport.height}`
    test(`drop-pin coordinates line up at ${size} in ${language}`, async ({ page }) => {
      await page.addInitScript((value) => {
        ;(window as unknown as { editorLanguage: string }).editorLanguage = value
      }, language)
      await openFixture(page, viewport, "renderEditor", forms["drop-pin"])
      const fields = ["x", "y", "w", "h"].map((key) => page.getByTestId(`droppin-${key}-0`))
      await expect(fields[0]).toBeHidden()
      await typeCard(page).locator("summary").click()
      await fields[0].scrollIntoViewIfNeeded()
      await shoot(page, `drop-pin-${language}-${size}`)
      const boxes = await Promise.all(fields.map(box))
      // Two columns until the middle column has room for one row.
      const rows = viewport.width >= 1280 ? [boxes] : [boxes.slice(0, 2), boxes.slice(2)]
      for (const row of rows) {
        for (const rect of row) expect(Math.abs(rect.y - row[0].y)).toBeLessThanOrEqual(1)
      }
      for (const key of ["x", "y", "w", "h"]) {
        const percent = page.getByTestId(`droppin-percent-${key}-0`)
        const lines = await percent.evaluate((el) =>
          el.getClientRects().length && el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))
        expect(lines).toBeLessThan(1.5)
      }
      await expectInside(typeCard(page))
    })
  }
}

test("a decimal comma counts in the drop-pin coordinates", async ({ page }) => {
  await renderQuestion(page, forms["drop-pin"])
  await page.locator("summary").filter({ hasText: "Mit Zahlen setzen" }).click()
  const left = page.getByTestId("droppin-x-0")
  await left.fill("")
  await left.pressSequentially("4,5")
  await saveButton(page).click()
  await expect.poll(() => savedQuestion(page)).toMatchObject({
    hotspots: [{ x: 0.045, y: 0.25, w: 0.375, h: 0.5 }],
  })
})

test("a decimal comma counts in the maths fields", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [{
      ...base,
      type: "mathematik",
      tolerance: 0,
      decimals: 2,
    }],
  })
  for (const [field, typed, shown] of [["mathe-correct", "-0,75", "-0.75"], ["mathe-tolerance", "0,1", "0.1"]] as const) {
    await page.getByTestId(field).click()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.type(typed)
    await expect(page.getByTestId(field)).toHaveValue(shown)
  }
  await saveButton(page).click()
  await expect.poll(() => savedQuestion(page)).toMatchObject({ correct: -0.75, tolerance: 0.1 })
})

const addEntries: readonly AddFocusEntry[] = [
  ["sentence-builder", "Baustein hinzufügen", null],
  ["fill-blank", "Falsche Antwort hinzufügen", "fillblank-slot-0-opt-2"],
  ["matching", "Paar hinzufügen", "matching-label-1"],
]

for (const entry of addEntries) {
  test(`the cursor lands in the new field of ${entry[0]}`, async ({ page }) => {
    await expectAddFocus(page, entry)
  })
}

test("removing an option by keyboard stays in its own pair", async ({ page }) => {
  const pair = (label: string) => ({ label, options: [label === "Hund" ? "Welpe" : "Kalb", "Fohlen", "Lamm"], correctIndex: 0 })
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...base, type: "matching", leftItems: [pair("Hund"), pair("Kuh")] }],
  })
  const second = page.getByRole("group", { name: "Falsche Antworten zu «Kuh»", exact: true })
  await second.getByRole("button", { name: "Option 2 entfernen" }).focus()
  await page.keyboard.press("Enter")
  await expect(second.getByRole("button", { name: "Falsche Antwort hinzufügen" })).toBeFocused()

  await page.getByRole("button", { name: "Paar entfernen" }).last().focus()
  await page.keyboard.press("Enter")
  await expect(second).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Paar hinzufügen" })).toBeFocused()
})

test("a place in a picture is drawn on the only picture of the canvas", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...forms["drop-pin"], hotspots: [] }],
  })
  const canvas = page.getByTestId("drop-pin-canvas")
  await expect(canvas).toBeInViewport({ ratio: 1 })
  // No media card of its own: the form of the zones holds the media line.
  await expect(page.getByTestId("question-media-card")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Bild wechseln" })).toBeVisible()
  const frame = await box(canvas)
  await page.mouse.move(frame.x + frame.width * 0.3, frame.y + frame.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(frame.x + frame.width * 0.6, frame.y + frame.height * 0.6, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByTestId("drop-pin-zone-0")).toBeVisible()
  await shoot(page, "drop-pin-drawn")
})

for (const [width, height] of [[1280, 720], [1366, 768], [1536, 864], [1024, 768]] as const) {
  test(`the whole picture to draw on fits below its media line at ${width}x${height}`, async ({ page }) => {
    // Changing a picture with AI adds a line. Only the lowest window has no room for both.
    await openFixture(page, { width, height }, "renderShell", {
      subject: TITLE,
      questions: [{ ...forms["drop-pin"], question: "Wo liegt der Gipfel?", media: { type: "image", url: "/media/hill.svg" } }],
      imageAiConfigured: height > 720,
    })
    await expect(page.getByText("Bild mit KI ändern")).toHaveCount(height > 720 ? 1 : 0)
    await shoot(page, `drop-pin-ganz-${width}x${height}`)
    await expect(page.getByTestId("drop-pin-zone-0")).toBeVisible()
    await expect(page.getByTestId("drop-pin-canvas")).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole("button", { name: "Bild wechseln" })).toBeInViewport({ ratio: 1 })
  })
}

const errorCases: readonly ErrorCase[] = [
  {
    name: "zone out of range",
    questions: [dropPin],
    error: async (page) => {
      await page.getByText("Mit Zahlen setzen").first().click()
      await page.getByTestId("droppin-x-0").fill("200")
      return page.getByTestId("droppin-range-error-0-x")
    },
  },
  ...(["correct", "tolerance", "decimals"] as const).map((field, index) => ({
    name: `maths ${field}`,
    questions: [maths],
    error: async (page: Page) => {
      const hint = page.locator(`#mathe-${field}-hint`)
      await hint.locator("..").locator("input").fill(["", "-1", "9"][index]!)
      return hint
    },
  })),
]

for (const errorCase of errorCases) {
  test(`the ${errorCase.name} error is readable`, async ({ page }) => {
    await expectReadableError(page, errorCase)
  })
}

const fieldCases: readonly FieldCase[] = [
  {
    name: "repeated blank option",
    question: { ...base, type: "fill-blank", segments: ["Der", "schläft."], slots: [{ options: ["Igel", "Fuchs", " Igel "], correctIndex: 0 }] },
    message: "Antworten dürfen nicht doppelt vorkommen.",
    field: (page) => page.getByTestId("fillblank-slot-0-opt-2"),
    fix: (page) => page.getByTestId("fillblank-slot-0-opt-2").fill("Dachs"),
  },
  {
    name: "repeated pair option",
    question: {
      ...base,
      type: "matching",
      leftItems: [
        { label: "Hund", options: ["Welpe", "Kätzchen"], correctIndex: 0 },
        { label: "Katze", options: ["Kätzchen", "Kätzchen"], correctIndex: 1 },
      ],
    },
    message: "Antworten dürfen nicht doppelt vorkommen.",
    field: (page) => page.getByTestId("matching-match-1"),
    fix: (page) => page.getByTestId("matching-match-1").fill("Welpe"),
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

for (const [name, options, correctIndex, message] of [
  ["empty match", ["Welpe", "Kätzchen"], -1, "Gib die passende Antwort ein."],
  ["only one choice", ["Welpe"], 0, "Ergänze ein zweites Paar oder eine falsche Antwort."],
] as const) {
  test(name, async ({ page }) => {
    await expectFieldErrorMessage(page, {
      name, question: { ...base, type: "matching", leftItems: [{ label: "Hund", options, correctIndex }] },
      message, field: page => page.getByTestId("matching-match-0"),
      fix: async page => {
        if (correctIndex < 0) await page.getByTestId("matching-match-0").fill("Welpe")
        else await page.getByRole("button", { name: "Falsche Antwort hinzufügen" }).click()
      },
    }, { width: 390, height: 844 })
  })
}

const pairTypes = [
  "sentence-builder",
  "sequencing",
  "fill-blank",
  "matching",
  "drop-pin",
  "mathematik",
] as const

for (const type of pairTypes) {
  test(`every control shows the same focus outline in the ${type} form`, async ({ page }) => {
    await expectFormFocusOutline(page, forms[type])
  })
}

for (const type of pairTypes) {
  test(`cards of the ${type} form match the question card`, async ({ page }) => {
    await expectFormCardsMatch(page, type, forms[type])
  })
}

for (const viewport of [{ width: 375, height: 667 }, { width: 820, height: 1180 }]) {
  const size = `${viewport.width}x${viewport.height}`
  for (const type of ["sentence-builder", "sequencing"] as const) {
    test(`${type} tabs in the order shown at ${size}`, async ({ page }) => {
      await openFixture(page, viewport, "renderEditor", forms[type])
      await expectTabOrder(page, typeCard(page))
    })
  }
}

test("the shared wrong answers appear once and apply to every pair", async ({ page }) => {
  await renderQuestion(page, { type: "matching", leftItems: ["Hund", "Kuh"].map((label, correctIndex) => ({
    label, options: ["Welpe", "Kalb"], correctIndex,
  })) })
  const add = page.getByRole("button", { name: "Falsche Antwort hinzufügen" })
  await add.click()
  await page.getByRole("textbox", { name: "Falsche Antwort 1" }).fill("Fohlen")
  await saveButton(page).click()
  await expect.poll(() => savedQuestion(page)).toMatchObject({
    leftItems: [0, 1].map(correctIndex => ({ options: ["Welpe", "Kalb", "Fohlen"], correctIndex })),
  })
})
