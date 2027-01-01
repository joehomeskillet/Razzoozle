import { readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { relativeLuminance } from "../../features/manager/components/console/contrast"
import deGame from "../../locales/de/game.json" with { type: "json" }
import { measure } from "./fixtures/kontrast"

const src = fileURLToPath(new URL("../../", import.meta.url))
const url = "https://phone-bounds.invalid/"
const entry = "phone-bounds-fixture"
const fixtures = readdirSync(new URL("./phone/", import.meta.url))
  .filter(file => file.endsWith(".fixture.tsx"))
  .map(file => file.replace(/\.fixture\.tsx$/, ""))
const viewports = [
  { width: 360, height: 640, dpr: 2 },
  { width: 375, height: 667, dpr: 2 },
  { width: 390, height: 844, dpr: 3 },
  { width: 440, height: 956, dpr: 3 },
]
const runs = ["de", "fr", "long", "motion"] as const
const languages = ["de", "en", "es", "fr", "it", "zh"] as const
const assets = new Map<string, { body: string | Buffer; contentType: string }>()
let script: string
let stylesheet: string

test.beforeAll(async () => {
  test.setTimeout(120_000)
  const bundle = await build({
    root: join(src, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: { "@razzoozle/web": src, "@razzoozle/common": join(src, "../../common/src") },
    },
    oxc: { jsx: { runtime: "automatic" } },
    plugins: [
      tailwindcss(),
      {
        name: entry,
        resolveId: id => id === entry ? "\0" + id : undefined,
        load: id => id === "\0" + entry ? `
          import "@fontsource-variable/rubik/wght.css"
          import "/src/index.css"
          import { createElement } from "react"
          import { createRoot } from "react-dom/client"
          import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from "@tanstack/react-router"
          import { useThemeStore } from "@razzoozle/web/features/theme/store"

          const fixtures = import.meta.glob("/src/__tests__/e2e/phone/*.fixture.tsx", { eager: true, import: "boards" })
          const fixture = new URL(location.href).searchParams.get("fixture")
          const boards = fixtures[\`/src/__tests__/e2e/phone/\${fixture}.fixture.tsx\`]
          const root = createRoot(document.getElementById("phone-fixture"))
          // The boards ask the router where they are.
          const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory({ initialEntries: ["/party/game"] }) })
          window.boardNames = Object.keys(boards)
          window.renderBoard = (name, theme) => {
            if (theme) useThemeStore.setState(state => ({ theme: { ...state.theme, ...theme } }))
            root.render(createElement(RouterContextProvider, { router }, createElement(boards[name], { key: name })))
          }
        ` : undefined,
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: 0,
      target: ["chrome100", "safari16"],
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected one fixture bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk" && file.isEntry) {
      script = file.fileName
      assets.set(file.fileName, { body: file.code, contentType: "text/javascript" })
    } else if (file.type === "asset" && file.fileName.endsWith(".css")) {
      stylesheet = file.fileName
      assets.set(file.fileName, { body: String(file.source), contentType: "text/css" })
    } else if (file.type === "asset" && file.fileName.endsWith(".woff2")) {
      assets.set(file.fileName, { body: Buffer.from(file.source), contentType: "font/woff2" })
    } else if (file.type === "asset" && file.fileName.endsWith(".svg")) {
      assets.set(file.fileName, { body: Buffer.from(file.source), contentType: "image/svg+xml" })
    }
  }
})

type FixturePage = Window & { boardNames: string[]; renderBoard: (name: string, theme?: object) => void }

/** Serves one fixture page. `font` holds Rubik back, `css` can change the built styles. */
async function serve(
  page: Page, run: typeof runs[number] | typeof languages[number], font: () => Promise<unknown> = async () => {}, css = (text: string) => text,
) {
  const lang = languages.find(language => language === run) ?? "de"
  await page.route("**/*", async route => {
    const request = new URL(route.request().url())
    if (request.origin !== new URL(url).origin) return route.abort()
    const asset = assets.get(request.pathname.slice(1))
    if (asset) {
      if (asset.contentType === "font/woff2") await font()
      await route.fulfill(asset.contentType === "text/css" ? { ...asset, body: css(String(asset.body)) } : asset)
    } else if (request.pathname === "/") {
      await route.fulfill({ contentType: "text/html", body: `
        <!doctype html><html lang="${lang}" data-phone-run="${run}">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/${stylesheet}">
        ${run === "long" ? "<style>html { font-size: 32px }</style>" : ""}
        <body class="bg-surface font-display"><main id="phone-fixture"></main>
        <script type="module" src="/${script}"></script></body></html>
      ` })
    } else {
      await route.abort()
    }
  })
}

async function readBoard(page: Page) {
  return page.locator("#phone-fixture").evaluate(root => {
    // Fixtures can mark the actual board and its action bar inside a larger frame.
    // An open question to leave the game stands in front of everything, outside the frame.
    const board = document.querySelector('[role="alertdialog"] [data-phone-board]') ?? root.querySelector("[data-phone-board]") ?? root
    const bounds = board.getBoundingClientRect()
    const issues: string[] = []
    const colors = []
    const slop = 1
    const range = document.createRange()
    const inside = (start: number, end: number, min: number, max: number) =>
      start >= min - slop && end <= max + slop
    const visible = (element: Element) =>
      element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible" &&
      !element.closest(".sr-only")
    const rgba = (color: string) => {
      const [r, g, b, a = 1] = color.match(/[\d.]+/g)?.map(Number) ?? []
      if (!/^rgba?\(/.test(color)) throw new Error(`Unsupported contrast color: ${color}`)
      return { r, g, b, a }
    }
    const over = (front: ReturnType<typeof rgba>, back: ReturnType<typeof rgba>) => ({
      r: front.r * front.a + back.r * (1 - front.a),
      g: front.g * front.a + back.g * (1 - front.a),
      b: front.b * front.a + back.b * (1 - front.a),
      a: 1,
    })
    const sourceOver = (front: ReturnType<typeof rgba>, back: ReturnType<typeof rgba>) => {
      const a = front.a + back.a * (1 - front.a)
      if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 }
      return {
        r: (front.r * front.a + back.r * back.a * (1 - front.a)) / a,
        g: (front.g * front.a + back.g * back.a * (1 - front.a)) / a,
        b: (front.b * front.a + back.b * back.a * (1 - front.a)) / a,
        a,
      }
    }

    if (document.documentElement.scrollWidth > innerWidth + slop) issues.push("page scrolls horizontally")
    for (const bar of board.querySelectorAll('[data-testid="bar"], [data-phone-bar]')) {
      // Steps aside for the lost connection, together with the fields.
      if ((bar as HTMLElement).hidden) continue
      const rect = bar.getBoundingClientRect()
      if (!visible(bar) ||
          !inside(rect.left, rect.right, Math.max(0, bounds.left), Math.min(innerWidth, bounds.right)) ||
          !inside(rect.top, rect.bottom, Math.max(0, bounds.top), Math.min(innerHeight, bounds.bottom))) {
        issues.push("bar outside the viewport or board")
      }
    }
    for (const element of [board, ...board.querySelectorAll("*")]) {
      if (!visible(element)) continue
      const css = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      if (element.clientWidth > 0 && element.scrollWidth > element.clientWidth + slop &&
          /^(auto|scroll)$/.test(css.overflowX)) issues.push(`horizontal scroller: ${element.tagName}`)
      if (element.matches("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=slider]") &&
          (rect.width < 44 || rect.height < 44)) issues.push(`small tap target: ${element.textContent?.trim()}`)
      for (const node of element.childNodes) {
        const text = node.nodeType === Node.TEXT_NODE ? node.textContent?.trim() : undefined
        if (!text) continue
        range.selectNodeContents(node)
        const lines = [...range.getClientRects()].filter(line => line.width > 0)
        if (!lines.length) continue
        if (parseFloat(css.fontSize) < 16) issues.push(`small type: ${text}`)
        if (lines.some(line => !inside(line.left, line.right, bounds.left, bounds.right))) {
          issues.push(`text outside board: ${text}`)
        }

        // Track where each full line can appear after scrolling its ancestors.
        const vertical = lines.map(line => ({ earliest: line.top, latest: line.top, height: line.height }))
        const layers: { background: ReturnType<typeof rgba>; opacity: number }[] = []
        for (let parent: Element | null = element; parent; parent = parent.parentElement) {
          const style = getComputedStyle(parent)
          // Dimming that WCAG does not count: inactive controls, and a fade still on its way in.
          const exempt = parent.matches(":disabled") || parent.getAnimations().some(animation => {
            const effect = animation.effect as KeyframeEffect
            return animation.playState === "running" && effect.getComputedTiming().iterations !== Infinity &&
              effect.getKeyframes().some(frame => "opacity" in frame)
          })
          const opacity = exempt ? 1 : parseFloat(style.opacity)
          layers.push({ background: rgba(style.backgroundColor), opacity: Number.isFinite(opacity) ? opacity : 1 })
          const box = parent.getBoundingClientRect()
          const top = box.top + parent.clientTop
          const left = box.left + parent.clientLeft
          const clippedHorizontally = style.overflowX !== "visible" &&
            lines.some(line => !inside(line.left, line.right, left, left + parent.clientWidth))
          const clipsY = style.overflowY !== "visible"
          const scrolls = /^(auto|scroll)$/.test(style.overflowY)
          const scrollUp = scrolls ? parent.scrollTop : 0
          const scrollDown = scrolls ? parent.scrollHeight - parent.clientHeight - scrollUp : 0
          const clipTop = clipsY ? top : bounds.top
          const clipBottom = clipsY ? top + parent.clientHeight : bounds.bottom
          const clippedVertically = (clipsY || parent === board) && vertical.some(line => {
            line.earliest = Math.max(line.earliest - scrollDown, clipTop - slop)
            line.latest = Math.min(line.latest + scrollUp, clipBottom - line.height + slop)
            return line.earliest > line.latest
          })
          // A flat box, html or body still clips when its overflow hides the line.
          const rootOrFlat = parent === document.documentElement || parent === document.body || !parent.clientHeight
          if (rootOrFlat && !clippedHorizontally && !clippedVertically) continue
          if (clippedHorizontally || clippedVertically) {
            issues.push(`clipped text: ${text}`)
            break
          }
        }
        const paint = (content: ReturnType<typeof rgba>) => {
          let front = content
          for (const layer of layers) {
            const local = sourceOver(front, layer.background)
            front = { r: local.r, g: local.g, b: local.b, a: local.a * layer.opacity }
          }
          return over(front, { r: 255, g: 255, b: 255, a: 1 })
        }
        const background = paint({ r: 0, g: 0, b: 0, a: 0 })
        colors.push({ text, foreground: paint(rgba(css.color)), background })
      }
    }
    if (!colors.length) issues.push("board has no visible text")
    return { issues, colors }
  })
}

const contrastOf = (
  foreground: { r: number; g: number; b: number },
  background: { r: number; g: number; b: number },
) => {
  const light = relativeLuminance(foreground) + 0.05
  const dark = relativeLuminance(background) + 0.05
  return Math.max(light / dark, dark / light)
}

async function checkBoard(page: Page, stage: string, expectedIssues: string[] = []) {
  const { issues, colors } = await readBoard(page)

  expect.soft(issues, stage).toEqual(expectedIssues)
  for (const { text, foreground, background } of colors) {
    expect.soft(contrastOf(foreground, background), `${stage}: ${text}`).toBeGreaterThanOrEqual(4.5)
  }
}

const ink = "color:rgb(0,0,0);background-color:rgb(255,255,255);font-size:16px;margin:0"

test("timed phone questions have one square time bar in the header", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await serve(page, "de")
  for (const [fixture, board] of [["choice", "short"], ["steps", "blankFirst"], ["pin", "pin"]] as const) {
    await page.goto(`${url}?fixture=${fixture}`)
    await page.evaluate(name => (window as unknown as FixturePage).renderBoard(name), board)
    await expect(page.getByRole("timer")).toHaveCount(1)
    await expect(page.locator("header").getByRole("timer")).toBeVisible()
    await expect(page.getByTestId("time-bar-track")).toHaveCSS("border-radius", "0px")
    await expect(page.getByTestId("time-bar-fill")).toHaveCSS("border-radius", "0px")
  }
})

test("flat ancestors and the document are skipped only when they do not clip", async ({ page }) => {
  await page.setContent(`<!doctype html><html><body style="margin:0">
    <main id="phone-fixture"><div data-phone-board style="width:320px;height:200px">
      <p style="${ink}">Free</p>
      <div style="height:0;overflow:hidden"><p style="${ink}">Cut</p></div>
      <div style="height:0;overflow:visible"><p style="${ink}">Flat</p></div>
    </div></main>
  </body></html>`)
  const open = await readBoard(page)
  expect(open.issues.filter(issue => issue.startsWith("clipped text:"))).toEqual(["clipped text: Cut"])

  await page.setContent(`<!doctype html>
    <html style="margin:0;height:24px;overflow:hidden"><body style="margin:0;height:24px;overflow:hidden">
    <main id="phone-fixture"><div data-phone-board style="width:320px">
      <p style="${ink};margin-top:80px">Below</p>
    </div></main>
  </body></html>`)
  const closed = await readBoard(page)
  expect(closed.issues).toContain("clipped text: Below")
})

test("contrast includes the opacity of the whole element chain", async ({ page }) => {
  await page.setContent(`<!doctype html><html><body style="margin:0">
    <main id="phone-fixture"><div data-phone-board style="width:320px;background-color:rgb(255,255,255)">
      <p style="margin:0;font-size:16px;color:rgb(0,0,0);opacity:0.2">Faint</p>
      <div style="opacity:0.25"><p style="${ink}">Veil</p></div>
      <p style="${ink}">Solid</p>
      <style>@keyframes fade { from { opacity: 0 } to { opacity: 1 } }</style>
      <div style="animation:fade 60s linear"><p style="${ink}">Arriving</p></div>
      <button disabled style="opacity:0.2;${ink}">Inactive</button>
    </div></main>
  </body></html>`)
  const { colors } = await readBoard(page)
  const ratio = (text: string) => {
    const sample = colors.find(color => color.text === text)
    expect(sample, text).toBeTruthy()
    return contrastOf(sample!.foreground, sample!.background)
  }
  expect(ratio("Faint")).toBeLessThan(4.5)
  expect(ratio("Veil")).toBeLessThan(4.5)
  expect(ratio("Solid")).toBeGreaterThanOrEqual(4.5)
  // An entrance fade is measured as it ends; WCAG exempts inactive controls.
  expect(ratio("Arriving")).toBeGreaterThanOrEqual(4.5)
  expect(ratio("Inactive")).toBeGreaterThanOrEqual(4.5)
})

fixtures.forEach(fixture => {
  const shots = ["result", "study", "lobby", "solo"].includes(fixture)
  const sizes = shots || fixture === "worlds" ? [...viewports, { width: 844, height: 390, dpr: 2 }] : viewports
  sizes.forEach(({ width, height, dpr }) => {
    test.describe(`${fixture} ${width}×${height}`, () => {
      test.use({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true })

      runs.forEach(run => {
        test(run, async ({ page }, testInfo) => {
          await page.emulateMedia({ reducedMotion: run === "motion" ? "no-preference" : "reduce" })
          let revealRubik = () => {}
          let fallbackChecked: Promise<void>
          const holdRubik = () => {
            fallbackChecked = new Promise<void>(resolve => { revealRubik = resolve })
          }
          holdRubik()
          await serve(page, run, () => fallbackChecked)
          await page.goto(`${url}?fixture=${fixture}`, { waitUntil: "domcontentloaded" })
          const boards = await page.evaluate(() => (window as unknown as FixturePage).boardNames)
          expect(boards.length).toBeGreaterThan(0)
          // Every board loads the page anew and, with motion, waits a second.
          test.setTimeout(30_000 + boards.length * 2_000)
          for (const [index, name] of boards.entries()) {
            // Each board gets its own fallback-font pass, including later boards in one file.
            if (index > 0) {
              holdRubik()
              await page.reload({ waitUntil: "domcontentloaded" })
            }
            const rubikLoaded = () => page.evaluate(() =>
              [...document.fonts].some(face => face.family.replaceAll('"', "") === "Rubik Variable" && face.status === "loaded"),
            )
            try {
              await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
              await expect(page.locator("#phone-fixture > *").first()).toBeVisible()
              if (fixture === "worlds") await expect(page.locator("[data-phone-board]")).toBeVisible()
              if (fixture === "study") {
                await expect(page.getByTestId(name === "25-locked" ? "study-error" : "study-question")).toBeVisible()
              }
              expect(await rubikLoaded()).toBe(false)
              await checkBoard(page, `${name}, fallback`)
            } finally {
              revealRubik()
            }
            await page.evaluate(() => document.fonts.ready)
            expect(await rubikLoaded()).toBe(true)
            if (run === "motion") {
              await page.waitForTimeout(1000)
              if (fixture === "fit") {
                expect(await page.getByTestId("fit-motion").evaluate(el =>
                  el.getAnimations().some(animation => animation.playState === "running"),
                )).toBe(true)
              }
            }
            await checkBoard(page, `${name}, Rubik`)

            if (fixture === "result" && name === "10-pin") {
              const zone = page.getByTestId("drop-pin-reveal-zone-0")
              await expect(zone).toBeVisible()
              await expect(zone).toHaveCSS("border-radius", "0px")
              await expect(zone.locator(":scope > span")).toHaveCount(1)
            }

            if (shots && (run === "de" || run === "fr") && [360, 390, 844].includes(width)) {
              await page.screenshot({ path: testInfo.outputPath(`${name}-${run}-${width}x${height}.png`), scale: "css" })
            }
            if (fixture === "worlds" && width === 844 && (run === "de" || run === "fr") &&
              (name === "77-power-vote" || name === "78-target-vote" || name === "81-confidence")) {
              for (const option of await page.locator("[data-phone-board] button").all()) {
                await expect(option).toBeInViewport({ ratio: 1 })
              }
            }

            if (fixture === "worlds" && process.env.PHONE_SHOTS_DIR &&
              (run === "de" || run === "fr") && [360, 390, 844].includes(width)) {
              await page.screenshot({ path: join(process.env.PHONE_SHOTS_DIR, `${name}-${width}x${height}-${run}.png`) })
            }

            if (fixture === "fit" && run === "long") {
              const heading = page.getByRole("heading", { name: "W".repeat(40) })
              await expect(heading).toBeVisible()
              expect(await heading.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(34)
              const score = page.locator("[data-phone-board] p")
              await expect(score).toContainText(/1[’']234[’']567/)
              await test.step("accept reachable text and reject clipped text", async () => {
                const scroller = page.getByTestId("fit-scroll")
                await expect(score).not.toBeInViewport()
                await score.scrollIntoViewIfNeeded()
                await expect(score).toBeInViewport({ ratio: 1 })
                await checkBoard(page, "fit, scrolled")
                await scroller.evaluate(el => {
                  el.scrollTop = 0
                  el.style.overflowY = "hidden"
                })
                await checkBoard(page, "fit, clipped", [`clipped text: ${await score.innerText()}`])
              })
            }
            if (fixture === "fit" && run === "de") {
              const heading = page.getByRole("heading", { name: "Alexander Zimmermann" })
              await expect(heading).toBeVisible()
              const fontSize = () => heading.evaluate(el => parseFloat(getComputedStyle(el).fontSize))
              const before = await fontSize()
              const area = page.getByTestId("fit-area")
              await area.evaluate(el => { el.style.width = "160px" })
              await expect.poll(fontSize).toBeLessThan(before)
              await checkBoard(page, "fit, narrow parent")
              await area.evaluate(el => { el.style.removeProperty("width") })
              await expect.poll(fontSize).toBe(before)
              await test.step("refit after a padding class changes at fixed width", async () => {
                const width = await heading.evaluate(el => el.getBoundingClientRect().width)
                await page.getByTestId("bar").getByRole("button").click()
                await expect(heading).toHaveClass(/\bpx-6\b/)
                expect(await heading.evaluate(el => el.getBoundingClientRect().width)).toBe(width)
                await expect.poll(fontSize).toBeLessThan(before)
              })
            }
          }
        })
      })
    })
  })
})

test.describe("solo finish", () => {
  for (const { width, height } of [...viewports, { width: 844, height: 390 }]) {
    test(`solo_finish_keeps_every_action_in_view ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      for (const run of ["de", "fr"] as const) {
        await page.unrouteAll()
        await serve(page, run)
        await page.goto(`${url}?fixture=solo`, { waitUntil: "domcontentloaded" })
        for (const name of ["24-finish", "24-finish-few", "24-finish-unsent"]) {
          await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
          await page.evaluate(() => document.fonts.ready)
          const actions = page.locator("[data-phone-board] :is(a, button)")
          await expect(actions.first()).toBeVisible()
          for (const action of await actions.all()) {
            await expect.soft(action, `${name}, ${run}: ${await action.textContent()}`).toBeInViewport({ ratio: 1 })
          }
        }
      }
    })
  }
})

test.describe("live finish", () => {
  for (const { width, height } of [...viewports, { width: 844, height: 390 }]) {
    test(`finish_keeps_every_action_in_view ${width}×${height}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height })
      for (const run of ["de", "fr"] as const) {
        await page.unrouteAll()
        await serve(page, run)
        await page.goto(`${url}?fixture=finish`, { waitUntil: "domcontentloaded" })
        for (const board of ["finish15", "finish16", "finish19", "finish20", "finish21", "finish83", "finish84", "finish85", "finish87"]) {
          await page.evaluate(name => (window as unknown as FixturePage).renderBoard(name), board)
          await page.evaluate(() => document.fonts.ready)
          const actions = page.locator("[data-phone-board] :is(a, button)").filter({ visible: true })
          await expect(actions.first()).toBeVisible()
          // The link to suggest a question comes last. Only a small phone may have no room for it.
          if (width >= 390 || board === "finish15") {
            await expect.soft(actions.last(), `${board}, ${run}`).toHaveAttribute("href", "/submit")
          }
          await page.screenshot({ path: testInfo.outputPath(`${board}-${run}.png`), scale: "css" })
          for (const action of await actions.all()) {
            await expect.soft(action, `${board}, ${run}: ${await action.textContent()}`).toBeInViewport({ ratio: 1 })
          }
        }
      }
    })
  }
})

