// Layout checks for media uploads, links, audio, library picker and AI image editing.
import { expect, test, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import {
  FIXTURE_URL,
  TITLE,
  audio,
  box,
  choice,
  dropPin,
  expectFieldErrorMessage,
  expectNoHitsSearchClears,
  expectReadableError,
  expectTouchSize,
  four,
  giveFile,
  libraryImage,
  openFixture,
  openMedia,
  phones,
  registerEditorFixture,
  saveButton,
  sentFiles,
  shoot,
  slides,
  tablets,
  type FieldCase,
} from "./editorFixture"

registerEditorFixture()

for (const viewport of tablets) {
  const size = `${viewport.width}x${viewport.height}`
  test(`audio controls are visible in the editor at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderEditor", { ...choice, media: audio })
    const player = page.locator("audio")
    await player.scrollIntoViewIfNeeded()
    await shoot(page, `audio-${size}`)
    const inner = await box(player)
    const card = await box(page.getByTestId("question-media-card"))
    expect(inner.width).toBeGreaterThanOrEqual(240)
    expect(inner.x).toBeGreaterThanOrEqual(card.x)
    expect(inner.x + inner.width).toBeLessThanOrEqual(card.x + card.width)
  })
}

test("audio controls are visible on their own, as on the study page", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderMedia", audio)
  await shoot(page, "audio-study-375x667")
  expect((await box(page.locator("audio"))).width).toBeGreaterThanOrEqual(240)
})

for (const viewport of tablets.slice(0, 2)) {
  const size = `${viewport.width}x${viewport.height}`
  test(`a library file that does not load cannot be picked at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderLibrary", [
      libraryImage("1", "gone-0123456789-abcdef.png"),
      libraryImage("2", "hill.svg"),
    ])
    const gone = page.getByRole("button", { name: /gone-/ })
    await expect(gone).toBeDisabled()
    await expect(page.getByRole("button", { name: /hill/ })).toBeEnabled()
    await shoot(page, `library-${size}`)
  })
}

test("a library file cannot be picked while its answer is still out", async ({ page }) => {
  let answer = () => {}
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  await openFixture(page, { width: 375, height: 667 }, "renderLibrary", [
    libraryImage("1", "late-gone.png"),
    libraryImage("2", "late-hill.svg"),
  ], held)
  const gone = page.getByRole("button", { name: /late-gone/ })
  const hill = page.getByRole("button", { name: /late-hill/ })
  const picked = () => page.evaluate(() => (window as unknown as { picked?: unknown }).picked)

  await expect(hill).toBeDisabled()
  await expect(gone).toBeDisabled()
  // Reachable by keyboard: a lazy image further down loads once it is scrolled to.
  await gone.focus()
  await expect(gone).toBeFocused()
  await gone.click({ force: true })
  expect(await picked()).toBeUndefined()
  await shoot(page, "library-loading-375x667")

  answer()
  await expect(hill).toBeEnabled()
  await expect(gone.getByRole("status")).toHaveText("Dieses Medium lässt sich nicht laden.")
  await expect(gone).toBeDisabled()
  await hill.click()
  await expect(hill).toHaveAttribute("aria-pressed", "true")
  expect(await picked()).toBeUndefined()
  await page.getByRole("button", { name: "Auswahl hinzufügen" }).click()
  expect(await picked()).toEqual({ type: "image", url: `${FIXTURE_URL}late-hill.svg` })
})

