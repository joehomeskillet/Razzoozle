// e2e/result-modal.spec.ts — console result dialog on phone widths.
// Renders the real dialog through packages/web/result-modal-preview.html. Runs
// with playwright.preview.config.ts, which starts the Vite dev server it needs;
// no game server.
import { expect, test, type Locator, type Page } from "@playwright/test"

test.use({ locale: "de-DE" })

const openDialog = async (page: Page) => {
  await page.goto("/result-modal-preview.html")
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("button", { name: "Schliessen" })).toBeVisible()
  // The opening animation scales the dialog and would falsify the boxes.
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)))

  return dialog
}

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox()

  if (!rect) {
    throw new Error("element has no box")
  }

  return rect
}

const expectInside = async (inner: Locator, outer: Locator) => {
  const [a, b] = [await box(inner), await box(outer)]

  expect(a.x).toBeGreaterThanOrEqual(b.x)
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width)
  expect(a.y).toBeGreaterThanOrEqual(b.y)
  expect(a.y + a.height).toBeLessThanOrEqual(b.y + b.height)
}

// Scroll like a user: wheel over the answer list, not scrollIntoView. On a
// laptop the table is a column of its own next to it.
const wheelToEnd = async (page: Page, dialog: Locator) => {
  const wide = (page.viewportSize()?.width ?? 0) >= 1024
  await (wide
    ? dialog.getByRole("cell", { name: "Person 3", exact: true })
    : dialog.getByText("Antwort 5", { exact: true }).first()
  ).hover()
  await page.mouse.wheel(0, 10_000)
  // Not 1: the row ends on a fractional pixel at the clipped dialog edge. Its
  // first cell, because the row itself may be wider than the dialog.
  await expect(
    dialog.getByRole("row").last().getByRole("cell").first(),
  ).toBeInViewport({ ratio: 0.95 })
}

