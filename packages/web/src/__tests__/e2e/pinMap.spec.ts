import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const src = fileURLToPath(new URL("../../", import.meta.url))
const ORIGIN = "https://pin-map.invalid"
const ENTRY = "pin-map-probe"
const assets = new Map<string, { body: string | Buffer; contentType: string }>()
let script = ""
let stylesheet = ""

const svgDataUrl = (w: number, h: number) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="aliceblue"/><circle cx="${Math.round(w * 0.3)}" cy="${Math.round(h * 0.5)}" r="10" fill="teal"/></svg>`,
  )}`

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
        name: ENTRY,
        resolveId: (id) => (id === ENTRY ? `\0${id}` : undefined),
        load: (id) =>
          id === `\0${ENTRY}`
            ? `
          import "@fontsource-variable/rubik/wght.css"
          import "/src/index.css"
          import { createElement, useState } from "react"
          import { createRoot } from "react-dom/client"
          import { I18nextProvider } from "react-i18next"
          import { createInstance } from "i18next"
          import de from "/src/locales/de/game.json"
          import fr from "/src/locales/fr/game.json"
          import { boards } from "/src/__tests__/e2e/phone/pin.fixture.tsx"
          import { MicroLesson } from "/src/features/game/phone/answers/MicroLesson"
          import { PinMap } from "/src/features/game/phone/answers/PinMap"
          import { PinSolution } from "/src/features/game/phone/states/solutions/PinSolution"
          import { useScene } from "/src/features/theme/scene"

          const params = new URL(location.href).searchParams
          const root = createRoot(document.getElementById("root"))

          if (params.get("mode") === "probe") {
            const lang = params.get("lang") || "de"
            const i18n = createInstance()
            void i18n.init({ lng: lang, initAsync: false, resources: { de: { game: de }, fr: { game: fr } } })
            const space = params.get("space") === "frame" ? "frame" : "image"
            const url = params.get("img") || ""
            function ProbeApp() {
              useScene("question", "phone")
              const [val, setVal] = useState(null)
              const [sent, setSent] = useState(null)
              window.__pin = () => val
              window.__submitted = () => sent
              return createElement(
                I18nextProvider,
                { i18n },
                createElement(
                  "div",
                  { className: "flex h-dvh flex-col" },
                  createElement("header", { className: "flex h-14 shrink-0 items-center bg-surface px-5 text-base text-ink" }, "Frage 6 von 12"),
                  createElement(PinMap, {
                    question: { question: "Wo?", type: "drop-pin", media: { type: "image", url }, hotspotSpace: space },
                    value: val,
                    onChange: setVal,
                    onSubmit: setSent,
                    locked: false,
                    prefix: "",
                  }),
                ),
              )
            }
            root.render(createElement(ProbeApp))
          } else if (params.get("mode") === "solution") {
            const i18n = createInstance()
            void i18n.init({ lng: "de", initAsync: false, resources: { de: { game: de } } })
            root.render(createElement(I18nextProvider, { i18n }, createElement(PinSolution, {
              imageUrl: params.get("img"),
              hotspots: [{ x: 0.4, y: 0.4, w: 0.1, h: 0.1 }],
              playerPin: { x: Number(params.get("x")), y: Number(params.get("y")) },
            })))
          } else if (params.get("mode") === "lesson") {
            const i18n = createInstance()
            void i18n.init({ lng: "de", initAsync: false, resources: { de: { game: de }, fr: { game: fr } } })
            const longText = Array.from({ length: 18 }, (_, i) => "Langer Absatz " + (i + 1) + " zum Scrollen.").join("\\n")
            function LessonProbe() {
              useScene("question", "phone")
              const [sent, setSent] = useState(0)
              window.__lessonSubmits = () => sent
              return createElement(
                I18nextProvider,
                { i18n },
                createElement(
                  "div",
                  { className: "flex h-dvh flex-col" },
                  createElement("header", { className: "flex h-14 shrink-0 items-center bg-surface px-5 text-base text-ink" }, "Frage 6 von 12"),
                  createElement(MicroLesson, {
                    question: {
                      question: "Die Bundesstadt",
                      type: "micro-lesson",
                      answers: ["Start eins\\n" + longText, "Start zwei\\n" + longText, "Start drei\\nEnde."],
                    },
                    value: null,
                    onChange: () => {},
                    onSubmit: () => setSent((c) => c + 1),
                    locked: false,
                    prefix: "",
                  }),
                ),
              )
            }
            root.render(createElement(LessonProbe))
          } else {
            window.boardNames = Object.keys(boards)
            window.renderBoard = (name) => root.render(createElement(boards[name], { key: name }))
          }
        `
            : undefined,
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: 0,
      target: ["chrome100", "safari16"],
      rolldownOptions: { input: ENTRY, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected single bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk" && file.isEntry) {
      script = file.fileName
      assets.set(file.fileName, { body: file.code, contentType: "text/javascript" })
    } else if (file.type === "asset" && file.fileName.endsWith(".css")) {
      stylesheet = file.fileName
      assets.set(file.fileName, { body: String(file.source), contentType: "text/css" })
    } else if (file.type === "asset" && file.fileName.endsWith(".woff2")) {
      assets.set(file.fileName, { body: Buffer.from(file.source), contentType: "font/woff2" })
    }
  }
})