for (const viewport of [...phones.slice(0, 2), { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`a library search without hits offers to clear it at ${size}`, async ({ page }) => {
    await expectNoHitsSearchClears(page, "library", "renderLibrary", [libraryImage("2", "hill.svg")], /hill/, viewport)
  })
}

test("a broken medium and a rejected address are explained at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderEditor", {
    ...choice,
    media: { type: "image", url: `${FIXTURE_URL}gone.png` },
  })
  const alert = page.getByRole("alert")
  await expect(alert).toContainText("Dieses Medium lässt sich nicht laden.")
  await alert.scrollIntoViewIfNeeded()
  await shoot(page, "broken-medium-375x667")
  await page.getByRole("button", { name: "Entfernen", exact: true }).click()

  await openMedia(page, "Link")
  const address = page.getByRole("textbox", { name: "Link einfügen" })
  await address.fill("abc")
  await page.getByRole("button", { name: "Bild", exact: true }).click()
  await expect(address).toBeFocused()
  await expect(address).toHaveAttribute("aria-invalid", "true")
  await expect(address).toHaveAccessibleDescription(/URL/)
  expect((await box(address)).height).toBeGreaterThanOrEqual(44)
  await shoot(page, "rejected-address-375x667")
})

test("optional media keeps four answers in view and opens in one dialog", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...choice, answers: ["Leise", "Laut", "Dumpf", "Hell"] }, choice],
  })
  const card = page.getByTestId("question-media-card")
  await expect(card.getByText("Bild, Video oder Ton · freiwillig")).toBeVisible()
  // One line: the button and what it is for.
  await expect(card.getByRole("button")).toHaveCount(1)
  expect((await box(card)).height).toBeLessThanOrEqual(80)
  await expect(page.getByTestId("answer-input-3")).toBeInViewport({ ratio: 1 })
  await expectTouchSize(card.getByRole("button"))

  const dialog = await openMedia(page, "Link")
  await expect(dialog).toHaveAccessibleName("Medien hinzufügen")
  // No provider for AI pictures here.
  await expect(dialog.getByRole("button", { name: "Bild mit KI erzeugen" })).toHaveCount(0)
  const address = page.getByTestId("media-url-input")
  await address.fill("abc")
  await address.clear()
  await expect(address).toBeFocused()
  await address.fill("https://example.org/")
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(card.getByRole("button", { name: "Medien hinzufügen" })).toBeFocused()

  // A cancelled link is gone and holds nothing back.
  await openMedia(page, "Link")
  await expect(address).toHaveValue("")
  await page.keyboard.press("Escape")
  await saveButton(page).click()
  await expect(page.getByRole("alertdialog")).toBeVisible()
})

test("a restored link without a type leads back to its field", async ({ page }) => {
  const url = `${FIXTURE_URL}star.svg`
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [choice],
    draftQuestions: [{ ...choice, mediaUrlDraft: url }],
  })
  await page.getByRole("button", { name: "Wiederherstellen" }).click()
  await expect(page.getByText("Wähle den Medientyp vor dem Speichern.")).toHaveCount(1)
  await saveButton(page).click()
  const trigger = page.getByTestId("media-upload")
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAccessibleDescription("Wähle den Medientyp vor dem Speichern.")
  // Opening and leaving takes nothing away.
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("media-url-input")).toHaveValue(url)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(page.getByText("Wähle den Medientyp vor dem Speichern.").filter({ visible: true })).toHaveCount(1)

  await page.keyboard.press("Enter")
  await expect(page.getByTestId("media-url-input")).toHaveValue(url)
  await page.getByRole("dialog").getByRole("button", { name: "Bild", exact: true }).click()
  await expect(page.getByTestId("question-media-card").locator("img")).toHaveAttribute("src", url)
  await expect(page.getByText("Wähle den Medientyp vor dem Speichern.")).toHaveCount(0)
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 820, height: 1180 }, { width: 375, height: 667 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`only the pictures of the library scroll at ${size}`, async ({ page }) => {
    const items = Array.from({ length: 60 }, (_, index) => libraryImage(String(index), `bild-${index}.svg`))
    await openFixture(page, viewport, "renderLibrary", items)
    const dialog = page.getByRole("dialog")
    const tile = (index: number) => dialog.getByRole("button", { name: `bild-${index}`, exact: false }).first()
    await expect(tile(0)).toBeEnabled()
    await expect(dialog).toHaveCSS("opacity", "1")
    if (viewport.width === 1366) {
      expect((await box(dialog)).width).toBe(1152)
      const row = await Promise.all([0, 5, 6].map(async (index) => (await box(tile(index))).y))
      expect(row[1]).toBe(row[0])
      expect(row[2]).toBeGreaterThan(row[0]!)
    }
    const fixed = [
      dialog.getByRole("heading", { name: "Medien hinzufügen" }),
      dialog.getByRole("button", { name: "Aus Razzoozle" }),
      dialog.getByRole("textbox"),
      dialog.getByRole("button", { name: "Abbrechen" }),
      dialog.getByRole("button", { name: "Auswahl hinzufügen" }),
    ]
    const places = () => Promise.all(fixed.map(box))
    const before = await places()
    await shoot(page, `library-top-${size}`)
    const last = tile(59)
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport({ ratio: 1 })
    expect(await places()).toEqual(before)
    for (const part of fixed) await expect(part).toBeInViewport({ ratio: 1 })
    await shoot(page, `library-scrolled-${size}`)
    // Going back by keyboard, no focused picture hides behind the search.
    const search = await box(dialog.getByRole("textbox"))
    await expect(last).toBeEnabled()
    await last.focus()
    for (let step = 0; step < 30; step += 1) {
      await page.keyboard.press("Shift+Tab")
      expect((await box(page.locator(":focus"))).y).toBeGreaterThanOrEqual(search.y + search.height)
    }
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  })
}