// Joël, 30.12.2026: the phone client stays as it is. The drawings only take free room
// and the place of the landscape, so every line stands on the same pixel as without them.
for (const { width, height } of viewports) {
  test(`notices_figures_move_no_text ${width}×${height}`, async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: "reduce" })
    for (const run of ["de", "fr"] as const) {
      await page.unrouteAll()
      await serve(page, run)
      for (const name of ["notFound", "crash", "full", "locked", "paused", "late", "kicked", "connectionLost", "connectionLostQuiet", "connectionLostLobby"]) {
        const lines = async (mode: "off" | "full") => {
          await page.goto(`${url}?fixture=notices`, { waitUntil: "domcontentloaded" })
          await page.waitForFunction(() => Boolean((window as unknown as FixturePage).boardNames))
          await page.evaluate(([board, detail]) => {
            window.dispatchEvent(new CustomEvent("figures", { detail }))
            ;(window as unknown as FixturePage).renderBoard(board!)
          }, [name, mode])
          if (name.startsWith("connection")) await expect(page.getByRole("status")).toBeVisible()
          await expect(page.locator("[data-phone-board]")).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          // FitText sizes the big word once the font is there.
          await page.waitForTimeout(300)
          return page.locator("[data-phone-board]").evaluate((board) => {
            const walker = document.createTreeWalker(board, NodeFilter.SHOW_TEXT)
            const range = document.createRange()
            const found: string[] = []
            while (walker.nextNode()) {
              range.selectNodeContents(walker.currentNode)
              for (const { x, y, width, height } of range.getClientRects()) {
                found.push(`${walker.currentNode.textContent} ${[x, y, width, height].map(Math.round).join(" ")}`)
              }
            }
            return found
          })
        }
        const before = await lines("off")
        expect(before.length, name).toBeGreaterThan(0)
        expect(await lines("full"), `${name}, ${run}`).toEqual(before)
      }
    }
  })
}

