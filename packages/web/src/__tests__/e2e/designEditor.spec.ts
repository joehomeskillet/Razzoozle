// The Design page in the real app without a server: room, movement and files as the
// browser sees them. What is sent to the server is covered by useConfigTheme.test.ts.
import { join as joinPath } from "node:path"
import { expect, test, type FrameLocator, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import { DEFAULT_THEME, type Theme } from "../../../../common/src/types/theme"
import common from "../../locales/de/common.json" with { type: "json" }
import errors from "../../locales/de/errors.json" with { type: "json" }
import join from "../../locales/de/join.json" with { type: "json" }
import manager from "../../locales/de/manager.json" with { type: "json" }
import { MAIN_TONES } from "../../features/manager/components/configurations/theme/mainColor"
import { ANSICHTEN, DESIGN_VIEW } from "./fixtures/ansichten"
import { buildApp, open, SIZES } from "./fixtures/app"

const { design } = manager
const { presenter: laptop, player: phone } = SIZES
const LAKE_HEX = MAIN_TONES[1]!.hex
const NIGHT = "rgb(12, 49, 73)"

const panel = (page: Page) => page.getByRole("tabpanel")
const preview = (page: Page) => page.getByRole("region", { name: manager.theme.preview.title })
const stage = (page: Page) => preview(page).frameLocator('iframe[src="/display/design"]')
const handset = (page: Page) => preview(page).frameLocator('iframe[src="/party/design"]')
/** Raz and Zoo on a screen: one in each corner, or both in one picture. */
const figures = (screen: FrameLocator | Page) => screen.locator(".landscape:visible [data-figures] svg")
const images = async (page: Page, selector: string) =>
  await stage(page).locator(selector).count() + await handset(page).locator(selector).count()
/** A value of a frame's root element, where the design is written. */
const token = (screen: FrameLocator, name: string) =>
  screen.locator("html").evaluate((root, name) => root.style.getPropertyValue(name), name)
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
  const dir = process.env.DESIGN_SHOTS_DIR
  if (!dir) return
  // Springs and dialogs have come to rest.
  await page.waitForTimeout(600)
  const { width, height } = page.viewportSize()!
  await page.screenshot({ path: joinPath(dir, `${name}-${width}x${height}.png`) })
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
    await expect(handset(page).locator("input").first()).toHaveCSS("border-radius", "4px")
    await expect(save(page)).toHaveAttribute("aria-disabled", "true")
    await expect(figures(stage(page))).toHaveCount(2)
    await expect(figures(handset(page))).toHaveCount(1)
    await shoot(page, "ruhe")

    // Labels carry the hit area of the hidden radio buttons.
    for (const target of await page.getByTestId("design-settings").locator("label, button").all()) {
      const { width, height } = (await target.boundingBox())!
      expect(Math.min(width, height), await target.innerText()).toBeGreaterThanOrEqual(minimum)
    }

    await chooseLogo(page, await picture(page, 800, 240))
    await expect.poll(() => images(page, 'img[src^="blob:"]')).toBe(2)
    await page.getByTitle(design.tones.lake).click()
    await choice(page, design.sound, design.modes.quiet).click()
    await choice(page, design.motion, design.modes.calm).click()
    await expect(save(page)).not.toHaveAttribute("aria-disabled")
    expect(await fits("changed")).toBeLessThanOrEqual(isPhone ? Infinity : 0)

    // Only the game takes the colour, the console keeps its own.
    for (const screen of [stage(page), handset(page)]) {
      await expect.poll(() => token(screen, "--color-primary")).toBe(LAKE_HEX)
    }
    await expect(save(page)).toHaveCSS("background-color", NIGHT)
    if (isPhone) {
      const top = async () => (await preview(page).boundingBox())!.y - (await panel(page).boundingBox())!.y
      await panel(page).evaluate((node) => { node.scrollTop = node.scrollHeight })
      await expect.poll(top).toBe(0)
      const pinned = (await preview(page).boundingBox())!
      const last = (await page.getByTestId("design-characters").boundingBox())!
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
    // The larger title of the workspaces costs the last pixel while the reason is shown.
    expect(await fits("refused")).toBeLessThanOrEqual(isPhone ? Infinity : 1)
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
    await expect.poll(() => images(page, 'img[src^="blob:"]')).toBe(0)
    // The original is what is stored.
    await expect(save(page)).toHaveAttribute("aria-disabled", "true")
  })
}