for (const viewport of [{ width: 1366, height: 768 }, { width: 1536, height: 864 }]) {
  for (const file of ["hill.svg", "tall.svg"]) {
    test(`question, picture (${file}) and four answers share the screen at ${viewport.width}`, async ({ page }) => {
      await openFixture(page, viewport, "renderShell", {
        subject: TITLE,
        questions: [{ ...four, media: { type: "image", url: `${FIXTURE_URL}${file}` } }],
      })
      const picture = page.getByTestId("question-media-card").locator("img")
      await expect.poll(async () => (await box(picture)).height).toBeGreaterThan(100)
      expect((await box(picture)).height).toBeLessThanOrEqual(192)
      const parts = [
        page.getByRole("textbox", { name: "Fragetext", exact: true }),
        picture,
        page.getByRole("button", { name: "Ersetzen", exact: true }),
        page.getByRole("button", { name: "Entfernen", exact: true }),
        page.getByTestId("answer-input-0"),
        page.getByTestId("answer-input-3"),
      ]
      for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 })
    })
  }
}

test("changing a picture with AI is folded away and stays open while it is used", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...four, media: { type: "image", url: "/media/hill.svg" } }, four],
    imageAiConfigured: true,
  })
  const prompt = page.getByPlaceholder("Beschreibe die Änderung am Bild")
  await expect(prompt).toBeHidden()
  await page.getByText("Bild mit KI ändern").click()
  await prompt.fill("mit Schnee")
  await prompt.clear()
  await expect(prompt).toBeFocused()
  await prompt.fill("mit Schnee")
  await shoot(page, "picture-ai-open")
  await page.getByRole("button", { name: "Ändern", exact: true }).click()
  await slides(page).nth(1).click()
  await slides(page).first().click()
  // The request is still running.
  await expect(page.getByRole("button", { name: /Wird bearbeitet/ })).toBeVisible()
})

test("the missing picture error is readable", async ({ page }) => {
  await expectReadableError(page, {
    name: "missing picture",
    questions: [{ ...dropPin, media: undefined, hotspots: [] }],
    // Before a save the card only says what comes first; the error follows a save.
    error: async (p) => {
      await saveButton(p).click()
      return p.getByText("Bild erforderlich", { exact: true })
    },
  })
})

