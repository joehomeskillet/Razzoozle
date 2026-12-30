// Layout checks for the public /submit question form.
import { expect, test } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import {
  LONG,
  box,
  contrast,
  expectInside,
  expectTabOrder,
  expectTouchSize,
  openFixture,
  openMedia,
  phones,
  registerEditorFixture,
  sentFiles,
  shoot,
} from "./editorFixture"

registerEditorFixture()

test("guest_estimate_reaches_the_server", async ({ page }) => {
  await openFixture(page, phones[0], "renderSubmit")
  await page.locator("#submit-submitted-by").fill("Ada")
  await page.getByTestId("question-type-trigger").click()
  await page.getByRole("option", { name: "Schätzen" }).click()
  await page.locator("#submit-section-question textarea").fill("Wie viele Kantone gibt es?")
  const answers = page.locator("#submit-section-answers")
  const correct = answers.getByLabel("Richtige Zahl")
  await expect(correct).toHaveValue("")
  const submit = page.getByRole("button", { name: "Frage einreichen" })
  await submit.click()
  await expect(correct).toBeFocused()
  await correct.fill("26")
  await answers.getByLabel("Einheit (freiwillig)").fill("Kantone")
  await answers.getByRole("button", { name: "genau", exact: true }).click()
  await submit.click()
  const requests = await page.evaluate(() => (window as unknown as { requests: [string, unknown][] }).requests)
  expect(requests).toContainEqual([
    EVENTS.MANAGER.SUBMIT_QUESTION,
    expect.objectContaining({ question: expect.objectContaining({ correct: 26, unit: "Kantone", precision: "exact" }) }),
  ])
})

