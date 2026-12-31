import { fileURLToPath } from "node:url"
import { expect, test, type Locator } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const origin = "https://stage-board-fixture.invalid"
const files = new Map<string, { contentType: string; body: string }>()
const sizes = [[960, 540], [1024, 768], [1366, 768], [1920, 1080], [2560, 1440]] as const

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const bundle = await build({
    root: at("../../../"),
    configFile: false,
    envDir: false,
    logLevel: "error",
    plugins: [tailwindcss()],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: ["chrome100", "ios16.0"],
      cssCodeSplit: false,
      rolldownOptions: { input: at("stageBoard.fixture.tsx"), output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected one in-memory build")
  const tags = bundle.output.map((file) => {
    if (file.type === "chunk") {
      files.set(`/${file.fileName}`, { contentType: "text/javascript", body: file.code })
      return `<script type="module" src="/${file.fileName}"></script>`
    }
    files.set(`/${file.fileName}`, { contentType: "text/css", body: String(file.source) })
    return `<link rel="stylesheet" href="/${file.fileName}">`
  })
  files.set("/", {
    contentType: "text/html",
    body: `<!doctype html><html lang="de-CH"><head><meta name="viewport" content="width=device-width">${tags.join("")}</head><body><div id="root"></div></body></html>`,
  })
})

const box = async (element: Locator) => (await element.boundingBox())!

for (const [width, height] of sizes) {
  for (const presenter of [true, false]) {
    const audience = presenter ? "presenter" : "display"
    test(`${audience} ${width}×${height}: two fields fill the stage and move only as needed`, async ({ page }, info) => {
      await page.setViewportSize({ width, height })
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url())
        const file = url.origin === origin ? files.get(url.pathname) : undefined
        return route.fulfill(file ?? { status: 404 })
      })

      const board = page.locator(".stage-board")
      const above = board.locator(":scope > div").first()
      const below = board.locator(":scope > div").last()
      const toolbar = page.getByRole("banner")
      const open = async (variant: string) => {
        await page.goto(`${origin}/?variant=${variant}${presenter ? "&presenter" : ""}`)
        await expect(board).toBeVisible()
        await page.evaluate(() => document.fonts.ready.then(() => {}))
        if (presenter) await expect(toolbar.getByRole("button")).toBeInViewport({ ratio: 1 })
        else await expect(toolbar).toHaveCount(0)
        const top = presenter ? (await box(toolbar)).height : 0
        expect(await box(board)).toEqual({ x: 0, y: top, width, height: height - top })
        for (const region of [page.locator("html"), board, above, below]) {
          const overflow = await region.evaluate((el) => ({ x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight }))
          expect(overflow).toEqual({ x: 0, y: 0 })
        }
        return top
      }

      const top = await open("short")
      const middle = (height + top) / 2
      expect((await box(below)).y).toBeCloseTo(middle, 0)
      expect((await box(above)).width).toBe(width)
      expect((await box(below)).width).toBe(width)
      const question = await above.getByRole("heading").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      const row = await below.getByText("Bern").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      expect(question).toBeCloseTo(Math.min(height * .09, width * .056), 0)
      expect(row * 1366 / width).toBeGreaterThanOrEqual(26)
      await page.screenshot({ path: info.outputPath(`stage-board-${audience}-${width}x${height}.png`) })

      await open("long-above")
      expect((await box(below)).y).toBeGreaterThan(middle)
      await open("long-below")
      expect((await box(below)).y).toBeLessThan(middle)

      await open("vertical")
      expect(await box(above)).toEqual({ x: 0, y: top, width: width / 2, height: height - top })
      expect(await box(below)).toEqual({ x: width / 2, y: top, width: width / 2, height: height - top })
      await expect(below).toHaveCSS("border-inline-start-style", "solid")

      await open("auto")
      expect((await box(below)).y).toBeLessThan(middle)
      const line = await board.evaluate((el) => {
        const style = getComputedStyle(el, "::before")
        return { height: parseFloat(style.height), color: style.backgroundColor }
      })
      const ink = await below.evaluate((el) => getComputedStyle(el).color)
      expect(line.height).toBeCloseTo(Math.max(3, height * .004), 1)
      expect(line.color).toBe(ink)
    })
  }
}