for (const viewport of [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 440, height: 956 },
  { width: 1366, height: 768 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport })

    test("title and every header button stay inside the dialog", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      const title = dialog.getByRole("heading", { level: 2 })

      expect((await box(title)).width).toBeGreaterThan(200)
      await expectInside(title, dialog)

      for (const name of [
        "Schliessen",
        "Teilen",
        "Exportieren",
        "Vorherige Frage",
        "Nächste Frage",
      ]) {
        await expectInside(dialog.getByRole("button", { name, exact: true }), dialog)
      }
    })

    test("18 free-text answers leave the names button and every row reachable", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      const close = dialog.getByRole("button", { name: "Schliessen" })
      const closeBefore = await box(close)

      await wheelToEnd(page, dialog)
      await expect(dialog.getByRole("cell", { name: "Person 18" })).toBeVisible()
      await dialog.getByRole("button", { name: "Namen ausblenden" }).click()
      await expect(dialog.getByRole("button", { name: "Namen anzeigen" })).toBeFocused()
      await expect(dialog.getByRole("cell", { name: "Maximilianahuber2026" })).toHaveCount(0)

      // The header is outside the scroller.
      expect(await box(close)).toEqual(closeBefore)
    })

    test("the column titles stay visible above the last row", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      await wheelToEnd(page, dialog)

      const title = dialog.getByRole("columnheader").first()
      await expect(title).toBeInViewport({ ratio: 0.95 })
      expect((await box(title)).y).toBeLessThan(
        (await box(dialog.getByRole("row").last())).y,
      )
    })

    test("a table wider than the dialog scrolls without moving the answers", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      const question = dialog.getByText("Hauptstadt der Schweiz")

      await expect(
        dialog.getByRole("cell", { name: "Maximilianahuber2026" }),
      ).toBeVisible()
      await dialog.getByText("Antwort 1", { exact: true }).first().hover()
      const questionX = (await box(question)).x

      await page.mouse.wheel(10_000, 0)

      const points = dialog.getByRole("columnheader").last()
      await expect
        .poll(async () => {
          const [a, b] = [await box(points), await box(dialog)]

          return a.x + a.width - (b.x + b.width)
        })
        .toBeLessThan(1)
      // Within a pixel: sticky positions are rounded to device pixels.
      expect(Math.abs((await box(question)).x - questionX)).toBeLessThan(1)
    })

    test("the next question starts at the top and keeps the focus on the button", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      const next = dialog.getByRole("button", { name: "Nächste Frage" })
      await wheelToEnd(page, dialog)

      await next.click()

      await expect(dialog.getByText("Welche Farbe")).toBeInViewport({ ratio: 1 })
      await expect(next).toBeFocused()

      // The last question: the button has nowhere to go but keeps the focus.
      await next.click()
      await expect(dialog.getByText("Welche Zahl")).toBeInViewport({ ratio: 1 })
      await expect(next).toHaveAttribute("aria-disabled", "true")
      await expect(next).toBeFocused()
      await page.keyboard.press("Enter")
      await expect(dialog.getByText("Welche Zahl")).toBeVisible()
    })

    test("Tab moves through the header from top left to bottom right", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      const visited: { x: number; y: number }[] = []

      await expect(dialog.getByRole("button").first()).toBeFocused()

      // Close, view, share, export, previous and next question. The radio of the
      // view is invisible, its label is the target.
      for (let i = 0; i < 6; i++) {
        const { x, y } = await box(
          page.locator(":focus").locator("xpath=ancestor-or-self::*[self::button or self::label][1]"),
        )
        visited.push({ x: Math.round(x), y: Math.round(y) })
        await page.keyboard.press("Tab")
      }

      expect(visited).toEqual(
        [...visited].sort((a, b) => a.y - b.y || a.x - b.x),
      )
      // A browser may stop at the scrolling question column first.
      const names = dialog.getByRole("button", { name: "Namen ausblenden" })
      if (!(await names.evaluate((el) => el === document.activeElement))) {
        await page.keyboard.press("Tab")
      }
      await expect(names).toBeFocused()
    })

    test("people by question: only the table scrolls sideways, head, names and points stay", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      await dialog.getByText("Nach Person", { exact: true }).click()
      const table = dialog.getByRole("region", { name: "Lernendentabelle" })
      const close = dialog.getByRole("button", { name: "Schliessen" })
      const row = table.getByRole("row").nth(3)
      const pinned = [
        table.getByRole("columnheader", { name: "Name", exact: true }),
        table.getByRole("columnheader", { name: "Punkte", exact: true }),
        table.getByRole("rowheader", { name: "Alle", exact: true }),
      ]
      const closeBefore = await box(close)

      expect((await box(row)).height).toBe(36)
      await expectInside(table, dialog)

      await table.hover()
      await page.mouse.wheel(10_000, 0)
      await page.mouse.wheel(0, 10_000)
      await expect(table.getByRole("row").last().getByRole("rowheader")).toBeInViewport({ ratio: 0.95 })
      for (const cell of pinned) await expectInside(cell, table)
      await expectInside(table.getByRole("row").last().getByRole("cell").last(), table)
      expect(await box(close)).toEqual(closeBefore)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

      // The question buttons are at least 44px on a phone, 24px on a laptop.
      const question = await box(table.getByRole("button", { name: /^Frage 3:/ }))
      expect(Math.min(question.width, question.height)).toBeGreaterThanOrEqual(viewport.width < 640 ? 44 : 24)
      await table.getByRole("button", { name: /^Frage 3:/ }).click()
      await expect(dialog.getByText("Welche Zahl")).toBeInViewport({ ratio: 1 })
    })

    test("the export menu fits the screen and Escape closes only the menu", async ({ page }) => {
      const dialog = await openDialog(page)
      await dialog.getByRole("button", { name: "Exportieren" }).click()
      const menu = page.getByRole("menu")
      await expect(menu.getByRole("menuitem")).toHaveCount(3)
      const rect = await box(menu)
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width)
      expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height)

      await menu.getByRole("menuitemradio", { name: "Komma" }).click()
      await expect(menu.getByRole("menuitemradio", { name: "Komma" })).toBeChecked()
      await page.keyboard.press("Escape")
      await expect(menu).toHaveCount(0)
      await expect(dialog.getByRole("button", { name: "Exportieren" })).toBeFocused()
    })
  })
}