for (const { width, height } of viewports) {
  test(`notices_lost_connection_covers_the_landscape_only_with_the_cable ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await serve(page, "de")
    await page.goto(`${url}?fixture=notices`, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => Boolean((window as unknown as FixturePage).boardNames))
    await page.evaluate(() => (window as unknown as FixturePage).renderBoard("connectionLostLobby"))
    await expect(page.getByRole("status")).toBeVisible()
    const landscape = (await page.locator(".landscape").boundingBox())!
    const picture = page.getByTestId("lost-picture")
    if (height < 700) await expect(picture).toBeHidden()
    else expect(await picture.boundingBox()).toEqual(landscape)
  })
}

for (const { width, height } of viewports) {
  test(`frame_shows_the_lost_connection_in_place_of_the_fields ${width}×${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height })
    await serve(page, "de")
    await page.goto(`${url}?fixture=frame`, { waitUntil: "domcontentloaded" })
    for (const name of ["13-connection-lost", "13-connection-lost-typing"]) {
      await page.evaluate((board) => (window as unknown as FixturePage).renderBoard(board), name)
      const typing = name.endsWith("typing")
      const field = typing ? page.getByRole("textbox") : page.getByTestId("answer-btn-1")
      await expect(field).toBeVisible()
      const notice = page.getByText("Wir verbinden dich wieder.")
      await expect(notice).toBeVisible()
      await expect(page.getByTestId("question-text")).toBeInViewport({ ratio: 1 })
      await expect(page.getByText("Frage 6 von 12")).toBeVisible()
      // Hidden, not gone: a text that was begun is still in it.
      await expect(typing ? page.locator("input") : page.locator('[data-testid="answer-btn-1"]')).toHaveCount(1)
      await expect(typing ? page.locator("input") : page.locator('[data-testid="answer-btn-1"]')).toBeHidden()
      await expect(page.locator("[data-phone-bar]")).toHaveCount(typing ? 1 : 0)
      if (typing) await expect(page.locator("[data-phone-bar]")).toBeHidden()
      const end = await notice.evaluate((el) => el.closest(".phone-board-below")!.getBoundingClientRect().bottom)
      close(end, height, "the notice reaches the lower end")
      await checkBoard(page, name)
      await page.screenshot({ path: testInfo.outputPath(`${name}-${width}x${height}.png`), scale: "css" })
    }
  })
}

test.describe("jokers", () => {
  test.use({ isMobile: true, hasTouch: true })
  const rect = async (page: Page, id: string) => page.getByTestId(id).evaluate(element => {
    const { left, top, width, height } = element.getBoundingClientRect()
    return [left, top, width, height]
  })
  const answer = (page: Page, result: object) =>
    page.evaluate(result => (window as unknown as { itemResult: (result: object) => void }).itemResult(result), result)

  for (const { width, height } of viewports) {
    for (const lang of ["de", "fr"] as const) {
      test(`joker_feedback_stands_in_its_row_and_moves_nothing ${width}×${height} ${lang}`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        await serve(page, lang)
        const words = lang === "de"
          ? { have: /^Du hast \d Joker$/, used: "Zurückwerfen eingesetzt!", denied: ["Zurückwerfen hat nicht geklappt.", "Überspringen hat nicht geklappt."] }
          : { have: /^Tu as \d jokers?$/, used: "Faire descendre : utilisé !", denied: ["Faire descendre : ça n’a pas marché.", "Passer : ça n’a pas marché."] }
        for (const [name, itemId, accepted] of [
          ["80-joker-both", "push-down", true], ["80-joker-both", "push-down", false],
          ["80-joker-push", "push-down", true], ["80-joker-push", "push-down", false],
          ["80-joker-skip", "skip", false],
        ] as const) {
          const what = `${name}, ${itemId}, ${accepted}`
          await page.goto(`${url}?fixture=frame`, { waitUntil: "domcontentloaded" })
          await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
          await page.evaluate(() => document.fonts.ready.then(() => undefined))
          const row = page.getByTestId("pyramid-item-buttons")
          const sentence = row.locator("p")
          await expect(sentence, what).toHaveText(words.have)
          const place = async () => [
            ...await Promise.all([0, 1, 2, 3].map(tile => rect(page, `answer-btn-${tile}`))),
            await rect(page, "pyramid-item-buttons"), await rect(page, `pyramid-item-btn-${itemId}`),
          ]
          const before = await place()
          const line = await sentence.boundingBox()

          await page.getByTestId(`pyramid-item-btn-${itemId}`).tap()
          if (itemId === "push-down") {
            // The picker ignores a double tap.
            await page.waitForTimeout(350)
            // Sample the first frame back from the picker, before a later text fit can move the tiles again.
            const restored = await page.getByTestId("answer-btn-0").evaluateHandle(tile => ({
              firstFrame: new Promise<number[]>(resolve => {
                function measure() {
                  const { left, top, width, height } = tile.getBoundingClientRect()
                  if (width > 0) resolve([left, top, width, height])
                  else requestAnimationFrame(measure)
                }
                requestAnimationFrame(measure)
              }),
            }))
            await page.getByTestId("flb-target-option-red").tap()
            expect(await restored.evaluate(({ firstFrame }) => firstFrame), `${what}: first visible frame`).toEqual(before[0])
          }
          await expect(page.getByTestId(`pyramid-item-btn-${itemId}`), what).toBeDisabled()
          expect(await place(), `${what}: used`).toEqual(before)

          await answer(page, { accepted, itemId })
          const text = accepted ? words.used : words.denied[itemId === "skip" ? 1 : 0]
          await expect(page.getByText(text), what).toHaveCount(1)
          await expect(row.getByRole(accepted ? "status" : "alert"), what).toHaveText(text)
          expect(await sentence.boundingBox(), `${what}: line`).toEqual(line)
          expect(await place(), `${what}: told`).toEqual(before)

          await expect(page.getByText(text), what).toHaveCount(0, { timeout: 5000 })
          expect(await place(), `${what}: after`).toEqual(before)
          if (!accepted) await expect(sentence, what).toHaveText(words.have)
        }
      })
    }
  }
})

