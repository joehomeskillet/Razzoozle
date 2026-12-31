// Narrow class list in a real browser. The unit job must not launch Chromium;
// viewport, keyboard and placement live here and render the real ClassList.
import { createRequire } from "node:module"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"

const requireFromWeb = createRequire(new URL("../packages/web/package.json", import.meta.url))
const WEB_ROOT = fileURLToPath(new URL("../packages/web/", import.meta.url))
const CLASS_COUNT = 8

const HARNESS = `
import { createRoot } from "react-dom/client"
import i18n from "i18next"
import { initReactI18next } from "react-i18next"
import ClassList from "/src/features/manager/components/configurations/klassen/ClassList.tsx"

const calls = []
window.__classActions = calls

await i18n.use(initReactI18next).init({
  lng: "de",
  resources: {
    de: {
      manager: {
        quizz: { moreActions: "manager:quizz.moreActions" },
        classes: {
          selectRow: "Select class: {{name}}",
          activate: "manager:classes.activate",
          deactivate: "manager:classes.deactivate",
          editClass: "manager:classes.editClass",
          deleteClass: "manager:classes.deleteClass",
        },
      },
      common: { expand: "common:expand", collapse: "common:collapse" },
    },
  },
  ns: ["manager", "common"],
  defaultNS: "manager",
  interpolation: { escapeValue: false },
})

const classes = [
  { id: 1, name: "Testklasse 3a", createdAt: "2026-01-01", studentCount: 2, active: true },
  { id: 2, name: "Testklasse 3b", createdAt: "2026-01-01", studentCount: 4, active: false },
]
for (let id = 3; id <= ${CLASS_COUNT}; id += 1) {
  classes.push({ id, name: "Klasse " + id, createdAt: "2026-01-01", studentCount: 1, active: true })
}

createRoot(document.getElementById("root")).render(
  <ClassList
    classes={classes}
    selectedIds={new Set()}
    onToggleSelect={() => undefined}
    onToggleSingleAction={(id, action) => calls.push(id + ":" + action)}
    onEditClass={(row) => calls.push("edit:" + row.id)}
    onDeleteClass={(row) => calls.push("delete:" + row.id)}
    onAddStudent={() => undefined}
    onEditStudent={() => undefined}
    onDeleteStudent={() => undefined}
  />,
)
`

interface ViteLike {
  listen: () => Promise<void>
  close: () => Promise<void>
  httpServer: { address: () => string | { port: number } | null } | null
  middlewares: {
    use: (
      fn: (
        req: { url?: string },
        res: { setHeader: (name: string, value: string) => void; end: (body: string) => void },
        next: () => void,
      ) => void,
    ) => void
  }
}

async function startHarness() {
  const cacheDir = mkdtempSync(join(tmpdir(), "ag11-vite-"))
  const harnessDir = mkdtempSync(join(tmpdir(), "ag11-harness-"))
  writeFileSync(join(harnessDir, "main.tsx"), HARNESS)
  const script = `/@fs${join(harnessDir, "main.tsx")}`
  const vite = (await import(requireFromWeb.resolve("vite"))) as {
    createServer: (options: object) => Promise<ViteLike>
  }
  const tailwind = (await import(requireFromWeb.resolve("@tailwindcss/vite"))) as {
    default: () => object
  }
  const server = await vite.createServer({
    root: WEB_ROOT,
    configFile: false,
    cacheDir,
    logLevel: "error",
    appType: "custom",
    esbuild: { jsx: "automatic" },
    optimizeDeps: { entries: [join(harnessDir, "main.tsx")], holdUntilCrawlEnd: true },
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
      hmr: false,
      watch: null,
      fs: { allow: [WEB_ROOT, join(WEB_ROOT, "../common"), harnessDir] },
    },
    plugins: [
      tailwind.default(),
      {
        name: "ag11-resolve-harness",
        enforce: "pre",
        async resolveId(
          this: { resolve: (source: string, importer: string, options: { skipSelf: boolean }) => Promise<string | undefined> },
          source: string,
          importer?: string,
        ) {
          if (!importer?.startsWith(harnessDir)) return null
          if (source.startsWith(".") || source.startsWith("/") || source.startsWith("\0")) return null
          return this.resolve(source, join(WEB_ROOT, "src/main.tsx"), { skipSelf: true })
        },
      },
      {
        name: "ag11-narrow-page",
        configureServer(dev: ViteLike) {
          dev.middlewares.use((req, res, next) => {
            const path = req.url?.split("?")[0]
            if (path === "/favicon.ico") {
              res.setHeader("content-type", "image/x-icon")
              res.end("")
              return
            }
            if (path !== "/ag11.html") {
              next()
              return
            }
            res.setHeader("content-type", "text/html; charset=utf-8")
            res.end(
              `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/src/index.css"></head><body style="margin:0"><div id="clip" style="height:100vh;overflow-y:auto"><div id="root"></div></div><script type="module" src="${script}"></script></body></html>`,
            )
          })
        },
      },
    ],
    resolve: {
      alias: {
        "@razzoozle/web": join(WEB_ROOT, "src"),
        "@razzoozle/common": join(WEB_ROOT, "../common/src"),
      },
    },
  })
  const close = async () => {
    await server.close()
    rmSync(cacheDir, { recursive: true, force: true })
    rmSync(harnessDir, { recursive: true, force: true })
  }
  try {
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === "string") throw new Error("vite did not listen on a tcp port")
    return { url: `http://127.0.0.1:${address.port}/ag11.html`, close }
  } catch (error) {
    await close()
    throw error
  }
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return box as { x: number; y: number; width: number; height: number }
}