test("on a phone held sideways the preview scrolls away and leaves the last switch free", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", { width: 667, height: 375 })
  await expect(figures(stage(page))).toHaveCount(2)
  await panel(page).evaluate((node) => { node.scrollTop = node.scrollHeight })
  const off = page.getByTestId("design-characters").getByText(design.modes.off, { exact: true })
  await expect(off).toBeInViewport({ ratio: 1 })
  const free = () => off.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return node.closest("label")!.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  })
  await expect.poll(free).toBe(true)
  await shoot(page, "quer-unten")
})

test("the preview shows Raz and Zoo as the setting has them, at once and whole", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", laptop)
  const counts = async () => [await figures(stage(page)).count(), await figures(handset(page)).count()]
  await expect.poll(counts).toEqual([2, 1])
  for (const [screen, path] of [[stage(page), "/display/design"], [handset(page), "/party/design"]] as const) {
    const frame = (await preview(page).locator(`iframe[src="${path}"]`).boundingBox())!
    for (const figure of await figures(screen).all()) {
      const box = (await figure.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(frame.x - 0.5)
      expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5)
      expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height + 0.5)
      const eye = (await figure.locator("circle").first().boundingBox())!
      expect(eye.width / eye.height).toBeCloseTo(1, 1)
    }
  }
  await choice(page, design.characters, design.modes.off).click()
  await expect.poll(counts).toEqual([0, 0])
  await choice(page, design.characters, design.modes.reduced).click()
  await expect.poll(counts).toEqual([2, 1])
  await page.getByTestId("design-reset-btn").click()
  await page.getByRole("alertdialog").getByRole("button", { name: design.resetConfirm }).click()
  // An own logo sends them away until someone wants both.
  await chooseLogo(page, await picture(page, 800, 240))
  await expect.poll(counts).toEqual([0, 0])
  await choice(page, design.characters, design.modes.full).click()
  await expect.poll(counts).toEqual([2, 1])
})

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
  await expect.poll(() => images(page, 'img[src^="blob:"]')).toBe(0)

  await chooseLogo(page, Buffer.from("GIF89a, but named .png"))
  await expect(page.getByRole("alert")).toHaveText(design.unreadable)
  await shoot(page, "logo-unlesbar")

  await chooseLogo(page, await picture(page, 4096, 1000))
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect.poll(() => images(page, 'img[src^="blob:"]')).toBe(2)
  const logo = stage(page).locator('img[src^="blob:"]')
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(4096)
  // White ground, whole picture.
  await expect(handset(page).locator('img[src^="blob:"]')).toHaveCSS("background-color", "rgb(255, 255, 255)")
  await expect(logo).toHaveCSS("object-fit", "contain")
})

test("shows a light colour darker and says so", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", laptop)
  await page.locator('input[type="color"]').fill("#ffcc5e")
  await expect(page.getByText(design.darkened)).toBeVisible()
  await expect(page.locator('input[type="color"]')).toHaveValue("#ffcc5e")
  for (const screen of [stage(page), handset(page)]) {
    await expect.poll(() => token(screen, "--primary-contrast-text")).toBe("white")
    expect(await token(screen, "--color-primary")).not.toBe("#ffcc5e")
  }
  expect(await panel(page).evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(0)
  await shoot(page, "zu-hell")
})

test("shows a stored short colour in the colour field, not black", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", laptop)
  await receive(page, EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, colorPrimary: "#369" })
  await expect(page.locator('input[type="color"]')).toHaveValue("#336699")
  await expect.poll(() => token(stage(page), "--color-primary")).toBe("#369")
  await expect(save(page)).toHaveAttribute("aria-disabled", "true")
})

