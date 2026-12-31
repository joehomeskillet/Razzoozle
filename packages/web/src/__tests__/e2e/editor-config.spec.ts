// Layout checks for question type selection, timing, scoring, slider settings and AI help.
import { expect, test, type Page } from "@playwright/test"
import { sliderToleranceRange, type SliderPrecision } from "@razzoozle/common/utils/slider"
import sliderCases from "../../../../common/src/validators/__fixtures__/slider-cases.json" with { type: "json" }
import {
  TITLE,
  box,
  choice,
  configAside,
  deManager,
  deQuizz,
  expectFieldErrorMessage,
  expectFormFocusOutline,
  expectTouchSize,
  forms,
  openFixture,
  openSettings,
  phones,
  points,
  registerEditorFixture,
  shoot,
  slider,
  slides,
  tablets,
  type FieldCase,
} from "./editorFixture"

registerEditorFixture()

const answerTime = (page: Page) => page.locator('aside input[type=number][max="120"]')
const ed3Laptop = { width: 1366, height: 768 }
const ed3Slider = { ...slider, step: 1, correct: 60 }
const ed3Unscored = ["poll", "word-cloud", "brainstorm", "confidence", "micro-lesson"]

test("accepted_range_names_selectable_values_on_the_phone_slider", async ({ page }) => {
  for (const { name, slider, accepted, rejected } of sliderCases) {
    const { min, max, correct, step, precision } = slider
    const range = sliderToleranceRange(min, max, correct, step, precision as SliderPrecision | undefined)!
    expect(range, name).toEqual({ min: accepted[0], max: accepted.at(-1) })
    await openFixture(page, phones[0], "renderPlayerSlider", slider)
    const input = page.getByTestId("slider-input")
    for (const value of [range.min, range.max, ...rejected]) {
      await input.fill(String(value))
      await expect(input, name).toHaveValue(String(value))
    }
  }
})

test("exact_shows_one_number", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", {
    subject: TITLE, questions: [{ ...slider, step: 1, correct: 26 }],
  })
  await page.getByRole("button", { name: "genau", exact: true }).click()
  await expect(page.getByText("Nur 26 gilt als richtig")).toBeVisible()
  await expect(configAside(page).locator('[name="correct"]')).toHaveCount(0)
  await page.getByRole("button", { name: "ungefähr", exact: true }).click()
  await expect(page.getByText("21 bis 31 gilt als richtig")).toBeVisible()
})

test("apply_time_to_all_is_one_click", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", {
    subject: TITLE,
    questions: Array.from({ length: 6 }, (_, index) => ({ ...choice, question: `Frage ${index + 1}`, time: 20 + index })),
    toasts: true,
  })
  await answerTime(page).fill("45")
  await configAside(page).getByRole("region", { name: deQuizz.question.config.timings })
    .getByRole("button", { name: deQuizz.bulk.applyTimes }).click()
  await expect(page.getByText("Einstellungen für 6 Fragen übernommen")).toBeVisible()
  for (const row of await slides(page).all()) await expect(row).toContainText("45 s")
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click()
  for (const [index, row] of (await slides(page).all()).entries()) {
    await expect(row).toContainText(`${index === 0 ? 45 : 20 + index} s`)
  }

  await configAside(page).getByRole("region", { name: deQuizz.question.config.timings })
    .getByRole("button", { name: deQuizz.bulk.applyTimes }).click()
  await page.keyboard.press("Control+s")
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { lastQuizUpdate: () => { questions: { time: number }[] } | undefined })
      .lastQuizUpdate()?.questions.map(({ time }) => time),
  )).toEqual([45, 45, 45, 45, 45, 45])
})

test("the two buttons for all questions have names of their own", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", {
    subject: TITLE, questions: [choice, { ...choice, question: "Frage 2" }],
  })
  const names = configAside(page).getByRole("button", { name: /für alle Fragen übernehmen/ })
  await expect(names).toHaveText(["Zeiten für alle Fragen übernehmen", "Punkte für alle Fragen übernehmen"])
  await shoot(page, "fuer-alle-fragen")
})

