import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import manager from "../../locales/de/manager.json" with { type: "json" }
import { DESIGN_VIEWS } from "./fixtures/ansichten"
import { buildApp, open, serve, SIZES } from "./fixtures/app"

const artwork = (page: Page, scene: string, viewBox: string) =>
  page.locator(`.scene-preview[data-scene="${scene}"] svg[viewBox="${viewBox}"]`)
const phone = (page: Page) => artwork(page, "start", "0 0 390 214")
const stage = (page: Page) => artwork(page, "ranking", "0 0 1366 176")

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})

for (const viewport of Object.values(SIZES)) {
  const size = `${viewport.width}x${viewport.height}`
  test(`landscape scenes and independent live switches in panel and popup at ${size}`, async ({ page, context }) => {
    test.setTimeout(90_000)
    await serve(context)
    await open(page, DESIGN_VIEWS[0]!, "", viewport)
    const openPopup = page.getByRole("button", { name: manager.theme.preview.openWindow })
    const [popup] = await Promise.all([page.waitForEvent("popup"), openPopup.click()])
    await popup.setViewportSize(viewport)
    await expect(page.locator("html")).toHaveAttribute("data-surface", "console")

    for (const preview of [page, popup]) {
      const start = preview.locator('.scene-preview[data-scene="start"]')
      const ranking = preview.locator('.scene-preview[data-scene="ranking"]')
      const question = preview.locator('.scene-preview[data-scene="question"]')
      await expect(start).toHaveCSS("background-color", "rgb(24, 68, 95)")
      await expect(start).toHaveCSS("color", "rgb(255, 255, 255)")
      await expect(start.getByText("123 456")).toHaveCSS("color", "rgb(15, 38, 57)")
      await expect(question).toHaveCSS("background-color", "rgb(207, 231, 240)")
      await expect(ranking).toHaveCSS("background-color", "rgb(216, 232, 235)")
      await expect(ranking).toHaveCSS("color", "rgb(15, 38, 57)")
      await expect(ranking.getByText("980")).toHaveCSS("color", "rgb(15, 38, 57)")
      for (const [text, landscape] of [[start.getByText("123 456").locator(".."), phone(preview)], [ranking.getByText("610"), stage(preview)]] as const) {
        await expect(landscape).toBeVisible()
        const [label, drawing] = await Promise.all([text.boundingBox(), landscape.boundingBox()])
        expect(label!.y + label!.height).toBeLessThanOrEqual(drawing!.y)
      }
    }

    const dir = process.env.A010_SHOTS_DIR
    if (dir) {
      const panel = page.getByRole("tabpanel")
      if (viewport.height < 900) {
        await page.locator('.scene-preview[data-scene="start"]').locator("..").evaluate((card) => {
          const scroller = card.closest<HTMLElement>('[role="tabpanel"]')!
          scroller.scrollTop += card.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        })
      } else {
        await panel.evaluate((element) => { element.scrollTop = 0 })
      }
      await page.screenshot({ path: join(dir, `design-${size}.png`) })
      await popup.screenshot({ path: join(dir, `vorschaufenster-${size}.png`) })
    }

    const stageSwitch = page.getByRole("switch", { name: manager.theme.landscape.stage })
    const phoneSwitch = page.getByRole("switch", { name: manager.theme.landscape.phone })
    await phoneSwitch.click()
    for (const preview of [page, popup]) {
      await expect(phone(preview)).toHaveCount(0)
      await expect(stage(preview)).toHaveCount(1)
    }
    await phoneSwitch.click()
    await stageSwitch.click()
    for (const preview of [page, popup]) {
      await expect(phone(preview)).toHaveCount(1)
      await expect(stage(preview)).toHaveCount(0)
    }
    if (dir) {
      await stageSwitch.evaluate((control) => control.scrollIntoView({ block: "center" }))
      await page.screenshot({ path: join(dir, `landschaft-${size}.png`) })
    }

    await page.getByTestId("design-reset-btn").click()
    for (const preview of [page, popup]) {
      await expect(phone(preview)).toHaveCount(1)
      await expect(stage(preview)).toHaveCount(1)
    }
    await expect(stageSwitch).toHaveAttribute("aria-checked", "true")
    await popup.close()
  })
}