test("the preview shows the waiting room and the join page of the game", async ({ page }) => {
  await open(page, DESIGN_VIEW, "", laptop)
  const field = stage(page).getByTestId("join-field")
  await expect(field.getByTestId("game-pin")).toHaveText("328504")
  await expect(field.locator('[data-testid="join-qr"] svg')).toBeVisible()
  await expect(field.getByTestId("player-count")).toContainText("8")
  // The drawings of Raz and Zoo are inlined in this build and then refused, so only their place counts.
  await expect(stage(page).locator('[data-testid^="roster-card-"] [data-avatar]')).toHaveCount(8)
  // Names on both sides of the white field, which goes from the top to the bottom.
  const box = (await field.boundingBox())!
  const picture = (await preview(page).locator('iframe[src="/display/design"]').boundingBox())!
  expect(box.height).toBeGreaterThan(picture.height * 0.95)
  const centres = await Promise.all((await stage(page).locator('[data-testid^="roster-card-"]').all())
    .map(async (card) => { const { x, width } = (await card.boundingBox())!; return x + width / 2 }))
  expect(centres.filter((x) => x < box.x)).toHaveLength(4)
  expect(centres.filter((x) => x > box.x + box.width)).toHaveLength(4)
  await expect(handset(page).getByTestId("pin-input")).toBeVisible()
  await expect(handset(page).getByRole("heading")).toHaveText(join.join.prompt)

  // Neither frame has a connection of its own: it would push out the one of the console.
  for (const screen of [stage(page), handset(page)]) {
    expect(await screen.locator("html").evaluate(() => (window as unknown as { game: { connected: () => boolean } }).game.connected())).toBe(false)
  }

  // The name of the app at once on both, and nothing to use: no frame takes the focus.
  await receive(page, EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, appTitle: "Schule Seeblick" })
  await expect(stage(page).getByText("Schule Seeblick")).toBeVisible()
  await expect(handset(page).getByText("Schule Seeblick")).toBeVisible()
  await page.getByTestId("design-test").focus()
  for (let step = 0; step < 8; step++) {
    // The frames stand in front of the button.
    await page.keyboard.press("Shift+Tab")
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("IFRAME")
  }

  await receive(page, EVENTS.MANAGER.THEME, DEFAULT_THEME)
  for (const size of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }, phone, { width: 360, height: 640 }]) {
    await page.setViewportSize(size)
    // Not squeezed until nothing can be made out, a narrow window included.
    await expect.poll(async () => (await preview(page).locator('iframe[src="/party/design"]').boundingBox())!.width)
      .toBeGreaterThan(85)
    await shoot(page, "vorschau")
  }
})

/** Colours, lines and corners of what a screen draws. */
const look = (screen: FrameLocator | Page, selectors: string[]) => Promise.all(selectors.map((selector) =>
  screen.locator(selector).first().evaluate((node) => {
    const style = getComputedStyle(node)
    return [style.backgroundColor, style.color, style.borderTopColor, style.borderTopWidth, style.borderTopLeftRadius, style.fontFamily]
  })))
const ROOM = ["body", '[data-testid="join-field"]', '[data-testid="game-pin"]', '[data-testid="player-count"]', '[data-testid="join-qr"]']
const JOIN = [".entry header", ".entry footer", ".entry-heading", ".entry-pin input", ".entry header a"]

for (const characterMode of ["off", "reduced", "full"] as const) {
  test(`preview and game share colours, corners and figures "${characterMode}"`, async ({ page, context }) => {
    const theme: Theme = { ...DEFAULT_THEME, colorPrimary: LAKE_HEX, radius: 7, characterMode }
    await open(page, DESIGN_VIEW, "", laptop)
    await receive(page, EVENTS.MANAGER.THEME, theme)
    await expect.poll(() => token(handset(page), "--radius-theme")).toBe("7px")
    await expect.poll(() => token(stage(page), "--radius-theme")).toBe("7px")

    const projector = await context.newPage()
    const full = ANSICHTEN.find(({ id }) => id === "11")!
    const lobbyPlayers = (full.data as { lobbyPlayers: unknown[] }).lobbyPlayers.slice(0, 8)
    // As many children as in the preview, so that both leave Raz and Zoo their place.
    await open(projector, { ...full, players: full.players!.slice(0, 8), content: ["Lena"], data: { ...full.data, totalPlayers: 8, lobbyPlayers } }, "", { width: 1366, height: 768 })
    await receive(projector, EVENTS.MANAGER.THEME, theme)
    await expect.poll(() => projector.locator("html").evaluate((root) => root.style.getPropertyValue("--radius-theme"))).toBe("7px")
    await expect.poll(() => look(stage(page), ROOM)).toEqual(await look(projector, ROOM))
    await expect(figures(projector)).toHaveCount(characterMode === "off" ? 0 : 2)
    await expect(figures(stage(page))).toHaveCount(await figures(projector).count())

    const player = await context.newPage()
    await open(player, { ...DESIGN_VIEW, audience: "player", path: "/", shows: ".entry-pin input", beforeOpen: undefined, act: undefined }, "", phone)
    await receive(player, EVENTS.MANAGER.THEME, theme)
    await expect.poll(() => player.locator("html").evaluate((root) => root.style.getPropertyValue("--radius-theme"))).toBe("7px")
    await expect.poll(() => look(handset(page), JOIN)).toEqual(await look(player, JOIN))
    await expect(handset(page).locator(".entry-pin input").first()).toHaveCSS("border-radius", "7px")
    await expect(figures(handset(page))).toHaveCount(await figures(player).count())
    await shoot(page, `figuren-${characterMode}`)
  })
}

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
          for (const frame of document.querySelectorAll("iframe")) {
            const screen = frame.contentDocument?.querySelector('[data-testid="design-entrance"]')
            if (!screen) continue
            const { opacity, transform } = getComputedStyle(screen)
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