async function serve(page: Page, lang = "de") {
  await page.route("**/*", async (route) => {
    const req = new URL(route.request().url())
    if (req.origin !== ORIGIN) return route.abort()
    const asset = assets.get(req.pathname.slice(1))
    if (asset) return route.fulfill(asset)
    if (req.pathname === "/") {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html lang="${lang}"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/${stylesheet}"><body class="bg-surface font-display"><main id="root"></main><script type="module" src="/${script}"></script></body></html>`,
      })
    }
    return route.abort()
  })
}

test("a tap on the half zoomed map lands within 0.005 in the browser", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await serve(page)
  const imgUrl = svgDataUrl(400, 300)
  await page.goto(`${ORIGIN}/?mode=probe&space=frame&img=${encodeURIComponent(imgUrl)}`)
  await expect(page.getByTestId("hotspot-image")).toBeVisible()
  await expect.poll(() =>
    page.getByTestId("hotspot-image").evaluate((el) => el.querySelector("img")?.complete && el.querySelector("img")!.naturalWidth > 0),
  ).toBe(true)

  const box = (await page.getByTestId("hotspot-image").boundingBox())!
  // Compute where (u = 0.25, v = 0.45) sits on the 4:3 image inside box, then tap there to trigger 200ms zoom.
  const firstClient = await page.getByTestId("hotspot-image").evaluate((el) => {
    const r = el.getBoundingClientRect()
    const scale = Math.min(r.width / 400, r.height / 300)
    const cw = 400 * scale
    const ch = 300 * scale
    const cx = r.left + (r.width - cw) / 2
    const cy = r.top + (r.height - ch) / 2
    return { x: cx + 0.25 * cw, y: cy + 0.45 * ch }
  })
  expect(firstClient.x).toBeGreaterThan(box.x)
  await page.mouse.click(firstClient.x, firstClient.y)

  // Wait for the 200ms CSS zoom transition, then pause it at a defined midpoint (100ms)
  // so measuring and clicking hit the exact same frozen frame even under host load.
  await expect
    .poll(() => page.getByTestId("hotspot-stage").evaluate((stage) => stage.getAnimations().length))
    .toBeGreaterThan(0)

  const mid = await page.getByTestId("hotspot-stage").evaluate((stage) => {
    const [anim] = stage.getAnimations()
    anim.pause()
    anim.currentTime = 100
    const r = stage.getBoundingClientRect()
    const parent = stage.closest("[data-testid='hotspot-image']")!.getBoundingClientRect()
    const curScale = r.width / parent.width
    const imgScale = Math.min(r.width / 400, r.height / 300)
    const cw = 400 * imgScale
    const ch = 300 * imgScale
    const cx = r.left + (r.width - cw) / 2
    const cy = r.top + (r.height - ch) / 2
    return {
      curScale,
      tapX: cx + 0.30 * cw,
      tapY: cy + 0.50 * ch,
    }
  })
  expect(mid.curScale).toBeGreaterThan(1.05)
  expect(mid.curScale).toBeLessThan(2.49)

  // The map ignores taps for 300ms after the first one. The animation stays frozen as on a slow phone.
  await page.waitForTimeout(300)
  await page.mouse.click(mid.tapX, mid.tapY)
  const pin = await page.evaluate(() => (window as unknown as { __pin: () => { x: number; y: number } | null }).__pin())
  expect(pin).not.toBeNull()
  // Image (0.30, 0.50) on a 4:3 picture maps to 16:9 frame (0.35, 0.50).
  expect(Math.abs(pin!.x - 0.35)).toBeLessThanOrEqual(0.005)
  expect(Math.abs(pin!.y - 0.50)).toBeLessThanOrEqual(0.005)
})