async function visibleLabels(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("button")]
      .filter((el) => {
        const style = getComputedStyle(el)
        return style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0
      })
      .map((el) => el.getAttribute("aria-label") ?? ""),
  )
}

async function actions(page: Page) {
  return page.evaluate(() => (window as Window & { __classActions: string[] }).__classActions)
}

test.describe("narrow class list", () => {
  test.describe.configure({ timeout: 180_000 })
  let url = ""
  let close: (() => Promise<void>) | undefined

  test.beforeAll(async () => {
    const started = await startHarness()
    url = started.url
    close = started.close
  })

  test.afterAll(async () => {
    await close?.()
  })

  test("distinguishes similar names, keeps one inline action, and operates the menu from the keyboard", async ({ page }) => {
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url, { waitUntil: "load", timeout: 120_000 })
    await expect(page.getByText("Testklasse 3a", { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText("Testklasse 3b", { exact: true })).toBeVisible()

    const firstName = await page.getByText("Testklasse 3a", { exact: true }).evaluate((el) => ({
      text: el.textContent,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }))
    const secondName = await page.getByText("Testklasse 3b", { exact: true }).evaluate((el) => ({
      text: el.textContent,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }))
    expect(firstName.text).toBe("Testklasse 3a")
    expect(secondName.text).toBe("Testklasse 3b")
    expect(firstName.scrollWidth).toBeLessThanOrEqual(firstName.clientWidth + 1)
    expect(firstName.scrollHeight).toBeLessThanOrEqual(firstName.clientHeight + 1)
    expect(secondName.scrollWidth).toBeLessThanOrEqual(secondName.clientWidth + 1)
    const firstBox = await boxOf(page.getByText("Testklasse 3a", { exact: true }))
    const secondBox = await boxOf(page.getByText("Testklasse 3b", { exact: true }))
    expect(secondBox.y).toBeGreaterThan(firstBox.y + firstBox.height - 1)

    await page.setViewportSize({ width: 599, height: 800 })
    const narrow = await visibleLabels(page)
    expect(narrow.every((label) => label === "common:expand" || label === "manager:quizz.moreActions")).toBe(true)
    expect(narrow.filter((label) => label === "common:expand")).toHaveLength(CLASS_COUNT)
    expect(narrow.filter((label) => label === "manager:quizz.moreActions")).toHaveLength(CLASS_COUNT)
    await expect(page.getByRole("menu")).toHaveCount(0)

    const trigger = page.getByRole("button", { name: "manager:quizz.moreActions" }).first()
    const icon = trigger.locator("svg")
    const color = await icon.evaluate((el) => getComputedStyle(el).color)
    const fill = await trigger.evaluate((el) => getComputedStyle(el).backgroundColor)
    await trigger.hover()
    await expect(trigger).not.toHaveCSS("background-color", fill)
    await expect(icon).toHaveCSS("color", color)
    await trigger.focus()
    await page.keyboard.press("Enter")
    const menu = page.getByRole("menu")
    await expect(menu).toBeVisible()
    const deactivate = menu.getByRole("menuitem", { name: "manager:classes.deactivate" })
    const edit = menu.getByRole("menuitem", { name: "manager:classes.editClass" })
    const remove = menu.getByRole("menuitem", { name: "manager:classes.deleteClass" })
    await expect(deactivate).toBeFocused()
    const openDown = await boxOf(menu)
    const triggerBox = await boxOf(trigger)
    expect(openDown.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height - 2)

    await page.keyboard.press("ArrowDown")
    await expect(edit).toBeFocused()
    await page.keyboard.press("ArrowDown")
    await expect(remove).toBeFocused()
    await page.keyboard.press("ArrowUp")
    await expect(edit).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(menu).toHaveCount(0)
    await expect.poll(() => actions(page)).toContain("edit:1")
    await expect(trigger).toBeFocused()

    await page.keyboard.press("Enter")
    await expect(menu).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(menu).toHaveCount(0)
    await expect(trigger).toBeFocused()

    await page.keyboard.press("Enter")
    await expect(deactivate).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(menu).toHaveCount(0)
    await expect(page.getByRole("checkbox", { name: "Select class: Testklasse 3b" })).toBeFocused()

    await trigger.focus()
    await page.keyboard.press("Enter")
    await expect(deactivate).toBeFocused()
    await page.keyboard.press("Shift+Tab")
    await expect(menu).toHaveCount(0)
    await expect(page.getByRole("button", { name: "common:expand" }).first()).toBeFocused()

    await page.setViewportSize({ width: 600, height: 800 })
    const wide = await visibleLabels(page)
    expect(wide).not.toContain("manager:quizz.moreActions")
    expect(wide.filter((label) => label === "common:expand")).toHaveLength(CLASS_COUNT)
    expect(wide.filter((label) => label === "manager:classes.editClass")).toHaveLength(CLASS_COUNT)
    expect(wide.filter((label) => label === "manager:classes.deleteClass")).toHaveLength(CLASS_COUNT)
    expect(wide.filter((label) => label === "manager:classes.activate" || label === "manager:classes.deactivate")).toHaveLength(CLASS_COUNT)
    await expect(page.getByRole("menu")).toHaveCount(0)

    await page.setViewportSize({ width: 390, height: 844 })
    const last = page.getByRole("button", { name: "manager:quizz.moreActions" }).last()
    await page.locator("#clip").evaluate((el) => {
      const clip = el as HTMLElement
      clip.style.height = "320px"
      clip.scrollTop = clip.scrollHeight
    })
    await last.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    const scrollBefore = await page.locator("#clip").evaluate((el) => (el as HTMLElement).scrollTop)
    await page.keyboard.press("Enter")
    const bottomMenu = page.getByRole("menu")
    await expect(bottomMenu).toBeVisible()
    const scrollAfter = await page.locator("#clip").evaluate((el) => (el as HTMLElement).scrollTop)
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThanOrEqual(1)
    const clipBox = await boxOf(page.locator("#clip"))
    const bottomTrigger = await boxOf(last)
    const bottomMenuBox = await boxOf(bottomMenu)
    const deleteBox = await boxOf(bottomMenu.getByRole("menuitem", { name: "manager:classes.deleteClass" }))
    expect(clipBox.y + clipBox.height - (bottomTrigger.y + bottomTrigger.height)).toBeLessThan(48)
    expect(bottomMenuBox.y + bottomMenuBox.height).toBeLessThanOrEqual(bottomTrigger.y + 1)
    for (const item of [bottomMenuBox, deleteBox, bottomTrigger]) {
      expect(item.y).toBeGreaterThanOrEqual(clipBox.y - 1)
      expect(item.y + item.height).toBeLessThanOrEqual(clipBox.y + clipBox.height + 1)
    }

    expect(errors, errors.join("\n")).toEqual([])
  })

  test("restores focus on outside dismissal and preserves focus on a clicked control", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url, { waitUntil: "load", timeout: 120_000 })
    const trigger = page.getByRole("button", { name: "manager:quizz.moreActions" }).first()
    const menu = page.getByRole("menu")
    const checkbox = page.getByRole("checkbox", { name: "Select class: Testklasse 3a" })
    await expect(trigger).toBeVisible({ timeout: 60_000 })
    await page.locator("#clip").evaluate((el) => { el.style.height = "320px" })

    await trigger.click()
    await expect(menu.getByRole("menuitem").first()).toBeFocused()
    await page.mouse.click(10, 400)
    await expect(menu).toHaveCount(0)
    await expect(trigger).toBeFocused()

    await trigger.click()
    await expect(menu.getByRole("menuitem").first()).toBeFocused()
    await checkbox.click()
    await expect(menu).toHaveCount(0)
    await expect(checkbox).toBeFocused()
  })

  test("reaches clipped actions and scrolls the next tab stop into view", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url, { waitUntil: "load", timeout: 120_000 })
    const trigger = page.getByRole("button", { name: "manager:quizz.moreActions" }).nth(2)
    const next = page.getByRole("checkbox", { name: "Select class: Klasse 4" })
    const clip = page.locator("#clip")
    await expect(trigger).toBeVisible({ timeout: 60_000 })
    await trigger.evaluate((el) => {
      const panel = document.getElementById("clip")!
      panel.style.height = "240px"
      el.scrollIntoView({ block: "center" })
      el.focus({ preventScroll: true })
    })

    const panel = await boxOf(clip)
    const anchor = await boxOf(trigger)
    const scrollTop = await clip.evaluate((el) => el.scrollTop)
    expect(anchor.y - panel.y).toBeLessThan(132)
    expect(panel.y + panel.height - anchor.y - anchor.height).toBeLessThan(132)

    await page.keyboard.press("Enter")
    const menu = page.getByRole("menu")
    const remove = menu.getByRole("menuitem", { name: "manager:classes.deleteClass" })
    await page.keyboard.press("End")
    await expect(remove).toBeFocused()
    expect(await clip.evaluate((el) => el.scrollTop)).toBeCloseTo(scrollTop, 0)
    expect(await remove.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
    })).toBe(true)

    await page.keyboard.press("Escape")
    // The panel ends right below the trigger, whatever the height of a row.
    await trigger.evaluate((el) => {
      const panel = document.getElementById("clip")!
      panel.style.height = `${el.getBoundingClientRect().bottom - panel.getBoundingClientRect().top + 2}px`
    })
    await expect(next).not.toBeInViewport()
    await page.keyboard.press("Enter")
    await expect(menu.getByRole("menuitem").first()).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(menu).toHaveCount(0)
    await expect(next).toBeFocused()
    await expect(next).toBeInViewport({ ratio: 1 })
  })
})
