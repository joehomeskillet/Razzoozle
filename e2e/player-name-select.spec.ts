// Keyboard and pointer checks for the class roster. Real focus, Tab order and
// scroll are required; the node test double cannot see them.
import { expect, test, type Locator, type Page } from "@playwright/test"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { playerViewports } from "./helpers/live-game"

const ORIGIN = "http://127.0.0.1:4215"
const PHONE = playerViewports[0].viewport

const e2eDir = path.dirname(fileURLToPath(import.meta.url))
const webDir = path.resolve(e2eDir, "../packages/web")

const files = new Map<string, string | Uint8Array>()
let html = ""

const CONTENT_TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
}

test.beforeAll(async () => {
  test.setTimeout(300_000)
  const fromWeb = (file: string) =>
    import(pathToFileURL(path.join(webDir, "node_modules", file)).href)
  const { build } = await fromWeb("vite/dist/node/index.js")
  const { default: tailwindcss } = await fromWeb(
    "@tailwindcss/vite/dist/index.mjs",
  )

  const result = await build({
    configFile: false,
    envDir: false,
    root: webDir,
    logLevel: "error",
    plugins: [tailwindcss()],
    define: { __APP_VERSION__: '"e2e"' },
    resolve: {
      alias: {
        "@razzoozle/web": path.join(webDir, "src"),
        "@razzoozle/common": path.resolve(webDir, "../common/src"),
      },
      dedupe: ["react", "react-dom", "i18next", "react-i18next"],
    },
    build: {
      write: false,
      copyPublicDir: false,
      minify: false,
      target: "esnext",
      rollupOptions: {
        input: path.join(e2eDir, "fixtures/player-name-select-harness.tsx"),
      },
    },
  })

  let head = ""
  for (const file of [result].flat().flatMap((bundle) => bundle.output)) {
    files.set(`/${file.fileName}`, file.type === "chunk" ? file.code : file.source)
    if (file.type === "chunk" && file.isEntry) {
      head += `<script type="module" src="/${file.fileName}"></script>`
      for (const css of file.viteMetadata?.importedCss ?? []) {
        head += `<link rel="stylesheet" href="/${css}">`
      }
    }
  }
  html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${head}</head><body><div id="root"></div></body></html>`
})

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === "/join/roster") {
      return route.fulfill({ contentType: "text/html", body: html })
    }
    const file = files.get(pathname)
    if (file === undefined) return route.fulfill({ status: 404, body: "" })
    return route.fulfill({
      contentType:
        CONTENT_TYPES[path.extname(pathname)] ?? "application/octet-stream",
      body: typeof file === "string" ? file : Buffer.from(file),
    })
  })
  await page.goto(`${ORIGIN}/join/roster`)
  await expect(page.getByRole("listbox")).toBeVisible()
})

const picks = (page: Page) =>
  page.evaluate(() => (window as unknown as { picks: number[] }).picks.slice())

const row = (page: Page, studentId: number) =>
  page.locator(`[data-student-id="${studentId}"]`)

const expectRowInView = async (list: Locator, option: Locator) => {
  const listBox = await list.boundingBox()
  const optionBox = await option.boundingBox()
  expect(listBox).not.toBeNull()
  expect(optionBox).not.toBeNull()
  expect(optionBox!.y).toBeGreaterThanOrEqual(listBox!.y - 1)
  expect(optionBox!.y + optionBox!.height).toBeLessThanOrEqual(
    listBox!.y + listBox!.height + 1,
  )
}

const outlineContrast = (option: Locator) =>
  option.evaluate((el) => {
    const context = document.createElement("canvas").getContext("2d")
    if (!context) return 0
    const luminance = (color: string) => {
      context.fillStyle = "#000"
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map(
        (channel) => {
          const value = channel / 255
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4
        },
      )
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const style = getComputedStyle(el)
    const [dark, light] = [
      luminance(style.outlineColor),
      luminance(style.backgroundColor),
    ].sort((a, b) => a - b)
    return (light + 0.05) / (dark + 0.05)
  })

const expectActiveContour = async (option: Locator) => {
  await expect(option).toHaveCSS("outline-style", "solid")
  await expect(option).toHaveCSS("outline-width", "2px")
  expect(await option.getAttribute("class")).not.toContain("blue-50")
  expect(await outlineContrast(option)).toBeGreaterThanOrEqual(3)
}

test("tab, arrows, enter and escape drive one visible roster option", async ({
  page,
}) => {
  const search = page.getByRole("textbox", { name: "Find your name" })
  const list = page.getByRole("listbox", { name: "Student roster" })

  await page.keyboard.press("Tab")
  await expect(search).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(list).toBeFocused()

  const options = page.getByRole("option")
  await expect(options).toHaveCount(15)
  const firstId = await options.nth(0).getAttribute("id")
  expect(firstId).toBeTruthy()
  await expect(list).toHaveAttribute("aria-activedescendant", firstId!)
  await expectRowInView(list, options.nth(0))
  await expect(options.nth(7)).toHaveAttribute("aria-disabled", "true")

  await page.keyboard.press("Tab")
  await expect(page.getByRole("button", { name: "After roster" })).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(list).toBeFocused()

  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press("ArrowDown")
    const activeId = await list.getAttribute("aria-activedescendant")
    const active = options.nth(step + 1)
    expect(activeId).toBe(await active.getAttribute("id"))
    await expect(list).toBeFocused()
    await expectRowInView(list, active)
    if (step + 1 === 7) {
      await expect(active).toHaveAttribute("aria-disabled", "true")
      await expectActiveContour(active)
      await page.keyboard.press("Enter")
      expect(await picks(page)).toEqual([])
      await expect(list).toBeFocused()
    }
  }

  await page.keyboard.press("Escape")
  await expect(search).toBeFocused()
  await expect(list).not.toHaveAttribute("aria-activedescendant")
  expect(await picks(page)).toEqual([])

  await page.keyboard.press("Tab")
  await expect(list).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  const chosen = options.nth(2)
  await expect(list).toHaveAttribute(
    "aria-activedescendant",
    (await chosen.getAttribute("id"))!,
  )
  await expectActiveContour(chosen)
  const hovered = options.nth(1)
  const idleBackground = await hovered.evaluate((el) => getComputedStyle(el).backgroundColor)
  await hovered.hover()
  await expect(list).toHaveAttribute(
    "aria-activedescendant",
    (await chosen.getAttribute("id"))!,
  )
  await expect.poll(() => hovered.evaluate((el) => getComputedStyle(el).backgroundColor))
    .not.toBe(idleBackground)
  await page.keyboard.press("Enter")
  expect(await picks(page)).toEqual([3])
  await expect(list).toHaveCount(0)
  // The join form moves the focus on to the PIN.
  await expect(search).not.toBeFocused()
})

for (const { viewport } of playerViewports) {
  test(`active roster contour has 3:1 contrast with a white primary at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await page.evaluate(() => document.documentElement.style.setProperty("--color-primary", "white"))
    const search = page.getByRole("textbox", { name: "Find your name" })
    await search.focus()
    await page.keyboard.press("Tab")
    await expect(page.getByRole("listbox")).toBeFocused()
    await expectActiveContour(row(page, 1))
  })
}

