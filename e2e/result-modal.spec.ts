// e2e/result-modal.spec.ts — console result dialog on phone widths.
// Renders the real dialog through packages/web/result-modal-preview.html. Runs
// with playwright.preview.config.ts, which starts the Vite dev server it needs;
// no game server.
import { expect, test, type Locator, type Page } from "@playwright/test"

test.use({ locale: "de-DE" })

const openDialog = async (page: Page) => {
  await page.goto("/result-modal-preview.html")
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("button", { name: "Schließen" })).toBeVisible()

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

// Scroll like a user: wheel over the answer list, not scrollIntoView.
const wheelToEnd = async (page: Page, dialog: Locator) => {
  await dialog.getByText("Antwort 5", { exact: true }).first().hover()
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
  { width: 1280, height: 720 },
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
        "Schließen",
        "Als CSV exportieren",
        "Als JSON exportieren",
        "Vorherige Frage",
        "Nächste Frage",
      ]) {
        await expectInside(dialog.getByRole("button", { name, exact: true }), dialog)
      }
    })

    test("18 free-text answers leave the names switch and every row reachable", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      const close = dialog.getByRole("button", { name: "Schließen" })
      const closeBefore = await box(close)
      const names = dialog.getByRole("switch")

      await wheelToEnd(page, dialog)
      await names.click()
      await expect(names).toBeChecked()
      await expect(dialog.getByRole("cell", { name: "Person 18" })).toBeVisible()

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
      const names = dialog.getByRole("switch")
      const question = dialog.getByText("Hauptstadt der Schweiz")

      await names.click()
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
      const buttons = dialog.getByRole("button")
      const visited: { x: number; y: number }[] = []

      await expect(buttons.first()).toBeFocused()

      // Close, three exports, previous and next question.
      for (let i = 0; i < 6; i++) {
        const { x, y } = await box(page.locator(":focus"))
        visited.push({ x: Math.round(x), y: Math.round(y) })
        await page.keyboard.press("Tab")
      }

      expect(visited).toEqual(
        [...visited].sort((a, b) => a.y - b.y || a.x - b.x),
      )
      await expect(dialog.getByRole("switch")).toBeFocused()
    })
  })
}
