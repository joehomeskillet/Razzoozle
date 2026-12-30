// Render the live game screens in a real browser with intercepted requests.
import { expect, test, type Locator, type Page } from "@playwright/test"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const e2eDir = path.dirname(fileURLToPath(import.meta.url))
const webDir = path.resolve(e2eDir, "../packages/web")
const origin = "http://localhost:4199"
const files = new Map<string, { body: string | Buffer; contentType: string }>()
const image = "/pin.svg"
const media = { type: "image", url: image }
const phones = [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 440, height: 956 }]
const question = "Find the marked region on the map"
const tallText = "Read this line before confirming the answer. ".repeat(40)
const zones = [{ x: 0.1, y: 0.2, w: 0.25, h: 0.2 }, { x: 0.6, y: 0.55, w: 0.2, h: 0.25 }]

test.beforeAll(async () => {
  test.setTimeout(300_000)
  const fromWeb = (file: string) => import(pathToFileURL(path.join(webDir, "node_modules", file)).href)
  const { build } = await fromWeb("vite/dist/node/index.js")
  const { default: tailwindcss } = await fromWeb("@tailwindcss/vite/dist/index.mjs")
  const result = await build({
    configFile: false, envFile: false, root: webDir, logLevel: "error",
    plugins: [tailwindcss()],
    define: { __APP_VERSION__: '"e2e"' },
    resolve: {
      alias: { "@razzoozle/web": path.join(webDir, "src"), "@razzoozle/common": path.resolve(webDir, "../common/src") },
      dedupe: ["react", "react-dom"],
    },
    build: {
      write: false, copyPublicDir: false, minify: false, target: ["chrome100", "ios16.0"],
      rollupOptions: { input: path.join(e2eDir, "fixtures/live-answer-harness.tsx"), output: { codeSplitting: false } },
    },
  })
  const tags: string[] = []
  for (const file of result.output) {
    const css = file.fileName.endsWith(".css")
    files.set(`/${file.fileName}`, {
      body: file.type === "chunk" ? file.code : typeof file.source === "string" ? file.source : Buffer.from(file.source),
      contentType: file.type === "chunk" ? "text/javascript" : css ? "text/css" : "application/octet-stream",
    })
    if (css) tags.push(`<link rel="stylesheet" href="/${file.fileName}">`)
    if (file.type === "chunk" && file.isEntry) tags.push(`<script type="module" src="/${file.fileName}"></script>`)
  }
  files.set("/", { contentType: "text/html", body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">${tags.join("")}<div id="root"></div>` })
  files.set(image, { contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="800"><rect width="400" height="800" fill="silver"/></svg>' })
})

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "en"))
  await page.route("**/*", route => {
    const url = new URL(route.request().url())
    const file = url.origin === origin ? files.get(url.pathname) : undefined
    return route.fulfill(file ?? { status: 404, body: "" })
  })
  await page.goto(origin)
  await page.waitForFunction(() => "showLiveStatus" in window)
})

const show = (page: Page, name: string, data: unknown, audience = "player", pyramid = false) =>
  page.evaluate(([name, data, audience, pyramid]) => {
    const harness = window as unknown as { showLiveStatus: (name: string, data: unknown, audience: string, pyramid: boolean) => Promise<void> }
    return harness.showLiveStatus(name, data, audience, pyramid)
  }, [name, data, audience, pyramid] as const)

const select = (page: Page, type: string, data = {}, audience = "player", pyramid = false) =>
  show(page, "SELECT_ANSWER", { question, time: 90, totalPlayer: 3, type, ...data }, audience, pyramid)

const emittedAnswers = (page: Page) =>
  page.evaluate(() => (window as unknown as { submitted: unknown[] }).submitted)

async function expectAboveFooter(page: Page, button: Locator) {
  await expect(button).toBeVisible()
  const buttonBox = (await button.boundingBox())!
  const footer = (await page.getByTestId("player-footer").boundingBox())!
  expect(buttonBox.y).toBeGreaterThan(0)
  expect(buttonBox.y + buttonBox.height).toBeLessThanOrEqual(footer.y)
  expect(await button.evaluate(element => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return element.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  })).toBe(true)
}