test("a click on a joined row keeps listbox focus and does not confirm another name", async ({
  page,
}) => {
  const list = page.getByRole("listbox")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  await expect(list).toBeFocused()
  await page.keyboard.press("ArrowDown")
  const free = row(page, 2)
  await expect(list).toHaveAttribute(
    "aria-activedescendant",
    (await free.getAttribute("id"))!,
  )

  const joined = row(page, 8)
  // aria-disabled blocks Playwright's actionability check. A real pointer
  // still lands on the row, which is the case under test.
  await joined.click({ force: true })
  await expect(list).toBeFocused()
  await expect(list).toHaveAttribute(
    "aria-activedescendant",
    (await joined.getAttribute("id"))!,
  )
  await expect(joined).toHaveAttribute("aria-disabled", "true")
  await expectActiveContour(joined)
  await page.keyboard.press("Enter")
  expect(await picks(page)).toEqual([])
  await expect(list).toBeFocused()

  await row(page, 3).click()
  expect(await picks(page)).toEqual([3])
  await expect(list).toHaveCount(0)
})

test.describe("roster clipped by the join page", () => {
  test.use({ hasTouch: true })

  for (const pointer of ["touch", "mouse"] as const) {
    test(`selects on the first ${pointer} press without scrolling before click`, async ({
      page,
    }) => {
      const viewport = { width: 360, height: 400 }
      await page.setViewportSize(viewport)
      await page.goto(`${ORIGIN}/join/roster?clipped`)

      const list = page.getByRole("listbox")
      await expect(list).toBeVisible()
      const listBox = (await list.boundingBox())!
      const optionBox = (await row(page, 2).boundingBox())!
      expect(listBox.y + listBox.height).toBeGreaterThan(viewport.height)
      expect(optionBox.y).toBeGreaterThan(0)
      expect(optionBox.y + optionBox.height).toBeLessThan(viewport.height)

      // Fixed coordinates keep Playwright from scrolling the row into view first.
      const x = optionBox.x + optionBox.width / 2
      const y = optionBox.y + optionBox.height / 2
      if (pointer === "touch") {
        await page.touchscreen.tap(x, y)
      } else {
        await page.mouse.click(x, y)
      }

      await expect.poll(() => picks(page)).toEqual([2])
      await expect(list).toHaveCount(0)
      await expect(page.getByRole("textbox", { name: "Find your name" })).not.toBeFocused()
    })
  }
})

