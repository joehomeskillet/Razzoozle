import { expect, test, type Page } from "@playwright/test"
import de from "../../locales/de/manager.json" with { type: "json" }
import { buildApp, serve } from "./fixtures/app"

test.beforeAll(async () => {
  test.setTimeout(180_000)
  await buildApp("src/__tests__/e2e/workspace.fixture.tsx")
})

const rows = (page: Page) => page.locator(".workspace-row button[aria-pressed]")
const sheet = (page: Page) => page.getByRole("dialog")
const panel = (page: Page) => page.locator('[data-skip-target="console-panel"]')

async function open(page: Page, width: number, query: string, height = 690) {
  await page.setViewportSize({ width, height })
  await serve(page)
  await page.goto("https://contrast.invalid/?" + query)
  await expect(page.locator("h1")).toHaveCount(1)
  await page.evaluate(() => document.fonts.ready)
}

async function fits(page: Page) {
  const overflow = await page.evaluate(() => {
    const nodes = document.querySelectorAll<HTMLElement>(
      'html, [role="tabpanel"], [role="dialog"], [data-dialog-body], .workspace-row, .workspace-detail, [data-testid="action-footer"]',
    )
    return [...nodes].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => [e.tagName, e.scrollWidth, e.clientWidth])
  })
  expect(overflow).toEqual([])
}

test("workspace tabs and lists share one divider unless a selection bar is between them", async ({ page }) => {
  await open(page, 390, "count=3")
  const tabPanel = page.getByRole("tabpanel")
  const tabBar = tabPanel.locator("xpath=preceding-sibling::*[1]")
  const list = tabPanel.getByRole("group")
  await expect(tabBar).toHaveCSS("border-bottom-width", "2px")
  await expect(list).toHaveCSS("border-top-width", "0px", { timeout: 1000 })
  await expect(list.locator(".workspace-row").first()).toHaveCSS("border-bottom-width", "1px")

  await open(page, 390, "bulk&count=3")
  await expect(list).toHaveCSS("border-top-width", "1px")
})

for (const lang of ["de", "fr", "zh"]) {
  test(`long titles and full detail fit at 320–1920 px (${lang})`, async ({ page }) => {
    await open(page, 320, `lang=${lang}&count=3`)
    const first = rows(page).first()
    await expect(rows(page)).toHaveCount(3)
    await expect(page.locator("#draft")).toHaveCount(0)
    for (const width of [320, 375, 390, 440, 640, 960, 961, 1366, 1920]) {
      await page.setViewportSize({ width, height: width < 640 ? 568 : 768 })
      await first.click()
      const detail = width <= 960 ? sheet(page) : page.getByRole("complementary")
      await expect(detail).toBeVisible()
      await expect(detail.locator(".workspace-detail h2")).toHaveText(await first.locator(".line-clamp-2").innerText())
      const cover = (await first.locator("img").boundingBox())!
      expect(cover.width / cover.height).toBeCloseTo(16 / 9)
      await expect(first.locator("img")).toHaveAttribute("alt", "")
      await fits(page)
      const bounds = (await detail.boundingBox())!
      if (width <= 960) {
        await expect.poll(async () => {
          const b = (await detail.boundingBox())!
          return Math.round(b.y + b.height)
        }).toBe(page.viewportSize()!.height)
        const last = detail.getByRole("button").last()
        await last.focus()
        await expect(last).toBeInViewport({ ratio: 1 })
        await page.keyboard.press("Escape")
        await expect(first).toBeFocused()
      } else {
        expect(bounds.width).toBeGreaterThanOrEqual(360)
        const list = (await page.locator(".workspace-split > div").first().boundingBox())!
        expect(list.x + list.width).toBeLessThan(bounds.x)
        if (width >= 1366) expect(list.width / bounds.width).toBeCloseTo(2, 0)
      }
    }
  })
}

test("a selected row and one mounted detail survive 960 / 961 in both directions", async ({ page }) => {
  await open(page, 961, "count=3")
  const second = rows(page).nth(1)
  await second.click()
  const draft = page.locator("#draft")
  await draft.fill("unsaved")
  await page.setViewportSize({ width: 960, height: 540 })
  await expect(page.locator("aside")).toBeHidden()
  await expect(sheet(page)).toHaveCount(0)
  await expect(second).toHaveAttribute("aria-pressed", "true")
  await second.click()
  await expect(sheet(page).locator("#draft")).toHaveValue("unsaved")
  await draft.click()
  await page.keyboard.type("!")
  await expect(sheet(page).locator("#draft")).toHaveValue(/!/)
  await page.setViewportSize({ width: 961, height: 540 })
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.locator("aside #draft")).toBeVisible()
  await expect(draft).toHaveAttribute("data-instance", "1")
  await expect(draft).toHaveValue(/!/)
  await expect(second).toHaveAttribute("aria-pressed", "true")
})

