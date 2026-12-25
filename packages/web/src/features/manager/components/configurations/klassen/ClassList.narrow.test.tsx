import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { Children, isValidElement, type ReactElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { chromium, expect as pageExpect, type Browser, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { createServer, type ViteDevServer } from "vite"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import ListRow from "@razzoozle/web/features/manager/components/console/ListRow"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import ClassList from "./ClassList"

vi.mock("../labels/useLabelManager", () => ({
  useLabelManager: () => ({ labels: [] }),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const HIDE_BELOW_600 = "max-[600px]:hidden"
const HIDE_FROM_600 = "min-[600px]:hidden"

const classes = [
  { id: 1, name: "Testklasse 3a", createdAt: "2026-01-01", studentCount: 2, active: true },
  { id: 2, name: "Testklasse 3b", createdAt: "2026-01-01", studentCount: 4, active: false },
]

type RowProps = {
  title?: ReactNode
  actions?: ListRowAction[]
  overflow?: ReactNode
}

function capture(render: () => ReactNode) {
  let tree: ReactNode
  function Probe() {
    tree = render()
    return null
  }
  renderToStaticMarkup(<Probe />)
  return tree
}

function classRows(tree: ReactNode) {
  const rows: ReactElement<RowProps>[] = []
  const walk = (node: ReactNode) => {
    Children.forEach(node, (child) => {
      if (!isValidElement(child)) return
      if (child.type === ListRow) rows.push(child as ReactElement<RowProps>)
      walk((child.props as { children?: ReactNode }).children)
    })
  }
  walk(tree)
  return rows
}

function menuOf(row: ReactElement<RowProps>) {
  const wrapper = row.props.overflow
  if (!isValidElement<{ className?: string; children?: ReactNode }>(wrapper)) {
    throw new Error("class row has no overflow menu")
  }
  const menu = Children.only(wrapper.props.children)
  if (!isValidElement<{ actions?: ListRowAction[] }>(menu) || menu.type !== OverflowMenu) {
    throw new Error("overflow is not the shared OverflowMenu")
  }
  return { wrapper, menu }
}

const handlers = () => ({
  onToggleSingleAction: vi.fn(),
  onCreateClass: vi.fn(),
  onEditClass: vi.fn(),
  onDeleteClass: vi.fn(),
  onAddStudent: vi.fn(),
  onEditStudent: vi.fn(),
  onDeleteStudent: vi.fn(),
})

describe("ClassList on a narrow screen", () => {
  it("keeps only expand inline below 600px and puts the other actions in the overflow menu", () => {
    const calls = handlers()
    const rows = classRows(capture(() => ClassList({ classes, ...calls })))

    expect(rows.map((row) => row.props.title)).toEqual(["Testklasse 3a", "Testklasse 3b"])

    for (const row of rows) {
      const actions = row.props.actions ?? []
      const inline = actions.filter((action) => action.className !== HIDE_BELOW_600)
      expect(inline.map((action) => action.label)).toEqual(["common:expand"])
      expect(inline[0]?.["aria-expanded"]).toBe(false)

      const { wrapper, menu } = menuOf(row)
      expect(wrapper.props.className).toBe(HIDE_FROM_600)
      const menuActions = menu.props.actions ?? []
      const hidden = actions.filter((action) => action.className === HIDE_BELOW_600)
      expect(menuActions.map((action) => action.label)).toEqual(hidden.map((action) => action.label))
      expect(menuActions.map((action) => action.onClick)).toEqual(hidden.map((action) => action.onClick))
      expect(menuActions.at(-1)?.destructive).toBe(true)
    }

    const active = menuOf(rows[0]!).menu.props.actions ?? []
    const inactive = menuOf(rows[1]!).menu.props.actions ?? []
    expect(active.map((action) => action.label)).toEqual([
      "manager:classes.deactivate",
      "manager:classes.editClass",
      "manager:classes.deleteClass",
    ])
    expect(inactive[0]?.label).toBe("manager:classes.activate")

    active[0]?.onClick()
    active[1]?.onClick()
    active[2]?.onClick()
    inactive[0]?.onClick()
    expect(calls.onToggleSingleAction).toHaveBeenNthCalledWith(1, 1, "deactivate")
    expect(calls.onToggleSingleAction).toHaveBeenNthCalledWith(2, 2, "activate")
    expect(calls.onEditClass).toHaveBeenCalledWith({ id: 1, name: "Testklasse 3a" })
    expect(calls.onDeleteClass).toHaveBeenCalledWith({ id: 1, name: "Testklasse 3a" })
  })

  it("renders the real overflow trigger for keyboard and screen readers, closed until opened", () => {
    const html = renderToStaticMarkup(<ClassList classes={classes} {...handlers()} />)
    const buttons = html.match(/<button[^>]*>/g) ?? []
    const byLabel = (label: string) => buttons.filter((tag) => tag.includes(`aria-label="${label}"`))

    expect(byLabel("common:expand")).toHaveLength(2)
    expect(byLabel("common:expand").every((tag) => !tag.includes(HIDE_BELOW_600))).toBe(true)
    for (const label of [
      "manager:classes.deactivate",
      "manager:classes.activate",
      "manager:classes.editClass",
      "manager:classes.deleteClass",
    ]) {
      expect(byLabel(label).length).toBeGreaterThan(0)
      expect(byLabel(label).every((tag) => tag.includes(HIDE_BELOW_600))).toBe(true)
    }

    const triggers = byLabel("manager:quizz.moreActions")
    expect(triggers).toHaveLength(2)
    expect(triggers.every((tag) => tag.includes('aria-haspopup="menu"') && tag.includes('aria-expanded="false"'))).toBe(true)
    expect(html).not.toContain('role="menuitem"')
    expect(html).toContain("Testklasse 3a")
    expect(html).toContain("Testklasse 3b")
    expect(html).toContain("max-sm:line-clamp-2")
  })

  // Node has no layout and no media queries. This boots the real ClassList,
  // the real OverflowMenu and the project Tailwind build in Chromium.
  it("opens the overflow menu from the keyboard and hides the extra actions only below 600px", async () => {
    const session = await openNarrowClassList()
    try {
      await pageExpect(session.page.getByText("Testklasse 3a", { exact: true })).toBeVisible({
        timeout: 60_000,
      })
      await pageExpect(session.page.getByText("Testklasse 3b", { exact: true })).toBeVisible()
      await expectNameFullyPainted(session.page, "Testklasse 3a")
      await expectNameFullyPainted(session.page, "Testklasse 3b")
      const first = await session.page.getByText("Testklasse 3a", { exact: true }).boundingBox()
      const second = await session.page.getByText("Testklasse 3b", { exact: true }).boundingBox()
      expect(first).not.toBeNull()
      expect(second).not.toBeNull()
      expect(second!.y).toBeGreaterThan(first!.y + first!.height - 1)

      await session.page.setViewportSize({ width: 599, height: 800 })
      expect(await visibleButtonLabels(session.page)).toEqual([
        "common:expand",
        "common:expand",
        "manager:quizz.moreActions",
        "manager:quizz.moreActions",
      ])
      await pageExpect(session.page.getByRole("menu")).toHaveCount(0)

      await session.page.getByRole("button", { name: "manager:quizz.moreActions" }).first().press("Enter")
      await pageExpect(session.page.getByRole("menu")).toHaveCount(1)
      await pageExpect(session.page.getByRole("menuitem", { name: "manager:classes.editClass" })).toBeVisible()
      await pageExpect(session.page.getByRole("menuitem", { name: "manager:classes.deleteClass" })).toBeVisible()
      const deactivate = session.page.getByRole("menuitem", { name: "manager:classes.deactivate" })
      await pageExpect(deactivate).toBeFocused()
      await session.page.keyboard.press("Enter")
      await pageExpect.poll(() => session.page.evaluate(() => window.__classActions)).toEqual(["1:deactivate"])
      await pageExpect(session.page.getByRole("menu")).toHaveCount(0)

      await session.page.setViewportSize({ width: 600, height: 800 })
      expect(await visibleButtonLabels(session.page)).toEqual([
        "common:expand",
        "common:expand",
        "manager:classes.activate",
        "manager:classes.deactivate",
        "manager:classes.deleteClass",
        "manager:classes.deleteClass",
        "manager:classes.editClass",
        "manager:classes.editClass",
      ])
      if (session.errors.length > 0) {
        throw new Error(session.errors.join("\n"))
      }
    } catch (error) {
      const detail = session.errors.join("\n")
      throw new Error(detail ? `${detail}\n${error}` : String(error), { cause: error })
    } finally {
      await session.close()
    }
  }, 180_000)
})

const WEB_ROOT = fileURLToPath(new URL("../../../../../../", import.meta.url))

const NARROW_HARNESS = `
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

createRoot(document.getElementById("root")).render(
  <ClassList
    classes={classes}
    selectedIds={new Set()}
    onToggleSelect={() => undefined}
    onToggleSingleAction={(id, action) => calls.push(id + ":" + action)}
    onCreateClass={() => undefined}
    onEditClass={() => undefined}
    onDeleteClass={() => undefined}
    onAddStudent={() => undefined}
    onEditStudent={() => undefined}
    onDeleteStudent={() => undefined}
  />,
)
`

declare global {
  interface Window {
    __classActions: string[]
  }
}

async function visibleButtonLabels(page: Page) {
  const labels = await page.evaluate(() =>
    [...document.querySelectorAll("button")]
      .filter((el) => {
        const style = getComputedStyle(el)
        return style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0
      })
      .map((el) => el.getAttribute("aria-label") ?? ""),
  )
  return [...labels].sort()
}

async function expectNameFullyPainted(page: Page, name: string) {
  const box = await page.getByText(name, { exact: true }).evaluate((el) => ({
    text: el.textContent,
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }))
  expect(box.text).toBe(name)
  expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1)
  expect(box.scrollHeight).toBeLessThanOrEqual(box.clientHeight + 1)
}

async function openNarrowClassList() {
  const cacheDir = mkdtempSync(join(tmpdir(), "ag11-vite-"))
  const harnessDir = mkdtempSync(join(tmpdir(), "ag11-harness-"))
  const errors: string[] = []
  let server: ViteDevServer | undefined
  let browser: Browser | undefined
  writeFileSync(join(harnessDir, "main.tsx"), NARROW_HARNESS)
  const script = `/@fs${join(harnessDir, "main.tsx")}`
  server = await createServer({
    root: WEB_ROOT,
    configFile: false,
    cacheDir,
    logLevel: "error",
    appType: "custom",
    esbuild: { jsx: "automatic" },
    optimizeDeps: {
      entries: [join(harnessDir, "main.tsx")],
      holdUntilCrawlEnd: true,
    },
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
      hmr: false,
      watch: null,
      fs: { allow: [WEB_ROOT, join(WEB_ROOT, "../common"), harnessDir] },
    },
    plugins: [
      tailwindcss(),
      {
        name: "ag11-resolve-harness",
        enforce: "pre",
        async resolveId(source, importer) {
          if (!importer?.startsWith(harnessDir)) return null
          if (source.startsWith(".") || source.startsWith("/") || source.startsWith("\0")) return null
          return this.resolve(source, join(WEB_ROOT, "src/main.tsx"), { skipSelf: true })
        },
      },
      {
        name: "ag11-narrow-page",
        configureServer(dev) {
          dev.middlewares.use((req, res, next) => {
            const path = req.url?.split("?")[0]
            if (path !== "/ag11.html") {
              next()
              return
            }
            res.setHeader("content-type", "text/html; charset=utf-8")
            res.end(
              `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/src/index.css"></head><body style="margin:0;overflow:hidden"><div id="root"></div><script type="module" src="${script}"></script></body></html>`,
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
    await browser?.close()
    await server?.close()
    rmSync(cacheDir, { recursive: true, force: true })
    rmSync(harnessDir, { recursive: true, force: true })
  }
  try {
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === "string") {
      throw new Error("vite did not listen on a tcp port")
    }
    browser = await chromium.launch({ headless: true })
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    page.on("pageerror", (error) => errors.push(error.message))
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    await page.goto(`http://127.0.0.1:${address.port}/ag11.html`, {
      waitUntil: "load",
      timeout: 120_000,
    })
    return { page, errors, close }
  } catch (error) {
    await close()
    throw error
  }
}
