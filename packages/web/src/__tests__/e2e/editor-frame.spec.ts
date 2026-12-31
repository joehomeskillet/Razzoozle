// Layout checks for the editor frame, header, title, leave and conflict dialogs.
import { expect, test, type Page } from "@playwright/test"
import {
  FIXTURE_URL,
  TITLE,
  base,
  box,
  choice,
  configAside,
  deck,
  dropPin,
  expectReadableError,
  expectTouchSize,
  forms,
  four,
  laptop,
  libraryImage,
  openFixture,
  openList,
  openSettings,
  points,
  quizTitle,
  registerEditorFixture,
  saveButton,
  shoot,
  slider,
  slides,
  tablets,
} from "./editorFixture"

registerEditorFixture()

const saveState = (page: Page) => page.getByTestId("editor-save-state")
const closeButton = (page: Page) => page.getByTestId("editor-exit")
const refuseDrafts = (page: Page) => page.evaluate(() => {
  Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError") }
})

test("question rail title error leaves the header in place", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "", questions: deck })
  const before = [await box(page.locator("header")), await box(slides(page).first())]
  await page.keyboard.press("Control+s")
  await expect(quizTitle(page)).toBeFocused()
  await shoot(page, "titel")
  expect([await box(page.locator("header")), await box(slides(page).first())]).toEqual(before)
})

test("a missing title closes the question list of a phone and gets the cursor", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: "", questions: deck })
  await openList(page)
  await expect(slides(page).first()).toBeFocused()
  await page.keyboard.press("Control+s")
  await expect(slides(page).first()).toBeHidden()
  await expect(quizTitle(page)).toBeFocused()
  await expect(quizTitle(page)).toBeInViewport({ ratio: 1 })
  await expect(page.locator("#quizz-subject-error")).toBeVisible()
  await shoot(page, "titel-390x844")
})

for (const [action, count] of [["Schliessen", 4], ["Speichern", 4]] as const) {
  test(`German confirmation keeps words intact for ${action} at 1366px`, async ({ page }) => {
    await openFixture(page, { width: 1366, height: 768 }, "renderShell", { subject: TITLE, questions: [choice] })
    await page.evaluate(() => document.body.classList.add("font-display"))
    await quizTitle(page).fill(`${TITLE}!`)
    await page.getByRole("button", { name: action, exact: true }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button")).toHaveCount(count)
    await page.evaluate(() => document.fonts.ready)
    const splitWords = await dialog.evaluate((panel) => {
      const split: string[] = []
      const range = document.createRange()
      for (const button of panel.querySelectorAll("button")) {
        const nodes = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
        while (nodes.nextNode()) {
          const node = nodes.currentNode
          for (const match of node.textContent!.matchAll(/\S+/g)) {
            range.setStart(node, match.index)
            range.setEnd(node, match.index + match[0].length)
            if (range.getClientRects().length > 1) split.push(match[0])
          }
        }
      }
      return split
    })
    expect(splitWords).toEqual([])
  })
}

for (const viewport of [...tablets, { width: 1280, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`the editor header shows the whole title at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", { subject: "Igel", questions: [choice] })
    const title = quizTitle(page)
    await title.fill(TITLE)
    await title.blur()
    await expect(saveState(page)).toHaveText("Entwurf in diesem Browser")
    await shoot(page, `header-${size}`)
    expect((await box(page.locator("header"))).height).toBe(58)
    await expect(saveState(page)).toHaveCSS("font-size", "14px")
    await expect(title).toHaveCSS("font-size", "24px")
    await expect(page.locator("header").getByText("Frageneditor")).toBeVisible({ visible: viewport.width >= 640 })
    if (viewport.width >= 1280) {
      expect((await box(slides(page).first())).height).toBeLessThanOrEqual(80)
    }
    expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    if (viewport.width < 1024) {
      const field = await box(title)
      const close = await box(closeButton(page))
      expect(close.x + close.width - (field.x + field.width)).toBeLessThanOrEqual(8)
    }

    const levels = await page.locator("h1, h2, h3, h4").evaluateAll((all) => all.map((el) => el.tagName))
    expect(levels).toEqual(["H1", "H2", "H2", "H2"])
    // The page around the editor owns the main landmark.
    await expect(page.locator("main")).toHaveCount(0)
  })
}

test("the missing title error is readable", async ({ page }) => {
  await expectReadableError(page, {
    name: "missing title",
    questions: [choice],
    error: async (p) => {
      await quizTitle(p).fill("")
      await saveButton(p).click()
      await expect(quizTitle(p)).toBeFocused()
      return p.locator("#quizz-subject-error")
    },
  })
})

// Hidden labels made the whole editor scrollable, and moving to the mistake took the header along.
for (const viewport of [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`the editor header stays in place after a failed save at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE,
      // The picture pushes the answers below the fold.
      questions: [{
        ...choice,
        answers: ["Leise", "Laut", "Dumpf", "Hell"],
        solutions: [],
        media: { type: "image", url: `${FIXTURE_URL}tall.svg` },
      }],
    })
    await expect.poll(() => page.getByTestId("question-media-card").locator("img").evaluate((el) => el.clientHeight)).toBeGreaterThan(0)
    await saveButton(page).click()
    await expect(page.getByRole("radio", { name: /Antwort A .*richtig/ })).toBeFocused()
    await expect(page.getByText("Markiere eine Antwort als richtig.", { exact: true })).toBeInViewport({ ratio: 1 })
    await shoot(page, `failed-save-${size}`)
    const expectHeader = async () => {
      expect(await page.locator(".console-shell").evaluate((el) => el.scrollTop)).toBe(0)
      await expect(page.locator("header")).toBeInViewport({ ratio: 1 })
    }
    await expectHeader()

    await page.getByRole("radio", { name: /Antwort D .*richtig/ }).click()
    await expectHeader()
    await saveButton(page).click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
  })
}

