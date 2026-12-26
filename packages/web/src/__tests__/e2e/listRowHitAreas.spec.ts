// Real-browser geometry of a clickable ListRow on phones (design.md D8/D13):
// no two controls may share a hit area, also when the actions wrap below the title.
// Renders the real components and the real Tailwind build; needs no server.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts listRowHitAreas
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { BarChart3, Share2, Trash2 } from "lucide-react"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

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
        leading: createElement(BarChart3, { className: "size-5 shrink-0" }),
        title,
        meta: "24. Dez. 2026 · 10:15 · 21 Spieler",
        onClick: () => {},
        bodyLabel: `Öffnen: ${title}`,
        density: "compact",
        actions: [
          { key: "share", icon: Share2, label: "Teilen", onClick: () => {} },
          { key: "delete", icon: Trash2, label: "Löschen", onClick: () => {} },
        ],
      })
    const rows = renderToStaticMarkup(
      createElement(
        "main",
        { className: "console-shell m-2 p-4 sm:m-3 sm:p-6" }, // ConsoleShell.tsx insets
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
      if (width <= 375) expect(share.top).toBeGreaterThanOrEqual(body.bottom)
      if (width >= 640) expect(share.top).toBeLessThan(body.bottom)
    }  })
}
