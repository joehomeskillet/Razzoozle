// Editor config column and the public submit form, measured in a real browser.
// Builds the pages with Vite and opens them without a server.
// Run from packages/web:
// playwright test --config src/__tests__/e2e/playwright.config.ts editorLayout
// Set DP6_SHOTS_DIR to keep the screenshots.
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://editor-layout-fixture.invalid/"
const ENTRY = "editor-layout-fixture"
const SOCKET = "editor-layout-socket"
const SHOTS = process.env.DP6_SHOTS_DIR

const fixture = { js: "", css: "" }

const slider = {
  type: "slider",
  question: "Wie weit ist der Berg?",
  min: 0,
  max: 100,
  correct: 50,
  step: 0,
  unit: "km",
  cooldown: 5,
  time: 20,
}

test.use({ contextOptions: { reducedMotion: "reduce" } })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: join(SRC, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": SOCKET,
        "@razzoozle/web": SRC.replace(/\/$/, ""),
        "@razzoozle/common": join(SRC, "../../common/src"),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: ENTRY,
        enforce: "pre",
        resolveId(id) {
          if (id === ENTRY || id === SOCKET) return `\0${id}`
        },
        load(id) {
          if (id === `\0${SOCKET}`) {
            return `
              const socket = { connected: true, emit() {}, on() {}, off() {} }
              export const socketClient = socket
              export const getClientId = () => "client-0"
              export const useSocket = () => ({
                socket, isConnected: true, clientId: "client-0",
                connect() {}, disconnect() {}, reconnect() {},
              })
              export function useEvent() {}
              export const useClockSync = () => {}
            `
          }
          if (id !== `\0${ENTRY}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement } from "react"
            import { createRoot } from "react-dom/client"
            import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
            import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
            import SubmitPage from "@razzoozle/web/features/submission/SubmitPage/SubmitPage"
            import i18n from "@razzoozle/web/i18n"

            const prepare = async () => {
              await i18n.changeLanguage("de")
              await i18n.loadNamespaces(["quizz", "errors", "game", "submit", "manager"])
            }

            // Same height chain as QuizzEditorShell (header, rail, canvas) without
            // the header's router. The header stand-in keeps the 768px laptop short.
            window.renderEditor = async (question) => {
              await prepare()
              createRoot(document.getElementById("root")).render(
                createElement(QuizzEditorProvider, {
                  initialData: { id: "quiz-1", subject: "Winter", questions: [question] },
                }, createElement("div", { className: "relative flex h-svh flex-col overflow-hidden" },
                  createElement("div", { className: "console-shell relative z-10 m-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radius-theme)] bg-surface-2 shadow-lg sm:m-3" },
                    createElement("div", { className: "flex h-24 shrink-0 items-center border-b border-line px-4 text-lg font-semibold text-ink" }, "Winter"),
                    createElement("div", { className: "flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row" },
                      createElement("div", { className: "hidden shrink-0 md:block md:w-72" }),
                      createElement("div", { className: "flex min-h-0 flex-1 flex-col overflow-hidden" },
                        createElement(QuestionEditor),
                      ),
                    ),
                  ),
                )),
              )
              await document.fonts.ready
            }

            window.renderSubmit = async () => {
              await prepare()
              createRoot(document.getElementById("root")).render(createElement(SubmitPage))
              await document.fonts.ready
            }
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
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

const openFixture = async (page: Page, viewport: { width: number; height: number }, kind: "editor" | "submit") => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(String(error)))
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text())
  })
  await page.setViewportSize(viewport)
  await page.route(`${FIXTURE_URL}**`, (route) =>
    route.request().url() === FIXTURE_URL
      ? route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"></head><body style="margin:0"><div id="root"></div></body></html>',
        })
      : route.fulfill({ status: 404 }),
  )
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderEditor" in window)
  if (kind === "editor") {
    await page.evaluate((question) =>
      (window as unknown as { renderEditor: (q: unknown) => Promise<void> }).renderEditor(question), slider)
  } else {
    await page.evaluate(() =>
      (window as unknown as { renderSubmit: () => Promise<void> }).renderSubmit())
  }
  if (errors.length > 0) throw new Error(errors.join("\n"))
}

const shoot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" })
}

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox()
  if (!rect) throw new Error("Element has no box")
  return rect
}

const configAside = (page: Page) =>
  page.locator("aside").filter({ has: page.getByTestId("question-type-trigger") })

const practiceLabel = (page: Page) =>
  configAside(page).locator("label").filter({ has: page.locator("input[type=checkbox]") }).nth(1)

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 1366, height: 640 },
]) {
  test(`slider settings scroll to the practice box at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await openFixture(page, viewport, "editor")
    const aside = configAside(page)
    await aside.waitFor()
    await shoot(page, `editor-${viewport.width}x${viewport.height}`)

    const metrics = await aside.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    }))
    expect(metrics.clientHeight).toBeLessThan(metrics.scrollHeight)

    const spot = await box(aside)
    await page.mouse.move(spot.x + spot.width / 2, spot.y + 80)
    await page.mouse.wheel(0, 900)
    await expect.poll(() => aside.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await expect(practiceLabel(page)).toBeInViewport({ ratio: 1 })

    await shoot(page, `editor-${viewport.width}x${viewport.height}-scrolled`)
    const practice = await box(practiceLabel(page))
    const frame = await box(aside)
    expect(practice.y).toBeGreaterThanOrEqual(frame.y - 1)
    expect(practice.y + practice.height).toBeLessThanOrEqual(frame.y + frame.height + 1)
    expect(practice.y).toBeGreaterThanOrEqual(0)
    expect(practice.y + practice.height).toBeLessThanOrEqual(viewport.height)
  })
}