const missingPictureCase: FieldCase = {
  name: "missing picture",
  question: { ...dropPin, media: undefined },
  message: "Bild erforderlich",
  field: (page) => page.getByTestId("media-upload"),
  fix: async (page) => {
    const dialog = await openMedia(page, "Link")
    await expect(dialog).toHaveAccessibleName("Bild wählen")
    await page.getByTestId("media-url-input").fill(`${FIXTURE_URL}star.svg`)
    await expect(page.getByText("Wähle zuerst ein Bild.")).toBeVisible()
    await dialog.getByRole("button", { name: "Bild", exact: true }).click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Stelle behalten" }).click()
  },
}

for (const viewport of tablets) {
  const size = `${viewport.width}x${viewport.height}`
  test(`saving with a ${missingPictureCase.name} shows one message at the focused field at ${size}`, async ({ page }) => {
    await expectFieldErrorMessage(page, missingPictureCase, viewport)
  })
}

test("a rejected drop-pin URL keeps the image requirement at the field until attachment", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...dropPin, media: undefined }],
  })
  const address = page.getByTestId("media-url-input")
  const image = page.getByRole("button", { name: "Bild", exact: true })
  const required = page.getByText("Bild erforderlich", { exact: true })
  const invalidUrl = "Die Medien-URL muss eine gültige URL sein"
  const trigger = page.getByTestId("media-upload")
  await openMedia(page, "Link")
  await address.fill("not a URL")
  await image.click()
  await expect(address).toBeFocused()
  await expect(address).toHaveAccessibleDescription(invalidUrl)
  await expect(page.getByText(invalidUrl).filter({ visible: true })).toHaveCount(1)
  await page.keyboard.press("Escape")
  await saveButton(page).click()
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAccessibleDescription("Bild erforderlich")
  await expect(required).toBeVisible()

  const firstStep = page.getByText("Wähle zuerst ein Bild.")
  await openMedia(page, "Link")
  await address.fill(dropPin.media.url)
  await expect(address).not.toHaveAttribute("aria-invalid", "true")
  await expect(firstStep).toBeVisible()
  await image.click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Stelle behalten" }).click()
  await expect(required).toHaveCount(0)
  await expect(firstStep).toHaveCount(0)
  await expect(slides(page).locator("img")).toHaveAttribute("src", dropPin.media.url)
})

for (const viewport of phones) {
  test(`changing a picture asks about its zones at ${viewport.width}px`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", { subject: TITLE, questions: [dropPin], unchanged: true })
    const trigger = page.getByTestId("media-upload")
    const image = page.getByTestId("drop-pin-canvas").locator("img")
    const firstZone = page.getByTestId("drop-pin-zone-0")
    const choose = async (url: string) => {
      const picker = await openMedia(page, "Link")
      await picker.getByTestId("media-url-input").fill(url)
      await picker.getByRole("button", { name: "Bild", exact: true }).click()
      const confirmation = page.getByRole("alertdialog", { name: "Passt die Stelle noch?" })
      await expect(confirmation).toBeVisible()
      return confirmation
    }

    const newUrl = `${FIXTURE_URL}hill.svg`
    await choose(newUrl)
    await expect(image).toHaveAttribute("src", dropPin.media.url)
    await page.keyboard.press("Escape")
    await expect(trigger).toBeFocused()
    await expect(image).toHaveAttribute("src", dropPin.media.url)
    await expect(firstZone).toBeVisible()

    await (await choose(newUrl)).getByRole("button", { name: "Stelle behalten" }).click()
    await expect(image).toHaveAttribute("src", newUrl)
    await expect(firstZone).toBeVisible()

    await (await choose(dropPin.media.url)).getByRole("button", { name: "Neu setzen" }).click()
    await expect(image).toHaveAttribute("src", dropPin.media.url)
    await expect(firstZone).toHaveCount(0)
  })
}