test("a restored draft with an unknown type and empty title remains editable", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE,
    questions: [choice],
    draftQuestions: [{ ...choice, type: "retired-type", question: "" }],
  })
  await page.getByRole("button", { name: "Wiederherstellen", exact: true }).click()
  await expect(slides(page)).toContainText("Unbekannter Fragetyp")
  const title = page.getByRole("textbox", { name: "Fragetext", exact: true })
  await title.fill("Wiederhergestellte Frage")
  await openSettings(page)
  await page.getByTestId("question-type-trigger").click()
  await page.getByTestId("question-type-option-choice").click()
  await expect(slides(page)).toContainText("Wiederhergestellte Frage")
  await saveButton(page).click()
  await expect(page.getByRole("alertdialog")).toContainText("Anderswo gespeichert")
})

test("a mistake found while leaving is focused once the dialog is gone", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [choice] })
  await quizTitle(page).fill("")
  await page.getByTestId("editor-exit").click()
  const dialog = page.getByRole("alertdialog")
  await dialog.getByRole("button", { name: "Speichern und gehen" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(quizTitle(page)).toBeFocused()
})

for (const viewport of tablets) {
  const size = `${viewport.width}x${viewport.height}`
  for (const [kind, title, answers, last, confirm] of [
    ["leave", "Quiz verlassen?", ["Weiter bearbeiten", "Speichern und gehen", "Entwurf behalten"], "Entwurf löschen …", "Entwurf löschen"],
    ["conflict", "Anderswo gespeichert", ["Weiter bearbeiten", "Anderen Stand ansehen", "Als Kopie speichern"], "Trotzdem überschreiben …", "Trotzdem überschreiben"],
  ] as const) {
    test(`the ${kind} dialog starts on the safe answer and sets the dangerous one apart at ${size}`, async ({ page }) => {
      await openFixture(page, viewport, "renderShell", { subject: TITLE, questions: [choice] })
      const primary = await saveButton(page).evaluate((el) => getComputedStyle(el).backgroundColor)
      await (kind === "leave" ? closeButton(page) : saveButton(page)).click()
      const dialog = page.getByRole("alertdialog", { name: title })
      await expect(dialog.getByRole("button", { name: "Weiter bearbeiten" })).toBeFocused()
      await expect(dialog).toContainText("in diesem Browser")
      await shoot(page, `${kind}-${size}`)
      const buttons = dialog.getByRole("button")
      await expect(buttons).toHaveText([...answers, last])
      await expectTouchSize(buttons)
      const frames = await Promise.all((await buttons.all()).map(box))
      const rows = new Set(frames.slice(0, 3).map((frame) => frame.y))
      if (viewport.width < 640) {
        expect(new Set(frames.map((frame) => frame.width)).size).toBe(1)
        expect(rows.size).toBe(3)
      } else {
        expect(rows.size).toBe(1)
      }
      const danger = dialog.getByRole("button", { name: last })
      expect((await box(danger)).y).toBeGreaterThan(Math.max(...rows))
      const colors = await buttons.evaluateAll((all) => all.map((el) => getComputedStyle(el).backgroundColor))
      expect(colors.filter((color) => color === primary)).toEqual([colors[2]])

      await danger.click()
      const question = page.getByRole("alertdialog", { name: `${confirm}${kind === "leave" ? "?" : ""}` })
      await expect(question.getByRole("button", { name: "Abbrechen" })).toBeFocused()
      await expect(question).toContainText(kind === "leave"
        ? "Du verlierst deine Änderungen seit dem letzten Speichern."
        : "Der andere Stand geht dabei verloren.")
      await shoot(page, `${kind}-confirm-${size}`)
      await page.keyboard.press("Escape")
      await expect(question).toHaveCount(0)
      await expect(danger).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)
      await expect(kind === "leave" ? closeButton(page) : saveButton(page)).toBeFocused()
    })
  }
}