test("apply to all says so only if something changed", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", {
    subject: TITLE, questions: [choice, { ...choice, question: "Frage 2" }], toasts: true,
  })
  await configAside(page).getByRole("region", { name: deQuizz.question.config.timings })
    .getByRole("button", { name: deQuizz.bulk.applyTimes }).click()
  await expect(page.getByText(deQuizz.bulk.noChanges)).toBeVisible()
  await expect(page.getByText(/Einstellungen für .* übernommen/)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Rückgängig", exact: true })).toHaveCount(0)
})

for (const language of ["de", "en", "es", "fr", "it", "zh"]) {
  test(`reading time and answer time stand at one height in ${language}`, async ({ page }) => {
    await page.addInitScript((lng) => {
      ;(window as unknown as { editorLanguage: string }).editorLanguage = lng
      // The draft of one size must not be offered in the next.
      localStorage.clear()
    }, language)
    for (const [width, height] of [[1366, 768], [820, 1180], [390, 844]] as const) {
      await openFixture(page, { width, height }, "renderShell", { subject: TITLE, questions: [choice] })
      await page.evaluate(() => document.body.classList.add("font-display"))
      await openSettings(page)
      const [reading, answering] = ["cooldown", "time"].map((name) => configAside(page).locator(`[name="${name}"]`))
      await shoot(page, `zeit-${language}-${width}`)
      expect((await box(reading)).y).toBe((await box(answering)).y)
      // A message below one field leaves both where they are.
      await answering.fill("999")
      await expect(answering).toHaveAttribute("aria-invalid", "true")
      expect((await box(reading)).y).toBe((await box(answering)).y)
    }
  })
}

test("applies points to scored questions and shows only display time for a memo", async ({ page }) => {
  const memo = { ...choice, type: "micro-lesson", question: "Merktext" }
  await openFixture(page, ed3Laptop, "renderShell", {
    subject: TITLE, questions: [choice, { ...choice, question: "Frage 2" }, memo],
  })
  await points(page).selectOption("double")
  await configAside(page).getByRole("region", { name: deQuizz.question.config.scoring })
    .getByRole("button", { name: deQuizz.bulk.applyPoints }).click()
  await page.getByRole("button", { name: deQuizz.slideLabel.replace("{{index}}", "2"), exact: true }).click()
  await expect(points(page)).toHaveValue("double")
  await page.getByRole("button", { name: deQuizz.slideLabel.replace("{{index}}", "3"), exact: true }).click()
  const aside = configAside(page)
  await expect(aside.getByRole("spinbutton")).toHaveCount(1)
  await expect(aside.getByRole("spinbutton")).toHaveAccessibleName(/Anzeigezeit/)
  await expect(aside.getByText("Ohne Wertung")).toBeVisible()
  await expect(aside.getByText(deQuizz.question.config.questionDisplayHint)).toHaveCount(0)
})

test("the desktop settings are 250px wide and keep points visible on a short screen", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 640 }, "renderEditor")
  const aside = configAside(page)
  await expect(aside).toHaveCSS("width", "250px")
  await expect(points(page)).toBeInViewport({ ratio: 1 })
  await expect(page.getByLabel("Richtige Zahl")).toBeVisible()
})