test("legacy frame letterbox tap keeps coordinates without zooming off-screen, and y=0 edge pin stays visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 660 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await serve(page)
  const narrowUrl = svgDataUrl(100, 500)
  await page.goto(`${ORIGIN}/?mode=probe&space=frame&img=${encodeURIComponent(narrowUrl)}`)
  await expect.poll(() =>
    page.getByTestId("hotspot-image").evaluate((el) => el.querySelector("img")?.complete && el.querySelector("img")!.naturalWidth > 0),
  ).toBe(true)

  const mapBox = (await page.getByTestId("hotspot-image").boundingBox())!
  // Tap inside the left letterbox bar (x = 10 relative to mapBox, mid-height): must keep legacy coords and stay unzoomed.
  await page.mouse.click(mapBox.x + 10, mapBox.y + mapBox.height / 2)
  const letterboxPin = await page.evaluate(() => (window as unknown as { __pin: () => { x: number; y: number } | null }).__pin())
  expect(letterboxPin).not.toBeNull()
  await expect(page.getByTestId("hotspot-submit")).toBeEnabled()
  await expect(page.getByTestId("hotspot-wholeMap")).toHaveCount(0)
  const stageRect = (await page.getByTestId("hotspot-stage").boundingBox())!
  expect(Math.abs(stageRect.width - mapBox.width)).toBeLessThanOrEqual(1)

  // Move pin to top flush edge (y = 0) via ArrowUp: pin stays visible inside mapBox and stored y === 0.
  await page.getByTestId("hotspot-image").focus()
  for (let i = 0; i < 12; i++) await page.keyboard.press("Shift+ArrowUp")
  const topPin = await page.evaluate(() => (window as unknown as { __pin: () => { x: number; y: number } | null }).__pin())
  expect(topPin!.y).toBe(0)
  const pinBox = (await page.getByTestId("hotspot-pin").boundingBox())!
  expect(pinBox.y).toBeGreaterThanOrEqual(mapBox.y - 1)
  expect(pinBox.y + pinBox.height).toBeLessThanOrEqual(mapBox.y + mapBox.height + 1)
  await expect(page.getByTestId("hotspot-pin")).toHaveAttribute("data-pin-edge", "top-left")
})