for (const size of phones) {
  test.describe(`${size.width}×${size.height}`, () => {
    test.use({ viewport: size, isMobile: true, hasTouch: true })

    test("explains bonus points before answering and practice before and after answering", async ({ page }) => {
      const bonus = page.getByText("Double points", { exact: true })
      const practice = page.getByText("Practice, no points", { exact: true })
      await select(page, "choice", { answers: ["A", "B"] })
      await expect(page.getByTestId("answer-btn-0")).toBeVisible()
      await expect(bonus).toHaveCount(0)
      await expect(practice).toHaveCount(0)

      await select(page, "slider", { min: 0, max: 10, bonus: true })
      await expect(bonus).toBeVisible()
      await select(page, "poll", { answers: ["A", "B"], bonus: true })
      await expect(page.getByTestId("answer-btn-0")).toBeVisible()
      await expect(bonus).toHaveCount(0)
      await select(page, "mathematik", { bonus: true, practice: true })
      await expect(practice).toBeVisible()
      await expect(bonus).toHaveCount(0)

      await show(page, "SHOW_RESULT", {
        correct: true, message: "game:correct", points: 0, myPoints: 42, rank: 1, aheadOfMe: null, practice: true,
      })
      const result = page.getByTestId("answer-result")
      await expect(result.getByRole("heading", { name: "Nice!" })).toBeVisible()
      await expect(result.getByText("Practice, no points", { exact: true })).toBeVisible()
      await expect(page.getByTestId("player-footer").getByText("42", { exact: true })).toBeVisible()
    })

    test("places a pin on the only picture and submits from above the footer", async ({ page }) => {
      await select(page, "drop-pin", { media, hotspotSpace: "image" })
      const widget = page.getByTestId("hotspot-image")
      await expect(page.locator(`img[src="${image}"]`)).toHaveCount(1)
      const submit = page.getByTestId("hotspot-submit")
      await expectAboveFooter(page, submit)
      await expect(widget).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId("hotspot-moveLeft")).toBeEnabled()
      await widget.tap()
      await expect(page.getByTestId("hotspot-pin")).toBeVisible()
      await submit.tap()
      await expect.poll(() => emittedAnswers(page)).toEqual([
        expect.objectContaining({ data: expect.objectContaining({ answerText: expect.any(String) }) }),
      ])
    })

    test("keeps lesson navigation above the footer with long content", async ({ page }) => {
      await select(page, "micro-lesson", { answers: [tallText, "Last slide"] })
      const next = page.getByTestId("microlesson-next")
      const prev = page.getByTestId("microlesson-prev")
      await expect(prev).toBeDisabled()
      await expectAboveFooter(page, next)
      await next.tap()
      await expect(page.getByText("Last slide", { exact: true })).toBeVisible()
      expect(await emittedAnswers(page)).toHaveLength(0)
      await expectAboveFooter(page, prev)
      await expectAboveFooter(page, next)
      await prev.tap()
      await expect(prev).toBeDisabled()
      await next.tap()
      await expect(next).toHaveText("Finish study note")
      // A second tap within 400 ms does not submit.
      await next.tap()
      expect(await emittedAnswers(page)).toHaveLength(0)
      await page.waitForTimeout(450)
      await next.tap()
      await expect.poll(() => emittedAnswers(page)).toHaveLength(1)
    })

    test("keeps the multi-select submit above the footer in Pyramid", async ({ page }) => {
      await select(page, "multiple-select", { answers: Array(4).fill(tallText.slice(0, 220)) }, "player", true)
      await expect(page.getByTestId("pyramid-player-status")).toBeVisible()
      await expect(page.getByTestId("pyramid-item-btn-skip")).toBeVisible()
      const submit = page.getByTestId("multi-select-submit")
      await expectAboveFooter(page, submit)
      await page.getByTestId("answer-btn-0").tap()
      await expectAboveFooter(page, submit)
      await submit.tap()
      await expect.poll(() => emittedAnswers(page)).toEqual([
        expect.objectContaining({ data: expect.objectContaining({ answerKeys: [0] }) }),
      ])
    })
  })
}

