// Layout checks for the public /submit question form.
import { expect, test, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import {
  LONG, box, contrast, expectInside, expectTouchSize, openFixture, phones,
  registerEditorFixture, sentFiles, shoot,
} from "./editorFixture"

registerEditorFixture()

const field = (page: Page, path: string) => page.locator(`[data-issue-path="${path}"]`)
const choose = (page: Page, type: string) => page.getByTestId("question-type-option-" + type).click()
const next = (page: Page) => page.getByTestId("submit-next").click()
const laptop = { width: 1366, height: 768 }
const small = { width: 360, height: 640 }

test("guest_estimate_reaches_the_server", async ({ page }) => {
  await openFixture(page, phones[0], "renderSubmit")
  await choose(page, "slider")
  const question = field(page, "question")
  await next(page)
  await expect(question).toBeFocused()
  await expect(page.getByRole("alert")).toHaveCount(1)
  await question.fill("Wie viele Kantone gibt es?")
  await next(page)
  const correct = field(page, "correct")
  await expect(correct).toHaveValue("")
  await next(page)
  await expect(correct).toBeFocused()
  await correct.pressSequentially("26,5")
  await field(page, "unit").fill("Kantone")
  await next(page)
  const max = field(page, "max")
  await expect(max).toHaveValue("50")
  const min = field(page, "min")
  await min.fill("")
  await min.pressSequentially("-2.5")
  await max.fill("20")
  await next(page)
  await expect(max).toBeFocused()
  await expect(max).toHaveAttribute("aria-invalid", "true")
  await max.fill("")
  await max.pressSequentially("40,")
  await next(page)
  await expect(max).toBeFocused()
  await expect(max).toHaveValue("40,")
  await max.pressSequentially("5")
  await next(page)
  await next(page)
  await field(page, "submittedBy").fill("Ada")
  await page.getByTestId("submit-send").click()
  const requests = await page.evaluate(() => (window as unknown as { requests: [string, unknown][] }).requests)
  expect(requests).toContainEqual([
    EVENTS.MANAGER.SUBMIT_QUESTION,
    expect.objectContaining({ question: expect.objectContaining({ correct: 26.5, unit: "Kantone", min: -2.5, max: 40.5, step: 0.1 }) }),
  ])
})

test("the phone question stands in one frame with the formula below it, like the answer", async ({ page }) => {
  await openFixture(page, small, "renderSubmit")
  await choose(page, "choice")
  const look = async (path: string) => {
    const formula = await box(page.getByRole("button", { name: "Formel", exact: true }))
    const { align, frames } = await field(page, path).evaluate((el) => {
      const frames: { right: number; bottom: number }[] = []
      for (let node: Element | null = el; node && !node.matches(".phone-board-above"); node = node.parentElement) {
        if (parseFloat(getComputedStyle(node).borderTopWidth)) frames.push(node.getBoundingClientRect().toJSON())
      }
      return { align: getComputedStyle(el).textAlign, frames }
    })
    expect(frames, path).toHaveLength(1)
    return {
      align,
      below: Math.round(formula.y - frames[0]!.bottom),
      inset: Math.round(frames[0]!.right - formula.x - formula.width),
    }
  }
  await field(page, "question").fill("Welcher Pass verbindet Uri mit dem Tessin?")
  const question = await look("question")
  await next(page)
  const answer = await look("answers.0")
  expect(question).toEqual(answer)
  expect(question).toMatchObject({ align: "start", below: 8 })
})

test("phone types are rows across the screen with a line, an arrow and a pressed state", async ({ page }) => {
  await openFixture(page, small, "renderSubmit")
  const rows = page.getByTestId(/^question-type-option-/)
  for (const row of await rows.all()) {
    const rect = await box(row)
    expect([rect.x, rect.width]).toEqual([0, small.width])
    expect(rect.height).toBeGreaterThanOrEqual(56)
    await expect(row).toHaveCSS("border-bottom-width", "2px")
    const arrow = await box(row.locator("svg"))
    expect(arrow.x + arrow.width).toBe(small.width - 20)
  }
  const color = () => rows.first().evaluate((el) => getComputedStyle(el).backgroundColor)
  await rows.first().hover()
  const hovered = await color()
  await page.mouse.down()
  await expect.poll(color).not.toBe(hovered)
  // Released elsewhere, nothing is chosen.
  await page.mouse.move(small.width / 2, 20)
  await page.mouse.up()

  const last = rows.last()
  for (let step = 0; step < 14 && !await last.evaluate((el) => el === document.activeElement); step += 1) await page.keyboard.press("Tab")
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 1 })
  await page.keyboard.press("Enter")
  await expect(field(page, "question")).toBeFocused()
})

