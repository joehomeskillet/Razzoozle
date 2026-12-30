// Explicit sizes of DialogPanel and AlertDialog, measured in the browser. No server.
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const ORIGIN = "https://dialogs.example.test"
const files = new Map<string, { contentType: string; body: string | Buffer }>()
const KINDS = ["panel", "alert"] as const
const WIDTHS = { s: 512, m: 672, l: 896, xl: 1152 }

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
      rolldownOptions: { input: at("dialogSizes.fixture.tsx") },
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

/** The styles as a browser without dvh (Chrome 100) applies them. */
const withoutDvh = (css: string) => css
  .replace(/(?<=[{;])[\w-]+:[^;{}]*\d[dls]v[hw][^;{}]*;?/g, "")
  .replace(/@supports not \(height:\s*100dvh\)/g, "@media all")

const openDialog = async (
  page: Page,
  [width, height]: readonly [number, number],
  query: { kind: string; size?: string; maxWidth?: string },
  legacy = false,
) => {
  await page.setViewportSize({ width, height })
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    const file = url.origin === ORIGIN ? files.get(url.pathname) : undefined
    if (!file) return route.fulfill({ status: 404 })
    return route.fulfill(legacy && file.contentType === "text/css" ? { ...file, body: withoutDvh(String(file.body)) } : file)
  })
  await page.goto(`${ORIGIN}/?${new URLSearchParams(query)}`)
  await page.getByRole("button", { name: "Öffnen" }).click()
  const dialog = page.getByRole(query.kind === "alert" ? "alertdialog" : "dialog")
  // The entrance animation scales the box.
  await expect(dialog).toHaveCSS("opacity", "1")
  await expect(dialog).toHaveCSS("transform", "none")
  return dialog
}

const box = async (locator: Locator) => (await locator.boundingBox())!

const wheel = async (page: Page, dialog: Locator, by: number) => {
  const middle = dialog.getByTestId("middle")
  const before = await box(middle)
  const { x, y, width, height } = await box(dialog)
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.wheel(0, by)
  await expect.poll(async () => before.y - (await box(middle)).y).toBe(by)
}

for (const kind of KINDS) {
  test.describe(`w0_dialog_explicit_sizes_and_pinned_actions ${kind}`, () => {
    for (const [size, width] of Object.entries(WIDTHS)) {
      for (const legacy of [false, true]) {
        test(`${size} is ${width} px wide and keeps title and actions ${legacy ? "without" : "with"} dvh`, async ({ page }) => {
          const dialog = await openDialog(page, [1440, 900], { kind, size }, legacy)
          expect(await box(dialog)).toEqual({ x: (1440 - width) / 2, y: 32, width, height: 836 })

          const title = dialog.getByRole("heading", { name: "Titel" })
          const actions = dialog.getByRole("button", { name: "Abbrechen" })
          const before = [await box(title), await box(actions)]
          await expect(actions).toBeInViewport({ ratio: 1 })
          await wheel(page, dialog, 200)
          expect([await box(title), await box(actions)]).toEqual(before)
        })
      }
    }

    for (const size of ["m", "l", "xl"]) {
      for (const [width, height] of [[375, 667], [390, 844], [440, 956], [639, 800]] as const) {
        test(`${size} fills ${width}×${height}`, async ({ page }) => {
          for (const legacy of [false, true]) {
            const dialog = await openDialog(page, [width, height], { kind, size }, legacy)
            expect(await box(dialog)).toEqual({ x: 0, y: 0, width, height })
            await wheel(page, dialog, 200)
            await page.unrouteAll()
          }
        })
      }

      test(`${size} floats again from 640 px`, async ({ page }) => {
        const dialog = await openDialog(page, [640, 800], { kind, size })
        expect(await box(dialog)).toEqual({ x: 16, y: 32, width: 608, height: 736 })
      })
    }

    test("s keeps its margin on a phone", async ({ page }) => {
      const dialog = await openDialog(page, [375, 667], { kind, size: "s" })
      expect(await box(dialog)).toEqual({ x: 16, y: 32, width: 343, height: 603 })
    })

    for (const size of Object.keys(WIDTHS)) {
      test(`${size} shows two equal actions at 375 px`, async ({ page }) => {
        const dialog = await openDialog(page, [375, 667], { kind, size })
        const actions = [
          dialog.getByRole("button", { name: "Abbrechen" }),
          dialog.getByRole("button", { name: /Übernehmen|Löschen/ }),
        ]
        const [first, second] = await Promise.all(actions.map(box))
        expect(first.width).toBeCloseTo(second.width, 1)
        expect(first.y).toBe(second.y)
        for (const [index, action] of actions.entries()) {
          await expect(action).toBeInViewport({ ratio: 1 })
          expect([first, second][index].height).toBeGreaterThanOrEqual(44)
        }
      })
    }

    test("the keyboard scrolls the middle, Escape closes and returns the focus", async ({ page }) => {
      const dialog = await openDialog(page, [1440, 900], { kind, size: "m" })
      const first = kind === "panel" ? dialog.getByLabel("Name") : dialog.getByRole("button", { name: "Abbrechen" })
      await expect(first).toBeFocused()
      await page.keyboard.press("Shift+Tab")
      const { y } = await box(dialog.getByTestId("middle"))
      await page.keyboard.press("PageDown")
      await expect.poll(async () => (await box(dialog.getByTestId("middle"))).y).toBeLessThan(y)
      await page.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)
      await expect(page.getByRole("button", { name: "Öffnen" })).toBeFocused()
    })
  })
}

test.describe("w0_dialog_implicit_size_and_print_are_unchanged", () => {
  for (const [name, query, width] of [
    ["panel", { kind: "panel" }, 512],
    ["panel md", { kind: "panel", maxWidth: "md" }, 448],
    ["alert", { kind: "alert" }, 512],
  ] as const) {
    test(`${name} is ${width} px wide and scrolls as a whole`, async ({ page }) => {
      const dialog = await openDialog(page, [1440, 900], query)
      expect(await box(dialog)).toEqual({ x: (1440 - width) / 2, y: 0, width, height: 900 })
      const title = dialog.getByRole("heading", { name: "Titel" })
      const { y } = await box(title)
      await wheel(page, dialog, 200)
      expect((await box(title)).y).toBe(y - 200)
    })
  }

  test("an explicit size wins over maxWidth", async ({ page }) => {
    const dialog = await openDialog(page, [1440, 900], { kind: "panel", size: "l", maxWidth: "md" })
    expect((await box(dialog)).width).toBe(896)
  })

  test("the assignment handout prints alone", async ({ page }) => {
    await page.addInitScript(() => {
      window.print = () => { document.body.dataset.printed = String(Number(document.body.dataset.printed ?? 0) + 1) }
    })
    const dialog = await openDialog(page, [1440, 900], { kind: "share" })
    expect((await box(dialog)).width).toBe(512)
    await dialog.getByRole("button", { name: "Drucken" }).click()
    await expect(page.locator("body")).toHaveAttribute("data-printed", "1")

    await page.emulateMedia({ media: "print" })
    await expect(page.locator("body > [role=dialog] > [data-assignment-handout]")).toBeVisible()
    await expect(page.getByText("Auftrag austeilen", { exact: true })).toBeHidden()
    await expect(page.getByText("Drucken", { exact: true })).toBeHidden()
  })
})