test.describe("team animals", () => {
  /** Every picture of a team with its word, and the words under one of them. */
  const animals = (page: Page) => page.evaluate(() => {
    const range = document.createRange()
    const words = [...document.querySelectorAll("[data-phone-board] *")].flatMap(element => [...element.childNodes].flatMap(node => {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim() || getComputedStyle(element).visibility === "hidden") return []
      range.selectNodeContents(node)
      return [...range.getClientRects()].map(rect => ({ text: node.textContent!, rect }))
    }))
    // Above the capitals and below the line stands nothing.
    const ink = ({ left, right, top, bottom, height }: DOMRect) => ({ left, right, top: top + height * 0.18, bottom: bottom - height * 0.1 })
    const shown = [...document.querySelectorAll<HTMLElement>("[data-phone-board] img, [data-phone-board] [aria-hidden] > svg[data-rz-character]")]
      .filter(picture => picture.checkVisibility())
    return {
      words: words.map(({ text, rect: { left, top, width } }) => [text, Math.round(left), Math.round(top), Math.round(width)]),
      pictures: shown.map(picture => {
        const { left, right, top, bottom, width, height } = picture.getBoundingClientRect()
        const board = document.querySelector("[data-phone-board]")!.getBoundingClientRect()
        return {
          width: Math.round(width), height: Math.round(height),
          loaded: picture instanceof HTMLImageElement ? picture.complete && picture.naturalWidth > 0 : true,
          inside: left >= 0 && right <= innerWidth && top >= board.top - 2 && bottom <= board.bottom + 2,
          covers: words.filter(({ rect }) => {
            const word = ink(rect)
            return word.right > left && word.left < right && word.bottom > top && word.top < bottom
          }).map(({ text }) => text),
        }
      }),
    }
  })
  async function open(page: Page, fixture: string, board: string, run: Parameters<typeof serve>[1] = "de", theme?: object) {
    await page.unrouteAll()
    await serve(page, run)
    await page.goto(`${url}?fixture=${fixture}`, { waitUntil: "domcontentloaded" })
    await page.evaluate(([name, theme]) => (window as unknown as FixturePage).renderBoard(name, theme), [board, theme] as const)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await page.waitForLoadState("networkidle")
  }
  const square = (size: number, count = 1) => Array.from({ length: count }, () => [size, size])
  const sizes = ({ pictures }: Awaited<ReturnType<typeof animals>>) => pictures.map(({ width, height }) => [width, height])

  for (const { width, height } of viewports) {
    test(`team_animals_stand_beside_the_words ${width}×${height}`, async ({ page }, testInfo) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width, height })
      const crest = height >= 700 ? [[96, 104]] : square(72)
      for (const lang of languages) {
        for (const [fixture, board, expected] of [
          ["lobby", "45-teams", square(56, 4)],
          ["lobby", "45-own", square(56, 4)],
          ["lobby", "46-team", square(48)],
          ["worlds", "75-team-standing", square(48)],
          ["worlds", "76-flower-team-standing", square(48)],
          ["finish", "finish19", [...crest, ...square(72)]],
          ["finish", "finish21", [...crest, ...square(72, 3)]],
          ["finish", "finish83", [...crest, ...square(72, 3)]],
        ] as const) {
          await open(page, fixture, board, lang)
          // «La tua squadra Lupo» reaches the head on the smallest phone: there all of them go.
          const crowded = width === 360 && lang === "it" && board === "finish21"
          await expect.poll(async () => sizes(await animals(page)), `${board}, ${lang}`).toEqual(crowded ? [] : expected)
          if (board === "45-own") {
            // The check mark has kept its place at the right, the head stands before it.
            expect(await page.getByTestId("team-check").evaluate(mark => {
              const check = mark.getBoundingClientRect()
              const button = mark.closest("button")!.getBoundingClientRect()
              const head = mark.closest("button")!.querySelector("img")!.getBoundingClientRect()
              return [check.width, check.height, button.right - check.right, Math.round(button.top + button.bottom - check.top - check.bottom), head.right <= check.left]
            })).toEqual([40, 40, 16, 0, true])
          }
          const { pictures } = await animals(page)
          expect(pictures.map(({ loaded, inside, covers }) => ({ loaded, inside, covers })), `${board}, ${lang}`)
            .toEqual(pictures.map(() => ({ loaded: true, inside: true, covers: [] })))
          await page.screenshot({ path: testInfo.outputPath(`${board}-${lang}.png`), scale: "css" })
        }
      }
    })
  }

  /** The names under each team as the child reads them, and the teams that are not in view as a whole. */
  const choice = (page: Page) => page.locator("[data-team]").evaluateAll(all => ({
    names: all.map(button => [...button.querySelectorAll<HTMLElement>(".phone-text")].filter(line => line.checkVisibility()).map(line => line.innerText).join(" | ")),
    hidden: all.filter(button => {
      const { top, bottom } = button.getBoundingClientRect()
      return top < 0 || bottom > innerHeight + 1
    }).map(button => button.getAttribute("data-team")),
  }))

  for (const { width, height } of [...viewports, { width: 390, height: 664 }]) {
    test(`every_team_of_a_full_class_is_in_view ${width}×${height}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height })
      for (const lang of languages) {
        await open(page, "lobby", "45-full", lang)
        await page.screenshot({ path: testInfo.outputPath(`45-full-${lang}.png`), scale: "css" })
        const { names, hidden } = await choice(page)
        expect(hidden, lang).toEqual([])
        if (lang === "de") expect(names).toEqual([
          "Lea Baumgartner, Sofia Schneeberger und 4 weitere", "Jonas Aeschlimann, Leon Rüegsegger und 4 weitere",
          "Noah Zimmermann, Mia Hofstetter und 3 weitere", "Emma Gerber, Matteo Brunner und 4 weitere",
        ])
        await open(page, "lobby", "45-full-own", lang)
        const own = await choice(page)
        expect(own.hidden, lang).toEqual([])
        if (lang === "de") expect(own.names[3]).toBe("Du, Emma Gerber und 5 weitere")
      }
      // Few names stand there in full, but on the smallest phone they too would push the last team out.
      await open(page, "lobby", "45-teams")
      expect(await choice(page)).toEqual({ hidden: [], names: width === 360
        ? ["Ben, Chiara und 1 weitere Person", "David, Hannah und 2 weitere", "Fabio, Nuria", "Elif, Noah und 3 weitere"]
        : ["Ben, Chiara, Tim", "David, Hannah, Sofia, Zoe", "Fabio, Nuria", "Elif, Noah, Mia, Jonas, Amadou"] })
      // All the names come back once there is room for them.
      await open(page, "lobby", "45-full")
      await page.setViewportSize({ width, height: 1600 })
      await expect.poll(async () => (await choice(page)).names[2]).toBe(
        "Noah Zimmermann, Mia Hofstetter, Luca Bernasconi, Elif Yıldırım, Nico Burkhalter")
    })
  }

  const tiles = (page: Page) => page.locator("[data-phone-board] button").evaluateAll(all => all.map(button => {
    const { top, height } = button.getBoundingClientRect()
    return [Math.round(top), Math.round(height)]
  }))

  for (const { width, height } of viewports) {
    for (const lang of languages) {
      test(`vote_pictures_stand_beside_the_words ${width}×${height} ${lang}`, async ({ page }, testInfo) => {
        test.setTimeout(120_000)
        await page.setViewportSize({ width, height })
        for (const [board, count] of [
          ["77-power-vote", 3], ["77-power-vote-rest", 3], ["78-target-vote", 3], ["78-pyramid-target", 1],
        ] as const) {
          await open(page, "worlds", board, lang, { characterMode: "off" })
          await expect(page.locator("[data-phone-board] button").first()).toBeVisible()
          const bare = await animals(page)
          const places = await tiles(page)
          expect(bare.pictures, `${board}, ${lang}`).toEqual([])
          await open(page, "worlds", board, lang)
          await expect.poll(async () => sizes(await animals(page)), `${board}, ${lang}`).toEqual(square(48, count))
          const { words, pictures } = await animals(page)
          expect(pictures.map(({ loaded, inside, covers }) => ({ loaded, inside, covers })), `${board}, ${lang}`)
            .toEqual(pictures.map(() => ({ loaded: true, inside: true, covers: [] })))
          // The picture comes on top: no word and no tile moves.
          expect(words, `${board}, ${lang}`).toEqual(bare.words)
          expect(await tiles(page), `${board}, ${lang}`).toEqual(places)
          if (board === "78-target-vote") {
            // The team that cannot be hit is grey.
            await expect(page.getByTestId("flb-target-option-green").locator("img").locator("..")).toHaveCSS("filter", "grayscale(1)")
            await expect(page.getByTestId("flb-target-option-red").locator("img").locator("..")).toHaveCSS("filter", "none")
          }
          await page.screenshot({ path: testInfo.outputPath(`${board}-${lang}.png`), scale: "css" })
        }
      })
    }
  }

  test("vote_pictures_go_in_a_low_window", async ({ page }) => {
    for (const viewport of [{ width: 375, height: 479 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport)
      for (const board of ["77-power-vote", "78-target-vote"]) {
        await open(page, "worlds", board)
        await expect(page.locator("[data-phone-board] button").first()).toBeVisible()
        expect((await animals(page)).pictures, `${board} ${viewport.height}`).toEqual([])
      }
    }
  })

  test("team_animals_go_where_a_word_needs_the_place", async ({ page }) => {
    for (const [viewport, fixture, board] of [
      // No room at all, then a score as wide as the row.
      [{ width: 375, height: 479 }, "lobby", "45-teams"], [{ width: 375, height: 479 }, "lobby", "46-team"],
      [{ width: 844, height: 390 }, "finish", "finish21"], [{ width: 375, height: 667 }, "finish", "finish20"],
    ] as const) {
      await page.setViewportSize(viewport)
      await open(page, fixture, board)
      expect((await animals(page)).pictures, `${board} ${viewport.height}`).toEqual([])
    }
    // Large type counts like a small window.
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, "lobby", "45-teams", "long")
    expect((await animals(page)).pictures).toEqual([])
  })

  test("team_words_stay_when_an_animal_does_not_load", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    for (const [fixture, board] of [["lobby", "45-teams"], ["lobby", "46-team"], ["finish", "finish21"], ["worlds", "75-team-standing"]] as const) {
      await open(page, fixture, board)
      const before = await animals(page)
      expect(before.pictures.length).toBeGreaterThan(0)
      const drawings = [...assets].filter(([name]) => name.endsWith(".svg"))
      for (const [name] of drawings) assets.delete(name)
      await open(page, fixture, board)
      const after = await animals(page)
      for (const [name, file] of drawings) assets.set(name, file)
      // The crest is part of the script.
      expect(after.pictures).toHaveLength(board === "finish21" ? 1 : 0)
      expect(after.words, board).toEqual(before.words)
    }
  })

  /** Place, size, type and colour of everything on the screen but the animals. */
  const layout = (page: Page) => page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const range = document.createRange()
    const place = ({ x, y, width, height }: DOMRect) => [x, y, width, height].map(value => Math.round(value * 100) / 100).join(" ")
    return [...document.querySelectorAll("#phone-fixture *")].filter(element => !element.closest("[data-emblem]")).map(element => {
      const { fontSize, fontWeight, color, backgroundColor, visibility } = getComputedStyle(element)
      const words = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => {
        range.selectNodeContents(node)
        return [node.textContent, ...[...range.getClientRects()].map(place)].join(" | ")
      })
      return [element.tagName, place(element.getBoundingClientRect()), fontSize, fontWeight, color, backgroundColor, visibility, ...words].join("; ")
    })
  })

  // The phone client is frozen: an animal comes on top, nothing that was there moves, shrinks or changes its colour.
  for (const { width, height } of [{ width: 320, height: 568 }, ...viewports, { width: 360, height: 800 }, { width: 844, height: 390 }]) {
    test(`team_boards_are_the_same_with_and_without_animals ${width}×${height}`, async ({ page }) => {
      test.setTimeout(180_000)
      await page.setViewportSize({ width, height })
      for (const lang of languages) {
        for (const [fixture, names] of [
          ["lobby", ["45-teams", "45-own", "45-refused", "46-team"]],
          ["worlds", ["75-team-standing", "76-flower-team-standing"]],
          ["finish", ["finish19", "finish20", "finish21", "finish83"]],
        ] as const) {
          await open(page, fixture, names[0], lang, { characterMode: "off" })
          for (const name of names) {
            const show = (characterMode: string) => page.evaluate(([board, theme]) =>
              (window as unknown as FixturePage).renderBoard(board, theme), [name, { characterMode }] as const)
            await show("off")
            await expect(page.locator("[data-phone-board]")).toBeVisible()
            const before = await layout(page)
            expect(before.length, name).toBeGreaterThan(10)
            expect((await animals(page)).pictures, name).toEqual([])
            await show("full")
            expect(await layout(page), `${name}, ${lang}`).toEqual(before)
          }
        }
      }
    })
  }

  test("team_crest_follows_the_theme_and_grows_once", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const shield = () => page.locator("[data-emblem=crest] svg path").evaluateAll(paths =>
      [...new Set(paths.filter(path => path.getAttribute("fill")!.startsWith("var(")).map(path => getComputedStyle(path).fill))])
    await open(page, "finish", "finish21")
    const standard = await shield()
    expect(standard).toHaveLength(3)
    expect(standard).toContain("rgb(163, 46, 46)")
    await page.evaluate(() => document.documentElement.style.setProperty("--team-red", "rgb(250, 200, 20)"))
    const own = await shield()
    expect(own).toHaveLength(3)
    expect(own).toContain("rgb(250, 200, 20)")
    expect(own.filter(color => standard.includes(color))).toEqual([])

    await page.emulateMedia({ reducedMotion: "no-preference" })
    const growing = () => page.locator("[data-emblem]").evaluateAll(all => all.map(emblem => emblem.classList.contains("phone-emblem")))
    await open(page, "finish", "finish21")
    expect(await growing()).toEqual([true, false, false, false])
    expect(await page.locator(".phone-emblem > *").evaluate(emblem => {
      const { animationName, animationDuration, animationIterationCount } = getComputedStyle(emblem)
      return [animationName, animationDuration, animationIterationCount]
    })).toEqual(["phone-emblem", "0.2s", "1"])
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page, "finish", "finish21")
    expect(await growing()).toEqual([false, false, false, false])
  })
})

test.describe("result motion", () => {
  test("result_drops_the_waiting_sheet_and_counts_to_the_score", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.clock.install()
    await serve(page, "motion")
    await page.goto(`${url}?fixture=result`, { waitUntil: "domcontentloaded" })
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500))
    await page.evaluate(() => (window as unknown as FixturePage).renderBoard("02-correct"))
    const score = page.getByTestId("phone-result-points").locator(":scope > span")
    const number = () => score.evaluate(el => Number(el.firstChild?.textContent))
    const sheet = page.getByTestId("phone-result-wait")
    await expect(score).toBeVisible()
    expect(await number()).toBe(0)
    expect(await sheet.evaluate(el => el.getAnimations().map(animation => animation.effect?.getTiming().duration))).toEqual([280])
    await page.clock.runFor(300)
    expect(await number()).toBeGreaterThan(0)
    expect(await number()).toBeLessThan(977)
    await page.clock.runFor(320)
    expect(await number()).toBe(977)
    await expect(page.getByRole("status")).toHaveText("Richtig, plus 977 Punkte.")

    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.reload({ waitUntil: "domcontentloaded" })
    await page.evaluate(() => (window as unknown as FixturePage).renderBoard("02-correct"))
    await expect(score).toBeVisible()
    expect(await number()).toBe(977)
    await expect(sheet).toHaveCount(0)
  })
})

for (const { width, height, dpr } of viewports.slice(1)) {
  test.describe(`phone sticker ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true })

    test("wraps the name and title inside the capture", async ({ page }) => {
      await serve(page, "de")
      await page.goto(`${url}?fixture=finish`, { waitUntil: "domcontentloaded" })
      await page.evaluate(() => (window as unknown as FixturePage).renderBoard("finish-sticker"))
      const sticker = page.locator("#trophy-sticker-capture")
      await expect(sticker).toBeAttached()
      await page.evaluate(() => document.fonts.ready)
      for (const value of ["Maximilian Alexander", "Die erstaunliche Geografie der Schweizer Seen und Berge"]) {
        const lines = await sticker.getByText(value).evaluate(el => {
          const card = el.parentElement!.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(el)
          return Array.from(range.getClientRects(), line =>
            line.left >= card.left && line.right <= card.right && line.top >= card.top && line.bottom <= card.bottom)
        })
        expect(lines.length, value).toBeGreaterThan(1)
        expect(lines, value).not.toContain(false)
      }
    })
  })
}