test("editing a legacy media URL keeps it until a replacement is attached", async ({ page }) => {
  const media = { url: `${FIXTURE_URL}old.svg` }
  const replacement = `${FIXTURE_URL}star.svg`
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...choice, media }],
  })
  const address = page.getByTestId("media-url-input")
  const trigger = page.getByTestId("media-upload")
  const savedQuestion = () => page.evaluate(() =>
    (window as unknown as { lastQuizUpdate: () => { questions: unknown[] } | undefined })
      .lastQuizUpdate()?.questions[0],
  )
  await trigger.click()
  await expect(address).toHaveValue(media.url)
  await address.fill(replacement)
  await expect(address).toHaveAccessibleDescription(/Wähle Bild, Video oder Audio/)
  await page.keyboard.press("Escape")
  await saveButton(page).click()
  expect(await savedQuestion()).toMatchObject({ media })
  await expect(page.getByRole("alertdialog")).toBeVisible()
  await page.keyboard.press("Escape")

  await trigger.click()
  await address.fill(replacement)
  await page.getByRole("button", { name: "Bild", exact: true }).click()
  await saveButton(page).click()
  expect(await savedQuestion()).toMatchObject({ media: { type: "image", url: replacement } })
  expect(await savedQuestion()).not.toHaveProperty("mediaUrlDraft")
})