test("Save is the main action only while something is unsaved", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [choice], unchanged: true })
  await expect(saveState(page)).toHaveText("Alles gespeichert")
  await expect(saveButton(page)).toBeDisabled()
  await expect(saveButton(page)).toHaveClass(/button-secondary/)
  await shoot(page, "gespeichert")
  await quizTitle(page).fill(`${TITLE}!`)
  await expect(saveState(page)).toHaveText("Entwurf in diesem Browser")
  await expect(saveButton(page)).toBeEnabled()
  await expect(saveButton(page)).toHaveClass(/button-primary/)
  await quizTitle(page).fill(TITLE)
  await expect(saveState(page)).toHaveText("Alles gespeichert")
})

test("keeping a draft that the browser refuses leaves the editor open", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [choice] })
  await expect.poll(() => page.evaluate(() => localStorage.length)).toBeGreaterThan(0)
  await refuseDrafts(page)
  await quizTitle(page).fill("Danach getippt")
  await closeButton(page).click()
  const dialog = page.getByRole("alertdialog")
  await dialog.getByRole("button", { name: "Entwurf behalten" }).click()
  await expect(dialog.getByRole("alert")).toHaveText("Der Entwurf konnte lokal nicht gesichert werden. Der Editor bleibt geöffnet.")
  await shoot(page, "entwurf-abgelehnt")
  await page.keyboard.press("Escape")
  await expect(saveState(page)).toHaveText("Nicht gesichert: Dieser Browser speichert keine Entwürfe")
  await expect(quizTitle(page)).toHaveValue("Danach getippt")
})

for (const language of ["de", "en", "es", "fr", "it", "zh"]) {
  test(`the longest save state fits into the header of a small phone in ${language}`, async ({ page }) => {
    await page.addInitScript((lng) => { (window as unknown as { editorLanguage: string }).editorLanguage = lng }, language)
    await openFixture(page, { width: 375, height: 667 }, "renderShell", { subject: TITLE, questions: [choice] })
    await refuseDrafts(page)
    await quizTitle(page).fill("Danach getippt")
    await expect(saveState(page)).toHaveClass(/text-status-offline-text/)
    await shoot(page, `status-${language}-375x667`)
    const header = await box(page.locator("header"))
    const state = await box(saveState(page))
    const close = await box(closeButton(page))
    const logo = await box(page.locator("header img, header .brand-word").first())
    expect(state.x).toBeGreaterThanOrEqual(logo.x + logo.width)
    expect(close.x).toBeGreaterThanOrEqual(state.x + state.width)
    expect(close.x + close.width).toBeLessThanOrEqual(header.x + header.width)
    expect(state.y).toBeGreaterThanOrEqual(header.y)
    expect(state.y + state.height).toBeLessThanOrEqual(header.y + header.height)
  })
}