/** The styles as a browser without dvh (Chrome 100) applies them. */
const withoutDvh = (css: string) => css
  .replace(/(?<=[{;])[\w-]+:[^;{}]*\d[dls]v[hw][^;{}]*;?/g, "")
  .replace(/@supports not \(height:\s*100dvh\)/g, "@media all")

async function openBoard(page: Page, name: string, css?: (text: string) => string) {
  await serve(page, "de", undefined, css)
  await page.goto(`${url}?fixture=board`, { waitUntil: "domcontentloaded" })
  await showBoard(page, name)
}

async function showBoard(page: Page, name: string) {
  await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
  await expect(page.getByTestId("board")).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

const setVisibleHeight = (page: Page, height: number) => page.evaluate(value => {
  Object.defineProperty(window.visualViewport, "height", { configurable: true, value })
  window.visualViewport!.dispatchEvent(new Event("resize"))
}, height)

const geometry = (page: Page) => page.getByTestId("board").evaluate(board => {
  const rect = (selector: string) => {
    const box = board.querySelector(selector)?.getBoundingClientRect()
    return box && { top: box.top, bottom: box.bottom, height: box.height }
  }
  const fields = board.querySelector(".phone-board-fields")!
  return {
    band: rect(".phone-board-band")?.height ?? 0,
    above: rect(".phone-board-above")!,
    below: rect(".phone-board-below"),
    bar: rect("[data-phone-bar]"),
    end: board.getBoundingClientRect().bottom,
    rolls: fields.scrollHeight - fields.clientHeight,
    belowRolls: getComputedStyle(board.querySelector(".phone-board-below") ?? board).overflowY === "auto",
  }
})

const close = (actual: number, expected: number, what: string) =>
  expect(Math.abs(actual - expected), `${what}: ${actual}, expected ${expected}`).toBeLessThanOrEqual(1)

viewports.forEach(({ width, height, dpr }) => {
  test.describe(`pyramid ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true })
    const open = async (page: Page, fixture: string, name: string) => {
      await page.emulateMedia({ reducedMotion: "reduce" })
      await serve(page, "de")
      await page.goto(`${url}?fixture=${fixture}`, { waitUntil: "domcontentloaded" })
      await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
      await expect(page.locator("[data-phone-board]")).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
    }
    const word = (page: Page, selector: string) => page.locator(selector).evaluate(element => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      while (walker.nextNode()) {
        const node = walker.currentNode as Text
        if (!node.data.startsWith("Vie") || node.parentElement!.closest("[aria-hidden]")) continue
        const lines: string[] = []
        let top = -Infinity
        for (let i = 0; i < node.length; i++) {
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          // The first rectangle can be the hyphen on the previous line.
          const rect = [...range.getClientRects()].pop()
          if (node.data[i] !== "\u00ad" && rect && rect.top > top + 4) { lines.push(""); top = rect.top }
          lines[lines.length - 1] += node.data[i]
        }
        return { lines, size: parseFloat(getComputedStyle(node.parentElement!).fontSize) }
      }
      throw new Error("No visible lake name")
    })

    test("result keeps the lake name between shape and check", async ({ page }) => {
      await open(page, "result", "05-lake")
      const lake = await word(page, ".phone-strip")
      expect(lake.lines).toEqual(["Vierwaldstättersee"])
      expect(lake.size).toBeGreaterThanOrEqual(17)
    })

    test("two grants and a trophy use just two lines below the rank", async ({ page }) => {
      await open(page, "worlds", "79-pyramid-jokers")
      const standing = page.locator(".phone-board-below")
      await expect(standing).toContainText("Neue Trophäe")
      await expect(standing).toContainText("Neu: Überspringen 3, Zurückwerfen 2")
      await expect(standing).not.toContainText("Ihr steht auf Stufe")
      const lines = await standing.locator("p").evaluateAll(paragraphs => paragraphs.map(p =>
        Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight))))
      expect(lines).toEqual([1, 1, 1])
    })

    test("tiles fit words before breaking with a hyphen", async ({ page }) => {
      await open(page, "worlds", "80-joker-long")
      expect((await word(page, "[data-testid=answer-btn-0]")).lines).toEqual(["Vierwaldstättersee"])
      const long = await word(page, "[data-testid=answer-btn-1]")
      expect(long.size).toBe(17)
      expect(long.lines.length).toBeGreaterThan(1)
      for (const line of long.lines.slice(0, -1)) expect(line).toMatch(/\u00ad$/)
    })

    test("four long answers stay above the count and two equal buttons", async ({ page }) => {
      await open(page, "worlds", "80-joker-long")
      const items = page.getByTestId("pyramid-item-buttons")
      const label = await items.getByText("Du hast 3 Joker").boundingBox()
      const [skip, push] = await items.locator("button").evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().toJSON()))
      expect(label!.y + label!.height).toBeLessThanOrEqual(skip.top)
      close(skip.top, push.top, "buttons share a row")
      close(skip.width, push.width, "button widths")
      expect(skip.right).toBeLessThanOrEqual(push.left)
      expect(Math.min(skip.height, push.height)).toBeGreaterThanOrEqual(44)
      expect(Math.max(skip.bottom, push.bottom)).toBeLessThanOrEqual(height)
      const answers = page.locator("[data-testid^=answer-btn-]")
      await expect(answers).toHaveCount(4)
      for (const tile of await answers.all()) {
        await expect(tile).toBeInViewport({ ratio: 1 })
        const box = await tile.boundingBox()
        expect(box!.y + box!.height).toBeLessThanOrEqual(label!.y)
      }
    })
  })
})

test.describe("choice", () => {
  test.use({ isMobile: true, hasTouch: true })
  const open = async (page: Page, name: string) => {
    await serve(page, "de")
    await page.goto(`${url}?fixture=choice`, { waitUntil: "domcontentloaded" })
    await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
    await expect(page.locator("[data-phone-board]")).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
  }
  const boxes = (page: Page, selector: string) => page.locator(selector).evaluateAll(elements =>
    elements.map(element => {
      const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
      return { left, top, right, bottom, width, height }
    }))

  viewports.forEach(({ width, height }) => {
    test(`tiles_stack_when_text_needs_two_lines ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await open(page, "short")
      const pairs = await boxes(page, "[data-testid^=answer-btn-]")
      expect(new Set(pairs.map(box => Math.round(box.top))).size).toBe(2)
      expect(new Set(pairs.map(box => Math.round(box.left))).size).toBe(2)

      await open(page, "rows")
      const rows = await boxes(page, "[data-testid^=answer-btn-]")
      expect(new Set(rows.map(box => Math.round(box.top))).size).toBe(4)
      for (const row of rows) close(row.width, width, "row")
      const [board] = await boxes(page, "[data-phone-board]")
      close((await boxes(page, ".phone-board-above"))[0].bottom, board.top + board.height * 0.33, "edge")
      expect(rows.at(-1)!.bottom, "all answers in view").toBeLessThanOrEqual(height + 1)
    })

    test(`picture_leaves_the_edge_alone ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await open(page, "picture")
      const image = page.locator("[data-phone-board] img")
      const before = await image.boundingBox()
      close(before!.width, width, "picture width")
      expect(before!.height).toBeLessThanOrEqual(height * 0.4 + 1)
      expect(await image.evaluate(el => getComputedStyle(el).objectFit)).toBe("contain")
      const [board] = await boxes(page, "[data-phone-board]")
      close(before!.y + before!.height, board.top + board.height * 0.62, "picture stands on the edge")
      await image.tap()
      expect(await image.boundingBox()).toEqual(before)
    })
  })

  ;[...viewports, { width: 844, height: 390 }].forEach(({ width, height }) => {
    test(`marks_stay_beside_the_text ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      const tiles = page.locator("[data-phone-board] .phone-board-below button")
      const columns = async () => (await boxes(page, ".phone-board-below button")).map(box => Math.round(box.left))
      /** How far each mark lies over the letters of its answer. */
      const overlaps = () => tiles.evaluateAll(buttons => buttons.flatMap(button => {
        const mark = button.querySelector(":scope > :is(svg, [data-box])")?.getBoundingClientRect()
        if (!mark) return []
        const range = document.createRange()
        range.selectNodeContents(button.children[1])
        return [Math.max(0, ...[...range.getClientRects()].map(line =>
          line.bottom > mark.top && line.top < mark.bottom ? line.right - mark.left : 0))]
      }))

      await open(page, "marks")
      const before = await columns()
      // Every tile has a box, ticked or not.
      expect(await overlaps()).toEqual([0, 0, 0, 0])
      await tiles.nth(1).tap()
      await tiles.nth(0).tap()
      await expect(tiles.nth(1)).toHaveAttribute("aria-pressed", "true")
      expect(await columns()).toEqual(before)
      expect(await overlaps()).toEqual([0, 0, 0, 0])

      await open(page, "solo")
      const unanswered = await columns()
      await tiles.nth(0).tap()
      await expect(page.locator("[data-mark]")).toHaveCount(2)
      expect(await columns()).toEqual(unanswered)
      expect(await overlaps()).toEqual([0, 0])
    })
  })

  test("sound_sheet_closes_and_keeps_the_input", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, "typing")
    const input = page.getByRole("textbox")
    await input.fill("Vierwaldst")
    const button = page.getByRole("button", { name: "Ton", exact: true })
    const sheet = page.getByRole("dialog", { name: "Ton" })
    const on = (name: string) => sheet.getByRole("switch", { name }).getAttribute("aria-checked")

    await button.tap()
    for (const box of await boxes(page, "[role=dialog] button")) expect(box.height).toBeGreaterThanOrEqual(44)
    const track = sheet.getByRole("switch", { name: "Ton" }).locator("> span")
    await expect(track).toHaveCSS("border-radius", "4px")
    await expect(track.locator("span")).toHaveCSS("border-radius", "2px")
    await sheet.getByRole("switch", { name: "Ton" }).tap()
    expect([await on("Ton"), await on("Vibration")]).toEqual(["false", "true"])
    await page.keyboard.press("Escape")
    await expect(sheet).toHaveCount(0)
    await expect(button).toBeFocused()

    await button.tap()
    await expect(sheet).toBeVisible()
    await page.touchscreen.tap(195, 200)
    await expect(sheet).toHaveCount(0)
    await expect(button).toBeFocused()
    await expect(input).toHaveValue("Vierwaldst")

    await page.reload({ waitUntil: "domcontentloaded" })
    await page.evaluate(() => (window as unknown as FixturePage).renderBoard("typing"))
    await button.tap()
    expect([await on("Ton"), await on("Vibration")]).toEqual(["false", "true"])
  })
})

