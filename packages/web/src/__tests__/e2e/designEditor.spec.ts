// The Design page in the real app without a server: room, movement and files as the
// browser sees them. What is sent to the server is covered by useConfigTheme.test.ts.
import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import { DEFAULT_THEME } from "../../../../common/src/types/theme"
import common from "../../locales/de/common.json" with { type: "json" }
import errors from "../../locales/de/errors.json" with { type: "json" }
import manager from "../../locales/de/manager.json" with { type: "json" }
import { DESIGN_VIEW } from "./fixtures/ansichten"
import { buildApp, open, SIZES } from "./fixtures/app"

const { design } = manager
const { presenter: laptop, player: phone } = SIZES
const LAKE = "rgb(0, 79, 82)"
const NIGHT = "rgb(12, 49, 73)"

const panel = (page: Page) => page.getByRole("tabpanel")
const preview = (page: Page) => page.getByRole("region", { name: manager.theme.preview.title })
const stage = (page: Page) => preview(page).locator('[data-scene="lobby"]')
const handset = (page: Page) => preview(page).locator('[data-scene="start"]')
const save = (page: Page) => page.getByTestId("design-save-btn")
const choice = (page: Page, group: string, name: string) =>
  page.getByRole("group", { name: group, exact: true }).getByText(name, { exact: true })

/** A picture of this size, drawn by the browser itself. */
const picture = async (page: Page, width: number, height: number) => {
  const url = await page.evaluate(([width, height]) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height })
    const context = canvas.getContext("2d")!
    context.font = `600 ${height / 2}px sans-serif`
    context.fillText("Schule Seeblick", width / 20, height * 0.66, width * 0.9)
    return canvas.toDataURL("image/png")
  }, [width, height] as const)
  return Buffer.from(url.split(",")[1]!, "base64")
}
const chooseLogo = async (page: Page, buffer: Buffer) =>
  page.getByTestId("design-logo-file").setInputFiles({ name: "schule-seeblick.png", mimeType: "image/png", buffer })

const receive = (page: Page, event: string, value: unknown) => page.evaluate(([event, value]) => {
  (window as unknown as { game: { receive: (event: string, value: unknown) => void } }).game.receive(event, value)
}, [event, value] as const)

const shoot = async (page: Page, name: string) => {
  const dir = process.env.M024_SHOTS_DIR
  if (!dir) return
  // Springs and dialogs have come to rest.
  await page.waitForTimeout(600)
  const { width, height } = page.viewportSize()!
  await page.screenshot({ path: join(dir, `${name}-${width}x${height}.png`) })
}

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})
test.beforeEach(() => test.setTimeout(90_000))