for (const [audience, viewport] of [["presenter", { width: 1366, height: 768 }], ["display", { width: 1920, height: 1080 }]] as const) {
  test(`${audience} shows a readable pin question, with the timer beside the picture`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await select(page, "drop-pin", { media }, audience)
    const heading = page.getByTestId("question-text")
    const photo = page.locator(`img[src="${image}"]`)
    const timer = page.getByRole("timer")
    await expect(heading).toBeInViewport({ ratio: 1 })
    await expect(photo).toHaveCount(1)
    await expect(photo).toBeInViewport({ ratio: 1 })
    await expect(timer).toBeInViewport({ ratio: 1 })
    expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(0)
    const photoBox = (await photo.boundingBox())!
    const timerBox = (await timer.boundingBox())!
    expect(timerBox.x + timerBox.width).toBeLessThanOrEqual(photoBox.x)
    // The picture has the height down to the bottom of the stage, not only what the timer leaves.
    expect(photoBox.height).toBeGreaterThanOrEqual(viewport.height * 0.4)
    expect(photoBox.y + photoBox.height).toBeGreaterThanOrEqual(timerBox.y + timerBox.height)
  })
}

test("reveal shows both correct zones and the private pin only on the player screen", async ({ page }) => {
  await page.setViewportSize(phones[0])
  const dropPin = { imageUrl: image, hotspots: zones, hotspotSpace: "image" }
  const playerPin = { x: 0.7, y: 0.65 }
  await show(page, "SHOW_RESULT", {
    correct: true, message: "game:correct", points: 42, myPoints: 42, rank: 1, aheadOfMe: null,
    correctHotspotIndex: 0, dropPin: { ...dropPin, playerPin },
  })
  const playerReveal = page.getByTestId("drop-pin-reveal")
  await expect(playerReveal.getByText("Here is the correct spot")).toBeVisible()
  await expect(playerReveal.getByTestId("drop-pin-reveal-pin")).toBeVisible()
  await expect(playerReveal.getByTestId("drop-pin-reveal-zone-1")).toBeVisible()
  const photo = playerReveal.locator("img")
  const zone = playerReveal.getByTestId("drop-pin-reveal-zone-0")
  const bounds = (await photo.boundingBox())!
  // The portrait image occupies a centred 1:2 rectangle inside the wide frame.
  expect((await zone.boundingBox())!.x).toBeCloseTo(bounds.x + bounds.width / 2 - 0.4 * bounds.height / 2, 0)
  for (const audience of ["presenter", "display"]) {
    await page.setViewportSize({ width: 1366, height: 768 })
    await show(page, "SHOW_RESPONSES", { question, type: "drop-pin", answers: [], solutions: [], responses: {}, media, correctHotspotIndex: 0, dropPin }, audience)
    const reveal = page.getByTestId("drop-pin-reveal")
    await expect(reveal.getByText("Here is the correct spot")).toBeVisible()
    await expect(reveal.getByTestId("drop-pin-reveal-zone-0")).toBeVisible()
    await expect(reveal.getByTestId("drop-pin-reveal-zone-1")).toBeVisible()
    await expect(reveal.getByTestId("drop-pin-reveal-pin")).toHaveCount(0)
  }
  // Old questions saved zones relative to the entire frame, even on panoramas or portraits.
  await show(page, "SHOW_RESPONSES", { question, type: "drop-pin", answers: [], solutions: [], responses: {}, media, dropPin: { imageUrl: image, hotspots: zones } }, "display")
  const legacy = page.getByTestId("drop-pin-reveal")
  await expect.poll(async () => {
    const frame = (await legacy.locator("img").boundingBox())!
    const zone = (await legacy.getByTestId("drop-pin-reveal-zone-0").boundingBox())!
    return Math.abs(zone.x - (frame.x + frame.width * zones[0].x))
  }).toBeLessThan(1)
})

test("presenter sees slider scale and text question without player controls", async ({ page }) => {
  await select(page, "slider", { min: 0, max: 100, unit: "km" }, "presenter")
  await expect(page.getByText("100 km", { exact: true })).toBeVisible()
  await expect(page.getByRole("slider")).toHaveCount(0)
  await expect(page.getByTestId("slider-submit")).toHaveCount(0)
  await select(page, "type-answer", { question: "Say a word" }, "presenter")
  await expect(page.getByTestId("question-text")).toHaveText("Say a word")
  await expect(page.getByTestId("type-answer-input")).toHaveCount(0)
  await expect(page.getByTestId("type-answer-submit")).toHaveCount(0)
})