for (const viewport of phones) {
  const size = `${viewport.width}x${viewport.height}`
  test(`slider fields and step error at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderEditor")
    await openSettings(page)
    const error = page.getByText("Die Schrittweite muss grösser als 0 sein")
    await error.scrollIntoViewIfNeeded()
    await shoot(page, `editor-${size}-step`)
    const fields = page.getByRole("group", { name: deQuizz.slider.scale }).getByRole("spinbutton")
      .or(page.getByLabel(deQuizz.slider.correct, { exact: true }))
      .or(page.getByLabel(deQuizz.slider.unit, { exact: true }))
    await expect(fields).toHaveCount(5)
    for (const field of await fields.all()) {
      expect((await box(field)).height).toBeGreaterThanOrEqual(44)
    }
    await expectTouchSize(points(page))
    const step = page.getByLabel(deQuizz.slider.step, { exact: true })
    await expect(step).toHaveAccessibleDescription("Die Schrittweite muss grösser als 0 sein")
    expect((await box(error)).y).toBeGreaterThanOrEqual((await box(step)).y + 44)
  })
}

test("the wheel scrolls and leaves numbers as they are", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", { subject: TITLE, questions: [{ ...slider, step: 1 }] })
  const fields = page.getByRole("spinbutton")
  await expect(fields).toHaveCount(6)
  for (const field of await fields.all()) {
    const before = await field.inputValue()
    await field.click()
    await expect(field).toBeFocused()
    await page.mouse.wheel(0, 120)
    await page.mouse.wheel(0, 120)
    await expect(field).toHaveValue(before)
    await expect(field).toBeFocused()
  }
  // Leaving the field would turn a value that is still wrong into the maximum.
  const seconds = answerTime(page)
  await seconds.click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("999")
  await page.mouse.wheel(0, 120)
  await page.mouse.wheel(0, 120)
  await expect(seconds).toHaveValue("999")
  await expect(seconds).toBeFocused()
  await page.keyboard.press("Backspace")
  await expect(seconds).toHaveValue("99")
})

test("the page scrolls under a focused number field", async ({ page }) => {
  await openFixture(page, { width: 390, height: 500 }, "renderShell", { subject: TITLE, questions: [{ ...slider, step: 1 }] })
  await openSettings(page)
  const seconds = answerTime(page)
  await seconds.click()
  const { y } = await box(seconds)
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => (await box(seconds)).y).toBeGreaterThan(y + 50)
  await expect(seconds).toHaveValue(String(slider.time))
  await expect(seconds).toBeFocused()
})

test("AI help stays visible inside the dialog on a phone", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE, questions: [choice], textAiConfigured: true,
  })
  await openSettings(page)
  const { title, help } = deManager.ai.generate
  await page.getByRole("button", { name: title }).click()
  const dialog = page.getByRole("dialog", { name: title })
  await expect(dialog.getByText(help.text)).toHaveCSS("opacity", "1")
  await expect(dialog.getByText(help.text)).toBeInViewport({ ratio: 1 })
})

for (const viewport of [ed3Laptop, { width: 1536, height: 864 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`ED3 settings fit without scrolling for every type at ${size}`, async ({ page }) => {
    const questions = [
      choice,
      ed3Slider,
      ...Object.values(forms),
      ...["poll", "boolean", "multiple-select", "word-cloud", "brainstorm", "confidence", "micro-lesson"]
        .map((type) => ({ ...choice, type })),
    ]
    await openFixture(page, viewport, "renderShell", { subject: TITLE, questions, textAiConfigured: true })
    const aside = configAside(page)
    for (const [index, question] of questions.entries()) {
      await page.getByRole("button", { name: deQuizz.slideLabel.replace("{{index}}", String(index + 1)), exact: true }).click()
      if (ed3Unscored.includes(question.type)) {
        await expect(aside.getByText(deQuizz.question.config.unscored, { exact: true })).toBeInViewport({ ratio: 1 })
        await expect(points(page)).toHaveCount(0)
      } else {
        await expect(points(page)).toBeInViewport({ ratio: 1 })
      }
      expect(await aside.evaluate((el) => el.scrollHeight - el.clientHeight), question.type).toBeLessThanOrEqual(1)
      if (question.type === "slider") {
        await expect(page.getByText("55 bis 65 gilt als richtig")).toBeVisible()
        await expect(aside.getByText("55 bis 65 gilt als richtig")).toHaveCount(0)
        await expect(aside.getByRole("button", { name: deManager.ai.generate.title })).toBeInViewport({ ratio: 1 })
      }
      if (["choice", "slider", "poll"].includes(question.type)) await shoot(page, `${question.type}-${size}`)
    }
  })
}

test("fifteen_types_without_class_mode", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", { subject: TITLE, questions: [choice] })
  await page.getByTestId("question-type-trigger").click()
  const options = page.getByRole("listbox").getByRole("option")
  await expect(options).toHaveCount(15)
  await expect(options.first()).toHaveAccessibleDescription(deQuizz.type.choiceDesc)
  for (const option of await options.all()) {
    await expect(option).toHaveAccessibleDescription(/\S/)
  }
  const dialog = page.getByRole("dialog", { name: deQuizz.type.selectType })
  await expect(dialog).not.toContainText("Klassenmodus")
})

test("the picker keeps the legacy class type and restores focus on Escape or Enter", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", { subject: TITLE, questions: [forms.mathematik] })
  const trigger = page.getByTestId("question-type-trigger")
  await trigger.focus()
  await page.keyboard.press("Enter")
  const list = page.getByRole("listbox")
  const current = list.getByRole("option", { name: deQuizz.type.mathematik, selected: true })
  await expect(current).toBeFocused()
  await expect(list.getByRole("option", { name: deQuizz.type.wortarten })).toHaveCount(0)
  await expect(list.getByRole("option")).toHaveCount(16)
  await expect(page.getByRole("dialog", { name: deQuizz.type.selectType })).not.toContainText("Klassenmodus")
  await page.keyboard.press("Enter")
  await expect(trigger).toBeFocused()

  await page.keyboard.press("ArrowDown")
  await expect(current).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(list).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(configAside(page).locator('[name="cooldown"]')).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(configAside(page).locator('[name="time"]')).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(points(page)).toBeFocused()
})

test("all 18 types fit in three columns without a scrollbar at 1366 × 768", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", { subject: TITLE, questions: [choice], klassenEnabled: true })
  await page.getByTestId("question-type-trigger").click()
  const options = page.getByRole("listbox").getByRole("option")
  await expect(options).toHaveCount(18)
  for (const option of await options.all()) {
    await expect(option).toBeInViewport({ ratio: 1 })
    await expect(option).toHaveCSS("height", "52px")
  }
  const dialog = page.getByRole("dialog", { name: deQuizz.type.selectType })
  const body = dialog.locator("[data-dialog-body]")
  expect(await body.evaluate((el) => el.scrollHeight)).toBe(await body.evaluate((el) => el.clientHeight))
  const columnX = async (id: string) => (await box(page.getByTestId(`question-type-option-${id}`))).x
  expect(await columnX("choice")).toBeLessThan(await columnX("matching"))
  expect(await columnX("matching")).toBe(await columnX("fill-blank"))
  expect(await columnX("matching")).toBeLessThan(await columnX("poll"))
  await shoot(page, "types-1366x768")

  await page.keyboard.press("End")
  await expect(options.last()).toBeFocused()
  await page.keyboard.press("Home")
  await expect(options.first()).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(dialog.getByRole("option", { name: deQuizz.type.multipleSelect })).toBeFocused()
  await page.keyboard.press("ArrowUp")
  await expect(options.first()).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(dialog).toBeVisible()
})

test("only the middle of the single-column picker scrolls at 390 × 844", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE, questions: [choice], klassenEnabled: true,
  })
  await openSettings(page)
  await page.getByTestId("question-type-trigger").click()
  const dialog = page.getByRole("dialog", { name: deQuizz.type.selectType })
  const body = dialog.locator("[data-dialog-body]")
  const title = dialog.getByRole("heading")
  const options = dialog.getByRole("option")
  await expect(options).toHaveCount(18)
  await expect(options.first()).toBeFocused()
  await expect(options.last()).not.toBeInViewport()
  const headerTop = (await box(title)).y
  const first = await box(options.first())
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
  await page.mouse.wheel(0, 1500)
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(options.last()).toBeInViewport({ ratio: 1 })
  expect((await box(options.last())).x).toBe(first.x)
  expect((await box(title)).y).toBe(headerTop)
  expect(await dialog.evaluate((el) => el.scrollTop)).toBe(0)
})

test("keyboard selection leaves the existing type-change confirmation in charge", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await openFixture(page, ed3Laptop, "renderShell", { subject: TITLE, questions: [choice] })
  const trigger = page.getByTestId("question-type-trigger")
  await trigger.focus()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("option", { name: deQuizz.type.boolean })).toBeFocused()
  await page.keyboard.press("Enter")
  const confirmation = page.getByRole("alertdialog")
  await expect(confirmation).toBeVisible()
  await expect(confirmation.getByRole("button").first()).toBeFocused()
  await expect(trigger).toContainText(deQuizz.type.choice)
  await confirmation.getByRole("button", { name: deQuizz.typechange.confirmButton }).click()
  await expect(trigger).toContainText(deQuizz.type.boolean)
})

test("Escape closes the picker and keeps the catalog editor open", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderCatalog")
  const catalog = page.getByRole("dialog")
  const trigger = catalog.getByTestId("question-type-trigger")
  await trigger.click()
  const picker = page.getByRole("dialog", { name: deQuizz.type.selectType })
  await expect(picker.getByRole("option", { selected: true })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(picker).toHaveCount(0)
  await expect(catalog).toBeVisible()
  await expect(trigger).toBeFocused()
})

test("ED3 scores legacy double-practice questions as practice until the owner changes points", async ({ page }) => {
  const next = { ...choice, question: "Wie klingt Wind?" }
  await openFixture(page, ed3Laptop, "renderShell", {
    subject: TITLE,
    questions: [{ ...choice, practice: true, bonus: true }, next],
  })
  const scoring = points(page)
  await expect(scoring).toHaveValue("none")
  await scoring.selectOption("double")
  // The whole row is the handle.
  const handle = page.getByRole("button", { name: deQuizz.slideLabel.replace("{{index}}", "1"), exact: true })
  const second = page.getByRole("button", { name: deQuizz.slideLabel.replace("{{index}}", "2"), exact: true })
  const from = await box(handle)
  const to = await box(second)
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, to.y + to.height - 8, { steps: 16 })
  await page.mouse.up()
  await expect(second).toContainText(choice.question)
  await expect(scoring).toHaveValue("double")
  await page.keyboard.press("Control+s")
  const lastUpdate = () => page.evaluate(() =>
    (window as unknown as { lastQuizUpdate: () => { questions: unknown[] } | undefined }).lastQuizUpdate()?.questions,
  )
  await expect.poll(lastUpdate).toMatchObject([
    { question: next.question },
    { question: choice.question, practice: false, bonus: true },
  ])
})

test("AI help is hidden without a configured provider", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", { subject: TITLE, questions: [choice], textAiConfigured: false })
  await expect(points(page)).toBeVisible()
  await expect(page.getByRole("button", { name: deManager.ai.generate.title })).toHaveCount(0)
})

for (const viewport of [ed3Laptop, { width: 390, height: 844 }]) {
  test(`ED3 reviews an AI suggestion with the keyboard at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    const ai = deManager.ai.generate
    const aiQuestion = { ...choice, question: "Was hörst du im Wald?", answers: ["Vögel", "Wellen"] }
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE,
      questions: [choice],
      textAiConfigured: true,
      aiQuestion,
    })
    await openSettings(page)
    const trigger = page.getByRole("button", { name: ai.title })
    await trigger.click()
    const dialog = page.getByRole("dialog", { name: ai.title })
    const topic = dialog.getByLabel(ai.topic)
    await expect(topic).toBeFocused()
    await expect(dialog.getByText("2 freie Plätze")).toBeVisible()
    const count = await box(dialog.getByLabel(ai.distractorCount))
    const topicField = await box(topic)
    expect((await box(dialog.getByRole("button", { name: ai.requestQuestion }))).y)
      .toBeGreaterThanOrEqual(topicField.y + topicField.height)
    expect((await box(dialog.getByRole("button", { name: ai.requestDistractors }))).y)
      .toBeGreaterThanOrEqual(count.y + count.height)
    if (viewport.width >= 640) {
      await expect(dialog).toHaveCSS("width", "896px")
      expect(count.x).toBeGreaterThan(topicField.x + topicField.width)
    } else {
      expect(count.x).toBe(topicField.x)
    }
    await shoot(page, `ai-${viewport.width}x${viewport.height}`)
    await topic.fill("Wald")
    await page.keyboard.press("Enter")
    await expect(dialog.getByRole("heading", { name: ai.preview.label })).toBeFocused()
    await expect(dialog.getByText(aiQuestion.question)).toBeVisible()
    await shoot(page, `ai-preview-${viewport.width}x${viewport.height}`)
    await page.keyboard.press("Tab")
    await expect(dialog.getByRole("button", { name: ai.preview.discard })).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(dialog.getByRole("button", { name: ai.preview.replaceQuestion })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(page.getByRole("textbox", { name: deQuizz.canvas.questionText })).toHaveValue(aiQuestion.question)
  })
}