test("filtering keeps the active student and still blocks a joined name", async ({
  page,
}) => {
  const search = page.getByRole("textbox", { name: "Find your name" })
  const list = page.getByRole("listbox")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press("ArrowDown")
  }
  const kind15Id = await row(page, 15).getAttribute("id")
  expect(kind15Id).toBeTruthy()
  await expect(list).toHaveAttribute("aria-activedescendant", kind15Id!)
  await expectRowInView(list, row(page, 15))

  await search.click()
  await search.fill("Kind 15")
  await expect(page.getByRole("option")).toHaveCount(1)
  await expect(list).toHaveAttribute("aria-activedescendant", kind15Id!)

  await search.fill("Kind 1")
  await expect(list).toHaveAttribute("aria-activedescendant", kind15Id!)
  await page.keyboard.press("Tab")
  await expect(list).toBeFocused()
  await page.keyboard.press("ArrowUp")
  const kind14Id = await row(page, 14).getAttribute("id")
  await expect(list).toHaveAttribute("aria-activedescendant", kind14Id!)
  await expectRowInView(list, row(page, 14))

  await search.click()
  await search.fill("Kind 01")
  await page.keyboard.press("Tab")
  const only01 = row(page, 1)
  await expect(list).toHaveAttribute(
    "aria-activedescendant",
    (await only01.getAttribute("id"))!,
  )
  expect(await list.getAttribute("aria-activedescendant")).not.toBe(kind15Id)

  await search.click()
  await search.fill("Kind 08")
  await page.keyboard.press("Tab")
  const locked = row(page, 8)
  await expect(locked).toHaveAttribute("aria-disabled", "true")
  await expect(list).toHaveAttribute(
    "aria-activedescendant",
    (await locked.getAttribute("id"))!,
  )
  await page.keyboard.press("Enter")
  expect(await picks(page)).toEqual([])

  await search.click()
  await search.fill("kein-treffer")
  await expect(list).toHaveCount(0)

  await search.fill("Kind 02")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  expect(await picks(page)).toEqual([2])
})