test("keyboard navigation, sibling actions and split menu stay independent", async ({ page }) => {
  await open(page, 1366, "count=3")
  const tabs = page.locator(".workspace [role=tab]")
  await tabs.first().press("ArrowRight")
  await expect(tabs.last()).toBeFocused()
  await expect(tabs.last()).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Home")
  await page.keyboard.press("Tab")
  await expect(rows(page).first()).toBeFocused()
  await expect(page.locator('.workspace-row [tabindex="0"]')).toHaveCount(1)
  await page.keyboard.press("End")
  await page.keyboard.press("ArrowUp")
  await expect(rows(page).nth(1)).toBeFocused()
  await page.keyboard.press("Space")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  await expect(page.locator("output")).toHaveText("3")
  await expect(rows(page).nth(1)).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("menuitem").first()).toBeFocused()
  await expect(page.getByTestId("row-edit-3")).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(page.locator(".workspace-row [aria-haspopup]").last()).toBeFocused()
  const menu = page.getByRole("button", { name: "Weitere Optionen", exact: true })
  await menu.click()
  await page.keyboard.press("Enter")
  await expect(page.locator("output")).toHaveText("import")
  await expect(menu).toBeFocused()
  await page.getByRole("button", { name: "Quiz erstellen" }).click()
  await expect(page.locator("output")).toHaveText("create")
})

test("empty list offers an illustrated message and no empty footer", async ({ page }) => {
  await open(page, 320, "count=0")
  await expect(page.getByText("Keine Treffer")).toBeVisible()
  await expect(page.locator(".workspace img")).toHaveAttribute("alt", "")
  await expect(page.getByTestId("console-action-footer-host")).toBeHidden()
  await fits(page)
})

test("a 1920 × 1080 desktop at 200% keeps focus inside the sheet and restores scroll", async ({ browser }) => {
  // Browser zoom halves the CSS viewport and doubles the number of device pixels per CSS pixel.
  const page = await browser.newPage({ deviceScaleFactor: 2 })
  try {
    await open(page, 960, "count=60", 540)
    await expect(rows(page)).toHaveCount(60)
    const last = rows(page).last()
    await rows(page).first().press("End")
    await expect(last).toBeFocused()
    const before = await panel(page).evaluate(el => el.scrollTop)
    expect(before).toBeGreaterThan(0)
    await page.keyboard.press("Enter")
    const dialog = sheet(page)
    await expect(dialog.getByRole("button").first()).toBeFocused()
    await page.keyboard.press("Shift+Tab")
    await expect(dialog.getByRole("button").last()).toBeFocused()
    await fits(page)
    await page.keyboard.press("Escape")
    await expect(last).toBeFocused()
    await expect(last).toBeInViewport({ ratio: 1 })
    expect(await panel(page).evaluate(el => el.scrollTop)).toBe(before)
  } finally {
    await page.close()
  }
})