test("config card shares the main card edges at 820", async ({ page }) => {
  await openFixture(page, { width: 820, height: 1180 }, "editor")
  const aside = configAside(page)
  await aside.waitFor()
  await shoot(page, "editor-820x1180")
  const card = page.locator("main .rounded-2xl").first()
  const asideBox = await box(aside)
  const cardBox = await box(card)
  expect(Math.abs(asideBox.x - cardBox.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(asideBox.x + asideBox.width - (cardBox.x + cardBox.width))).toBeLessThanOrEqual(1)
})

const phones = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 440, height: 956 },
]

for (const viewport of phones) {
  const size = `${viewport.width}x${viewport.height}`
  test(`slider fields and step error at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "editor")
    const error = page.getByText("Die Schrittweite muss grösser als 0 sein")
    await error.scrollIntoViewIfNeeded()
    await shoot(page, `editor-${size}-step`)
    const aside = configAside(page)
    const fields = aside.locator('input[type="number"][step="any"], input[type="text"]')
    await expect(fields).toHaveCount(5)
    for (const field of await fields.all()) {
      expect((await box(field)).height).toBeGreaterThanOrEqual(44)
    }
    const checkboxLabels = aside.locator("label").filter({ has: page.getByRole("checkbox") })
    await expect(checkboxLabels).toHaveCount(2)
    for (const label of await checkboxLabels.all()) {
      expect((await box(label)).height).toBeGreaterThanOrEqual(44)
    }
    const step = aside.locator('input[aria-invalid="true"]')
    await expect(step).toHaveAccessibleDescription("Die Schrittweite muss grösser als 0 sein")
    const unit = aside.locator('input[type="text"]')
    expect((await box(error)).y).toBeLessThan((await box(unit)).y)
  })
}

for (const viewport of [...phones, { width: 820, height: 1180 }, { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`question type sits above the question at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "submit")
    const type = page.getByTestId("question-type-trigger")
    const question = page.locator("#submit-section-question")
    await type.waitFor()
    await shoot(page, `submit-${size}`)
    await expect(type).toHaveCount(1)
    expect((await box(type)).y).toBeLessThan((await box(question)).y)
  })
}

test("a missing name is one message at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "submit")
  await page.getByRole("button", { name: "Frage einreichen" }).click()
  await shoot(page, "submit-375x667-name-error")
  const message = page.getByText("Bitte gib einen Spitznamen ein")
  await expect(message).toHaveCount(1)
  const name = page.locator("#submit-submitted-by")
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription("Bitte gib einen Spitznamen ein")
})
