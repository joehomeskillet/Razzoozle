// e2e/result-modal.spec.ts — console result dialog on phone widths.
// Renders the real dialog through packages/web/result-modal-preview.html, so it
// needs a Vite dev server as E2E_BASE_URL, but no game server.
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

      // Scroll like a user: wheel over the answer list, not scrollIntoView.
      await dialog.getByText("Antwort 5", { exact: true }).first().hover()
      await page.mouse.wheel(0, 10_000)

      const lastRow = dialog.getByRole("row").last()
      // Not 1: the row ends on a fractional pixel at the clipped dialog edge.
      await expect(lastRow).toBeInViewport({ ratio: 0.95 })

      await names.click()
      await expect(names).toBeChecked()
      await expect(dialog.getByRole("cell", { name: "Person 18" })).toBeVisible()

      // The header is outside the scroller.
      expect(await box(close)).toEqual(closeBefore)
    })

    test("the dialog body never scrolls sideways", async ({ page }) => {
      const dialog = await openDialog(page)

      for (const next of [false, true]) {
        if (next) {
          await dialog.getByRole("button", { name: "Nächste Frage" }).click()
          await expect(dialog.getByText("Welche Farbe")).toBeVisible()
        }

        const overflowing = await dialog.evaluate((node) =>
          [node, ...node.children]
            .filter((el) => el.scrollWidth > el.clientWidth)
            .map((el) => `${el.className}: ${el.scrollWidth} > ${el.clientWidth}`),
        )

        expect(overflowing).toEqual([])
      }
    })

    test("Tab moves through the header from top left to bottom right", async ({
      page,
    }) => {
      const dialog = await openDialog(page)
      const buttons = dialog.getByRole("button")
      const visited: { x: number; y: number }[] = []

      await expect(buttons.first()).toBeFocused()

      // Close, three exports, next question ("previous" is disabled).
      for (let i = 0; i < 5; i++) {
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
