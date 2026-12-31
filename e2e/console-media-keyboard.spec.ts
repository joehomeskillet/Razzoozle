// Keyboard path for media cards. Real focus needs a browser; Vitest here is
// node-only. The page is bundled in memory and served by request interception,
// so no twin has to be running.
import { expect, test, type Locator, type Page } from "@playwright/test"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ORIGIN = "http://localhost:4207"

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
      dedupe: ["react", "react-dom"],
    },
    build: {
      write: false,
      copyPublicDir: false,
      minify: false,
      target: "esnext",
      rollupOptions: {
        input: path.join(e2eDir, "fixtures/media-keyboard-harness.tsx"),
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
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "en"))
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === "/") {
      return route.fulfill({ contentType: "text/html", body: html })
    }
    if (pathname.startsWith("/media/questions/")) {
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
      })
    }
    const file = files.get(pathname)
    if (file === undefined) return route.fulfill({ status: 404, body: "" })
    return route.fulfill({
      contentType:
        CONTENT_TYPES[path.extname(pathname)] ?? "application/octet-stream",
      body: typeof file === "string" ? file : Buffer.from(file),
    })
  })
})

const open = (page: Page) => page.goto(`${ORIGIN}/`)

const card = (page: Page, name: string) =>
  page.getByRole("article", { name, exact: true })

// A mouse click that does not move focus, which is what some browsers do.
const clickWithoutTakingFocus = async (control: Locator) => {
  await control.evaluate((button) => {
    button.addEventListener("mousedown", (event) => event.preventDefault(), {
      once: true,
    })
  })
  await control.click()
}

test("selects one named card with Tab and Space", async ({ page }) => {
  await open(page)
  await expect(page.locator('[role="option"]')).toHaveCount(0)

  const alpha = card(page, "Alpha")
  const beta = card(page, "Beta")
  const alphaSelect = alpha.getByRole("checkbox", { name: "Select Alpha" })
  const betaSelect = beta.getByRole("checkbox", { name: "Select Beta" })
  await expect(alpha.getByRole("button", { name: "Details" })).toBeVisible()
  await expect(beta.getByRole("button", { name: "Details" })).toBeVisible()
  await page.getByRole("button", { name: "Select", exact: true }).click()

  await page.locator("#media-select-all").focus()
  await page.keyboard.press("Tab")
  await expect(alphaSelect).toBeFocused()
  await page.keyboard.press("Space")
  await expect(alphaSelect).toHaveAttribute("aria-checked", "true")
  await expect(betaSelect).toHaveAttribute("aria-checked", "false")
})

test("returns Escape from the info dialog to the button that opened it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  const info = card(page, "Alpha").getByRole("button", { name: "Details" })
  const dialog = page.getByRole("dialog")

  await info.focus()
  await page.keyboard.press("Enter")
  await expect(dialog.getByRole("heading", { name: "Alpha" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(info).toBeFocused()

  await page.getByTestId("media-upload-btn").focus()
  await clickWithoutTakingFocus(info)
  await expect(dialog.getByRole("heading", { name: "Alpha" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(info).toBeFocused()
})

test("opens details from the usage badge without selecting the card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  const alpha = card(page, "Alpha")
  await alpha.getByText("1×").click()
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Alpha" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(alpha.getByRole("button", { name: "Details" })).toBeFocused()
  await expect(alpha.getByRole("checkbox")).toHaveCount(0)
})

test("returns focus to Details on the card after opening its thumbnail", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  const alpha = card(page, "Alpha")
  const dialog = page.getByRole("dialog")

  await page.getByTestId("media-upload-btn").focus()
  await alpha.locator("img").click({ position: { x: 10, y: 65 } })
  await expect(dialog.getByRole("heading", { name: "Alpha" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(alpha.getByRole("button", { name: "Details" })).toBeFocused()
})

test("moves focus above the list once a deletion runs, also if it is rejected", async ({ page }) => {
  await open(page)
  const beta = card(page, "Beta")
  await beta.getByRole("button", { name: "Details" }).click()
  const remove = page.getByRole("button", { name: "Delete", exact: true })
  const alert = page.getByRole("alertdialog")

  await page.getByTestId("media-upload-btn").focus()
  await clickWithoutTakingFocus(remove)
  await alert.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(alert).toBeHidden()
  await expect(beta).toBeVisible()
  await expect(page.locator("#media-heading")).toBeFocused()
})

test("cancels delete back to the same button and moves above the list when the card is gone", async ({
  page,
}) => {
  await open(page)
  const alpha = card(page, "Alpha")
  await alpha.getByRole("button", { name: "Details" }).click()
  const remove = page.getByRole("button", { name: "Delete", exact: true })
  const alert = page.getByRole("alertdialog")

  await remove.focus()
  await page.keyboard.press("Enter")
  await expect(alert).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(alert).toBeHidden()
  await expect(remove).toBeFocused()

  await page.getByTestId("media-upload-btn").focus()
  await clickWithoutTakingFocus(remove)
  await expect(alert).toBeVisible()
  await alert.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(alert).toBeHidden()
  await expect(remove).toBeFocused()

  await remove.focus()
  await page.keyboard.press("Enter")
  await alert.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(alert).toBeHidden()
  await expect(alpha).toHaveCount(0)
  await expect(card(page, "Beta")).toBeVisible()
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(1)
  await expect(page.locator("#media-heading")).toBeFocused()
})