for (const [width, height, deviceScaleFactor] of [[375, 667, 2], [390, 844, 3], [440, 956, 3]]) {
  test.describe(`map reveal ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor, isMobile: true, hasTouch: true })

    test("keeps the pin visible at the edge with its tip at the submitted position", async ({ page }) => {
      await serve(page)
      for (const [x, y] of [[0.5, 0], [0, 0.5], [1, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) {
        const params = new URLSearchParams({ mode: "solution", img: svgDataUrl(640, 360), x: String(x), y: String(y) })
        await page.goto(`${ORIGIN}/?${params}`)
        const marker = page.getByTestId("drop-pin-reveal-pin")
        const { frame, tip, head } = await marker.evaluate(svg => {
          const path = svg.querySelector("path")!
          const box = path.getBBox()
          return {
            frame: svg.parentElement!.getBoundingClientRect().toJSON(),
            tip: new DOMPoint(box.x + box.width / 2, box.y + box.height).matrixTransform(path.getScreenCTM()!).toJSON(),
            head: svg.querySelector("circle")!.getBoundingClientRect().toJSON(),
          }
        })
        expect(head.top, `pin at ${x}, ${y}`).toBeGreaterThanOrEqual(frame.top)
        expect(head.left).toBeGreaterThanOrEqual(frame.left)
        expect(head.right).toBeLessThanOrEqual(frame.right)
        expect(head.bottom).toBeLessThanOrEqual(frame.bottom)
        expect(tip.x).toBeCloseTo(frame.left + x * frame.width, 0)
        expect(tip.y).toBeCloseTo(frame.top + y * frame.height, 0)
      }
    })
  })
}

test("micro-lesson under 480px scrolls back to start of new section and blocks double-tap finish", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await serve(page)
  await page.goto(`${ORIGIN}/?mode=lesson`)
  await expect(page.getByTestId("microlesson-slide-s1")).toBeVisible()

  // Scroll the whole board down under 480px height until the end of slide 1 is visible.
  const fields = page.locator(".phone-board-fields")
  await fields.evaluate((el) => { el.scrollTop = el.scrollHeight })
  const scrolledBefore = await fields.evaluate((el) => el.scrollTop)
  expect(scrolledBefore).toBeGreaterThan(50)

  // Click Weiter -> slide 2 resets scroll so "Start zwei" is visible at the top.
  await page.getByTestId("microlesson-next").click()
  await expect(page.getByTestId("microlesson-slide-s2")).toBeVisible()
  await expect(page.getByText("Merktext, 2 von 3")).toBeInViewport()
  await expect(page.getByText("Start zwei")).toBeInViewport()

  // Let the spacing after the previous "Weiter" pass, like a reader would.
  await page.waitForTimeout(450)

  // Rapid double-click on penultimate slide "Weiter" -> "Fertig" does not submit immediately.
  await page.getByTestId("microlesson-next").dblclick()
  await expect(page.getByTestId("microlesson-slide-s3")).toBeVisible()
  const submitsAfterDblClick = await page.evaluate(() => (window as unknown as { __lessonSubmits: () => number }).__lessonSubmits())
  expect(submitsAfterDblClick).toBe(0)
})

for (const lang of ["de", "fr"] as const) {
  test(`landscape 844x390 keeps zoomed pin visible inside the map and above the bar (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 })
    await page.emulateMedia({ reducedMotion: "reduce" })
    await serve(page, lang)
    await page.goto(`${ORIGIN}/`)
    await page.evaluate(() => (window as unknown as { renderBoard: (name: string) => void }).renderBoard("pinZoomed"))
    await page.evaluate(() => document.fonts.ready)

    const pin = page.getByTestId("hotspot-pin")
    const map = page.getByTestId("hotspot-image")
    const bar = page.locator("[data-phone-bar]")
    const submit = page.getByTestId("hotspot-submit")

    await expect(pin).toBeVisible()
    await expect(bar).toBeVisible()
    await expect(submit).toBeEnabled()

    const [pinRect, mapRect, barRect, docScroll] = await Promise.all([
      pin.boundingBox(),
      map.boundingBox(),
      bar.boundingBox(),
      page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        scrollTop: document.querySelector(".phone-board-fields")?.scrollTop ?? 0,
      })),
    ])

    expect(docScroll.scrollW).toBeLessThanOrEqual(docScroll.innerW + 1)
    expect(docScroll.scrollTop).toBe(0)
    expect(pinRect).not.toBeNull()
    expect(mapRect).not.toBeNull()
    expect(barRect).not.toBeNull()

    // Pin must sit completely inside the visible map area AND above the bar AND inside the 844x390 viewport.
    expect(pinRect!.x).toBeGreaterThanOrEqual(mapRect!.x)
    expect(pinRect!.x + pinRect!.width).toBeLessThanOrEqual(mapRect!.x + mapRect!.width)
    expect(pinRect!.y).toBeGreaterThanOrEqual(Math.max(0, mapRect!.y))
    expect(pinRect!.y + pinRect!.height).toBeLessThanOrEqual(Math.min(barRect!.y, 390))
  })
}

const shotsDir = process.env.PIN_SHOTS_DIR
if (shotsDir) {
  test("capture phone pin and microlesson screenshots", async ({ page }) => {
    mkdirSync(shotsDir, { recursive: true })
    await page.emulateMedia({ reducedMotion: "reduce" })
    for (const lang of ["de", "fr"] as const) {
      for (const [w, h] of [[390, 844], [360, 640], [844, 390]] as const) {
        await page.setViewportSize({ width: w, height: h })
        await serve(page, lang)
        await page.goto(`${ORIGIN}/`)
        const names = await page.evaluate(() => (window as unknown as { boardNames: string[] }).boardNames)
        for (const name of names) {
          await page.evaluate((b) => (window as unknown as { renderBoard: (x: string) => void }).renderBoard(b), name)
          await page.evaluate(() => document.fonts.ready)
          await page.waitForTimeout(50)
          await page.screenshot({ path: join(shotsDir, `${name}-${lang}-${w}x${h}.png`) })
        }
      }
    }
  })
}