for (const viewport of tablets) {
  test(`quiz cover selection at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE, questions: [choice], unchanged: true, library: [libraryImage("1", "hill.svg")],
    })
    const trigger = page.getByRole("button", { name: "Titelbild ändern" })
    const dialog = page.getByRole("dialog", { name: "Titelbild", exact: true })
    const auto = dialog.getByRole("button", { name: "Automatisch" })
    const preview = trigger.locator("img")
    const original = await preview.getAttribute("src")
    await trigger.click()
    await expect(auto).toHaveAttribute("aria-pressed", "true")
    await expect(dialog.locator("img")).toHaveCount(13)
    await expect.poll(() => dialog.locator("img").evaluateAll((images) =>
      images.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
    const bounds = await box(dialog)
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.y).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height)
    expect(await dialog.evaluate((el) => [el, ...el.querySelectorAll("[data-dialog-body], button")].every(
      (item) => item.scrollWidth <= item.clientWidth + 1,
    ))).toBe(true)
    await shoot(page, `cover-${viewport.width}`)
    await page.keyboard.press("Escape")
    await expect(trigger).toBeFocused()
    await expect(saveButton(page)).toBeDisabled()
    await trigger.click()
    await dialog.getByRole("button", { name: "Maya-Pyramide" }).click()
    await expect(trigger).toBeFocused()
    await expect(preview).not.toHaveAttribute("src", original!)
    await expect(saveButton(page)).toBeEnabled()
    await page.keyboard.press("Control+z")
    await expect(saveButton(page)).toBeDisabled()
    await trigger.click()
    await dialog.getByRole("button", { name: "Eigenes Bild" }).click()
    await dialog.getByRole("button", { name: /hill/ }).click()
    await dialog.getByRole("button", { name: "Auswahl hinzufügen" }).click()
    await expect(preview).toHaveAttribute("src", FIXTURE_URL + "hill.svg")
    await trigger.click()
    await auto.click()
    await expect(preview).toHaveAttribute("src", original!)
    await expect(saveButton(page)).toBeDisabled()
  })
}

test("the quiz options lead to a template and give the focus back", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [choice, choice] })
  const options = page.getByRole("button", { name: "Quizoptionen", exact: true })
  await options.click()
  const panel = page.getByRole("dialog", { name: "Quizoptionen" })
  await expect(panel.getByRole("combobox", { name: "Design" })).toBeFocused()
  await shoot(page, "quizoptionen")
  await page.keyboard.press("Escape")
  await expect(panel).toHaveCount(0)
  await expect(options).toBeFocused()

  await options.click()
  await panel.getByRole("button", { name: "Als Vorlage speichern" }).click()
  const template = page.getByRole("dialog", { name: "Vorlage erstellen" })
  const name = template.getByRole("textbox", { name: "Name" })
  await expect(name).toHaveValue(TITLE)
  await expect(name).toBeFocused()
  await expect(panel).toHaveCount(0)
  await expect(name).toBeFocused()
  await expect(template).toContainText("2 Fragen")
  await shoot(page, "vorlage")
  await page.keyboard.press("Escape")
  await expect(template).toHaveCount(0)
  await expect(options).toBeFocused()
})

test("a mistake keeps the quiz from becoming a template and gets the focus", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [choice, { ...choice, question: "" }] })
  await page.getByRole("button", { name: "Quizoptionen", exact: true }).click()
  await page.getByRole("button", { name: "Als Vorlage speichern" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("textbox", { name: "Fragetext", exact: true })).toBeFocused()
})

const list = (page: Page) => page.getByRole("complementary", { name: "Fragen", exact: true })
const questionText = (page: Page) => page.getByRole("textbox", { name: "Fragetext", exact: true })
const eight = [...deck, { ...dropPin, question: "Wo liegt der Gipfel?" }]
const everyType = [
  four,
  { ...four, type: "multiple-select", solutions: [0, 1] },
  { ...choice, type: "boolean", answers: ["Wahr", "Falsch"] },
  { ...slider, step: 1 },
  ...Object.values(forms),
  ...["poll", "word-cloud", "brainstorm", "micro-lesson"].map((type) => ({ ...four, type, solutions: [] })),
  { ...base, type: "confidence" },
]

for (const [width, height, left, right, gap] of [
  [1920, 1080, 300, 250, 28],
  [1366, 768, 300, 250, 28],
  [1024, 768, 300, 250, 28],
  [820, 1180, 225, 191, 15],
  [768, 1024, 225, 191, 15],
] as const) {
  test(`three columns with lines between them at ${width}x${height}`, async ({ page }) => {
    await openFixture(page, { width, height }, "renderShell", {
      subject: TITLE,
      questions: Array.from({ length: 28 }, (_, index) => ({ ...four, question: `Frage ${index + 1}` })),
    })
    await expect(page.getByText("Frage 1 von 28", { exact: true })).toHaveCSS("font-size", "13px")
    await shoot(page, `spalten-${width}x${height}`)
    const [rail, field, settings] = [await box(list(page)), await box(questionText(page)), await box(configAside(page))]
    expect([rail.width, settings.width]).toEqual([left, right])
    expect(field.x - (rail.x + rail.width)).toBeCloseTo(gap, 0)
    expect(settings.x - (field.x + field.width)).toBeCloseTo(gap, 0)
    expect(settings.x + settings.width - rail.x).toBeLessThanOrEqual(1600)
    for (const column of [list(page), configAside(page), page.getByTestId("question-media-card")]) {
      await expect(column).toHaveCSS("box-shadow", "none")
      await expect(column).toHaveCSS("border-top-left-radius", "0px")
    }
    // The last row comes into view and moves nothing else.
    await slides(page).last().scrollIntoViewIfNeeded()
    await expect(slides(page).last()).toBeInViewport({ ratio: 1 })
    expect(await box(questionText(page))).toEqual(field)
    expect(await box(configAside(page))).toEqual(settings)
  })
}

test("every column scrolls on its own", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 420 }, "renderShell", { subject: TITLE, questions: [four, ...deck] })
  const parts = [slides(page).first(), questionText(page), page.getByTestId("question-type-trigger")]
  const tops = () => Promise.all(parts.map(async (part) => (await box(part)).y))
  const start = await tops()
  for (const [index, part] of parts.entries()) {
    const { x, y, width } = await box(part)
    await page.mouse.move(x + width / 2, y + 10)
    await page.mouse.wheel(0, 60)
    await expect.poll(async () => (await tops()).map((top, i) => top < start[i])).toEqual(parts.map((_, i) => i === index))
    await page.mouse.wheel(0, -60)
    await expect.poll(tops).toEqual(start)
  }
})

for (const [width, height] of [[390, 844], [375, 667], [820, 1180], [1024, 768]] as const) {
  test(`nothing scrolls sideways and everything can be tapped in all 18 types at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(120_000)
    await openFixture(page, { width, height }, "renderShell", {
      subject: TITLE, questions: everyType, klassenEnabled: true, textAiConfigured: true,
    })
    expect(new Set(everyType.map((question) => question.type)).size).toBe(18)
    await openSettings(page)
    for (const [index, question] of everyType.entries()) {
      await test.step(question.type, async () => {
        if (index > 0 && width < 768) await page.getByRole("button", { name: "Nächste Frage" }).click()
        else if (index > 0) await slides(page).nth(index).click()
        // Unfolding the settings may have scrolled the first one.
        if (index > 0) await expect(page.getByText(`Frage ${index + 1} von 18`, { exact: true })).toBeInViewport({ ratio: 1 })
        await shoot(page, `typ-${question.type}-${width}x${height}`)
        await page.getByRole("button", { name: "Formel", exact: true }).click()
        const problems = await page.evaluate(() => {
          const found: string[] = []
          const name = (el: Element) => `${el.tagName} ${el.getAttribute("aria-label") ?? el.getAttribute("name") ?? el.textContent?.slice(0, 40)}`
          for (const el of document.querySelectorAll<HTMLElement>("*")) {
            if (!el.checkVisibility() || el.closest(".sr-only")) continue
            const { overflowX, textOverflow } = getComputedStyle(el)
            if (el === document.documentElement || (["auto", "scroll", "hidden", "clip"].includes(overflowX) &&
              textOverflow !== "ellipsis" && !el.matches("input, textarea, select, svg, svg *"))) {
              if (el.scrollWidth > el.clientWidth + 1) found.push(`sideways ${el.scrollWidth - el.clientWidth}: ${name(el)}`)
            }
            if (!el.matches("a[href], button, input, select, summary, textarea, [role=button]")) continue
            const { width, height } = (el.closest("label") ?? el).getBoundingClientRect()
            if (Math.round(width) < 44 || Math.round(height) < 44) found.push(`${Math.round(width)}x${Math.round(height)}: ${name(el)}`)
          }
          return found
        })
        expect(problems).toEqual([])
      })
    }
  })
}