test.describe("board", () => {
  test.use({ isMobile: true, hasTouch: true })
  const head = 56
  const safeArea = 34

  viewports.forEach(({ width, height }) => {
    test(`board_fills_the_rest ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      const session = await page.context().newCDPSession(page)
      await session.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: safeArea } })
      await openBoard(page, "choice")
      for (const [name, edge] of [["choice", 0.62], ["right", 0.62], ["half", 0.56], ["list", 0.5]] as const) {
        await showBoard(page, name)
        const { band, above, below, bar, end, rolls } = await geometry(page)
        const top = head + band
        const rest = height - safeArea - top
        close(end, height - safeArea, `${name} ends above the safe area`)
        close(above.top, top, `${name} starts below head and band`)
        close(above.bottom, top + rest * edge, `${name} edge`)
        close(below!.top, above.bottom, `${name} fields meet`)
        close((bar ?? below!).bottom, height - safeArea, `${name} last row`)
        if (bar) close(below!.bottom, bar.top, `${name} lower field ends at the bar`)
        expect(rolls, `${name} rolls`).toBeLessThanOrEqual(1)
      }
    })
  })

  test("board_bleed_fills_the_lower_field", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await openBoard(page, "choice")
    const field = await page.locator(".phone-board-below").boundingBox()
    const tiles = await page.locator(".phone-bleed").boundingBox()
    for (const side of ["x", "y", "width", "height"] as const) close(tiles![side], field![side], side)
  })

  test("board_without_dvh", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 600 })
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS) as (...args: string[]) => boolean
      CSS.supports = (...args: string[]) => !args.join(":").includes("dvh") && supports(...args)
    })
    await openBoard(page, "choice", withoutDvh)
    await page.evaluate(() => document.documentElement.style.setProperty("--app-height", "520px"))
    expect(await page.evaluate(() => CSS.supports("height", "100dvh"))).toBe(false)
    const { bar, rolls } = await geometry(page)
    close(bar!.bottom, 520, "bar")
    expect(rolls).toBeLessThanOrEqual(1)
  })

  ;([[390, 844, 544], [360, 640, 410]] as const).forEach(([width, height, visible]) => {
    test(`board_typing_follows_the_keyboard ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await openBoard(page, "typing")
      const closed = await geometry(page)
      close(closed.above.bottom, head + (height - head) * 0.62, "edge without keyboard")
      close(closed.bar!.bottom, height, "bar without keyboard")

      await page.getByRole("textbox").focus()
      await setVisibleHeight(page, visible)
      await expect.poll(async () => Math.round((await geometry(page)).bar!.bottom)).toBe(visible)
      const open = await geometry(page)
      close(open.above.bottom, open.bar!.top, "edge on the bar")
      expect(open.rolls).toBeLessThanOrEqual(1)
      const field = await page.getByRole("textbox").boundingBox()
      const question = await page.getByRole("heading").boundingBox()
      expect(field!.y + field!.height).toBeLessThanOrEqual(open.bar!.top + 1)
      expect(question!.y).toBeGreaterThanOrEqual(head)
      await expect(page.getByRole("textbox")).toBeFocused()

      await setVisibleHeight(page, height)
      await expect.poll(async () => Math.round((await geometry(page)).bar!.bottom)).toBe(height)
      close((await geometry(page)).above.bottom, closed.above.bottom, "edge after the keyboard")
    })
  })

  test("board_typing_holds_when_the_page_was_pushed_up", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openBoard(page, "typing")
    // iOS moves the page to show the field, later it moves back without a resize.
    await page.evaluate(() => {
      document.body.style.minHeight = "1400px"
      window.scrollTo(0, 120)
    })
    await setVisibleHeight(page, 544)
    await expect.poll(async () => (await geometry(page)).bar!.bottom).toBeLessThan(600)
    await page.evaluate(() => window.scrollTo(0, 0))
    close((await geometry(page)).bar!.bottom, 544, "bar")
  })

  test("board_typing_when_the_keyboard_shrinks_the_window", async ({ page }) => {
    // Chrome before 108 on Android.
    await page.setViewportSize({ width: 390, height: 844 })
    await openBoard(page, "typing")
    await page.getByRole("textbox").focus()
    await page.setViewportSize({ width: 390, height: 544 })
    await expect.poll(async () => {
      const { above, bar } = await geometry(page)
      return Math.round(bar!.top - above.bottom)
    }).toBe(0)
    close((await geometry(page)).bar!.bottom, 544, "bar")
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(async () => Math.round((await geometry(page)).above.bottom)).toBe(Math.round(head + (844 - head) * 0.62))
  })

  test("board_typing_holds_when_the_head_changes", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openBoard(page, "typing")
    await setVisibleHeight(page, 544)
    await expect.poll(async () => Math.round((await geometry(page)).bar!.bottom)).toBe(544)
    const setHead = (height: number) => page.locator("header").evaluate((el, value) => { el.style.height = `${value}px` }, height)
    await setHead(head + 48)
    const { above, bar } = await geometry(page)
    close(above.top, head + 48, "board below the taller head")
    close(bar!.bottom, 544, "bar with the taller head")
    // A head that leaves nothing visible of the board must not break it for later.
    await setHead(600)
    await setVisibleHeight(page, 540)
    await setVisibleHeight(page, 544)
    await setHead(head)
    close((await geometry(page)).bar!.bottom, 544, "bar with the usual head")
  })

  test("board_bar_stays_above_the_fields", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 479 })
    await openBoard(page, "list")
    for (const zIndex of [10, 50]) {
      const covering = await page.getByTestId("board").evaluate((board, z) => {
        for (const el of board.querySelectorAll<HTMLElement>("h1, li")) el.style.cssText = `position: relative; z-index: ${z}`
        const bar = board.querySelector("[data-phone-bar]")!
        const { left, right, top, bottom } = bar.getBoundingClientRect()
        const hits = new Set<string | undefined>()
        for (let x = left + 2; x < right; x += 40) {
          for (let y = top + 2; y < bottom; y += 6) {
            const hit = document.elementFromPoint(x, y)
            if (!bar.contains(hit)) hits.add(hit?.tagName)
          }
        }
        return [...hits]
      }, zIndex)
      expect(covering, `z-index ${zIndex}`).toEqual([])
    }
  })

  test("board_type_yields_to_utilities", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openBoard(page, "typing")
    const type = (el: Element) => {
      const { fontSize, fontWeight, lineHeight } = getComputedStyle(el)
      return [fontSize, fontWeight, lineHeight].map(parseFloat).map(Math.round)
    }
    const question = page.getByRole("heading")
    expect(await question.evaluate(type)).toEqual([34, 600, 39])
    expect(await page.getByRole("textbox").evaluate(type)).toEqual([40, 700, 42])
    await question.evaluate(el => el.classList.add("font-extrabold", "leading-none"))
    expect(await question.evaluate(type)).toEqual([34, 800, 34])
  })

  test("board_ignores_the_keyboard_without_typing", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openBoard(page, "choice")
    await setVisibleHeight(page, 544)
    close((await geometry(page)).bar!.bottom, 844, "bar")
  })

  test("board_rolls_as_a_whole_below_480", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 479 })
    await openBoard(page, "list")
    const before = await geometry(page)
    expect(before.belowRolls).toBe(false)
    expect(before.rolls).toBeGreaterThan(100)
    close(before.bar!.bottom, 479, "bar at the start")
    await page.locator(".phone-board-fields").evaluate(el => { el.scrollTop = el.scrollHeight })
    const after = await geometry(page)
    expect(after.above.top).toBeLessThan(before.above.top - 100)
    close(after.bar!.bottom, 479, "bar at the end")
    const last = await page.getByText("12. Bern").boundingBox()
    expect(last!.y + last!.height).toBeLessThanOrEqual(after.bar!.top + 1)

    // From 480 px on only the lower field rolls, the edge stays.
    await page.setViewportSize({ width: 640, height: 640 })
    const tall = await geometry(page)
    expect(tall.belowRolls).toBe(true)
    expect(tall.rolls).toBeLessThanOrEqual(1)
    await page.locator(".phone-board-below").evaluate(el => { el.scrollTop = el.scrollHeight })
    close((await geometry(page)).above.bottom, tall.above.bottom, "edge")
    await expect(page.getByText("12. Bern")).toBeInViewport({ ratio: 1 })
  })

  test("board_keeps_the_landscape_free", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openBoard(page, "lobby")
    const reserved = () => page.evaluate(() =>
      parseFloat(document.documentElement.style.getPropertyValue("--landscape-h")))
    const height = await reserved()
    expect(height).toBeGreaterThan(100)
    const { below, end } = await geometry(page)
    close(below!.bottom, end - height, "lower field ends above the landscape")
    const painted = await page.evaluate(y =>
      document.elementsFromPoint(innerWidth / 2, y)
        .filter(el => el !== document.body && getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)")
        .map(el => el.className),
    end - height / 2)
    expect(painted).toEqual([])

    // Another board in the same scene asks the landscape to go away.
    await showBoard(page, "lobbyWithoutLandscape")
    await expect.poll(reserved).toBe(0)
  })

  test("board_keeps_its_foot_where_no_landscape_fits", async ({ page }) => {
    // iPhone 8 with the bars of Safari: too low for the picture.
    await page.setViewportSize({ width: 375, height: 553 })
    const session = await page.context().newCDPSession(page)
    await session.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: safeArea } })
    await openBoard(page, "lobby")
    const foot = () => page.locator(".phone-board-below").evaluate(el => parseFloat(getComputedStyle(el).paddingBottom))
    const reserved = () => page.evaluate(() =>
      parseFloat(document.documentElement.style.getPropertyValue("--landscape-h")))
    expect(await reserved()).toBe(0)
    const low = await geometry(page)
    close(low.below!.bottom, 553 - safeArea, "lower field ends above the safe area")
    expect(await foot()).toBe(18)
    expect(low.belowRolls).toBe(true)

    // The bars slide away and the picture has its place.
    await page.setViewportSize({ width: 375, height: 667 })
    await expect.poll(reserved).toBeGreaterThan(100)
    const tall = await geometry(page)
    close(tall.below!.bottom, tall.end - await reserved(), "lower field ends above the landscape")
    expect(await foot()).toBe(0)
  })

  test("board_focus_stays_visible", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openBoard(page, "notice")
    await page.keyboard.press("Tab")
    const button = page.getByRole("button")
    await expect(button).toBeFocused()
    // The colour of the ring fades in.
    await expect.poll(async () => {
      const colors = await button.evaluate(el =>
        [getComputedStyle(el).outlineColor, getComputedStyle(el.closest(".phone-board-below")!).backgroundColor])
      const [ring, ground] = colors.map(color => {
        const [r, g, b] = color.match(/[\d.]+/g)!.map(Number)
        return relativeLuminance({ r, g, b }) + 0.05
      })
      return Math.max(ring / ground, ground / ring)
    }).toBeGreaterThanOrEqual(3)
  })
})

