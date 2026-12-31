import { expect, test } from "@playwright/test"
import { app, buildApp } from "./fixtures/app"

test.beforeAll(async () => {
  test.setTimeout(120_000)
  await buildApp()
})

test("notices: offline_notice_works_without_external_files", async ({ page }) => {
  const url = "https://offline-notice.invalid/offline.html"
  const assets: string[] = []
  let navigations = 0
  await page.route("**/*", async route => {
    if (route.request().url() === url) {
      navigations += 1
      await route.fulfill({ contentType: "text/html", body: app.offline })
    } else {
      assets.push(route.request().url())
      await route.abort()
    }
  })
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "de-CH"))
  await page.goto(url)

  await expect(page.getByRole("heading", { name: "Du bist offline." })).toBeVisible()
  await expect(page.locator("h1 strong")).toHaveText("offline.")
  await expect(page.getByRole("status")).toContainText("Sobald du wieder Netz hast, geht es hier weiter.")
  const retry = page.getByRole("button", { name: "Nochmals versuchen" })
  await expect(retry).toBeFocused()
  await expect(retry).toHaveCSS("outline-width", "3px")
  await expect(page.locator('[data-figures="duo"] svg')).toBeVisible()

  await retry.click()
  await expect.poll(() => navigations).toBe(2)
  await expect(retry).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
  await expect.poll(() => navigations).toBe(3)
  expect(assets).toEqual([])
})

test("notices: offline heading stays above the edge and emphasises the final word", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "fr"))
  await page.route("**/*", route => route.fulfill({ contentType: "text/html", body: app.offline }))
  await page.goto("https://offline-notice.invalid/offline.html")
  for (const [width, height] of [[360, 640], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height })
    const word = page.locator("h1 strong")
    const [size, lead] = await word.evaluate(el => [
      parseFloat(getComputedStyle(el).fontSize),
      parseFloat(getComputedStyle(el.previousElementSibling!).fontSize),
    ])
    expect(size / lead).toBeGreaterThanOrEqual(1.3)
    const bounds = (await word.boundingBox())!
    const edge = (await page.locator(".below").boundingBox())!.y
    expect(edge - bounds.y - bounds.height).toBeGreaterThanOrEqual(8)
    await expect(page.getByRole("button")).toBeInViewport({ ratio: 1 })
    // Raz and Zoo stand above the words and leave a low window to them.
    const figures = page.locator(".figures svg")
    if (height < 480) {
      await expect(figures).toBeHidden()
      continue
    }
    const drawing = (await figures.boundingBox())!
    expect(drawing.width / drawing.height).toBeCloseTo(720 / 396, 1)
    expect(drawing.x + drawing.width).toBeLessThanOrEqual(width)
    expect(drawing.y).toBeGreaterThan((await page.locator(".logo svg").boundingBox())!.y)
    expect(drawing.y + drawing.height).toBeLessThanOrEqual((await page.locator("h1").boundingBox())!.y)
  }
})