test("a drop-pin question with a video leads to the button that replaces it", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...dropPin, media: { type: "video", url: `${FIXTURE_URL}clip.mp4` } }],
  })
  await saveButton(page).click()
  const upload = page.getByTestId("media-upload")
  await expect(upload).toBeFocused()
  // The video stays stored but the card shows the same first step as without a medium.
  await expect(upload).toHaveAccessibleDescription("Bild erforderlich")
  await expect(page.getByRole("button", { name: "Bild wählen" })).toBeVisible()
  await expect(page.locator("video")).toHaveCount(0)
  await expect(page.getByText("Bild erforderlich").filter({ visible: true })).toHaveCount(1)
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`a picture question goes step by step at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE,
      questions: [{ ...dropPin, media: undefined, hotspots: [] }],
    })
    const choose = page.getByRole("button", { name: "Bild wählen" })
    await choose.scrollIntoViewIfNeeded()
    await expect(page.getByText("Wähle zuerst ein Bild.")).toBeVisible()
    await expect(page.getByTestId("question-media-card")).toHaveCount(0)
    await expect(page.getByTestId("drop-pin-canvas")).toHaveCount(0)
    const card = page.locator("[data-editor-fields]").filter({ has: choose }).locator("..")
    await expect(card).not.toContainText(/zone/i)
    expect((await box(choose)).height).toBeGreaterThanOrEqual(viewport.width < 640 ? 96 : 160)
    await shoot(page, `drop-pin-1-choose-${size}`)

    await choose.click()
    const zone = page.getByRole("dialog").getByRole("button", { name: "Bild auswählen oder hierher ziehen." })
    await giveFile(zone, "drop", { name: "karte.png", type: "image/png", size: [40, 30] })
    await expect.poll(() => sentFiles(page, EVENTS.MEDIA.UPLOAD)).toHaveLength(1)
    const [{ filename }] = await sentFiles(page, EVENTS.MEDIA.UPLOAD)
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.evaluate(
      ([event, url]) => (window as unknown as { deliver: (name: string, data: unknown) => void }).deliver(event!, { url }),
      [EVENTS.MEDIA.UPLOAD_SUCCESS, `/media/questions/${filename.replace(/\.[^.]+$/, "")}-9ce1f56a.svg`],
    )

    const drawing = page.getByTestId("drop-pin-canvas")
    await expect(drawing).toBeFocused()
    await expect(page.getByText("Ziehe ein Rechteck um die richtige Stelle.")).toBeVisible()
    await expect(page.getByRole("button", { name: "Bild wechseln" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Weiteren Trefferbereich hinzufügen" })).toHaveCount(0)
    await expect.poll(() => drawing.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    await drawing.scrollIntoViewIfNeeded()
    const frame = await box(drawing)
    await page.mouse.move(frame.x + frame.width * 0.4, frame.y + frame.height * 0.3)
    await page.mouse.down()
    await page.mouse.move(frame.x + frame.width * 0.6, frame.y + frame.height * 0.6, { steps: 4 })
    await page.mouse.up()

    const numbers = page.getByRole("group", { name: "Trefferbereich 1", exact: true }).getByText("Mit Zahlen setzen")
    await expect(numbers).toBeVisible()
    await expect(page.getByTestId("droppin-x-0")).toBeHidden()
    const more = page.getByRole("button", { name: "Weiteren Trefferbereich hinzufügen" })
    await more.scrollIntoViewIfNeeded()
    await expect(more).toBeVisible()
    await expect(page.locator("[data-editor-fields]").filter({ has: drawing }).locator("..")).not.toContainText(/zone/i)
    await drawing.evaluate((element) => element.scrollIntoView({ block: "center" }))
    await shoot(page, `drop-pin-2-draw-${size}`)
  })
}

for (const elsewhere of [false, true]) {
  test(`a picture dropped on the choose button ${elsewhere ? "leaves the focus where the teacher went" : "hands the focus to the canvas"}`, async ({ page }) => {
    await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
      subject: TITLE,
      questions: [{ ...dropPin, media: undefined, hotspots: [] }],
    })
    const text = questionText(page)
    await text.focus()
    await giveFile(page.getByRole("button", { name: "Bild wählen" }), "drop", { name: "karte.png", type: "image/png", size: [40, 30] })
    await expect.poll(() => sentFiles(page, EVENTS.MEDIA.UPLOAD)).toHaveLength(1)
    const [{ filename }] = await sentFiles(page, EVENTS.MEDIA.UPLOAD)
    if (elsewhere) await text.focus()
    await page.evaluate(
      ([event, url]) => (window as unknown as { deliver: (name: string, data: unknown) => void }).deliver(event!, { url }),
      [EVENTS.MEDIA.UPLOAD_SUCCESS, `/media/questions/${filename.replace(/\.[^.]+$/, "")}-9ce1f56a.svg`],
    )
    const drawing = page.getByTestId("drop-pin-canvas")
    await expect(drawing).toBeVisible()
    await expect(elsewhere ? text : drawing).toBeFocused()
  })
}

const canvas = (page: Page) => page.getByTestId("question-media-card").locator("../..")
const questionText = (page: Page) => page.getByRole("textbox", { name: "Fragetext", exact: true })
const openCanvas = (page: Page, question: unknown = four, viewport = { width: 1366, height: 768 }) =>
  openFixture(page, viewport, "renderShell", { subject: TITLE, questions: [question], toasts: true })

test("a large photo dropped on the canvas is sent smaller", async ({ page }) => {
  await openCanvas(page)
  const { bytes, taken } = await giveFile(canvas(page), "drop", {
    name: "Klassenfoto.JPG", type: "image/jpeg", size: [4032, 3024], fill: "noise",
  })
  expect(bytes).toBeGreaterThan(8_000_000)
  expect(taken).toBe(true)
  await expect(page.getByText("Das Bild wurde auf 2560 × 1920 verkleinert.")).toBeVisible()
  await expect.poll(() => sentFiles(page, EVENTS.MEDIA.UPLOAD)).toHaveLength(1)
  const [photo] = await sentFiles(page, EVENTS.MEDIA.UPLOAD)
  expect(photo).toMatchObject({ type: "image/jpeg", width: 2560, height: 1920, category: "questions" })
  expect(photo.filename).toMatch(/-Klassenfoto\.jpg$/)
  expect(photo.bytes).toBeLessThanOrEqual(8_000_000)

  // One upload at a time: the server has not answered yet.
  await giveFile(canvas(page), "drop", { name: "b.png", type: "image/png", size: [40, 30] })
  expect(await sentFiles(page, EVENTS.MEDIA.UPLOAD)).toHaveLength(1)
})

test("a file dropped on the open dialog is sent once and closes it", async ({ page }) => {
  await openCanvas(page)
  const dialog = await openMedia(page, "Link")
  await shoot(page, "dialog-link-1366")
  await dialog.getByRole("button", { name: "Datei vom Gerät" }).click()
  await shoot(page, "dialog-device-1366")
  const zone = dialog.getByRole("button", { name: /^Datei auswählen oder hierher ziehen/ })
  await expect(zone).toBeInViewport({ ratio: 1 })
  const { taken } = await giveFile(zone, "drop", { name: "a.png", type: "image/png", size: [40, 30] })
  expect(taken).toBe(true)
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => sentFiles(page, EVENTS.MEDIA.UPLOAD)).toHaveLength(1)
})

test("the preview cannot be dragged back in as a new file", async ({ page }) => {
  await openCanvas(page, { ...four, media: { type: "image", url: `${FIXTURE_URL}hill.svg` } })
  const picture = page.getByTestId("question-media-card").locator("img")
  expect(await picture.evaluate((element) =>
    element.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true })))).toBe(false)
})

test("a phone photo stays upright and a transparent picture transparent", async ({ page }) => {
  await openCanvas(page)
  await giveFile(canvas(page), "drop", { name: "hoch.jpg", type: "image/jpeg", size: [4032, 3024], turned: true })
  await expect.poll(() => sentFiles(page, EVENTS.MEDIA.UPLOAD)).toMatchObject([
    { type: "image/jpeg", width: 1920, height: 2560, alpha: [255, 255] },
  ])

  await openCanvas(page)
  await giveFile(canvas(page), "drop", { name: "logo.png", type: "image/png", size: [3000, 1500], fill: "half" })
  await expect.poll(() => sentFiles(page, EVENTS.MEDIA.UPLOAD)).toMatchObject([
    { type: "image/webp", width: 2560, height: 1280, alpha: [255, 0] },
  ])
})

test("a screenshot is pasted as picture and text as text", async ({ page }) => {
  await openCanvas(page, { ...four, question: "" })
  const question = questionText(page)
  await page.getByTestId("answer-input-0").focus()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("ControlOrMeta+c")
  await question.focus()
  await page.keyboard.press("ControlOrMeta+v")
  await expect(question).toHaveValue("Leise")

  // Word and Excel put a picture of the copied text next to the text.
  const word = { "text/plain": "Leise", "text/html": "<p>Leise</p>" }
  const shot = { name: "image.png", type: "image/png", size: [40, 30] as [number, number] }
  expect((await giveFile(question, "paste", { ...shot, also: word })).taken).toBe(false)
  // In a field any text goes first, elsewhere a copied file with its name is a file.
  const named = { ...shot, also: { "text/plain": "Leise" } }
  expect((await giveFile(question, "paste", named)).taken).toBe(false)
  expect((await giveFile(page.getByTestId("answer-input-1"), "paste", named)).taken).toBe(false)
  expect(await sentFiles(page, EVENTS.MEDIA.UPLOAD)).toEqual([])

  expect((await giveFile(question, "paste", shot)).taken).toBe(true)
  await expect.poll(() => sentFiles(page, EVENTS.MEDIA.UPLOAD)).toMatchObject([
    { type: "image/png", width: 40, height: 30, category: "questions" },
  ])
  await expect(question).toHaveValue("Leise")

  await openCanvas(page)
  expect((await giveFile(canvas(page), "paste", named)).taken).toBe(true)
  await expect.poll(() => sentFiles(page, EVENTS.MEDIA.UPLOAD)).toHaveLength(1)
})

test("a file of another format is refused with the formats that work", async ({ page }) => {
  await openCanvas(page)
  await giveFile(canvas(page), "drop", { name: "blatt.pdf", type: "application/pdf", text: "%PDF" })
  await expect(page.getByText("Dieses Format geht nicht. Nimm JPG, PNG, WebP, MP3, WAV oder OGG.")).toBeVisible()
  expect(await sentFiles(page, EVENTS.MEDIA.UPLOAD)).toEqual([])
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  test(`the canvas shows where to drop at ${viewport.width}, and only for files`, async ({ page }) => {
    await openCanvas(page, four, viewport)
    const hint = page.getByText("Hier ablegen")
    const answer = page.getByTestId("answer-input-0")
    const before = await box(answer)
    const drag = (type: string, kind: "file" | "text") => canvas(page).evaluate((element, [type, kind]) => {
      const dataTransfer = new DataTransfer()
      if (kind === "file") dataTransfer.items.add(new File(["x"], "a.png", { type: "image/png" }))
      else dataTransfer.setData("text/plain", "x")
      return !element.dispatchEvent(new DragEvent(type!, { bubbles: true, cancelable: true, dataTransfer }))
    }, [type, kind])
    await drag("dragenter", "text")
    await expect(hint).toHaveCount(0)
    // Text dragged into a field is still the browser's business.
    expect(await drag("drop", "text")).toBe(false)

    await drag("dragenter", "file")
    await expect(hint).toBeInViewport({ ratio: 1 })
    await expect(canvas(page)).toHaveCSS("outline-style", "dashed")
    expect(await box(answer)).toEqual(before)
    await shoot(page, `drop-${viewport.width}`)
    await drag("dragleave", "file")
    await expect(hint).toHaveCount(0)
  })
}

test("the chosen library picture stands out and nothing moves", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderLibrary", [
    libraryImage("1", "hill.svg"), libraryImage("2", "tall.svg"), libraryImage("3", "lake.svg"),
  ])
  const [hill, tall] = [page.getByRole("button", { name: /hill/ }), page.getByRole("button", { name: /tall/ })]
  await expect(page.getByRole("dialog")).toHaveCSS("opacity", "1")
  await expect(hill).toBeEnabled()
  const places = () => Promise.all([hill, tall, tall.locator("img")].map(box))
  const before = await places()
  await expect(hill.locator("svg")).toHaveCount(0)
  await hill.click()
  await expect(hill).toHaveAttribute("aria-pressed", "true")
  await page.mouse.move(2, 2)
  expect(await places()).toEqual(before)

  // As painted: the frame lies on the picture, three pixels wide on every side.
  const frame = before[0]!
  const png = (await page.screenshot({ clip: frame, animations: "disabled" })).toString("base64")
  const colours = await page.evaluate(async (png) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
    const { width, height } = picture
    const context = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d")!
    context.drawImage(picture, 0, 0)
    const at = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)].join(" ")
    const [x, y] = [width >> 1, height >> 1]
    return {
      frame: [at(x, 1), at(x, 2), at(1, y), at(2, y), at(width - 2, y), at(x, height - 2)],
      inside: at(x, 5),
    }
  }, png)
  expect(new Set(colours.frame)).toEqual(new Set(["12 49 73"]))
  expect(colours.inside).toBe("0 128 128")

  const check = await box(hill.locator("svg"))
  const picture = await box(hill.locator("img"))
  expect(check.x).toBeGreaterThan(picture.x + picture.width / 2)
  expect(check.x + check.width).toBeLessThan(picture.x + picture.width)
  expect(check.y).toBeGreaterThan(picture.y)
  expect(check.y + check.height).toBeLessThan(picture.y + picture.height / 2)

  await tall.click()
  await expect(hill.locator("svg")).toHaveCount(0)
  await expect(tall.locator("svg")).toHaveCount(1)
})

test("a portrait picture leaves the library tiles alike", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderLibrary", [
    libraryImage("1", "hill.svg"), libraryImage("2", "tall.svg"),
  ])
  const [hill, tall] = [page.getByRole("button", { name: /hill/ }), page.getByRole("button", { name: /tall/ })]
  await expect(hill).toBeEnabled()
  await expect(tall).toBeEnabled()
  expect((await box(tall)).height).toBe((await box(hill)).height)
  const picture = await box(tall.locator("img"))
  expect(picture.width / picture.height).toBeCloseTo(16 / 9, 1)
})