for (const viewport of [...phones, { width: 820, height: 1180 }, { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`question type sits above the question at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderSubmit")
    const type = page.getByTestId("question-type-trigger")
    const question = page.locator("#submit-section-question")
    await type.waitFor()
    await shoot(page, `submit-${size}`)
    await expect(type).toHaveCount(1)
    await expect(type).toHaveAccessibleName(/^Fragetyp wählen:/)
    await expect(page.getByText("Fragetyp wählen", { exact: true })).toHaveCount(0)
    expect((await box(type)).y).toBeLessThan((await box(question)).y)
    // Beside the second column the answers need the full width of their own.
    expect(await page.getByTestId("answer-input-0").evaluate((el: HTMLInputElement | HTMLTextAreaElement) => {
      const style = getComputedStyle(el)
      const context = document.createElement("canvas").getContext("2d")!
      context.font = style.font
      return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        - context.measureText(el.placeholder).width
    })).toBeGreaterThanOrEqual(0)
  })
}

test("the public form offers upload and optional links without the manager library", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderSubmit")
  await expect(page.getByRole("button", { name: "Medien hinzufügen" })).toBeVisible()
  await expect(page.getByText("Aus Razzoozle")).toHaveCount(0)
  const mark = page.getByRole("radio", { name: "Antwort A als richtig markieren" }).locator("..")
  await mark.hover()
  expect(await contrast(mark)).toBeGreaterThanOrEqual(4.5)
  const address = page.getByTestId("media-url-input")
  await expect(address).toBeHidden()
  const dialog = await openMedia(page, "Link")
  await expect(address).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Bild", exact: true })).toBeVisible()
  // Sound is not offered to the public.
  await expect(dialog.getByRole("button", { name: "Audio", exact: true })).toHaveCount(0)
})

test("submit_upload_needs_no_login", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderSubmit")
  await page.getByRole("button", { name: "Medien hinzufügen" }).click()
  const dialog = page.getByRole("dialog", { name: "Medien hinzufügen" })
  await expect(dialog.getByRole("button", { name: "Datei vom Gerät" })).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Link", exact: true })).toBeVisible()
  for (const name of ["Aus Razzoozle", "Bild mit KI erzeugen"]) {
    await expect(dialog.getByRole("button", { name })).toHaveCount(0)
  }
  await expect(dialog.getByRole("button", { name: "Bild auswählen oder hierher ziehen." })).toBeInViewport({ ratio: 1 })
  await shoot(page, "submit-media-390x844")
  const picture = await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 3000
    canvas.height = 2000
    return canvas.toDataURL("image/jpeg").split(",")[1]!
  })
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "igel.jpg", mimeType: "image/jpeg", buffer: Buffer.from(picture, "base64"),
  })
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => sentFiles(page, EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE)).toMatchObject([
    { filename: "igel.jpg", type: "image/jpeg", width: 2560, height: 1707 },
  ])
  const requested = await page.evaluate(() => (window as unknown as { requests: [string][] }).requests.map(([event]) => event))
  expect(requested).toEqual([EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE])
})

test("the public type section opens the same picker with eleven options", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderSubmit")
  await page.getByTestId("question-type-trigger").click()
  const dialog = page.getByRole("dialog", { name: "Fragetyp wählen" })
  await expect(dialog.getByRole("option")).toHaveCount(11)
  await expect(dialog.getByRole("option", { name: "Satzbau" })).toHaveAccessibleDescription("Wörter zu einem Satz ordnen")
})

for (const viewport of [{ width: 375, height: 667 }, { width: 1366, height: 768 }]) {
  test(`the public form has the same rows and the formula help at ${viewport.width}`, async ({ page }) => {
    await openFixture(page, viewport, "renderSubmit")
    await expect(page.getByTestId(/^answer-input-/)).toHaveCount(4)
    await expect(page.getByRole("radio")).toHaveCount(4)
    const answer = page.getByTestId("answer-input-1")
    await answer.click()
    await page.getByRole("button", { name: "Formel", exact: true }).click()
    await page.getByRole("button", { name: "Hochzahl", exact: true }).click()
    await page.keyboard.type("10")
    await page.keyboard.press("Tab")
    await page.keyboard.type("3")
    await shoot(page, `submit-formula-${viewport.width}`)
    await expectInside(page.locator("#submit-section-question"))
    await page.getByRole("button", { name: "Einfügen", exact: true }).click()
    await expect(answer).toHaveValue("10³")
    await answer.blur()
    await expect(answer.locator("..").locator(".katex")).toBeVisible()
    await shoot(page, `submit-rows-${viewport.width}`)
    await expectInside(page.locator("#submit-section-answers"))
    await expectTouchSize(page.locator("#submit-section-answers label"))
  })
}

test("a missing name is one message at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderSubmit")
  await page.getByRole("button", { name: "Frage einreichen" }).click()
  await shoot(page, "submit-375x667-name-error")
  const message = page.getByText("Bitte gib einen Namen ein")
  await expect(message).toHaveCount(1)
  const name = page.locator("#submit-submitted-by")
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription("Bitte gib einen Namen ein")
})

test("the public form locks the sentence and restores it after ten seconds at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderSubmit")
  await page.locator("#submit-submitted-by").fill("Anna")
  const type = page.getByTestId("question-type-trigger")
  await type.click()
  await page.getByRole("option", { name: /Satzbau/ }).click()
  await page.locator("#submit-section-question textarea").fill("Ordne die Wörter")
  const sentence = page.locator("#submit-section-answers input").first()
  await sentence.fill("Der Hund bellt.")
  await page.getByRole("button", { name: "In Bausteine teilen" }).click()
  await page.clock.install()
  await page.getByRole("button", { name: "Frage einreichen" }).click()
  await expect(page.getByRole("button", { name: /Frage wird eingereicht/ })).toBeDisabled()
  await expect(sentence).toBeDisabled()
  await expect(page.locator("fieldset[disabled]").first()).toHaveCSS("pointer-events", "none")
  await expect(type).toBeDisabled()
  await expect(page.locator("#submit-category")).toBeDisabled()
  await page.clock.fastForward(10_000)
  await expect(page.getByRole("alert")).toBeInViewport()
  await expect(sentence).toBeEnabled()
  await expect(sentence).toHaveValue("Der Hund bellt.")
  await sentence.fill("Die Katze schläft.")
})

test("the public sentence builder tabs in the order shown at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderSubmit")
  await page.getByTestId("question-type-trigger").click()
  await page.getByRole("option", { name: /Satzbau/ }).click()
  const card = page.locator("#submit-section-answers div.z-10").filter({ has: page.getByTestId("sentence-builder-sentence") })
  await card.locator("input").first().fill(LONG)
  await card.getByRole("button", { name: "In Bausteine teilen" }).click()
  await expectTabOrder(page, card)
})

test("the public sentence builder keeps every control inside its card at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderSubmit")
  await page.getByTestId("question-type-trigger").click()
  await page.getByRole("option", { name: /Satzbau/ }).click()
  const card = page.locator("#submit-section-answers div.z-10").filter({ has: page.getByTestId("sentence-builder-sentence") })
  await card.scrollIntoViewIfNeeded()
  await card.locator("input").first().fill(LONG)
  await card.getByRole("button", { name: "In Bausteine teilen" }).click()
  await shoot(page, "submit-sentence-375x667")
  await expectInside(card)
  await expectTouchSize(card.locator("button"))
})