test("a choice question fits a phone down to its fourth answer", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE, questions: [{ ...four, question: "Wie heisst die Bundesstadt der Schweiz, und seit wann?" }, choice],
  })
  await page.evaluate(() => document.body.classList.add("font-display"))
  await shoot(page, "auswahl-390x844")
  const parts = [questionText(page), ...[0, 1, 2, 3].map((index) => page.getByTestId(`answer-input-${index}`))]
  for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole("radio", { name: /Antwort D .*richtig/ }).locator("..")).toBeInViewport({ ratio: 1 })
  // Nothing to undo takes no room above the question.
  const title = page.locator("header + div")
  const counter = await box(page.getByText("Frage 1 von 2", { exact: true }))
  const { y, height } = await box(title)
  expect(counter.y - (y + height)).toBeLessThanOrEqual(25)
})

for (const [width, height] of [[390, 844], [375, 667], [640, 900]] as const) {
  test(`the question list fills the phone and closes with a choice at ${width}x${height}`, async ({ page }) => {
    await openFixture(page, { width, height }, "renderShell", { subject: TITLE, questions: eight })
    await expect(slides(page).first()).toBeHidden()
    const trigger = page.getByRole("button", { name: "Fragenliste", exact: true })
    await trigger.click()
    await shoot(page, `fragenliste-${width}x${height}`)
    expect(await box(list(page))).toEqual({ x: 0, y: 0, width, height })
    await expect(page.locator("header")).toBeHidden()
    await expect(questionText(page)).toBeHidden()
    await expect(slides(page).first()).toBeFocused()
    for (const row of await slides(page).all()) await expect(row).toBeInViewport({ ratio: 1 })
    // The first row follows its two lines of buttons without a gap.
    expect((await box(slides(page).first())).y).toBeLessThanOrEqual(180)

    // Escape first ends what is open above the list.
    await page.getByRole("button", { name: "Aktionen für Frage 1" }).click()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("menu")).toHaveCount(0)
    await page.getByRole("button", { name: "Aktionen für Frage 1" }).click()
    await page.getByRole("menuitem", { name: "Löschen" }).click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(slides(page).first()).toBeFocused()

    await page.keyboard.press("Escape")
    await expect(slides(page).first()).toBeHidden()
    await expect(trigger).toBeFocused()

    await trigger.click()
    await slides(page).nth(4).click()
    await expect(slides(page).first()).toBeHidden()
    await expect(questionText(page)).toHaveValue("Wie hoch ist der Turm?")
    await expect(page.getByText("Frage 5 von 8", { exact: true })).toBeVisible()
    await expect(trigger).toBeFocused()

    await trigger.click()
    await expect(slides(page).nth(4)).toBeFocused()
    await list(page).getByRole("button", { name: "Schliessen", exact: true }).click()
    await expect(trigger).toBeFocused()
  })
}