for (const { width, height, dpr } of viewports) {
  test.describe(`avatar board "${deGame.avatar.title}" at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true })

    test("loads local drawings and keeps initials in place if one is offline", async ({ page }) => {
      await serve(page, "de")
      await page.route("**/rz-avatar-zoo-bee-*.svg", route => route.abort())
      const offline = page.waitForEvent("requestfailed", request => request.url().includes("rz-avatar-zoo-bee-"))
      await page.goto(`${url}?fixture=lobby`, { waitUntil: "domcontentloaded" })
      await page.evaluate(() => (window as unknown as FixturePage).renderBoard("44-avatar"))
      await offline
      await expect(page.getByRole("button", { name: "Zoo als Biene" })).toHaveText("LE")
      const bunny = page.getByRole("button", { name: "Raz als Hase" })
      await expect(bunny.locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml,/u)
      await expect.poll(() => bunny.locator("img").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      await page.evaluate(() => document.fonts.ready)
      const heading = page.getByRole("heading", { name: deGame.avatar.title })
      await expect(heading).toBeVisible()
      const before = await heading.boundingBox()
      await bunny.tap()
      await expect(bunny).toHaveAttribute("aria-pressed", "true")
      await expect(page.locator(".phone-board-above img")).toHaveAttribute("alt", "")
      expect(await heading.boundingBox()).toEqual(before)
      const { texts, findings } = await measure(page, false)
      expect(texts).toContain("LE")
      expect(findings).toEqual([])
    })
  })
}

test.describe("reading", () => {
  test.use({ isMobile: true, hasTouch: true })

  viewports.forEach(({ width, height }) => {
    test(`reading_shows_the_picture ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await serve(page, "de")
      await page.goto(`${url}?fixture=lobby`, { waitUntil: "domcontentloaded" })
      await page.evaluate(() => (window as unknown as FixturePage).renderBoard("48-picture"))
      const board = page.locator("[data-phone-board]")
      await expect(board).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const box = async (selector: string) => (await board.locator(selector).boundingBox())!
      const [fields, question, clock, image] = [
        await box(".phone-board-fields"), await box("h1"), (await page.getByTestId("time-bar-track").boundingBox())!, await box("img"),
      ]
      close(image.width, width, "picture width")
      expect(image.height).toBeGreaterThanOrEqual(height * 0.22 - 1)
      expect(image.y).toBeGreaterThanOrEqual(Math.max(question.y + question.height, clock.y + clock.height))
      close(image.y + image.height, fields.y + fields.height * 0.62, "picture stands on the edge")
      for (const text of ["Welches Tier ist hier abgebildet?", "Lies zuerst"]) {
        await expect(page.getByText(text)).toBeInViewport({ ratio: 1 })
      }
      await expect(page.locator("html")).toHaveAttribute("data-scene", "question")
    })
  })
})

test.describe("sideways", () => {
  test.use({ isMobile: true, hasTouch: true })
  const open = async (page: Page, fixture: string, name: string) => {
    await serve(page, "de")
    await page.goto(`${url}?fixture=${fixture}`, { waitUntil: "domcontentloaded" })
    await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
    await expect(page.locator("[data-phone-board]")).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
  }
  /** How many rows of tiles stand fully above the bar before anything is rolled. */
  const rowsInView = (page: Page) => page.locator("[data-phone-board]").evaluate(board => {
    const end = board.querySelector("[data-phone-bar]")?.getBoundingClientRect().top ?? innerHeight
    const bottoms = [...board.querySelectorAll(".phone-board-below button")].map(tile => tile.getBoundingClientRect().bottom)
    return new Set(bottoms.filter(bottom => bottom <= end + 1).map(Math.round)).size
  })
  const box = async (page: Page, selector: string) => (await page.locator(`[data-phone-board] ${selector}`).boundingBox())!

  ;([
    ["choice", "picture", 844, 390], ["choice", "picture", 667, 375],
    ["steps", "matchPicture", 844, 390],
    ["steps", "sentencePicture", 844, 390], ["steps", "sentencePicture", 667, 375],
  ] as const).forEach(([fixture, name, width, height]) => {
    test(`picture_stands_beside_the_question ${name} ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await open(page, fixture, name)
      expect(await rowsInView(page)).toBeGreaterThanOrEqual(2)
      const [image, question, clock, above] = [
        await box(page, "img"), await box(page, "h1"), (await page.getByTestId("time-bar-track").boundingBox())!, await box(page, ".phone-board-above"),
      ]
      expect(image.x).toBeGreaterThanOrEqual(question.x + question.width)
      expect(clock.y + clock.height).toBeLessThanOrEqual(above.y + 1)
      close(clock.x, 0, "left edge of the bar")
      close(clock.x + clock.width, width, "right edge of the bar")
      // As high as the upper field.
      close(image.y, above.y + 16, "top of the picture")
      close(image.y + image.height, above.y + above.height, "picture stands on the edge")
      expect(image.height).toBeGreaterThan(100)
    })
  })

  ;([
    ["choice", "short"], ["choice", "several"], ["typing", "sliderSet"], ["typing", "textEmpty"],
  ] as const).forEach(([fixture, name]) => {
    for (const [width, height] of [[844, 390], [667, 375]] as const) {
      test(`answers_stand_below_the_question ${name} ${width}×${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        await open(page, fixture, name)
        const question = page.locator("[data-phone-board] h1")
        await expect(question).toBeInViewport({ ratio: 1 })
        const { y, height: tall } = await box(page, "h1")
        const answers = await page.locator("[data-phone-board] :is(.phone-board-below button, input)").all()
        expect(answers.length).toBeGreaterThan(0)
        for (const answer of answers) expect((await answer.boundingBox())!.y).toBeGreaterThanOrEqual(y + tall)
        await expect(answers[0]).toBeInViewport({ ratio: 1 })
      })
    }
  })

  test("picture_stands_beside_the_question_above_a_text_field", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 })
    await open(page, "typing", "picturedText")
    const input = page.getByRole("textbox")
    for (const visible of [390, 270]) {
      if (visible < 390) await input.focus()
      await setVisibleHeight(page, visible)
      await expect.poll(async () => {
        const bar = await box(page, "[data-phone-bar]")
        return Math.round(bar.y + bar.height)
      }).toBe(visible)
      const [image, question, clock, field] = [
        await box(page, "img"), await box(page, "h1"), (await page.getByTestId("time-bar-track").boundingBox())!, await box(page, "[data-field]"),
      ]
      expect(image.x).toBeGreaterThanOrEqual(question.x + question.width)
      expect(clock.y + clock.height).toBeLessThanOrEqual(question.y + 1)
      expect(Math.max(image.y + image.height, clock.y + clock.height)).toBeLessThanOrEqual(field.y)
      expect(image.height).toBeGreaterThanOrEqual(48)
      close(field.width, 804, "field")
    }
  })

  test("picture_goes_when_two_rows_do_not_fit_beside_it", async ({ page }) => {
    const image = page.locator("[data-phone-board] img")
    await page.setViewportSize({ width: 667, height: 375 })
    await open(page, "steps", "matchPicture")
    await expect(image).toBeHidden()
    expect(await rowsInView(page)).toBe(2)
    // Upright there is room again.
    await page.setViewportSize({ width: 375, height: 667 })
    await expect(image).toBeVisible()
    await page.setViewportSize({ width: 667, height: 375 })
    await expect(image).toBeHidden()
  })
})

