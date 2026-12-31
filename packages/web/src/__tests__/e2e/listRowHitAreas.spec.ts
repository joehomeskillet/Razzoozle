// Real-browser geometry of a clickable ListRow on phones (design.md D8/D13):
// no two controls may share a hit area, also when the actions wrap below the title.
// Renders the real components and the real Tailwind build; needs no server.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts listRowHitAreas
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { Share2, Trash2 } from "lucide-react"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { build, createServer } from "vite"

import deManager from "../../locales/de/manager.json" with { type: "json" }

const WEB_ROOT = fileURLToPath(new URL("../../../", import.meta.url))

const fixture = { html: "" }

test.beforeAll(async () => {
  test.setTimeout(120_000)
  // Own cache dir: node_modules may be shared between worktrees.
  const cacheDir = mkdtempSync(join(tmpdir(), "listrow-hit-areas-"))
  const vite = await createServer({
    root: WEB_ROOT,
    configFile: false,
    cacheDir,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        "@razzoozle/web": join(WEB_ROOT, "src"),
        "@razzoozle/common": join(WEB_ROOT, "../common/src"),
      },
    },
  })

  try {
    const load = (path: string) => vite.ssrLoadModule(path)
    const { default: ListRow } = await load(
      "/src/features/manager/components/console/ListRow.tsx",
    )
    const { SearchField } = await load("/src/features/manager/components/console/SearchField.tsx")
    const { rowListClass } = await load("/src/features/manager/components/console/rowStyles.ts")
    const { default: RowSelectionControl } = await load(
      "/src/components/manager/RowSelectionControl.tsx",
    )
    const { default: css } = await load("/src/index.css?inline")

    // Same composition as the results list (ConfigResults.tsx).
    const row = (title: string) =>
      createElement(ListRow, {
        key: title,
        selection: createElement(RowSelectionControl, {
          checked: false,
          onChange: () => {},
          ariaLabel: `Auswahl: ${title}`,
        }),
        title,
        meta: "24. Dez. 2026 · 10:15 · 21 Spieler",
        onClick: () => {},
        bodyLabel: `Öffnen: ${title}`,
        actions: [
          { key: "share", icon: Share2, label: "Teilen", onClick: () => {} },
          { key: "delete", icon: Trash2, label: "Löschen", onClick: () => {} },
        ],
      })
    const rows = renderToStaticMarkup(
      createElement(
        "main",
        { className: "console-shell p-4 sm:p-6" }, // ConsoleShell.tsx insets
        createElement(SearchField, { id: "search", value: "", onChange: () => {}, placeholder: "Suche" }),
        createElement(
          "div",
          { className: rowListClass },
          row("Mathe"),
          row("Kinderquiz Tiere im Wasser und am Meer mit Bonusfragen"),
        ),
      ),
    )
    fixture.html = `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"><style>${css}</style></head><body>${rows}</body></html>`
  } finally {
    await vite.close()
    rmSync(cacheDir, { recursive: true, force: true })
  }
})