test("one mobile action footer opens options without making row activation start a game", async ({ page }) => {
  await open(page, 320, "quiz&count=60")
  const host = page.getByTestId("console-action-footer-host")
  await expect(host).toHaveAttribute("data-registered", "1")
  await rows(page).last().click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.locator("output")).toBeEmpty()
  const options = host.getByRole("button").first()
  await options.click()
  await expect(sheet(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(options).toBeFocused()
  await fits(page)
  await page.setViewportSize({ width: 961, height: 700 })
  await expect(host).toHaveAttribute("data-registered", "0")
  await expect(host).toBeHidden()
})

test("bulk selection stays visible with zero matches", async ({ page }) => {
  await open(page, 320, "bulk&count=3")
  await page.getByLabel("Alle sichtbaren").check()
  await expect(page.getByRole("toolbar")).not.toContainText("ausgeblendet")
  await page.locator("#query").fill("no matches")
  await expect(page.getByRole("toolbar")).toContainText("3 ausgeblendet")
  await expect(page.getByLabel("Alle sichtbaren")).toBeDisabled()
  await fits(page)
  await page.getByRole("button", { name: "Auswahl aufheben" }).click()
  await expect(page.getByRole("toolbar")).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused()
})

test("row, scope and detail actions expose stable identifiers", async ({ page }) => {
  await open(page, 1366, "count=3")
  await expect(page.getByTestId("quizz-create-btn")).toBeEnabled()
  await expect(page.getByTestId("create-options")).toBeEnabled()
  await expect(page.getByTestId("active-scope")).toHaveAttribute("aria-selected", "true")
  const row = page.getByTestId("quizz-row-2")
  await expect(row).toHaveAttribute("aria-pressed", "false")
  await expect(row).toHaveAttribute("id", "choice-2")
  await expect(row).toHaveAccessibleName(/^ID 2 · 2 ·/)
  await row.click()
  const header = page.locator(".workspace-detail header")
  await expect(header.locator("div + h2")).toBeVisible()
  await expect(header.getByText(de.quizz.startGame, { exact: true })).toBeVisible()
  await expect(page.getByTestId("quizz-start-btn")).toBeEnabled()
  await expect(page.getByTestId("detail-edit")).toBeEnabled()
  await expect(page.getByTestId("detail-delete")).toBeEnabled()
  await page.getByRole("complementary").getByRole("button", { name: de.quizz.import, exact: true }).click()
  await expect(page.locator("output")).toHaveText("import")
})

test("bulk mode locks both create controls and skips the archive scope", async ({ page }) => {
  await open(page, 1366, "bulk&count=3")
  await expect(page.getByRole("button", { name: de.quizz.create })).toBeDisabled()
  await expect(page.getByRole("button", { name: de.quizz.moreActions, exact: true })).toBeDisabled()
  const active = page.getByTestId("active-scope")
  const archive = page.getByTestId("archive-scope")
  await expect(archive).toBeDisabled()
  await active.press("ArrowRight")
  await active.press("End")
  await expect(active).toBeFocused()
  await expect(active).toHaveAttribute("aria-selected", "true")
  await expect(archive).toHaveAttribute("aria-selected", "false")
})

test("the selected row is the entry point after external selection and after focus leaves", async ({ page }) => {
  await open(page, 1366, "restore&count=3")
  const restore = page.getByRole("button", { name: de.quizz.pleaseSelect, exact: true })
  await restore.click()
  await page.keyboard.press("Tab")
  await expect(rows(page).nth(2)).toBeFocused()
  await page.keyboard.press("ArrowUp")
  await expect(rows(page).nth(1)).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(restore).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(rows(page).nth(2)).toBeFocused()
})

test("the status mark moves from below the metadata to the right on desktop", async ({ page }) => {
  await open(page, 390, "count=1")
  const row = rows(page).first()
  const meta = row.getByText("ID 1", { exact: true })
  const mark = row.getByText(de.quizz.archived, { exact: true })
  expect((await mark.boundingBox())!.y).toBeGreaterThanOrEqual((await meta.boundingBox())!.y + (await meta.boundingBox())!.height)
  await page.setViewportSize({ width: 1366, height: 768 })
  const markBox = (await mark.boundingBox())!
  const metaBox = (await meta.boundingBox())!
  expect(markBox.x).toBeGreaterThan(metaBox.x)
  expect(markBox.y).toBeLessThan(metaBox.y)
})

test("the mobile sheet honours app height when dynamic viewport units are unavailable", async ({ page }) => {
  await open(page, 390, "count=1")
  await page.evaluate(() => {
    for (const sheet of document.styleSheets) {
      for (let index = sheet.cssRules.length - 1; index >= 0; index--) {
        const rule = sheet.cssRules[index]
        if (rule instanceof CSSSupportsRule && rule.conditionText.includes("100dvh")) sheet.deleteRule(index)
      }
    }
    document.documentElement.style.setProperty("--app-height", "300px")
  })
  await rows(page).first().click()
  await expect(sheet(page)).toHaveCSS("max-height", "284px")
  await expect(sheet(page).getByRole("button").first()).toBeInViewport({ ratio: 1 })
})

test("the non-modal reject menu keeps the mobile sheet open for a preset and custom reason", async ({ page }) => {
  await open(page, 390, "reject&count=1")
  await rows(page).first().click()
  const detail = page.getByRole("dialog", { name: de.quizz.startGame })
  const reject = detail.getByRole("button", { name: de.submissions.rejectMenu })
  await reject.click()
  await page.getByRole("menuitem", { name: de.submissions.reasons.duplicate }).click({ timeout: 4000 })
  await expect(detail).toBeVisible()
  await expect(reject).toBeFocused()
  await reject.click()
  await page.getByRole("menuitem", { name: de.submissions.reasons.other }).click()
  await expect(page.getByRole("dialog", { name: de.submissions.rejectTitle })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(detail).toBeVisible()
  await expect(reject).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(rows(page).first()).toBeFocused()
})
