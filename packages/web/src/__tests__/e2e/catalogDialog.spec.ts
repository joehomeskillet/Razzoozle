// The catalog window measured in the browser: head and actions stay, only the middle scrolls. No server.
import { fileURLToPath } from "node:url"
import { expect, test, type Locator } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const ORIGIN = "https://catalog.example.test"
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
      rolldownOptions: { input: at("catalogDialog.fixture.tsx") },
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

const box = async (locator: Locator) => (await locator.boundingBox())!

for (const [width, height] of [[1366, 768], [390, 844]] as const) {
  for (const mode of ["add", "view"] as const) {
    test(`catalog window ${mode} at ${width} x ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url())
        const file = url.origin === ORIGIN ? files.get(url.pathname) : undefined
        return file ? route.fulfill(file) : route.fulfill({ status: 404 })
      })
      await page.goto(`${ORIGIN}/?mode=${mode}`)

      const dialog = page.getByRole("dialog")
      // The entrance animation scales the box.
      await expect(dialog).toHaveCSS("opacity", "1")
      await expect(dialog).toHaveCSS("transform", "none")

      const header = dialog.locator("header")
      const footer = dialog.locator("footer")
      await expect(footer).toHaveCount(mode === "view" ? 0 : 1)
      const actions = dialog.locator("header button, footer button")
      await expect(actions).toHaveCount(mode === "view" ? 1 : 3)
      for (const action of await actions.all()) {
        const { width: w, height: h } = await box(action)
        expect(Math.min(w, h)).toBeGreaterThanOrEqual(44)
      }

      const fixed = mode === "view" ? [header] : [header, footer]
      const before = await Promise.all(fixed.map(box))
      for (const part of before) {
        expect(part.y).toBeGreaterThanOrEqual(0)
        expect(part.y + part.height).toBeLessThanOrEqual(height)
      }

      if (process.env.SHOTS_DIR && mode === "add") {
        await page.screenshot({ path: `${process.env.SHOTS_DIR}/katalogfenster-${width}x${height}.png` })
      }

      // A form that fits has nothing to scroll, so the window gets lower.
      await page.setViewportSize({ width, height: 420 })
      const low = await Promise.all(fixed.map(box))

      // Scroll everything that can; head and actions must not move.
      const scrolled = await dialog.evaluate((node) =>
        [node, ...Array.from(node.querySelectorAll("*"))].filter((element) => {
          element.scrollTop = element.scrollHeight
          return element.scrollTop > 0
        }).map((element) => element === node || element.closest("header, footer") !== null),
      )
      if (mode === "add") expect(scrolled.length).toBeGreaterThan(0)
      expect(scrolled).not.toContain(true)
      expect(await Promise.all(fixed.map(box))).toEqual(low)
      expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0)
    })
  }
}