for (const width of [320, 375, 390, 440, 640]) {
  test(`controls keep separate hit areas at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await page.setContent(fixture.html)

    const edges = (element: Element) => {
      const { left, right } = element.getBoundingClientRect()
      return [left, right]
    }
    expect(await page.locator("main > div > div").first().evaluate(edges))
      .toEqual(await page.locator("#search").evaluate(edges))

    const rows = await page.evaluate(() =>
      [...document.querySelectorAll("main > div > div")].map((row) => {
        const controls = [...row.querySelectorAll("label, button")]
        const boxes = controls.map((el) => {
          const { left, top, right, bottom, width, height } = el.getBoundingClientRect()
          const inset = 1
          const corners = [
            [left + inset, top + inset],
            [right - inset, top + inset],
            [left + inset, bottom - inset],
            [right - inset, bottom - inset],
          ]
          return {
            name: el.getAttribute("aria-label") ?? el.textContent ?? "",
            left,
            top,
            right,
            bottom,
            width,
            height,
            // Rounded corners may fall through to the row, never to another control.
            stolenBy: corners
              .map(([x, y]) => document.elementFromPoint(x, y)?.closest("label, button"))
              .filter((hit) => hit && hit !== el)
              .map((hit) => hit?.getAttribute("aria-label") ?? hit?.textContent),
          }
        })
        const overlaps = boxes.flatMap((a, i) =>
          boxes
            .slice(i + 1)
            .filter(
              (b) =>
                a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
            )
            .map((b) => `${a.name} / ${b.name}`),
        )
        const title = [...row.querySelectorAll("span")].find((el) => el.className.includes("line-clamp-2"))!
        return {
          boxes,
          overlaps,
          height: row.getBoundingClientRect().height,
          titleGap: title.nextElementSibling!.getBoundingClientRect().top - title.getBoundingClientRect().bottom,
        }
      }),
    )

    expect(rows).toHaveLength(2)
    // Same height for a short and a long title, and the meta line stays at the title.
    expect(rows[0].height).toBeCloseTo(rows[1].height, 0)
    for (const { boxes, overlaps, titleGap } of rows) {
      expect(titleGap).toBeLessThanOrEqual(1)
      expect(boxes).toHaveLength(4)
      expect(overlaps).toEqual([])
      for (const box of boxes) {
        expect(box.stolenBy, box.name).toEqual([])
        expect(box.width, box.name).toBeGreaterThanOrEqual(44)
        expect(box.height, box.name).toBeGreaterThanOrEqual(44)
      }
      // Proves the wrapped case is really covered.
      const [, body, share] = boxes
      if (width <= 320) expect(share.top).toBeGreaterThanOrEqual(body.bottom)
      if (width >= 640) expect(share.top).toBeLessThan(body.bottom)
    }  })
}

// The real results page in a client bundle: hover, focus and the first tick need React.
test.describe("results page", () => {
  const FIXTURE = "https://results-list-fixture.invalid/"
  const ENTRY = "results-list-fixture"
  let js = ""
  let css = ""

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    const bundle = await build({
      root: WEB_ROOT,
      configFile: false,
      envDir: false,
      logLevel: "error",
      resolve: {
        alias: {
          "@razzoozle/web/features/game/contexts/socket-context": ENTRY,
          "@razzoozle/web": join(WEB_ROOT, "src"),
          "@razzoozle/common": join(WEB_ROOT, "../common/src"),
        },
      },
      plugins: [
        tailwindcss(),
        {
          name: ENTRY,
          enforce: "pre",
          resolveId(id) {
            if (id === ENTRY) return `\0${ENTRY}`
          },
          load(id) {
            if (id !== `\0${ENTRY}`) return
            return `
              import "@razzoozle/web/index.css"
              import { createElement as h } from "react"
              import { createRoot } from "react-dom/client"
              import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
              import ConfigResults from "@razzoozle/web/features/manager/components/configurations/ConfigResults"
              import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
              import { SelectConsoleTabProvider } from "@razzoozle/web/features/manager/contexts/select-console-tab"
              import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

              const noop = () => {}
              const socket = { connected: true, emit: noop, on: noop, off: noop }
              export const getClientId = () => "fixture"
              export const useSocket = () => ({ socket, isConnected: true })
              export const useEvent = noop

              await i18n.changeLanguage("de")
              await loadRouteTranslations("/manager/config/results")
              const results = ["Mathe", "Kinderquiz Tiere im Wasser und am Meer mit Bonusfragen", "Mathe"].map((subject, index) =>
                ({ id: String(index), subject, date: index === 2 ? "2026-12-24T14:30:00" : "2026-12-24T10:15:00", playerCount: 21 }))
              // The open result is part of the address.
              const rootRoute = createRootRoute()
              const router = createRouter({
                routeTree: rootRoute.addChildren([
                  createRoute({ getParentRoute: () => rootRoute, path: "/manager/config/$tab", component: ConfigResults }),
                ]),
                history: createMemoryHistory({ initialEntries: ["/manager/config/results"] }),
              })
              createRoot(document.getElementById("root")).render(
                h("main", { className: "console-shell flex h-svh flex-col overflow-y-auto p-4" },
                  h(ConfigProvider, { data: { quizz: [], results, submissions: [], klassenEnabled: false } },
                    h(SelectConsoleTabProvider, { onSelect: noop }, h(RouterProvider, { router })))))
            `
          },
        },
      ],
      build: {
        write: false,
        assetsInlineLimit: Infinity,
        target: ["chrome100", "ios16.0"],
        rolldownOptions: { input: ENTRY, output: { codeSplitting: false } },
      },
    })
    if (!("output" in bundle)) throw new Error("Expected a single bundle")
    for (const file of bundle.output) {
      if (file.type === "chunk") js += file.code
      else if (file.fileName.endsWith(".css")) css += String(file.source)
    }
  })

  const open = async (page: Page, width: number) => {
    await page.setViewportSize({ width, height: 768 })
    await page.route("**/*", (route) => route.request().url() === FIXTURE
      ? route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div>',
        })
      : route.abort())
    await page.goto(FIXTURE)
    await page.addStyleTag({ content: css })
    await page.addScriptTag({ type: "module", content: js })
    await expect(page.getByRole("button", { name: deManager.result.select, exact: true })).toBeVisible()
    await settle(page)
  }
  const settle = (page: Page) => page.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))))
  const token = (target: Locator, name: string) => target.evaluate((el, variable) => {
    const probe = el.appendChild(document.createElement("i"))
    probe.style.color = `var(${variable})`
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  }, name)

  test("same quiz, different times: each action and the delete question identify the run", async ({ page }) => {
    await open(page, 390)
    for (const time of ["10:15", "14:30"]) {
      const name = `Mathe · Donnerstag, 24. Dezember 2026, ${time}`
      const row = page.locator(".workspace-row").filter({ has: page.getByRole("button", { name: `Ergebnis für «${name}» öffnen` }) })
      const trigger = row.getByRole("button", { expanded: false })
      await expect(trigger).toHaveAccessibleName(`${deManager.quizz.moreActions} · ${name}`)
      await trigger.click()
      await expect(page.getByRole("menuitem", { name: `Link teilen · ${name}` })).toHaveCount(1)
      const remove = page.getByRole("menuitem", { name: `Ergebnis löschen · ${name}` })
      await remove.press("Enter")
      await expect(page.getByRole("alertdialog")).toHaveAccessibleDescription(deManager.result.deleteConfirm.replace("{{name}}", name))
      await page.keyboard.press("Escape")
      await expect(trigger).toBeFocused()
    }
  })

  test("the result actions have a single keyboard-accessible menu trigger", async ({ page }) => {
    await open(page, 1366)
    const row = page.locator(".workspace-row").first()
    await expect(row.getByRole("button")).toHaveCount(2)
    const trigger = row.getByRole("button", { expanded: false })
    const box = (await trigger.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    // The menu button matches «not pressed» as well, so the choice goes by its name.
    await row.getByRole("button", { name: /^Ergebnis für «Mathe/ }).press("ArrowRight")
    await expect(trigger).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("menuitem", { name: /Link teilen/ })).toBeFocused()
    await page.keyboard.press("ArrowDown")
    const remove = page.getByRole("menuitem", { name: /Ergebnis löschen/ })
    await expect(remove).toBeFocused()
    await expect(remove).toHaveCSS("color", await token(remove, "--status-offline-text"))
  })

  for (const width of [390, 1366]) {
    test(`the first tick leaves the first row in place at ${width}px`, async ({ page }) => {
      await open(page, width)
      // On a wide screen the details already stand beside the list.
      if (width > 960) await page.getByRole("button", { name: /^Ergebnis für «Mathe/ }).first().click()
      const picture = page.locator(".workspace-row img").first()
      const pictureBox = (await picture.boundingBox())!
      const listWidth = (await page.locator(".workspace-row").first().boundingBox())!.width
      await page.getByRole("button", { name: deManager.result.select, exact: true }).click()
      const tick = page.getByTestId("result-select-0")
      const row = tick.locator("xpath=ancestor::*[contains(concat(' ', @class, ' '), ' workspace-row ')]")
      // Choosing several keeps the rows as they are: the same picture at the same place, the same width.
      await expect(picture).toBeVisible()
      expect((await picture.boundingBox())!.x).toBe(pictureBox.x)
      expect((await row.boundingBox())!.width).toBe(listWidth)
      const title = row.getByText("Mathe", { exact: true })
      const before = { row: await row.boundingBox(), title: await title.boundingBox() }
      await tick.check()
      await settle(page)
      expect({ row: await row.boundingBox(), title: await title.boundingBox() }).toEqual(before)

      const bar = page.getByTestId("results-bulk-toolbar")
      const barBox = (await bar.boundingBox())!
      // Two lines on a phone, reserved before the first tick.
      const barHeight = width < 640 ? 92 : 44
      expect(barBox.height).toBe(barHeight)
      expect(before.row!.y - barBox.y - barBox.height).toBe(2)
      expect(before.row!.height).toBeGreaterThanOrEqual(56)
      // Nothing leaves the bar, and the ticks stand in one column.
      expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true)
      const marks = await page.locator("[data-testid^=result-select-] > span:last-child").evaluateAll((els) =>
        els.map((el) => { const { x, width, height } = el.getBoundingClientRect(); return [x, width, height] }))
      expect(marks).toHaveLength(3)
      for (const mark of marks) expect(mark).toEqual(marks[0])

      // Ice blue with an ink bar of 4px on the left edge.
      await expect(row).toHaveCSS("background-color", await row.evaluate((el) => {
        const probe = el.appendChild(document.createElement("i"))
        probe.style.backgroundColor = "var(--accent-tint)"
        const { backgroundColor } = getComputedStyle(probe)
        probe.remove()
        return backgroundColor
      }))
      expect(await row.evaluate((el) => {
        const { left, width: size, backgroundColor } = getComputedStyle(el, "::before")
        return [left, size, backgroundColor]
      })).toEqual(["0px", "4px", await token(row, "--ink")])

      // Clearing moves the focus to the tick box, whose name never changes.
      const clear = bar.getByRole("button", { name: deManager.bulk.clearSelection })
      await expect(clear.locator(".lucide-x")).toHaveCSS("stroke-width", "2px")
      await clear.click()
      await expect(page.locator("#results-select-all")).toBeFocused()
      await expect(page.getByRole("toolbar")).toHaveCount(0)
      expect(await row.boundingBox()).toEqual(before.row)
      expect((await bar.boundingBox())!.height).toBe(barHeight)
    })
  }

  test("rows form one surface with a line above, between and below", async ({ page }) => {
    await open(page, 1366)
    await page.getByRole("button", { name: deManager.result.select, exact: true }).click()
    const rows = page.locator(".workspace-row")
    await expect(rows).toHaveCount(3)
    const boxes = await rows.evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().toJSON()))
    for (const [index, box] of boxes.entries()) {
      expect(box.height).toBeGreaterThanOrEqual(56)
      expect(box.height).toBe(boxes[0].height)
      if (index > 0) expect(box.top).toBe(boxes[index - 1].bottom)
    }
    const list = rows.first().locator("xpath=..")
    await expect(list).toHaveCSS("border-top-width", "1px")
    for (const row of await rows.all()) {
      await expect(row).toHaveCSS("border-radius", "0px")
      await expect(row).toHaveCSS("outline-style", "none")
      await expect(row).toHaveCSS("border-bottom-width", "1px")
    }
  })
})