test("laptop marks the chosen type with a bar at the left, like the manager lists", async ({ page }) => {
  await openFixture(page, laptop, "renderSubmit")
  await choose(page, "slider")
  const current = page.getByRole("navigation").locator("[aria-current]")
  await expect(current).toHaveCount(1)
  await expect(current).toHaveAttribute("data-testid", "question-type-option-slider")
  const { bar, back, ink, grey } = await current.evaluate((el) => {
    const before = getComputedStyle(el, "::before")
    const probe = document.body.appendChild(document.createElement("i"))
    const token = (name: string) => {
      probe.style.color = `var(${name})`
      return getComputedStyle(probe).color
    }
    return {
      bar: [before.left, before.width, before.height, before.backgroundColor], back: getComputedStyle(el).backgroundColor,
      ink: token("--ink"), grey: [token("--surface-3"), token("--surface-4")],
    }
  })
  const height = (await box(current)).height
  expect(height).toBeGreaterThanOrEqual(56)
  // Without the line below the row.
  expect(bar).toEqual(["0px", "4px", `${height - 2}px`, ink])
  expect(grey).not.toContain(back)
  await shoot(page, "submit-1366x768-type")
})

for (const viewport of [...phones, small]) {
  test(`phone boards fit at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await openFixture(page, viewport, "renderSubmit")
    const fits = async () => {
      const board = page.locator(".phone-board-fields")
      await expect(board).toBeVisible()
      expect(await board.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width)
    }
    await expect(page.getByTestId(/^question-type-option-/)).toHaveCount(11)
    await expectTouchSize(page.getByTestId(/^question-type-option-/))
    await expect(page.getByTestId("question-type-option-choice")).toBeInViewport()
    await fits()
    await shoot(page, `submit-${viewport.width}x${viewport.height}`)
    await choose(page, "choice")
    await field(page, "question").fill("Welches Tier lebt im Wald?")
    await fits()
    await next(page)
    await field(page, "answers.0").fill("Fuchs")
    await fits()
    await next(page)
    await field(page, "answers.1").fill("Wal")
    await fits()
    await next(page)
    await expect(page.locator("iframe")).toBeVisible()
    await fits()
    await page.getByTestId("submit-edit").click()
    await fits()
    await page.getByTestId("edit-question").click()
    await expect(field(page, "question")).toHaveValue("Welches Tier lebt im Wald?")
    await next(page)
    await expect(page.getByTestId("submit-edit")).toBeVisible()
    await next(page)
    await fits()
    await page.getByTestId("submit-send").click()
    await expect(page.getByText("Bitte gib einen Namen ein")).toBeInViewport()
    const name = field(page, "submittedBy")
    await expect(name).toBeFocused()
    await expect(name).toHaveAccessibleDescription("Bitte gib einen Namen ein")
  })
}

test("laptop shows three columns and the first invalid field without scrolling", async ({ page }) => {
  await openFixture(page, laptop, "renderSubmit")
  const list = page.getByRole("navigation")
  const question = field(page, "question")
  const send = page.getByTestId("submit-send")
  const preview = page.locator("iframe")
  await expect(page.getByTestId(/^question-type-option-/)).toHaveCount(11)
  expect((await box(list)).x).toBeLessThan((await box(question)).x)
  expect((await box(question)).x).toBeLessThan((await box(preview)).x)
  const mark = page.getByRole("radio", { name: "Antwort A als richtig markieren" }).locator("..")
  await mark.hover()
  expect(await contrast(mark)).toBeGreaterThanOrEqual(4.5)
  await expect(send).toBeInViewport({ ratio: 1 })
  await send.click()
  await expect(question).toBeFocused()
  await expect(page.getByRole("alert")).toHaveCount(4)
  await expect(page.getByText("Bitte gib einen Namen ein")).toBeInViewport()
  await expect(page.locator('[aria-invalid="true"]')).toHaveCount(4)
  const overflow = await page.locator("main,aside").evaluateAll(nodes => nodes.map(el =>
    [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]))
  expect(overflow).toEqual([[0, 0], [0, 0], [0, 0]])
  await shoot(page, "submit-1366x768-errors")
})

test("resizing keeps the question, answers, name and category", async ({ page }) => {
  await openFixture(page, phones[0], "renderSubmit")
  await choose(page, "choice")
  await field(page, "question").fill("Welches Tier?")
  await next(page)
  await field(page, "answers.0").fill("Fuchs")
  await page.setViewportSize(laptop)
  await expect(field(page, "question")).toHaveValue("Welches Tier?")
  await expect(field(page, "answers.0")).toHaveValue("Fuchs")
  await field(page, "submittedBy").fill("Ada")
  await page.locator("#submit-category").selectOption("history")
  await page.setViewportSize(phones[0])
  await expect(field(page, "answers.0")).toHaveValue("Fuchs")
  await next(page)
  await field(page, "answers.1").fill("Wal")
  await next(page)
  await next(page)
  await expect(field(page, "submittedBy")).toHaveValue("Ada")
  await expect(page.locator("#submit-category")).toHaveValue("history")
})

test("resizing with four unmarked answers keeps every answer selectable", async ({ page }) => {
  await openFixture(page, laptop, "renderSubmit")
  await field(page, "question").fill("Welches Tier?")
  for (const [i, answer] of ["Fuchs", "Wal", "Wolf", "Hase"].entries()) await field(page, "answers." + i).fill(answer)
  await page.setViewportSize(phones[0])
  await choose(page, "choice")
  await next(page)
  await page.getByRole("button", { name: /Wolf/ }).click()
  await next(page)
  await expect(page.getByTestId(/^answer-input-/)).toHaveCount(3)
  await expect(field(page, "answers.3")).toHaveValue("Hase")
  await next(page)
  await expect(page.getByTestId("submit-edit")).toBeVisible()
})

test("submit_upload_needs_no_login", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderSubmit")
  await choose(page, "choice")
  await expect(page.getByTestId("media-url-input")).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Aus Razzoozle|Bild mit KI|Link|Audio|Video/ })).toHaveCount(0)
  const picker = page.waitForEvent("filechooser")
  await page.getByTestId("media-upload").click()
  const picture = await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 3000
    canvas.height = 2000
    return canvas.toDataURL("image/jpeg").split(",")[1]!
  })
  await (await picker).setFiles({
    name: "igel.jpg", mimeType: "image/jpeg", buffer: Buffer.from(picture, "base64"),
  })
  await expect.poll(() => sentFiles(page, EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE)).toMatchObject([
    { filename: "igel.jpg", type: "image/jpeg", width: 2560, height: 1707 },
  ])
  const requested = await page.evaluate(() => (window as unknown as { requests: [string][] }).requests.map(([event]) => event))
  expect(requested).toEqual([EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE])
})

for (const viewport of [phones[0], laptop]) {
  test(`the public form has answer rows and formula help at ${viewport.width}`, async ({ page }) => {
    await openFixture(page, viewport, "renderSubmit")
    if (viewport.width < 768) {
      await choose(page, "choice")
      await field(page, "question").fill("Wie viel?")
      await next(page)
    } else {
      await expect(page.getByTestId(/^answer-input-/)).toHaveCount(4)
      await expect(page.getByRole("radio")).toHaveCount(4)
    }
    const answer = page.getByTestId("answer-input-0")
    await answer.click()
    await page.getByRole("button", { name: "Formel", exact: true }).click()
    await page.getByRole("button", { name: "Hochzahl", exact: true }).click()
    await page.keyboard.type("10")
    await page.keyboard.press("Tab")
    await page.keyboard.type("3")
    await shoot(page, `submit-formula-${viewport.width}`)
    await page.getByRole("button", { name: "Einfügen", exact: true }).click()
    await expect(answer).toHaveValue("10³")
    await answer.blur()
    await expect(answer.locator("..").locator(".katex")).toBeVisible()
    await shoot(page, `submit-rows-${viewport.width}`)
    if (viewport.width >= 768) {
      await expectInside(page.locator("#submit-section-answers"))
      await expectTouchSize(page.locator("#submit-section-answers label"))
    }
  })
}

test("the public form locks the sentence and restores it after ten seconds at 375", async ({ page }) => {
  await openFixture(page, phones[0], "renderSubmit")
  await choose(page, "sentence-builder")
  const sentence = page.getByTestId("sentence-builder-sentence")
  await expect(sentence).toBeFocused()
  await sentence.fill(LONG)
  await expectInside(sentence.locator("../.."))
  await sentence.fill("Der Hund bellt.")
  await expect(page.getByText("Hund", { exact: true })).toBeVisible()
  await page.keyboard.press("Tab")
  await expect(field(page, "question")).toBeFocused()
  await field(page, "question").fill("Ordne die Wörter")
  await next(page)
  await next(page)
  await field(page, "submittedBy").fill("Anna")
  await page.clock.install()
  const submit = page.getByTestId("submit-send")
  await submit.click()
  await expect(submit).toBeDisabled()
  await expect(page.locator("fieldset[disabled]").first()).toHaveCSS("pointer-events", "none")
  await expect(page.locator("#submit-category")).toBeDisabled()
  await page.clock.fastForward(10_000)
  await expect(page.getByRole("alert")).toBeInViewport()
  await page.getByRole("button", { name: "Zurück", exact: true }).click()
  await page.getByTestId("submit-edit").click()
  await page.getByTestId("edit-content").click()
  await expect(sentence).toBeEnabled()
  await expect(sentence).toHaveValue("Der Hund bellt.")
  await sentence.fill("Die Katze schläft.")
})