for (const viewport of [laptop, phone]) {
  test(`every state fits ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await open(page, DESIGN_VIEW, "", viewport)
    const isPhone = viewport === phone
    const minimum = isPhone ? 44 : 24

    const fits = async (state: string) => {
      const room = await panel(page).evaluate((node) => ({
        aside: node.scrollWidth - node.clientWidth, down: node.scrollHeight - node.clientHeight,
      }))
      expect(room.aside, state).toBeLessThanOrEqual(0)
      return room.down
    }

    expect(await fits("at rest")).toBeLessThanOrEqual(isPhone ? Infinity : 0)
    await expect(save(page)).toHaveAttribute("aria-disabled", "true")
    await expect(stage(page).locator('svg[viewBox="0 0 1366 176"]')).toBeVisible()
    await expect(handset(page).locator('svg[viewBox="0 0 390 214"]')).toBeVisible()
    await shoot(page, "ruhe")

    // Labels carry the hit area of the hidden radio buttons.
    for (const target of await page.getByTestId("design-settings").locator("label, button").all()) {
      const { width, height } = (await target.boundingBox())!
      expect(Math.min(width, height), await target.innerText()).toBeGreaterThanOrEqual(minimum)
    }

    await chooseLogo(page, await picture(page, 800, 240))
    await expect(preview(page).locator('img[src^="blob:"]')).toHaveCount(2)
    await page.getByTitle(design.tones.lake).click()
    await choice(page, design.sound, design.modes.quiet).click()
    await choice(page, design.motion, design.modes.calm).click()
    await expect(save(page)).not.toHaveAttribute("aria-disabled")
    expect(await fits("changed")).toBeLessThanOrEqual(isPhone ? Infinity : 0)

    // Only the game takes the colour, the console keeps its own.
    for (const screen of [stage(page), handset(page)]) {
      await expect(screen.locator("button")).toHaveCSS("background-color", LAKE)
    }
    await expect(save(page)).toHaveCSS("background-color", NIGHT)
    if (isPhone) {
      const top = async () => (await preview(page).boundingBox())!.y - (await panel(page).boundingBox())!.y
      await panel(page).evaluate((node) => { node.scrollTop = node.scrollHeight })
      await expect.poll(top).toBe(0)
      const pinned = (await preview(page).boundingBox())!
      const last = (await page.getByTestId("design-motion").boundingBox())!
      expect(last.y).toBeGreaterThanOrEqual(pinned.y + pinned.height)
      await shoot(page, "geaendert-unten")
      await panel(page).evaluate((node) => { node.scrollTop = 0 })
    }
    await shoot(page, "geaendert")

    // Also from the end of the page the reason comes into view.
    await panel(page).evaluate((node) => { node.scrollTop = node.scrollHeight })
    await save(page).click()
    await expect(save(page)).toHaveAccessibleName(design.saving)
    await receive(page, EVENTS.MANAGER.THEME_ERROR, "errors:theme.imageTooManyPixels")
    await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole("alert")).toContainText(design.failed)
    await expect(page.getByRole("alert")).toContainText(errors.theme.imageTooManyPixels)
    await expect(save(page)).toHaveAccessibleName(design.retry)
    expect(await fits("refused")).toBeLessThanOrEqual(isPhone ? Infinity : 0)
    await shoot(page, "fehler")

    const reset = page.getByTestId("design-reset-btn")
    await reset.click()
    const question = page.getByRole("alertdialog", { name: design.resetTitle })
    await expect(question).toBeVisible()
    await shoot(page, "rueckfrage")
    await question.getByRole("button", { name: common.cancel }).click()
    await expect(question).toHaveCount(0)
    await expect(reset).toBeFocused()
    await expect(page.getByTestId("design-color-name")).toHaveText(design.tones.lake)

    await reset.click()
    await question.getByRole("button", { name: design.resetConfirm }).click()
    await expect(page.getByTestId("design-color-name")).toHaveText(design.tones.night)
    await expect(preview(page).locator("img")).toHaveCount(0)
    // The original is what is stored.
    await expect(save(page)).toHaveAttribute("aria-disabled", "true")
  })
}

test("names changes from the old version without pushing the page out of view", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", laptop)
  await receive(page, EVENTS.MANAGER.THEME, {
    ...DEFAULT_THEME, teamColors: { ...DEFAULT_THEME.teamColors, red: DEFAULT_THEME.colorPrimary },
  })
  await expect(page.getByText(design.legacy)).toBeVisible()
  await shoot(page, "alte-anpassungen")
  expect(await panel(page).evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(0)
  await page.getByTestId("design-reset-btn").click()
  await expect(page.getByRole("alertdialog")).toContainText(design.resetLegacy)
  await shoot(page, "rueckfrage-alte-anpassungen")
})

test("checks a logo in the browser and keeps the one before", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", laptop)
  await chooseLogo(page, await picture(page, 5000, 10))
  await expect(page.getByRole("alert")).toHaveText(design.tooManyPixels)
  await expect(preview(page).locator("img")).toHaveCount(0)

  await chooseLogo(page, Buffer.from("GIF89a, but named .png"))
  await expect(page.getByRole("alert")).toHaveText(design.unreadable)
  await shoot(page, "logo-unlesbar")

  await chooseLogo(page, await picture(page, 4096, 1000))
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect(preview(page).locator('img[src^="blob:"]')).toHaveCount(2)
  await expect.poll(() => stage(page).locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(4096)
  // White ground, whole picture.
  await expect(stage(page).locator("img")).toHaveCSS("background-color", "rgb(255, 255, 255)")
  await expect(stage(page).locator("img")).toHaveCSS("object-fit", "contain")
})

test("shows a light colour darker and says so", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", laptop)
  await page.locator('input[type="color"]').fill("#ffcc5e")
  await expect(page.getByText(design.darkened)).toBeVisible()
  await expect(page.locator('input[type="color"]')).toHaveValue("#ffcc5e")
  await expect(stage(page).locator("button")).toHaveCSS("color", "rgb(255, 255, 255)")
  await expect(stage(page).locator("button")).not.toHaveCSS("background-color", "rgb(255, 204, 94)")
  expect(await panel(page).evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(0)
  await shoot(page, "zu-hell")
})

test("shows a stored short colour in the colour field, not black", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", laptop)
  await receive(page, EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, colorPrimary: "#369" })
  await expect(page.locator('input[type="color"]')).toHaveValue("#336699")
  await expect(stage(page).locator("button")).toHaveCSS("background-color", "rgb(51, 102, 153)")
  await expect(save(page)).toHaveAttribute("aria-disabled", "true")
})

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`moves as chosen on a device with "${reducedMotion}"`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await open(page, DESIGN_VIEW, "", laptop)
    /** What the entrance does while it runs. */
    const movement = async (mode: string) => {
      await page.evaluate((text) => {
        const seen = { faded: false, moved: false }
        Object.assign(window, { seen })
        const until = performance.now() + 700
        const look = () => {
          for (const screen of document.querySelectorAll('[data-scene="lobby"], [data-scene="start"]')) {
            const { opacity, transform } = getComputedStyle(screen.firstElementChild!)
            if (Number(opacity) < 1) seen.faded = true
            if (transform !== "none") seen.moved = true
          }
          if (performance.now() < until) requestAnimationFrame(look)
        }
        look()
        const group = [...document.querySelectorAll('[data-testid="design-motion"] label')]
        ;(group.find((label) => label.textContent === text) as HTMLElement).click()
      }, mode)
      await page.waitForTimeout(800)
      return page.evaluate(() => (window as unknown as { seen: object }).seen)
    }
    const normal = reducedMotion === "no-preference"
    expect(await movement(design.modes.calm)).toEqual({ faded: true, moved: false })
    expect(await movement(design.modes.normal)).toEqual({ faded: true, moved: normal })
    expect(await movement(design.modes.off)).toEqual({ faded: false, moved: false })
    await expect(preview(page).getByText(design.deviceReduced)).toHaveCount(normal ? 0 : 1)
  })
}
