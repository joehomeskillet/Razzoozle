// One person's sheet on screen and on paper. No server.
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const ORIGIN = "https://sheet.example.test"
const files = new Map<string, { contentType: string; body: string | Buffer }>()

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const bundle = await build({
    root: at("../../../"),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: { alias: { "@razzoozle/web": at("../.."), "@razzoozle/common": at("../../../../common/src") } },
    plugins: [tailwindcss()],
    build: {
      write: false,
      // Top-level await in the fixture. The styles keep the shipped targets.
      target: "esnext",
      cssTarget: ["chrome100", "ios16.0"],
      cssCodeSplit: false,
      rolldownOptions: { input: at("personSheet.fixture.tsx") },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected one in-memory build")
  const tags: string[] = []
  for (const file of bundle.output) {
    const css = file.fileName.endsWith(".css")
    if (file.type === "chunk" && file.isEntry) tags.push(`<script type="module" src="/${file.fileName}"></script>`)
    if (css) tags.push(`<link rel="stylesheet" href="/${file.fileName}">`)
    const source = file.type === "chunk" ? file.code : file.source
    files.set(`/${file.fileName}`, {
      contentType: file.type === "chunk" ? "text/javascript" : css ? "text/css" : "application/octet-stream",
      body: typeof source === "string" ? source : Buffer.from(source),
    })
  }
  files.set("/", {
    contentType: "text/html",
    body: `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width">${tags.join("")}</head><body><div id="root"></div></body></html>`,
  })
})

const open = async (page: Page, [width, height]: readonly [number, number], questions = 12) => {
  await page.setViewportSize({ width, height })
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    const file = url.origin === ORIGIN ? files.get(url.pathname) : undefined
    return route.fulfill(file ?? { status: 404 })
  })
  await page.goto(`${ORIGIN}/?questions=${questions}`)
  const dialog = page.getByRole("dialog")
  await expect(dialog).toHaveCSS("opacity", "1")
  return dialog
}

/** Pages of the printed PDF, by its page objects. */
const printedPages = async (page: Page) =>
  (await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g)?.length

test("prints one portrait A4 page without the head buttons and the page behind", async ({ page }) => {
  const dialog = await open(page, [1366, 768])
  await page.emulateMedia({ media: "print" })

  await expect(dialog.getByRole("heading", { name: "Mia Keller" })).toBeVisible()
  await expect(dialog.getByText("8 von 12 richtig", { exact: true })).toBeVisible()
  // What a screen reader hears on turning to the next person stays off the paper.
  await expect(dialog.getByRole("status")).toBeHidden()
  await expect(dialog.getByRole("row")).toHaveCount(13)
  await expect(dialog.locator("tbody tr").last()).toBeVisible()
  // Pictures, pins and zones are on the paper too.
  await expect(dialog.locator("img")).toHaveCount(2)
  await expect(dialog.locator("[data-pin-point]")).toHaveCount(2)
  await expect(dialog.locator("[data-pin-zone]")).toHaveCount(1)
  for (const mark of await dialog.locator("img, [data-pin-point], [data-pin-zone]").all()) await expect(mark).toBeVisible()
  await expect(dialog.locator("button")).toHaveCount(5)
  for (const button of await dialog.locator("button").all()) await expect(button).toBeHidden()
  await expect(page.getByText("Liste hinter dem Fenster")).toBeHidden()
  expect(await printedPages(page)).toBe(1)
})

test("lets a long quiz run onto further pages instead of cutting it off", async ({ page }) => {
  await open(page, [1366, 768], 60)
  await page.emulateMedia({ media: "print" })

  expect(await printedPages(page)).toBeGreaterThan(1)
})

test("fits a phone without scrolling sideways", async ({ page }) => {
  const dialog = await open(page, [375, 700])

  expect(await dialog.evaluate((node) =>
    [node, ...node.querySelectorAll("*")].filter((box) => box.clientWidth > 1 && box.scrollWidth > box.clientWidth + 1 && getComputedStyle(box).overflowX !== "visible").length,
  )).toBe(0)
  await page.screenshot({ path: test.info().outputPath("phone.png") })
})

test("looks like the drawing on a laptop", async ({ page }) => {
  const dialog = await open(page, [1366, 768])
  // Two-digit numbers stay on one line.
  const heights = await dialog.locator("tbody tr:not(:has(img))").evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height))
  expect(new Set(heights).size).toBe(1)
  await page.screenshot({ path: test.info().outputPath("laptop.png") })
})
