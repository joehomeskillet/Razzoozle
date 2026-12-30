// Layout checks for the catalog picker and catalog question modal.
import { expect, test } from "@playwright/test"
import {
  box,
  choice,
  configAside,
  expectNoHitsSearchClears,
  openFixture,
  phones,
  registerEditorFixture,
  shoot,
} from "./editorFixture"

registerEditorFixture()

for (const viewport of [{ width: 375, height: 667 }, { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`tags of a view-only catalog question can be read and copied by keyboard at ${size}`, async ({ page }) => {
    const tags = Array.from({ length: 12 }, (_, index) => `winterschlaf-${index}`)
    await openFixture(page, viewport, "renderCatalog", { id: "1", question: choice, tags, canEdit: false })
    const field = page.locator("#catalog-tags")
    await field.scrollIntoViewIfNeeded()
    await expect(field).toHaveAccessibleName("Schlagwörter")
    // Nothing is cut off.
    expect(await field.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)

    // Tab from the header's close button, as a keyboard user does.
    await page.getByRole("dialog").locator("header button").focus()
    for (let step = 0; step < 40; step += 1) {
      if (await field.evaluate((el) => el === document.activeElement)) break
      await page.keyboard.press("Tab")
    }
    await expect(field).toBeFocused()
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(tags.join(", "))
    await shoot(page, `catalog-view-${size}-tags`)
  })
}

for (const viewport of [...phones.slice(0, 2), { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`a catalog search without hits offers to clear it at ${size}`, async ({ page }) => {
    await expectNoHitsSearchClears(page, "catalog", "renderCatalogPicker", [{ id: "1", question: choice }], /^0 Fragen einfügen$/, viewport)
  })
}

for (const viewport of [{ width: 1366, height: 768 }, { width: 640, height: 800 }, { width: 375, height: 667 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`questions from the catalog and another quiz are taken together at ${size}`, async ({ page }) => {
    const entries = ["Erste Frage", "Zweite Frage"].map((question, id) => ({ id: String(id), question: { ...choice, question } }))
    const quiz = { id: "other", subject: "Anderes Quiz", questions: [{ ...choice, question: "Aus dem Quiz" }] }
    await openFixture(page, viewport, "renderCatalogPicker", { entries, quiz })
    const insert = page.getByTestId("picker-insert")
    await expect(insert).toBeDisabled()
    const first = await box(page.locator("label", { hasText: "Erste Frage" }))
    const second = await box(page.locator("label", { hasText: "Zweite Frage" }))
    if (viewport.width >= 640) expect(second.y).toBe(first.y)
    else expect(second.y).toBeGreaterThan(first.y)

    await page.getByRole("checkbox", { name: /Erste Frage/ }).check()
    await page.getByRole("button", { name: "Meine Quizze" }).click()
    await page.getByRole("button", { name: "Anderes Quiz" }).click()
    await page.getByRole("checkbox", { name: /Aus dem Quiz/ }).check()
    await expect(insert).toHaveText("2 Fragen einfügen")
    await expect(insert).toBeInViewport({ ratio: 1 })
    expect((await box(insert)).height).toBeGreaterThanOrEqual(44)
    await shoot(page, `picker-${size}`)
  })
}

// With motion: measured while the dialog is still coming in, and once it stands.
test("the picker keeps its layout through the dialog animation at 375x667", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.addInitScript(() => {
    document.addEventListener("animationstart", (event) => {
      (event.target as Element).getAnimations().forEach((animation) => animation.pause())
    }, true)
  })
  const entries = [{ id: "1", question: choice }]
  await openFixture(page, { width: 375, height: 667 }, "renderCatalogPicker", entries)
  const dialog = page.getByRole("dialog")
  const insert = page.getByTestId("picker-insert")
  const measure = async () => {
    const frame = await box(dialog)
    expect(frame.x).toBeGreaterThanOrEqual(0)
    expect(frame.x + frame.width).toBeLessThanOrEqual(375)
    expect(frame.y + frame.height).toBeLessThanOrEqual(667)
    // A scaled box can report 0.9999997 of itself as visible.
    await expect(insert).toBeInViewport({ ratio: 0.99 })
    // The layout height, which scaling does not change.
    expect(await insert.evaluate((el: HTMLElement) => el.offsetHeight)).toBeGreaterThanOrEqual(44)
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  }
  expect(await dialog.evaluate((el) => el.getAnimations().map((animation) => animation.playState))).toEqual(["paused"])
  await measure()
  await dialog.evaluate((el) => el.getAnimations().forEach((animation) => animation.finish()))
  await measure()
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 375, height: 667 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`the new catalog question fills the dialog at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderCatalog")
    const dialog = page.getByRole("dialog")
    const scroller = configAside(page).locator("..")
    await scroller.waitFor()
    await shoot(page, `catalog-${size}`)
    const header = await box(dialog.locator("header").first())
    const footer = await box(dialog.locator("footer"))
    const free = footer.y - (header.y + header.height)
    expect(Math.abs((await box(scroller)).height - free)).toBeLessThanOrEqual(2)

    const tags = page.locator("#catalog-tags")
    await tags.scrollIntoViewIfNeeded()
    await expect(tags).toBeInViewport({ ratio: 1 })
    await tags.fill("leicht")
    await expect(tags).toHaveValue("leicht")
    await shoot(page, `catalog-${size}-tags`)
  })
}