const wrongStepCase: FieldCase = {
  name: "wrong step",
  question: slider,
  message: "Die Schrittweite muss grösser als 0 sein",
  field: (page) => page.getByLabel("Schrittweite", { exact: true }),
  fix: (page) => page.getByLabel("Schrittweite", { exact: true }).fill("5"),
}

for (const [step, expected] of [[1, 0.01], [0.1, 0.1]]) {
  test(`saves an AI suggestion on a smaller scale with step ${step}`, async ({ page }) => {
    const ai = deManager.ai.generate
    const aiQuestion = { ...ed3Slider, question: "Wie lang ist ein Fuss?", min: 0, max: 0.5, correct: 0.3, step: undefined }
    await openFixture(page, ed3Laptop, "renderShell", {
      subject: TITLE, questions: [{ ...ed3Slider, step }], textAiConfigured: true, aiQuestion,
    })
    await page.getByRole("button", { name: ai.title }).click()
    const dialog = page.getByRole("dialog", { name: ai.title })
    await dialog.getByLabel(ai.topic).fill("Längen")
    await dialog.getByRole("button", { name: ai.requestQuestion }).click()
    await dialog.getByRole("button", { name: ai.preview.replaceQuestion }).click()
    await page.keyboard.press("Control+s")

    await expect.poll(() => page.evaluate(() =>
      (window as unknown as { lastQuizUpdate: () => { questions: unknown[] } | undefined }).lastQuizUpdate()?.questions,
    )).toMatchObject([{ min: 0, max: 0.5, correct: 0.3, step: expected }])
  })
}