test.describe("steps", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 360, height: 640 } })
  const open = async (page: Page, name: string) => {
    await serve(page, "de")
    await page.goto(`${url}?fixture=steps`, { waitUntil: "domcontentloaded" })
    await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
    await expect(page.locator("[data-phone-board]")).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
  }

  test("steps_roll_beyond_six_tiles_and_start_at_the_first", async ({ page }) => {
    await open(page, "matchMany")
    const list = page.locator(".phone-board-below")
    expect(await list.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(10)
    const last = list.getByRole("button").last()
    await last.scrollIntoViewIfNeeded()
    // The end of the list can lie between two pixels.
    await expect(last).toBeInViewport({ ratio: 0.98 })
    expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThan(10)

    await last.tap()
    await expect(page.getByText("Paar 4 von 4")).toBeVisible()
    await expect(page.locator("h2")).toBeFocused()
    expect(await list.evaluate(el => el.scrollTop)).toBe(0)
  })

  test("steps_ignore_the_second_tap_of_a_double_tap", async ({ page }) => {
    await page.clock.install()
    await open(page, "match")
    // From here on time passes only on request, however long the checks take.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
    const box = (await page.locator(".phone-board-below button").last().boundingBox())!
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const tap = () => page.touchscreen.tap(point.x, point.y)
    const target = () => page.evaluate(({ x, y }) => {
      const tile = document.elementFromPoint(x, y)?.closest("button")
      return tile?.disabled ? "disabled" : tile?.dataset.testid
    }, point)

    expect(await target()).toMatch(/^slot-option-1-/)
    await tap()
    await expect(page.getByText("Paar 3 von 4")).toBeVisible()
    // The same place already holds a tile of the next step.
    expect(await target()).toMatch(/^slot-option-2-/)
    await page.clock.runFor(120)
    await tap()
    await expect(page.getByText("Paar 3 von 4")).toBeVisible()
    await page.clock.runFor(230)
    await tap()
    await expect(page.getByText("Paar 4 von 4")).toBeVisible()
  })

  /** The colours on the screen, against the tokens they should be. */
  const seen = (page: Page, selector: string) => page.locator(`[data-phone-board] ${selector}`).evaluateAll(elements => {
    const probe = document.body.appendChild(document.createElement("i"))
    const names = ["--answer-1", "--answer-2", "--answer-3", "--answer-4", "--surface", "--surface-3"].map(name => {
      probe.style.background = `var(${name})`
      return [getComputedStyle(probe).backgroundColor, name.slice(2)]
    })
    probe.remove()
    return elements.map(element => Object.fromEntries(names)[getComputedStyle(element).backgroundColor])
  })
  const tiles = ".phone-board-below button"

  test("what_can_be_tapped_is_coloured_and_never_white", async ({ page }) => {
    const four = ["answer-1", "answer-2", "answer-3", "answer-4"]
    for (const [name, colours] of [
      ["matchFirst", four],
      ["matchTwelve", [...four, ...four, ...four]],
      ["matchReview", four],
      ["blankFirst", four.slice(0, 2)],
      ["wordClassReview", [...four, "answer-1"]],
      ["orderEmpty", [...four, "answer-1"]],
      ["order", [...four, "answer-1"]],
      ["sentenceEmpty", [...four, "answer-1"]],
      ["sentenceFull", Array(5).fill("surface-3")],
      // Only what was right keeps its colour.
      ["matchMarks", ["answer-1", "surface", "answer-3", "surface"]],
      ["orderMarks", ["answer-1", "surface", "answer-3", "surface", "surface"]],
      ["sentenceMarks", ["surface", "answer-2", "surface", "answer-4", "answer-1"]],
      ["sentenceHidden", Array(5).fill("surface-3")],
    ] as const) {
      await open(page, name)
      // The first pair already has «Altdorf», so this one tile is grey, wherever the mixing put it.
      const used = name === "matchTwelve" ? await page.locator(tiles).allTextContents() : []
      if (name === "matchTwelve") expect(used.filter(text => text === "Altdorf")).toHaveLength(1)
      expect(await seen(page, tiles), name).toEqual(colours.map((colour, place) => used[place] === "Altdorf" ? "surface-3" : colour))
      await expect(page.locator("[data-hint]"), name).toHaveCount(/Marks|Hidden/.test(name) ? 0 : 1)
    }
  })

  test("places_and_rows_stand_out_from_their_ground", async ({ page }) => {
    for (const [name, selector] of [
      ["matchFirst", "[data-place]"], ["wordClassFirst", "[data-place]"], ["sentenceEmpty", "[data-place]"],
      ["blankFirst", "[data-gap]"], ["orderEmpty", "[data-place]"],
    ]) {
      await open(page, name)
      const frames = await page.locator(`[data-phone-board] ${selector}`).evaluateAll(places => places.map(place => {
        const css = getComputedStyle(place)
        const grounds = []
        for (let box: Element | null = place.parentElement; box; box = box.parentElement) grounds.push(getComputedStyle(box).backgroundColor)
        const [border, ground] = [css.borderTopColor, grounds.find(color => color !== "rgba(0, 0, 0, 0)")!]
          .map(color => color.match(/[\d.]+/g)!.map(Number))
        return { style: css.borderTopStyle, border, ground, wide: place.getBoundingClientRect().width }
      }))
      expect(frames.length, name).toBeGreaterThan(0)
      for (const { style, wide, border, ground } of frames) {
        expect(style, name).toBe("dashed")
        expect(wide, name).toBeGreaterThanOrEqual(44)
        const [light, dark] = [border, ground].map(([r, g, b]) => ({ r, g, b }))
        expect(contrastOf(light, dark), name).toBeGreaterThanOrEqual(3)
      }
    }
  })

  test("marks_of_a_sentence_cover_no_word_and_move_none", async ({ page }) => {
    const words = () => page.locator(tiles).evaluateAll(all => all.map(tile => {
      const range = document.createRange()
      range.selectNodeContents(tile.firstChild!)
      const mark = tile.querySelector("svg")?.getBoundingClientRect()
      const { left, top, right, bottom } = range.getBoundingClientRect()
      return { word: [left, top, right, bottom].map(Math.round), clear: !mark || mark.left >= right }
    }))
    await open(page, "sentenceHidden")
    const plain = await words()
    await open(page, "sentenceMarks")
    const marked = await words()
    expect(await page.locator(`${tiles} svg`).count()).toBe(5)
    expect(marked.map(({ word }) => word)).toEqual(plain.map(({ word }) => word))
    expect(marked.map(({ clear }) => clear)).toEqual(Array(5).fill(true))
  })

  test("four_tiles_stay_in_view_below_term_place_and_sentence", async ({ page }) => {
    for (const name of ["matchFirst", "match", "matchPicture", "blank", "wordClassFirst", "wordClass"]) {
      await open(page, name)
      const end = (await page.locator("[data-phone-bar]").boundingBox())!.y
      const boxes = await page.locator(tiles).evaluateAll(all => all.map(tile => tile.getBoundingClientRect().bottom))
      expect(boxes, name).toHaveLength(4)
      expect(Math.max(...boxes), name).toBeLessThanOrEqual(end + 1)
    }
  })

  test("the_reason_stands_beside_a_waiting_button", async ({ page }) => {
    for (const [name, reason] of [["order", "Noch 3 Zeilen"], ["sentence", "Noch 2 Wörter"]]) {
      await open(page, name)
      const submit = page.getByRole("button", { name: "Abgeben" })
      await expect(submit).toBeDisabled()
      const [text, button] = [(await page.getByText(reason).boundingBox())!, (await submit.boundingBox())!]
      expect(text.x + text.width).toBeLessThanOrEqual(button.x)
      expect(text.y).toBeGreaterThanOrEqual((await page.locator("[data-phone-bar]").boundingBox())!.y)
      const before = (await page.locator(tiles).first().boundingBox())!
      // The bar keeps its height when nothing is missing any more, so no tile moves.
      const left = page.locator(name === "order" ? `${tiles}[aria-pressed=false]` : `${tiles}:not([aria-disabled=true])`)
      while (await left.count()) await left.first().tap()
      await expect(submit).toBeEnabled()
      if (name === "order") expect((await page.locator(tiles).first().boundingBox())!).toEqual(before)
    }
  })

  test("steps_show_five_rows_without_rolling", async ({ page }) => {
    await open(page, "orderEmpty")
    await expect(page.getByRole("button", { name: "Sion" })).toBeInViewport({ ratio: 1 })
  })
})

test.describe("sticker and shared page", () => {
  test.use({ isMobile: true, hasTouch: true })

  async function open(page: Page, name: "sticker" | "shared", accent?: string) {
    await serve(page, "de")
    await page.goto(`${url}?fixture=sticker`, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => Boolean((window as unknown as FixturePage).boardNames))
    if (accent) await page.evaluate(value => document.documentElement.style.setProperty("--color-accent", value), accent)
    await page.evaluate(board => (window as unknown as FixturePage).renderBoard(board), name)
    await expect(page.locator("#phone-fixture > *").first()).toBeVisible()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
  }

  for (const { width, height } of viewports) {
    test(`shared_page_on_tagwerk ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await open(page, "shared")
      const seen = await page.locator("[data-phone-board]").evaluate(board => {
        const fields = board.querySelector(".phone-board-fields")!.getBoundingClientRect()
        const above = board.querySelector(".phone-board-above")!
        const probe = document.body.appendChild(document.createElement("div"))
        probe.style.background = "var(--scene-bg)"
        const scene = getComputedStyle(probe).backgroundColor
        probe.style.background = "var(--surface)"
        const surface = getComputedStyle(probe).backgroundColor
        probe.remove()
        return {
          surface,
          edge: above.getBoundingClientRect().height / fields.height,
          scene,
          grounds: [board.closest("section")!, above, board.querySelector(".phone-board-below")!]
            .map(el => getComputedStyle(el).backgroundColor),
          sizes: [...board.querySelectorAll("li")].map(el => parseFloat(getComputedStyle(el).fontSize)),
        }
      })
      expect(Math.abs(seen.edge - 0.62)).toBeLessThan(0.01)
      // The ranking stands on white, like every list of the phone boards.
      expect(seen.grounds).toEqual([seen.scene, seen.scene, seen.surface])
      expect(seen.sizes).toHaveLength(8)
      for (const size of seen.sizes) expect(size).toBeCloseTo(height < 700 ? 23 : 27, 0)
      await checkBoard(page, "shared")
    })
  }

  test("sticker_reads_variables_and_draws", async ({ page }) => {
    await page.setViewportSize({ width: 540, height: 675 })
    await open(page, "sticker", "rgb(10, 200, 90)")
    // The card on the screen, where Rubik is loaded.
    const screen = (await page.locator("#trophy-sticker-capture").screenshot()).toString("base64")
    const drawn = await page.evaluate(async shot => {
      const data = await (window as unknown as { drawSticker: () => Promise<string> }).drawSticker()
      const read = async (src: string) => {
        const image = new Image()
        image.src = src
        await image.decode()
        const canvas = document.createElement("canvas")
        canvas.width = 540
        canvas.height = 675
        const context = canvas.getContext("2d")!
        context.drawImage(image, 0, 0, 540, 675)
        return { width: image.width, height: image.height, pixels: context.getImageData(0, 0, 540, 675).data }
      }
      const [png, dom] = [await read(data), await read("data:image/png;base64," + shot)]
      let ink = 0
      let differing = 0
      for (let index = 0; index < png.pixels.length; index += 4) {
        if (png.pixels[index + 1] < 80) ink++
        if (Math.abs(png.pixels[index + 1] - dom.pixels[index + 1]) > 100) differing++
      }
      return { size: [png.width, png.height], corner: [...png.pixels.slice(0, 3)], ink, differing }
    }, screen)
    expect(drawn.size).toEqual([1080, 1350])
    expect(drawn.corner).toEqual([10, 200, 90])
    expect(drawn.ink).toBeGreaterThan(5000)
    // Another font than Rubik moves thousands of these.
    expect(drawn.differing / drawn.ink).toBeLessThan(0.08)
  })
})