for (const [width, height] of [[390, 844], [375, 667]] as const) {
  test(`save stays in reach in the question list at ${width}x${height}`, async ({ page }) => {
    await openFixture(page, { width, height }, "renderShell", { subject: TITLE, questions: eight })
    await openList(page)
    await page.getByRole("button", { name: "Aktionen für Frage 1" }).click()
    await page.getByRole("menuitem", { name: "Löschen" }).click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click()
    await expect(slides(page)).toHaveCount(7)
    await shoot(page, `fragenliste-speichern-${width}x${height}`)
    await expect(saveButton(page)).toBeInViewport({ ratio: 1 })
    await expectTouchSize(saveButton(page))
    await expect(page.locator(".button-primary:visible")).toHaveCount(1)
    await saveButton(page).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { lastQuizUpdate: () => { questions: unknown[] } | undefined })
      .lastQuizUpdate()?.questions.length)).toBe(7)

    // Every save of the fixture ends in a conflict. The list is still open behind the question.
    await page.getByRole("alertdialog").getByRole("button", { name: "Weiter bearbeiten" }).click()
    await expect(saveButton(page)).toBeFocused()
    await expect(slides(page).first()).toBeVisible()
  })
}

test("a missing title found from the question list is focused on a phone", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: eight })
  await quizTitle(page).fill("")
  await openList(page)
  await saveButton(page).click()
  await expect(slides(page).first()).toBeHidden()
  await expect(quizTitle(page)).toBeFocused()
  await expect(quizTitle(page)).toBeInViewport({ ratio: 1 })
})