test("typesets formulas in the AI suggestion before applying it", async ({ page }) => {
  const ai = deManager.ai.generate
  const aiQuestion = {
    ...choice,
    question: "Welcher Bruch entspricht \\(\\frac{2}{4}\\)?",
    answers: ["\\(\\frac{1}{2}\\)", "1"],
    explanation: "Kürze mit \\(\\frac{2}{2}\\).",
  }
  await openFixture(page, ed3Laptop, "renderShell", {
    subject: TITLE, questions: [choice], textAiConfigured: true, aiQuestion,
  })
  await page.getByRole("button", { name: ai.title }).click()
  const dialog = page.getByRole("dialog", { name: ai.title })
  await dialog.getByLabel(ai.topic).fill("Brüche")
  await dialog.getByRole("button", { name: ai.requestQuestion }).click()

  for (const name of ["2/4", "1/2", "2/2"]) {
    await expect(dialog.getByRole("math", { name, exact: true }).locator(".mfrac")).toBeVisible()
  }
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("textbox", { name: deQuizz.canvas.questionText })).toHaveValue(choice.question)
})

for (const viewport of tablets) {
  const size = `${viewport.width}x${viewport.height}`
  test(`saving with a ${wrongStepCase.name} shows one message at the focused field at ${size}`, async ({ page }) => {
    await expectFieldErrorMessage(page, wrongStepCase, viewport)
  })
}

test("every control shows the same focus outline in the slider form", async ({ page }) => {
  await expectFormFocusOutline(page, slider)
})