test("typing without a connection moves nothing on a phone", async ({ page }) => {
  await page.addInitScript(() => { (window as unknown as { editorOffline: boolean }).editorOffline = true })
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [four] })
  const where = page.getByText("Deine Änderungen liegen in diesem Browser.")
  await expect(where).toBeVisible()
  const answer = page.getByTestId("answer-input-0")
  await answer.focus()
  const { y } = await box(answer)
  for (const key of "leise") {
    await page.keyboard.press(key)
    expect((await box(answer)).y).toBe(y)
  }
  await expect(where).toBeVisible()
  await shoot(page, "offline-390x844")
  await refuseDrafts(page)
  await page.keyboard.press("r")
  await expect(saveState(page)).toContainText("Nicht gesichert")
  await expect(where).toBeHidden()
})

test("a question added from the list on a phone opens with the cursor in its text", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: eight })
  await openList(page)
  await page.getByRole("button", { name: "Frage hinzufügen", exact: true }).click()
  await page.getByTestId("question-type-option-slider").click()
  await expect(page.getByText("Frage 2 von 9", { exact: true })).toBeVisible()
  await expect(questionText(page)).toBeFocused()
})

test("previous, next and save stay in reach on a phone", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [forms.matching, forms.wortarten, choice] })
  const previous = page.getByRole("button", { name: "Vorherige Frage" })
  const next = page.getByRole("button", { name: "Nächste Frage" })
  await expect(previous).toBeDisabled()
  await openSettings(page)
  await points(page).scrollIntoViewIfNeeded()
  for (const part of [previous, next, saveButton(page)]) await expect(part).toBeInViewport({ ratio: 1 })
  await next.click()
  // The next question starts at its top.
  await expect(page.getByText("Frage 2 von 3", { exact: true })).toBeInViewport({ ratio: 1 })
  await next.click()
  await expect(next).toBeDisabled()
  await expect(questionText(page)).toHaveValue(choice.question)
  await previous.click()
  await expect(page.getByText("Frage 2 von 3", { exact: true })).toBeVisible()
})

test("a mistake in the folded settings opens them on a phone", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [{ ...choice, time: 500 }] })
  const time = configAside(page).locator('[name="time"]')
  await expect(time).toBeHidden()
  await saveButton(page).click()
  await expect(time).toBeFocused()
  await expect(time).toBeInViewport({ ratio: 1 })
})

for (const [width, height] of [[1024, 768], [1366, 768], [820, 1180], [390, 844]] as const) {
  test(`the draft line has one main action at ${width}x${height}`, async ({ page }) => {
    await openFixture(page, { width, height }, "renderShell", { subject: TITLE, questions: [choice], draftQuestions: eight })
    await page.evaluate(() => document.body.classList.add("font-display"))
    const restore = page.getByRole("button", { name: "Wiederherstellen", exact: true })
    const parts = [
      page.getByText("Entwurf in diesem Browser", { exact: true }),
      page.getByText(/^\d{1,2}\.\d{1,2}\., \d{2}:\d{2} · 8 Fragen$/),
      page.getByRole("button", { name: "Entwurf löschen …", exact: true }),
      page.getByRole("button", { name: "Gespeicherten Stand öffnen", exact: true }),
      restore,
    ]
    await shoot(page, `entwurf-${width}x${height}`)
    for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 })
    await expect(page.locator(".button-primary:visible")).toHaveCount(1)
    await expect(restore).toHaveClass(/button-primary/)
    if (width >= 1024) {
      const middles = await Promise.all(parts.map(async (part) => {
        const { y, height } = await box(part)
        return y + height / 2
      }))
      for (const middle of middles) expect(Math.abs(middle - middles[0])).toBeLessThanOrEqual(2)
    }
    await restore.click()
    await expect(page.getByText("Frage 1 von 8", { exact: true })).toBeVisible()
    await expect(restore).toHaveCount(0)
  })
}

test("deleting the draft asks first and leaves the saved version open", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [choice], draftQuestions: eight })
  await page.getByRole("button", { name: "Entwurf löschen …", exact: true }).click()
  const dialog = page.getByRole("alertdialog", { name: "Entwurf löschen?" })
  await page.keyboard.press("Escape")
  await expect(page.getByRole("button", { name: "Entwurf löschen …", exact: true })).toBeFocused()
  await page.keyboard.press("Enter")
  await dialog.getByRole("button", { name: "Entwurf löschen", exact: true }).click()
  await expect(slides(page)).toHaveCount(1)
  await expect(questionText(page)).toBeFocused()
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes("razzoozle:editor-draft")))).toEqual([])
})
