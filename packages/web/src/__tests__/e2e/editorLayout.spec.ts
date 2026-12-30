// Editor config column, media, library, catalog form and the public submit form,
// measured in a real browser.
// Builds the pages with Vite and opens them without a server.
// Run from packages/web:
// playwright test --config src/__tests__/e2e/playwright.config.ts editorLayout
// Set DP6_SHOTS_DIR, DP11_SHOTS_DIR, DP15_SHOTS_DIR or DP18_SHOTS_DIR to keep the screenshots.
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import deManager from "../../locales/de/manager.json" with { type: "json" }
import deQuizz from "../../locales/de/quizz.json" with { type: "json" }

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://editor-layout-fixture.invalid/"
const ENTRY = "editor-layout-fixture"
const SOCKET = "editor-layout-socket"
const SHOTS = process.env.ED3_SHOTS_DIR ?? process.env.DP15_SHOTS_DIR ?? process.env.DP18_SHOTS_DIR ?? process.env.DP11_SHOTS_DIR ?? process.env.DP6_SHOTS_DIR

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

/** One second of silence: 8 kHz, 8 bit, mono. */
const silence = () => {
  const wav = Buffer.alloc(44 + 8000, 128)
  wav.write("RIFF", 0)
  wav.writeUInt32LE(36 + 8000, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(8000, 28)
  wav.writeUInt16LE(1, 32)
  wav.writeUInt16LE(8, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(8000, 40)
  return wav
}

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="teal"/></svg>'

const audio = { type: "audio", url: `${FIXTURE_URL}tone.wav` }
const libraryImage = (id: string, filename: string) => ({
  id,
  filename,
  url: `${FIXTURE_URL}${filename}`,
  category: "questions",
  type: "image",
})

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
            // A test answers a request by putting [event, data] into replies.
            return `
              import { useEffect } from "react"
              const listeners = new Map()
              export const replies = {}
              export const sent = {}
              const socket = {
                connected: true,
                // Requests with a time limit are answered through their acknowledgement.
                timeout: () => ({
                  emit(event, _payload, ack) {
                    const reply = replies[event]
                    if (reply) setTimeout(() => ack(null, reply[1]))
                  },
                }),
                on(event, callback) {
                  if (!listeners.has(event)) listeners.set(event, new Set())
                  listeners.get(event).add(callback)
                },
                off(event, callback) { listeners.get(event)?.delete(callback) },
                onAny() {},
                emit(event, payload) {
                  sent[event] = payload
                  const reply = replies[event]
                  if (reply) setTimeout(() => {
                    for (const callback of listeners.get(reply[0]) ?? []) callback(reply[1])
                  })
                },
              }
              export const socketClient = socket
              export const getClientId = () => "client-0"
              export const useSocket = () => ({
                socket, isConnected: true, clientId: "client-0",
                connect() {}, disconnect() {}, reconnect() {},
              })
              export const useEvent = (event, callback) => useEffect(() => {
                socket.on(event, callback)
                return () => socket.off(event, callback)
              }, [event, callback])
              export const useClockSync = () => {}
            `
          }
          if (id !== `\0${ENTRY}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
            import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
            import QuizzEditorShell from "@razzoozle/web/features/quizz/components/QuizzEditorShell"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
            import SubmitPage from "@razzoozle/web/features/submission/SubmitPage/SubmitPage"
            import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
            import MediaPickerModal from "@razzoozle/web/features/quizz/components/MediaPickerModal"
            import CatalogPickerModal from "@razzoozle/web/features/quizz/components/CatalogPickerModal"
            import { CatalogQuestionModal } from "@razzoozle/web/features/manager/components/configurations/catalog/CatalogQuestionModal"
            import { EVENTS } from "@razzoozle/common/constants"
            import { replies, sent } from "${SOCKET}"
            import i18n from "@razzoozle/web/i18n"

            const prepare = async () => {
              await i18n.changeLanguage(window.editorLanguage ?? "de")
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
                      createElement("main", { className: "flex min-h-0 flex-1 flex-col overflow-hidden" },
                        createElement(QuestionEditor),
                      ),
                    ),
                  ),
                )),
              )
              await document.fonts.ready
            }

            // The whole editor of a stored quiz. Every save ends in a conflict.
            window.renderShell = async ({ subject, questions, draftQuestions, textAiConfigured, aiQuestion }) => {
              await prepare()
              replies[EVENTS.QUIZZ.UPDATE] = [EVENTS.QUIZZ.ERROR, "errors:quizz.conflict"]
              if (aiQuestion) replies[EVENTS.AI.GENERATE_QUESTION] = [EVENTS.AI.QUESTION_GENERATED, { question: aiQuestion }]
              useManagerStore.setState({ username: "test", role: "admin", config: { themeTemplates: [], textAiConfigured } })
              if (draftQuestions) {
                const key = JSON.stringify(["razzoozle:editor-draft", "test", "quiz", "quiz-1"])
                localStorage.setItem(key, JSON.stringify({
                  subject, questions: draftQuestions, themeId: "", savedAt: Date.now(), updatedAt: null,
                }))
              }
              const root = createRootRoute({ notFoundComponent: () => null })
              const router = createRouter({
                history: createMemoryHistory(),
                routeTree: root.addChildren([createRoute({
                  getParentRoute: () => root,
                  path: "/",
                  component: () => createElement(QuizzEditorProvider, {
                    initialData: { id: "quiz-1", subject, questions },
                  }, createElement(QuizzEditorShell)),
                }), createRoute({
                  getParentRoute: () => root,
                  path: "/manager/config/$tab",
                  component: () => null,
                })]),
              })
              createRoot(document.getElementById("root")).render(createElement(RouterProvider, { router }))
              await document.fonts.ready
            }

            window.lastQuizUpdate = () => sent[EVENTS.QUIZZ.UPDATE]

            const mount = async (element) => {
              await prepare()
              createRoot(document.getElementById("root")).render(element)
              await document.fonts.ready
            }

            // As on the study page: a plain block container.
            window.renderMedia = (media) => mount(
              createElement("div", { className: "p-4" }, createElement(QuestionMedia, { media })),
            )

            window.renderLibrary = (items) => {
              replies[EVENTS.MEDIA.LIST] = [EVENTS.MEDIA.DATA, items]
              return mount(createElement(MediaPickerModal, {
                open: true, onClose() {}, onSelect(url) { window.picked = url },
              }))
            }

            window.renderCatalogPicker = (entries) => {
              replies[EVENTS.CATALOG.LIST] = [EVENTS.CATALOG.DATA, entries]
              return mount(createElement(CatalogPickerModal, { open: true, onClose() {}, onPick() {} }))
            }

            window.renderCatalog = (entry) => mount(createElement(CatalogQuestionModal, {
              open: true, mode: entry ? "view" : "add", editingEntry: entry ?? null, opener: null,
              onClose() {}, onSaveStart() {}, saving: false,
            }))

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

type Render =
  | "renderEditor"
  | "renderShell"
  | "renderSubmit"
  | "renderMedia"
  | "renderLibrary"
  | "renderCatalog"
  | "renderCatalogPicker"

// Files named "late-…" are answered only once `held` resolves.
const openFixture = async (page: Page, viewport: { width: number; height: number }, render: Render, argument?: unknown, held?: Promise<void>) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(String(error)))
  page.on("console", (msg) => {
    // Missing files are what some tests are about.
    if (msg.type() === "error" && !msg.text().startsWith("Failed to load resource")) {
      errors.push(msg.text())
    }
  })
  await page.setViewportSize(viewport)
  await page.route(`${FIXTURE_URL}**`, async (route) => {
    const url = route.request().url()
    if (url.includes("/late-")) await held
    if (url === FIXTURE_URL) {
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width"></head><body style="margin:0"><div id="root"></div></body></html>',
      })
    }
    if (url === audio.url) {
      return route.fulfill({ contentType: "audio/wav", body: silence() })
    }
    if (url.endsWith(".svg")) {
      const body = url.endsWith("/tall.svg") ? PICTURE.replaceAll('height="180"', 'height="640"') : PICTURE
      return route.fulfill({ contentType: "image/svg+xml", body })
    }
    return route.fulfill({ status: 404 })
  })
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderEditor" in window)
  await page.evaluate(
    ([name, value]) =>
      (window as unknown as Record<string, (v: unknown) => Promise<void>>)[name as string](value),
    [render, render === "renderEditor" ? (argument ?? slider) : argument] as const,
  )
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

const points = (page: Page) =>
  configAside(page).getByRole("combobox", { name: deQuizz.question.config.scoring })

test("slider settings still scroll to points on a shorter desktop", async ({ page }) => {
    const viewport = { width: 1366, height: 640 }
    await openFixture(page, viewport, "renderEditor")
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
    await expect(points(page)).toBeInViewport({ ratio: 1 })

    await shoot(page, `editor-${viewport.width}x${viewport.height}-scrolled`)
    const practice = await box(points(page))
    const frame = await box(aside)
    expect(practice.y).toBeGreaterThanOrEqual(frame.y - 1)
    expect(practice.y + practice.height).toBeLessThanOrEqual(frame.y + frame.height + 1)
    expect(practice.y).toBeGreaterThanOrEqual(0)
    expect(practice.y + practice.height).toBeLessThanOrEqual(viewport.height)
})

test("config card shares the main card edges at 820", async ({ page }) => {
  await openFixture(page, { width: 820, height: 1180 }, "renderEditor")
  const aside = configAside(page)
  await aside.waitFor()
  await shoot(page, "editor-820x1180")
  const card = page.getByTestId("question-media-card")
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
    await openFixture(page, viewport, "renderEditor")
    const error = page.getByText("Die Schrittweite muss grösser als 0 sein")
    await error.scrollIntoViewIfNeeded()
    await shoot(page, `editor-${size}-step`)
    const aside = configAside(page)
    const fields = aside.locator('input[type="number"][step="any"], input[type="text"]')
    await expect(fields).toHaveCount(5)
    for (const field of await fields.all()) {
      expect((await box(field)).height).toBeGreaterThanOrEqual(44)
    }
    await expectTouchSize(points(page))
    const step = aside.locator('input[aria-invalid="true"]')
    await expect(step).toHaveAccessibleDescription("Die Schrittweite muss grösser als 0 sein")
    expect((await box(error)).y).toBeGreaterThanOrEqual((await box(step)).y + 44)
  })
}

for (const viewport of [...phones, { width: 820, height: 1180 }, { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`question type sits above the question at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderSubmit")
    const type = page.getByTestId("question-type-trigger")
    const question = page.locator("#submit-section-question")
    await type.waitFor()
    await shoot(page, `submit-${size}`)
    await expect(type).toHaveCount(1)
    await expect(type).toHaveAccessibleName(/^Fragetyp wählen:/)
    await expect(page.getByText("Fragetyp wählen", { exact: true })).toHaveCount(0)
    expect((await box(type)).y).toBeLessThan((await box(question)).y)
    // Beside the second column the answers need the full width of their own.
    expect(await page.getByTestId("answer-input-0").evaluate((el: HTMLInputElement | HTMLTextAreaElement) => {
      const style = getComputedStyle(el)
      const context = document.createElement("canvas").getContext("2d")!
      context.font = style.font
      return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        - context.measureText(el.placeholder).width
    })).toBeGreaterThanOrEqual(0)
  })
}

const moreMedia = (page: Page) => page.getByRole("button", { name: "Mehr", exact: true })

test("the public form offers upload and optional links without the manager library", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderSubmit")
  await expect(page.getByRole("button", { name: "Bild hochladen" })).toBeVisible()
  await expect(page.locator("#media-picker-trigger")).toHaveCount(0)
  const remove = page.getByRole("button", { name: "Antwort A entfernen", exact: true })
  await remove.hover()
  expect(await contrast(remove)).toBeGreaterThanOrEqual(4.5)
  const address = page.getByTestId("media-url-input")
  await expect(address).toBeHidden()
  await moreMedia(page).click()
  await expect(address).toBeVisible()
})

test("a missing name is one message at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderSubmit")
  await page.getByRole("button", { name: "Frage einreichen" }).click()
  await shoot(page, "submit-375x667-name-error")
  const message = page.getByText("Bitte gib einen Namen ein")
  await expect(message).toHaveCount(1)
  const name = page.locator("#submit-submitted-by")
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription("Bitte gib einen Namen ein")
})

test("the public form locks the sentence and restores it after ten seconds at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderSubmit")
  await page.locator("#submit-submitted-by").fill("Anna")
  const type = page.getByTestId("question-type-trigger")
  await type.click()
  await page.getByRole("option", { name: /Satzbau/ }).click()
  await page.locator("#submit-section-question textarea").fill("Ordne die Wörter")
  const sentence = page.locator("#submit-section-answers input").first()
  await sentence.fill("Der Hund bellt.")
  await page.getByRole("button", { name: "In Bausteine teilen" }).click()
  await page.clock.install()
  await page.getByRole("button", { name: "Frage einreichen" }).click()
  await expect(page.getByRole("button", { name: /Frage wird eingereicht/ })).toBeDisabled()
  await expect(sentence).toBeDisabled()
  await expect(page.locator("fieldset[disabled]").first()).toHaveCSS("pointer-events", "none")
  await expect(type).toBeDisabled()
  await expect(page.locator("#submit-category")).toBeDisabled()
  await page.clock.fastForward(10_000)
  await expect(page.getByRole("alert")).toBeInViewport()
  await expect(sentence).toBeEnabled()
  await expect(sentence).toHaveValue("Der Hund bellt.")
  await sentence.fill("Die Katze schläft.")
})

const choice = {
  type: "choice",
  question: "Wie klingt Stille?",
  answers: ["Leise", "Laut"],
  solutions: [0],
  cooldown: 5,
  time: 20,
}
const tablets = [
  { width: 375, height: 667 },
  { width: 820, height: 1180 },
  { width: 1366, height: 768 },
]

for (const viewport of tablets) {
  const size = `${viewport.width}x${viewport.height}`
  test(`audio controls are visible in the editor at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderEditor", { ...choice, media: audio })
    const player = page.locator("audio")
    await player.scrollIntoViewIfNeeded()
    await shoot(page, `audio-${size}`)
    const inner = await box(player)
    const card = await box(page.getByTestId("question-media-card"))
    expect(inner.width).toBeGreaterThanOrEqual(240)
    expect(inner.x).toBeGreaterThanOrEqual(card.x)
    expect(inner.x + inner.width).toBeLessThanOrEqual(card.x + card.width)
  })
}

test("audio controls are visible on their own, as on the study page", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderMedia", audio)
  await shoot(page, "audio-study-375x667")
  expect((await box(page.locator("audio"))).width).toBeGreaterThanOrEqual(240)
})

for (const viewport of tablets.slice(0, 2)) {
  const size = `${viewport.width}x${viewport.height}`
  test(`a library file that does not load cannot be picked at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderLibrary", [
      libraryImage("1", "gone-0123456789-abcdef.png"),
      libraryImage("2", "hill.svg"),
    ])
    const gone = page.getByRole("button", { name: /gone-/ })
    await expect(gone).toBeDisabled()
    await expect(page.getByRole("button", { name: /hill/ })).toBeEnabled()
    await shoot(page, `library-${size}`)
  })
}

test("a library file cannot be picked while its answer is still out", async ({ page }) => {
  let answer = () => {}
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  await openFixture(page, { width: 375, height: 667 }, "renderLibrary", [
    libraryImage("1", "late-gone.png"),
    libraryImage("2", "late-hill.svg"),
  ], held)
  const gone = page.getByRole("button", { name: /late-gone/ })
  const hill = page.getByRole("button", { name: /late-hill/ })
  const picked = () => page.evaluate(() => (window as unknown as { picked?: string }).picked)

  await expect(hill).toBeDisabled()
  await expect(gone).toBeDisabled()
  // Reachable by keyboard: a lazy image further down loads once it is scrolled to.
  await gone.focus()
  await expect(gone).toBeFocused()
  await gone.click({ force: true })
  expect(await picked()).toBeUndefined()
  await shoot(page, "library-loading-375x667")

  answer()
  await expect(hill).toBeEnabled()
  await expect(gone.getByRole("status")).toHaveText("Dieses Medium lässt sich nicht laden.")
  await expect(gone).toBeDisabled()
  await hill.click()
  expect(await picked()).toBe(`${FIXTURE_URL}late-hill.svg`)
})

for (const viewport of [{ width: 375, height: 667 }, { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`tags of a view-only catalog question can be read and copied by keyboard at ${size}`, async ({ page }) => {
    const tags = Array.from({ length: 12 }, (_, index) => `winterschlaf-${index}`)
    await openFixture(page, viewport, "renderCatalog", { id: "1", question: choice, tags, canEdit: false })
    const field = page.locator("#catalog-tags")
    await field.scrollIntoViewIfNeeded()
    await expect(field).toHaveAccessibleName("Schlagwörter")
    // Nothing is cut off.
    expect(await field.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)

    // Tab from the header's close button, as a keyboard user does.
    await page.getByRole("dialog").locator("header button").focus()
    for (let step = 0; step < 40; step += 1) {
      if (await field.evaluate((el) => el === document.activeElement)) break
      await page.keyboard.press("Tab")
    }
    await expect(field).toBeFocused()
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(tags.join(", "))
    await shoot(page, `catalog-view-${size}-tags`)
  })
}

const searches: { name: string; render: Render; entries: unknown[]; hit: RegExp }[] = [
  { name: "library", render: "renderLibrary", entries: [libraryImage("2", "hill.svg")], hit: /hill/ },
  {
    name: "catalog",
    render: "renderCatalogPicker",
    entries: [{ id: "1", question: choice }],
    hit: /^Einfügen$/,
  },
]

for (const { name, render, entries, hit } of searches) {
  for (const viewport of [...phones.slice(0, 2), { width: 1366, height: 768 }]) {
    const size = `${viewport.width}x${viewport.height}`
    test(`a ${name} search without hits offers to clear it at ${size}`, async ({ page }) => {
      await openFixture(page, viewport, render, entries)
      const search = page.getByRole("textbox")
      await search.fill("zzz")
      const clear = page.getByRole("button", { name: "Suche löschen" })
      await expect(clear).toBeVisible()
      await shoot(page, `${name}-no-hits-${size}`)
      expect((await box(clear)).height).toBeGreaterThanOrEqual(44)
      await clear.click()
      await expect(search).toBeFocused()
      await expect(page.getByRole("button", { name: hit })).toBeVisible()
    })
  }
}

test("a broken medium and a rejected address are explained at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderEditor", {
    ...choice,
    media: { type: "image", url: `${FIXTURE_URL}gone.png` },
  })
  const alert = page.getByRole("alert")
  await expect(alert).toContainText("Dieses Medium lässt sich nicht laden.")
  await alert.scrollIntoViewIfNeeded()
  await shoot(page, "broken-medium-375x667")
  await page.getByRole("button", { name: deQuizz.question.media.removeImage, exact: true }).click()

  await moreMedia(page).click()
  const address = page.getByRole("textbox", { name: "Link einfügen" })
  await address.fill("abc")
  await page.getByRole("button", { name: "Bild", exact: true }).click()
  await expect(address).toBeFocused()
  await expect(address).toHaveAttribute("aria-invalid", "true")
  await expect(address).toHaveAccessibleDescription(/URL/)
  expect((await box(address)).height).toBeGreaterThanOrEqual(44)
  await shoot(page, "rejected-address-375x667")
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 375, height: 667 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`the new catalog question fills the dialog at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderCatalog")
    const dialog = page.getByRole("dialog")
    const scroller = configAside(page).locator("..")
    await scroller.waitFor()
    await shoot(page, `catalog-${size}`)
    const header = await box(dialog.locator("header").first())
    const footer = await box(dialog.locator("footer"))
    const free = footer.y - (header.y + header.height)
    expect(Math.abs((await box(scroller)).height - free)).toBeLessThanOrEqual(2)

    const tags = page.locator("#catalog-tags")
    await tags.scrollIntoViewIfNeeded()
    await expect(tags).toBeInViewport({ ratio: 1 })
    await tags.fill("leicht")
    await expect(tags).toHaveValue("leicht")
    await shoot(page, `catalog-${size}-tags`)
  })
}

// ── Forms of the question types (dp15) ─────────────────────────────────────

const base = { question: "Wie klingt Stille?", cooldown: 5, time: 20 }
const LONG = "Gemeindeversammlung und Gesamtschulkommission."
const hill = { type: "image", url: `${FIXTURE_URL}hill.svg` }

const forms = {
  "type-answer": { ...base, type: "type-answer", acceptedAnswers: [LONG, "Leise"] },
  "sentence-builder": { ...base, type: "sentence-builder", chunks: [LONG, "tagt heute", "im Schulhaus"] },
  sequencing: {
    ...base,
    type: "sequencing",
    items: [{ id: "a", label: LONG }, { id: "b", label: "Zweitens" }, { id: "c", label: "Drittens" }],
    correctOrder: ["a", "b", "c"],
  },
  vokabelliste: {
    ...base,
    type: "vokabelliste",
    vokabel: {
      rows: [{ word: LONG, translation: LONG }, { word: "tree", translation: "Baum" }],
      direction: "word-to-translation",
    },
  },
  wortarten: {
    ...base,
    type: "wortarten",
    sentence: LONG,
    tokens: ["Gemeindeversammlung", "und", "Gesamtschulkommission."],
    solutions: [0, 7, 0],
    posSet: ["Nomen", "Verb", "Adjektiv", "Artikel", "Pronomen", "Adverb", "Präposition", "Konjunktion"],
  },
  "fill-blank": {
    ...base,
    type: "fill-blank",
    slots: [{ options: [LONG, "Zwei", "Drei"], correctIndex: 0 }],
    segments: ["Die", "tagt."],
  },
  matching: {
    ...base,
    type: "matching",
    leftItems: [{ label: LONG, options: [LONG, "Zwei", "Drei"], correctIndex: 0 }],
  },
  "drop-pin": {
    ...base,
    type: "drop-pin",
    media: hill,
    hotspots: [{ x: 0.125, y: 0.25, w: 0.375, h: 0.5 }],
    hotspotSpace: "image",
  },
  mathematik: { ...base, type: "mathematik", correct: 42, tolerance: 0, decimals: 0 },
}

/** The card of the open question type: the last block of the canvas. */
const lastCanvasBlock = (page: Page) => page.locator("main > div > div").first().locator("> div").last()
const typeCard = (page: Page) => lastCanvasBlock(page).locator("> div")

/** Nothing scrolls sideways and every control ends inside the card. */
const expectInside = async (card: Locator) => {
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  const frame = await box(card)
  for (const control of await card.locator("input, textarea, select, button").all()) {
    const rect = await box(control)
    expect(rect.x).toBeGreaterThanOrEqual(frame.x)
    expect(rect.x + rect.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5)
  }
}

const expectTouchSize = async (targets: Locator) => {
  expect(await targets.count()).toBeGreaterThan(0)
  for (const target of await targets.all()) {
    const rect = await box(target)
    expect(Math.round(rect.width)).toBeGreaterThanOrEqual(44)
    expect(Math.round(rect.height)).toBeGreaterThanOrEqual(44)
  }
}

const formSizes = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
]

for (const viewport of formSizes) {
  const size = `${viewport.width}x${viewport.height}`
  for (const type of ["vokabelliste", "sentence-builder", "sequencing", "fill-blank", "matching"] as const) {
    test(`${type} keeps every control inside its card at ${size}`, async ({ page }) => {
      await openFixture(page, viewport, "renderEditor", forms[type])
      const card = typeCard(page)
      await card.scrollIntoViewIfNeeded()
      await shoot(page, `${type}-${size}`)
      await expectInside(card)
      await expectTouchSize(card.locator("button"))
      const radios = card.locator('label:has(input[type="radio"])')
      if (type === "fill-blank" || type === "matching") await expectTouchSize(radios)
    })
  }

  test(`the whole word stays readable at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderEditor", forms.wortarten)
    const word = typeCard(page).getByText("Gemeindeversammlung", { exact: true })
    await word.scrollIntoViewIfNeeded()
    await shoot(page, `wortarten-${size}`)
    expect(await word.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await expectInside(typeCard(page))
  })
}

for (const viewport of [{ width: 820, height: 1180 }, { width: 1366, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`answer fields are wide enough to read at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderEditor", {
      ...choice,
      answers: ["Winterschlaf", "Gemeinde", "Stille", "Lärm"],
    })
    const first = page.getByTestId("answer-input-0")
    await first.scrollIntoViewIfNeeded()
    await shoot(page, `choice-${size}`)
    expect((await box(first)).width).toBeGreaterThanOrEqual(180)
    const second = await box(page.getByTestId("answer-input-1"))
    // Side by side only where the window leaves room next to the rail.
    expect(Math.abs(second.y - (await box(first)).y) < 1).toBe(viewport.width >= 1024)
  })
}

for (const language of ["de", "fr"]) {
  for (const viewport of [{ width: 820, height: 1180 }, { width: 1366, height: 768 }]) {
    const size = `${viewport.width}x${viewport.height}`
    test(`drop-pin coordinates line up at ${size} in ${language}`, async ({ page }) => {
      await page.addInitScript((value) => {
        ;(window as unknown as { editorLanguage: string }).editorLanguage = value
      }, language)
      await openFixture(page, viewport, "renderEditor", forms["drop-pin"])
      const fields = ["x", "y", "w", "h"].map((key) => page.getByTestId(`droppin-${key}-0`))
      await expect(fields[0]).toBeHidden()
      await typeCard(page).locator("summary").click()
      await fields[0].scrollIntoViewIfNeeded()
      await shoot(page, `drop-pin-${language}-${size}`)
      const boxes = await Promise.all(fields.map(box))
      // Two columns below lg, one row from there on.
      const rows = viewport.width >= 1024 ? [boxes] : [boxes.slice(0, 2), boxes.slice(2)]
      for (const row of rows) {
        for (const rect of row) expect(Math.abs(rect.y - row[0].y)).toBeLessThanOrEqual(1)
      }
      for (const key of ["x", "y", "w", "h"]) {
        const percent = page.getByTestId(`droppin-percent-${key}-0`)
        const lines = await percent.evaluate((el) => el.getClientRects().length && el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))
        expect(lines).toBeLessThan(1.5)
      }
      await expectInside(typeCard(page))
    })
  }
}

const TITLE = "Der Igel im Laubhaufen"
const quizTitle = (page: Page) => page.locator("#quizz-subject-input")
const slides = (page: Page) => page.locator('[id^="slide-"][role=button]')

const deck = [
  { ...choice, question: "Wie heisst die Hauptstadt der Schweiz?", answers: ["Basel", "Bern", "Zürich", "Genf"], solutions: [1] },
  { ...choice, type: "boolean", question: "Der Rhein fliesst durch Basel.", answers: ["Wahr", "Falsch"] },
  { ...choice, question: "Wie viele Kantone gibt es?", answers: ["23", "26"], solutions: [1], bonus: true },
  { ...choice, question: "Welcher See ist hier abgebildet?", media: { type: "image", url: FIXTURE_URL + "see.svg" } },
  { ...slider, step: 1, question: "Wie hoch ist der Turm?", unit: "m" },
  { ...choice, question: "Auf welchem Pass beginnt die Fahrt ins Tessin?" },
  { ...choice, question: "In welcher Stadt steht das Bundeshaus?" },
]

for (const viewport of [{ width: 1366, height: 768 }, { width: 1536, height: 864 }, { width: 390, height: 844 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`question rail at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
    await expect(slides(page)).toHaveCount(deck.length)
    await shoot(page, `liste-${size}`)
    if (viewport.width >= 1366) {
      await expect(slides(page).nth(5)).toBeInViewport({ ratio: 1 })
      expect((await box(page.locator(".console-shell"))).x).toBeGreaterThan(0)
    }
    await expect(page.getByRole("button", { name: "Frage hinzufügen" })).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole("button", { name: "Aus Katalog", exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.getByTestId("editor-test-play")).toBeInViewport({ ratio: 1 })
    await page.keyboard.press("Tab")
    await expect(quizTitle(page)).toBeFocused()
    await expect(slides(page).first()).toContainText("Auswahl · 20 s · B richtig")
    await expect(slides(page).nth(1)).toContainText("Wahr / Falsch · 20 s · Wahr")
  })
}

const laptop = { width: 1366, height: 768 }
for (const action of ["Nach unten", "Frage duplizieren"]) {
  test(`question rail double click on slide three does not trigger ${action}`, async ({ page }) => {
    await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
    const third = slides(page).nth(2)
    const card = await box(third)
    const order = await slides(page).allTextContents()
    const button = await box(page.getByRole("button", { name: action }))
    const x = button.x + button.width / 2
    const y = card.y + card.height * 0.75
    if (action === "Nach unten") {
      await page.mouse.dblclick(x, y)
    } else {
      await page.mouse.click(x, y)
      await page.mouse.click(x + 3, y)
    }
    expect(await slides(page).allTextContents()).toEqual(order)
    await expect(third).toHaveAttribute("aria-current", "true")
  })
}

test.describe("question rail touch", () => {
  test.use({ hasTouch: true })
  test("a second tap on a newly opened card cannot delete it", async ({ page }) => {
    await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
    const third = slides(page).nth(2)
    const card = await box(third)
    const remove = await box(page.getByRole("button", { name: "Frage löschen" }))
    const tap = () => page.touchscreen.tap(remove.x + remove.width / 2, card.y + card.height * 0.75)
    await tap()
    await expect(third).toHaveAttribute("aria-current", "true")
    await tap()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
  })
})

test("question rail allows two deliberate moves of the active slide", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const down = page.getByRole("button", { name: "Nach unten" })
  await down.click()
  await down.click()
  await expect(slides(page).nth(2)).toContainText("Hauptstadt")
})

test("question rail Ctrl+Z undoes a move without editing the last answer", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const answer = page.getByTestId("answer-input-3")
  await answer.press("End")
  await page.keyboard.type(" neu")
  await expect(answer).toHaveValue("Genf neu")
  await page.getByRole("button", { name: "Nach unten" }).click()
  await expect(slides(page).nth(1)).toContainText("Hauptstadt")
  await page.keyboard.press("Control+z")
  await expect(answer).toHaveValue("Genf neu")
  await expect(slides(page).first()).toContainText("Hauptstadt")
  await expect(slides(page).nth(1)).toContainText("Rhein")
  await page.keyboard.press("Control+z")
  await expect(answer).toHaveValue("Genf neu")
  await answer.focus()
  await page.keyboard.press("Control+z")
  await expect(answer).not.toHaveValue("Genf neu")
})

test("question rail Cmd+Z undoes duplication and deletion", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const order = await slides(page).allTextContents()
  await page.getByRole("button", { name: "Frage duplizieren" }).click()
  await expect(slides(page)).toHaveCount(deck.length + 1)
  await page.keyboard.press("Meta+z")
  expect(await slides(page).allTextContents()).toEqual(order)
  await page.getByRole("button", { name: "Frage löschen" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click()
  await expect(slides(page)).toHaveCount(deck.length - 1)
  await page.keyboard.press("Meta+z")
  expect(await slides(page).allTextContents()).toEqual(order)
})

test("question rail supports pointer dragging from the open card", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const start = await box(page.getByRole("button", { name: "Frage 1 verschieben" }))
  const end = await box(slides(page).nth(2))
  const x = start.x + start.width / 2
  await page.mouse.move(x, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, end.y + end.height / 2, { steps: 20 })
  await page.mouse.up()
  await expect(slides(page).first()).toContainText("Rhein")
  await expect(slides(page).nth(2)).toContainText("Hauptstadt")
})

test("question rail moves a focused card by keyboard and opens it with Enter", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: deck })
  const second = slides(page).nth(1)
  const handle = second.locator("..").getByRole("button", { name: "Frage 2 verschieben" })
  await expect(handle).toBeHidden()
  await second.focus()
  await page.keyboard.press("Tab")
  await expect(handle).toBeFocused()
  await page.keyboard.press("Space")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Space")
  const third = slides(page).nth(2)
  await expect(third).toContainText("Rhein")
  await expect(slides(page).first()).toHaveAttribute("aria-current", "true")
  await third.press("Enter")
  await expect(third).toHaveAttribute("aria-current", "true")
})

test("question rail error jumps focus the term and clear fixed questions", async ({ page }) => {
  const pair = { ...base, question: "Was gehört zusammen?", type: "matching",
    leftItems: [{ label: "", options: ["Bern", "Paris"], correctIndex: 0 }] }
  await openFixture(page, laptop, "renderShell", {
    subject: "Rund um die Schweiz",
    questions: [deck[0], pair, { ...choice, question: "" }, deck[1], { ...choice, solutions: [] }],
  })
  await saveButton(page).click()
  await expect(page.getByTestId("matching-label-0")).toBeVisible()
  await shoot(page, "fehler")
  await expect(page.getByTestId("matching-label-0")).toBeFocused()
  const band = page.getByRole("alert").filter({ hasText: "unvollständig" })
  await expect(band).toHaveText("3 Fragen sind unvollständig: 2, 3, 5")
  await expect(slides(page).nth(1)).toHaveAccessibleDescription(/Unvollständig/)
  await page.getByTestId("matching-label-0").fill("Schweiz")
  await expect(band).toHaveText("2 Fragen sind unvollständig: 3, 5")
  await expect(slides(page).nth(1)).not.toHaveAccessibleDescription(/Unvollständig/)
  await band.getByRole("button", { name: "Frage 3" }).press("Enter")
  await expect(page.getByRole("textbox", { name: "Frage", exact: true })).toBeFocused()
})

test("question rail title error leaves the header in place", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "", questions: deck })
  const before = await box(page.locator("header"))
  await page.keyboard.press("Control+s")
  await expect(quizTitle(page)).toBeFocused()
  await shoot(page, "titel")
  expect(await box(page.locator("header"))).toEqual(before)
})

test("question rail delete and undo from the keyboard", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
  const first = slides(page).first()
  await first.focus()
  await page.keyboard.press("Tab")
  await expect(first.locator("..").getByRole("button", { name: "Frage 1 verschieben" })).toBeFocused()
  await first.locator("..").getByRole("button", { name: "Frage löschen" }).press("Enter")
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click()
  await expect(slides(page)).toHaveCount(deck.length - 1)
  await shoot(page, "geloescht")
  await page.getByRole("button", { name: "Rückgängig" }).press("Enter")
  await expect(first).toContainText("Hauptstadt")
  await expect(first).toBeFocused()
})

test("question rail multi selection cannot empty a quiz", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck.slice(0, 2) })
  await slides(page).first().click({ modifiers: ["Control"] })
  await slides(page).nth(1).click({ modifiers: ["Control"] })
  await shoot(page, "mehrfach")
  await expect(page.getByRole("toolbar").getByRole("button", { name: "Löschen" })).toBeDisabled()
  await expect(page.getByText("Mindestens eine Frage muss bleiben")).toBeVisible()
})

test("question rail adds after the open question with keyboard focus", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
  await page.getByRole("button", { name: "Frage hinzufügen" }).press("Enter")
  await expect(slides(page)).toHaveCount(deck.length + 1)
  await shoot(page, "neu")
  await expect(page.getByRole("textbox", { name: "Frage", exact: true })).toBeFocused()
  await expect(slides(page).nth(1)).toHaveAttribute("aria-current", "true")
})

test("question rail restores the previous type", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
  await page.getByTestId("question-type-trigger").click()
  await page.getByTestId("question-type-option-boolean").click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Typ wechseln" }).click()
  await expect(page.getByTestId("answer-input-0")).toHaveValue("Wahr")
  await shoot(page, "typ")
  await page.getByRole("button", { name: "Rückgängig" }).press("Enter")
  await expect(page.getByTestId("answer-input-1")).toHaveValue("Bern")
})

for (const action of ["Frage löschen", "Frage duplizieren"]) {
  test(`question rail opens a card with one click after: ${action}`, async ({ page }) => {
    await openFixture(page, laptop, "renderShell", { subject: "Rund um die Schweiz", questions: deck })
    await slides(page).nth(3).click()
    await slides(page).nth(3).locator("..").getByRole("button", { name: action }).click()
    if (action === "Frage löschen") await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click()
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page.locator('[id^="slide-"][aria-current="true"]')).toBeFocused()

    const next = slides(page).filter({ hasText: "Turm" })
    const target = await box(next)
    await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
    await expect(next).toHaveAttribute("aria-current", "true")
  })
}

const questionText = (page: Page) => page.getByRole("textbox", { name: "Frage", exact: true })
const chooseType = async (page: Page, type: string) => {
  await page.getByTestId("question-type-trigger").click()
  await page.getByTestId(`question-type-option-${type}`).click()
}

test("a new question goes from its type to the text and on to the solution", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [{ ...choice, question: "", answers: ["", ""], solutions: [] }] })
  await chooseType(page, "type-answer")
  await expect(questionText(page)).toBeFocused()
  await expect(page.getByRole("button", { name: "Rückgängig" })).toHaveCount(0)
  await page.keyboard.type("Hauptstadt der Schweiz?")
  await page.keyboard.press("Enter")
  await page.keyboard.type("Bern")
  await expect(slides(page).first()).toContainText("Bern")
})

test("a decimal comma counts in the maths fields", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [{
    ...choice, type: "mathematik", answers: undefined, solutions: undefined, tolerance: 0, decimals: 2,
  }] })
  for (const [field, typed, shown] of [["mathe-correct", "-0,75", "-0.75"], ["mathe-tolerance", "0,1", "0.1"]] as const) {
    await page.getByTestId(field).click()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.type(typed)
    await expect(page.getByTestId(field)).toHaveValue(shown)
  }
  await expect(slides(page).first()).toContainText("-0.75 ± 0.1")
})

const answerTime = (page: Page) => page.locator('aside input[type=number][max="120"]')

test("the wheel scrolls and leaves numbers as they are", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [{ ...slider, step: 1 }] })
  const fields = page.locator("input[type=number]")
  await expect(fields).toHaveCount(6)
  for (const field of await fields.all()) {
    const before = await field.inputValue()
    await field.click()
    await expect(field).toBeFocused()
    await page.mouse.wheel(0, 120)
    await page.mouse.wheel(0, 120)
    await expect(field).toHaveValue(before)
    await expect(field).toBeFocused()
  }
  // Leaving the field would turn a value that is still wrong into the maximum.
  const seconds = answerTime(page)
  await seconds.click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("999")
  await page.mouse.wheel(0, 120)
  await page.mouse.wheel(0, 120)
  await expect(seconds).toHaveValue("999")
  await expect(seconds).toBeFocused()
  await page.keyboard.press("Backspace")
  await expect(seconds).toHaveValue("99")
})

test("the page scrolls under a focused number field", async ({ page }) => {
  await openFixture(page, { width: 390, height: 500 }, "renderShell", { subject: TITLE, questions: [{ ...slider, step: 1 }] })
  const seconds = answerTime(page)
  await seconds.click()
  const { y } = await box(seconds)
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => (await box(seconds)).y).toBeGreaterThan(y + 50)
  await expect(seconds).toHaveValue(String(slider.time))
  await expect(seconds).toBeFocused()
})

for (const [type, add, field] of [
  ["choice", "Antwort hinzufügen", "answer-input-2"],
  ["type-answer", "Weitere Schreibweise", null],
  ["sentence-builder", "Baustein hinzufügen", null],
  ["fill-blank", "Lücke hinzufügen", "fillblank-segment-1"],
  ["matching", "Paar hinzufügen", "matching-label-1"],
  ["vokabelliste", "Zeile hinzufügen", null],
] as const) {
  test(`the cursor lands in the new field of ${type}`, async ({ page }) => {
    const pair = { options: ["wau", "miau"], correctIndex: 0 }
    await openFixture(page, laptop, "renderShell", { subject: TITLE, questions: [{
      ...choice, type, answers: type === "choice" ? ["A", "B"] : undefined, solutions: type === "choice" ? [0] : undefined,
      acceptedAnswers: ["Bern"], chunks: ["Der Hund", "bellt"], segments: ["Der Hund macht", ""], slots: [pair],
      leftItems: [{ label: "Hund", ...pair }],
      vokabel: { direction: "word-to-translation", rows: [{ word: "Hund", translation: "dog" }] },
    }] })
    const inputs = page.locator("[data-editor-fields] input:not([type=radio])")
    const count = await inputs.count()
    await page.getByRole("button", { name: add, exact: true }).last().click()
    expect(await inputs.count()).toBeGreaterThan(count)
    const focused = field ? page.getByTestId(field) : page.locator("input:focus")
    await expect(focused).toBeFocused()
    await expect(focused).toHaveValue("")
    if (type === "matching") await expect(page.getByTestId("matching-item-1-opt-1")).toHaveValue("miau")
  })
}

test("question rail test play dialog", async ({ page }) => {
  await openFixture(page, laptop, "renderShell", { subject: "Schweiz", questions: deck })
  await quizTitle(page).fill("Rund um die Schweiz")
  await page.getByTestId("editor-test-play").click()
  await expect(page.getByRole("alertdialog")).toBeVisible()
  await shoot(page, "probe")
})
const saveButton = (page: Page) => page.getByRole("button", { name: "Speichern", exact: true })

for (const action of ["Probe spielen", "Als Vorlage speichern"]) {
  test(`German confirmation keeps words intact for ${action} at 1366px`, async ({ page }) => {
    await openFixture(page, { width: 1366, height: 768 }, "renderShell", { subject: TITLE, questions: [choice] })
    await page.evaluate(() => document.body.classList.add("font-display"))
    await quizTitle(page).fill(`${TITLE}!`)
    await page.getByRole("button", { name: action, exact: true }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button")).toHaveCount(3)
    await page.evaluate(() => document.fonts.ready)
    const splitWords = await dialog.evaluate((panel) => {
      const split: string[] = []
      const range = document.createRange()
      for (const button of panel.querySelectorAll("button")) {
        const nodes = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
        while (nodes.nextNode()) {
          const node = nodes.currentNode
          for (const match of node.textContent!.matchAll(/\S+/g)) {
            range.setStart(node, match.index)
            range.setEnd(node, match.index + match[0].length)
            if (range.getClientRects().length > 1) split.push(match[0])
          }
        }
      }
      return split
    })
    expect(splitWords).toEqual([])
  })
}

test("AI help stays visible inside the dialog on a phone", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [choice] })
  const { title, help } = deManager.ai.generate
  await page.getByRole("button", { name: title }).click()
  const dialog = page.getByRole("dialog", { name: title })
  await expect(dialog.getByText(help.text)).toHaveCSS("opacity", "1")
  await expect(dialog.getByText(help.text)).toBeInViewport({ ratio: 1 })
})

const ed3Laptop = { width: 1366, height: 768 }
const ed3Slider = { ...slider, step: 1, correct: 60 }
const ed3Unscored = ["poll", "word-cloud", "brainstorm", "confidence", "micro-lesson"]

for (const viewport of [ed3Laptop, { width: 1536, height: 864 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`ED3 settings fit without scrolling for every type at ${size}`, async ({ page }) => {
    const questions = [
      choice, ed3Slider, ...Object.values(forms),
      ...["poll", "boolean", "multiple-select", "word-cloud", "brainstorm", "confidence", "micro-lesson"]
        .map((type) => ({ ...choice, type })),
    ]
    await openFixture(page, viewport, "renderShell", { subject: TITLE, questions })
    const aside = configAside(page)
    for (const [index, question] of questions.entries()) {
      await page.getByRole("button", { name: deQuizz.slideLabel.replace("{{index}}", String(index + 1)), exact: true }).click()
      if (ed3Unscored.includes(question.type)) {
        await expect(aside.getByText(deQuizz.question.config.unscored, { exact: true })).toBeInViewport({ ratio: 1 })
        await expect(points(page)).toHaveCount(0)
      } else {
        await expect(points(page)).toBeInViewport({ ratio: 1 })
      }
      expect(await aside.evaluate((el) => el.scrollHeight - el.clientHeight), question.type).toBeLessThanOrEqual(1)
      if (question.type === "slider") {
        await expect(aside.getByText("Als richtig gilt 55 bis 65")).toBeInViewport({ ratio: 1 })
        await expect(aside.getByRole("button", { name: deManager.ai.generate.title })).toBeInViewport({ ratio: 1 })
      }
      if (["choice", "slider", "poll"].includes(question.type)) await shoot(page, `${question.type}-${size}`)
    }
  })
}

test("ED3 keeps the legacy class type in the taller list and advances on Tab", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", { subject: TITLE, questions: [forms.mathematik] })
  const trigger = page.getByTestId("question-type-trigger")
  await trigger.focus()
  await page.keyboard.press("Enter")
  const list = page.getByRole("listbox")
  const current = list.getByRole("option", { name: deQuizz.type.mathematik, selected: true })
  await expect(current).toBeFocused()
  await expect(list.getByRole("option", { name: deQuizz.type.wortarten })).toHaveCount(0)
  await expect(page.getByText(deQuizz.type.classModeHint)).toBeInViewport({ ratio: 1 })
  expect((await box(list)).height).toBeGreaterThan(384)
  await shoot(page, "types-1366x768")
  await page.keyboard.press("Enter")
  await expect(trigger).toBeFocused()

  await page.keyboard.press("ArrowDown")
  await expect(current).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(list).toHaveCount(0)
  await expect(configAside(page).locator('[name="cooldown"]')).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(configAside(page).locator('[name="time"]')).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(points(page)).toBeFocused()
})

test("ED3 scores legacy double-practice questions as practice until the owner changes points", async ({ page }) => {
  const next = { ...choice, question: "Wie klingt Wind?" }
  await openFixture(page, ed3Laptop, "renderShell", {
    subject: TITLE, questions: [{ ...choice, practice: true, bonus: true }, next],
  })
  const scoring = points(page)
  await expect(scoring).toHaveValue("none")
  await scoring.selectOption("double")
  const handle = page.getByRole("button", { name: deQuizz.reorderSlideLabel.replace("{{index}}", "1") })
  const second = page.getByRole("button", { name: deQuizz.slideLabel.replace("{{index}}", "2"), exact: true })
  const from = await box(handle)
  const to = await box(second)
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, to.y + to.height - 8, { steps: 16 })
  await page.mouse.up()
  await expect(second).toContainText(choice.question)
  await expect(scoring).toHaveValue("double")
  await page.keyboard.press("Control+s")
  const lastUpdate = () => page.evaluate(() =>
    (window as unknown as { lastQuizUpdate: () => { questions: unknown[] } | undefined }).lastQuizUpdate()?.questions,
  )
  await expect.poll(lastUpdate).toMatchObject([
    { question: next.question },
    { question: choice.question, practice: false, bonus: true },
  ])
})

test("ED3 explains missing AI and sends setup through the unsaved changes dialog", async ({ page }) => {
  await openFixture(page, ed3Laptop, "renderShell", { subject: TITLE, questions: [choice], textAiConfigured: false })
  await points(page).selectOption("double")
  const ai = deManager.ai.generate
  await page.getByRole("button", { name: ai.title }).click()
  const dialog = page.getByRole("dialog", { name: ai.title })
  await expect(dialog.getByText(ai.notConfigured)).toBeVisible()
  await expect(dialog.getByLabel(ai.topic)).toHaveCount(0)
  const setup = dialog.getByRole("button", { name: ai.configure })
  await expect(setup).toBeFocused()
  await shoot(page, "ai-not-configured-1366x768")
  await page.keyboard.press("Enter")
  await expect(dialog).toHaveCount(0)
  const leaving = page.getByRole("alertdialog")
  await expect(leaving.getByRole("button", { name: deManager.editor.discard })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(leaving).toHaveCount(0)
  await expect(points(page)).toHaveValue("double")
})

for (const viewport of [ed3Laptop, { width: 390, height: 844 }]) {
  test(`ED3 reviews an AI suggestion with the keyboard at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    const ai = deManager.ai.generate
    const aiQuestion = { ...choice, question: "Was hörst du im Wald?", answers: ["Vögel", "Wellen"] }
    await openFixture(page, viewport, "renderShell", { subject: TITLE, questions: [choice], textAiConfigured: true, aiQuestion })
    const trigger = page.getByRole("button", { name: ai.title })
    await trigger.click()
    const dialog = page.getByRole("dialog", { name: ai.title })
    const topic = dialog.getByLabel(ai.topic)
    await expect(topic).toBeFocused()
    await expect(dialog.getByText("2 freie Plätze")).toBeVisible()
    await shoot(page, `ai-${viewport.width}x${viewport.height}`)
    await topic.fill("Wald")
    await page.keyboard.press("Enter")
    await expect(dialog.getByRole("heading", { name: ai.preview.label })).toBeFocused()
    await expect(dialog.getByText(aiQuestion.question)).toBeVisible()
    await shoot(page, `ai-preview-${viewport.width}x${viewport.height}`)
    await page.keyboard.press("Tab")
    await expect(dialog.getByRole("button", { name: ai.preview.discard })).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(dialog.getByRole("button", { name: ai.preview.replaceQuestion })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(page.getByRole("textbox", { name: deQuizz.question.inputLabel })).toHaveValue(aiQuestion.question)
  })
}

test("optional media keeps four answers in view and reopens a link draft on return", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE, questions: [{ ...choice, answers: ["Leise", "Laut", "Dumpf", "Hell"] }, choice],
  })
  const card = page.getByTestId("question-media-card")
  const address = page.getByTestId("media-url-input")
  await expect(card.getByRole("button", { name: "Bibliothek" })).toBeVisible()
  await expect(card.getByRole("button", { name: "Bild hochladen" })).toBeVisible()
  // One line: the label and its three buttons.
  expect((await box(card)).height).toBeLessThanOrEqual(80)
  await expect(page.getByTestId("answer-input-3")).toBeInViewport({ ratio: 1 })
  await expect(address).toBeHidden()
  await expectTouchSize(card.getByRole("button"))
  await moreMedia(page).click()
  await expect(card.getByRole("button", { name: "Beschreibung verbessern" })).toBeVisible()
  await card.getByPlaceholder("Beschreibe das Bild …").fill("Igel")
  await slides(page).nth(1).click()
  await expect(address).toBeHidden()
  await slides(page).first().click()
  await moreMedia(page).click()
  await address.fill("abc")
  await address.clear()
  await expect(address).toBeFocused()
  await address.fill("https://example.org/")
  await slides(page).nth(1).click()
  await expect(address).toBeHidden()
  await slides(page).first().click()
  await expect(address).toBeVisible()
  await expect(address).toHaveValue("https://example.org/")
})

const four = { ...choice, answers: ["Leise", "Laut", "Dumpf", "Hell"] }

for (const viewport of [{ width: 1366, height: 768 }, { width: 1536, height: 864 }]) {
  for (const file of ["hill.svg", "tall.svg"]) {
    test(`question, picture (${file}) and four answers share the screen at ${viewport.width}`, async ({ page }) => {
      await openFixture(page, viewport, "renderShell", {
        subject: TITLE, questions: [{ ...four, media: { type: "image", url: `${FIXTURE_URL}${file}` } }],
      })
      const picture = page.getByTestId("question-media-card").locator("img")
      await expect.poll(async () => (await box(picture)).height).toBeGreaterThan(100)
      expect((await box(picture)).height).toBeLessThanOrEqual(192)
      const parts = [
        page.getByRole("textbox", { name: "Frage", exact: true }), picture,
        page.getByRole("button", { name: "Bild ersetzen" }), page.getByRole("button", { name: "Bild entfernen" }),
        page.getByTestId("answer-input-0"), page.getByTestId("answer-input-3"),
      ]
      for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 })
    })
  }
}

test("changing a picture with AI is folded away and stays open while it is used", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE, questions: [{ ...four, media: { type: "image", url: "/media/hill.svg" } }, four],
  })
  const prompt = page.getByPlaceholder("Beschreibe die Änderung am Bild")
  await expect(prompt).toBeHidden()
  await page.getByText("Bild mit KI ändern").click()
  await prompt.fill("mit Schnee")
  await prompt.clear()
  await expect(prompt).toBeFocused()
  await prompt.fill("mit Schnee")
  await shoot(page, "picture-ai-open")
  await page.getByRole("button", { name: "Ändern", exact: true }).click()
  await slides(page).nth(1).click()
  await slides(page).first().click()
  // The request is still running.
  await expect(page.getByRole("button", { name: /Wird bearbeitet/ })).toBeVisible()
})

test("Enter walks from the question through the answers and never saves", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE, questions: [{ ...choice, question: "", answers: ["", "", "", ""], solutions: [] }],
  })
  await page.getByRole("textbox", { name: "Frage", exact: true }).focus()
  await page.keyboard.type("Wie klingt Stille?")
  for (const text of ["Leise", "Laut", "Dumpf"]) {
    await page.keyboard.press("Enter")
    await page.keyboard.type(text)
  }
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("answer-input-3")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("answer-input-3")).toBeFocused()
  await expect(page.getByTestId("answer-input-1")).toHaveValue("Laut")
  await expect(page.getByTestId("question-media-card").getByRole("textbox")).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { lastQuizUpdate: () => unknown }).lastQuizUpdate())).toBeUndefined()
  // Tab goes on to the mark of the same answer.
  await page.keyboard.press("Tab")
  await expect(page.getByRole("button", { name: "Antwort D als richtig markieren" })).toBeFocused()
})

test("removing the last tile by keyboard keeps the focus and can be undone", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", { subject: TITLE, questions: [four] })
  const tops = async () => (await box(page.getByTestId("answer-input-0"))).y
  const top = await tops()
  await page.getByRole("button", { name: "Antwort D entfernen" }).focus()
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("answer-input-3")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Antwort hinzufügen" })).toBeFocused()
  await expect(page.getByText("Antwort entfernt")).toBeVisible()
  await shoot(page, "answer-removed")
  await page.keyboard.press("Shift+Tab")
  await expect(page.getByRole("button", { name: "Rückgängig" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("answer-input-3")).toHaveValue("Hell")
  expect(await tops()).toBe(top)
})

test("removing an option by keyboard stays in its own pair", async ({ page }) => {
  const pair = (label: string) => ({ label, options: ["Welpe", "Kalb", "Lamm"], correctIndex: 0 })
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE, questions: [{ ...base, type: "matching", leftItems: [pair("Hund"), pair("Kuh")] }],
  })
  const second = page.getByRole("group", { name: "Paar 2", exact: true })
  await second.getByRole("button", { name: "Option 3 entfernen" }).focus()
  await page.keyboard.press("Enter")
  await expect(second.getByRole("button", { name: "Antwort hinzufügen" })).toBeFocused()

  await page.getByRole("button", { name: "Paar entfernen" }).last().focus()
  await page.keyboard.press("Enter")
  await expect(second).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Paar hinzufügen" })).toBeFocused()
})

test("marking an answer moves nothing", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE, questions: [{ ...four, solutions: [] }],
  })
  const before = await box(page.getByTestId("answer-input-0"))
  await expect(page.getByText("Markiere eine Antwort als richtig.")).toBeVisible()
  await page.getByRole("button", { name: "Antwort B als richtig markieren" }).click()
  await expect(page.getByText("Markiere eine Antwort als richtig.")).toHaveCount(0)
  expect(await box(page.getByTestId("answer-input-0"))).toEqual(before)
})

test("optional examples are folded away while they are empty", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE,
    questions: [
      { ...base, type: "word-cloud", answers: ["", ""] },
      { ...base, type: "brainstorm", answers: ["Mehr Velos"] },
    ],
  })
  const first = page.getByTestId("answer-input-0")
  await expect(first).toBeHidden()
  await page.getByText("Beispiele (freiwillig)").click()
  await expect(first).toBeVisible()
  await slides(page).nth(1).click()
  await expect(first).toHaveValue("Mehr Velos")
  await expect(first).toBeVisible()
  await first.clear()
  await expect(first).toBeFocused()
})

test("a place in a picture is drawn on the only picture of the canvas", async ({ page }) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE, questions: [{ ...forms["drop-pin"], hotspots: [] }],
  })
  const canvas = page.getByTestId("drop-pin-canvas")
  await expect(canvas).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId("question-media-card").locator("img")).toHaveCount(0)
  await expect(page.getByTestId("question-media-card").getByRole("button", { name: "Bild ersetzen" })).toBeVisible()
  const frame = await box(canvas)
  await page.mouse.move(frame.x + frame.width * 0.3, frame.y + frame.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(frame.x + frame.width * 0.6, frame.y + frame.height * 0.6, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByTestId("drop-pin-zone-0")).toBeVisible()
  await shoot(page, "drop-pin-drawn")
})

for (const viewport of [...tablets, { width: 1280, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`the editor header shows the whole title at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", { subject: "Igel", questions: [choice] })
    const title = quizTitle(page)
    // The note about unsaved changes shares the header with the title.
    await title.fill(TITLE)
    await title.blur()
    await expect(page.getByText("Ungespeicherte Änderungen")).toBeVisible()
    await shoot(page, `header-${size}`)
    if (viewport.width >= 1280) {
      expect((await box(page.locator("header"))).height).toBeLessThanOrEqual(64)
      expect((await box(slides(page).first())).height).toBeLessThanOrEqual(80)
    }
    expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    if (viewport.width < 1024) {
      const inner = await page.locator("header").evaluate((el) =>
        el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight))
      const field = await box(title)
      expect(inner - (field.x + field.width)).toBeLessThanOrEqual(8)
    }

    const levels = await page.locator("h1, h2, h3, h4").evaluateAll((all) => all.map((el) => el.tagName))
    expect(levels).toEqual(["H1", "H2", "H2", "H2"])
    // The page around the editor owns the main landmark.
    await expect(page.locator("main")).toHaveCount(0)
  })
}

const dropPin = {
  type: "drop-pin",
  question: "Wo?",
  media: { type: "image", url: `${FIXTURE_URL}star.svg` },
  hotspots: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { x: 0.6, y: 0.5, w: 0.2, h: 0.2 }],
  cooldown: 5,
  time: 20,
}

for (const viewport of tablets) {
  const size = `${viewport.width}x${viewport.height}`
  for (const hotspotSpace of ["frame", "image"]) {
    test(`a drop-pin slide (${hotspotSpace}) keeps its title and zone count at ${size}`, async ({ page }) => {
      const space = hotspotSpace === "image" ? { hotspotSpace } : {}
      await openFixture(page, viewport, "renderShell", {
        subject: TITLE,
        questions: [
          { ...dropPin, ...space },
          { ...dropPin, ...space, question: "Wo auf dem Bild versteckt sich der Igel im Winter?" },
        ],
      })
      await expect(slides(page)).toHaveCount(2)
      await expect.poll(() => slides(page).locator("img").evaluateAll((all) =>
        all.every((el) => (el as HTMLImageElement).complete))).toBe(true)
      await shoot(page, `slide-drop-pin-${hotspotSpace}-${size}`)

      const starts: number[] = []
      for (const slide of await slides(page).all()) {
        const card = await box(slide)
        const title = slide.locator("p")
        expect((await box(title)).height).toBeGreaterThanOrEqual(14)
        const count = await box(slide.getByText("2 Zonen"))
        expect(count.y).toBeGreaterThanOrEqual(card.y)
        expect(count.y + count.height).toBeLessThanOrEqual(card.y + card.height)
        const picture = await box(slide.locator("[data-pin-space]"))
        expect(picture.x).toBeGreaterThanOrEqual((await box(title)).x + (await box(title)).width)
        const text = await textRect(title)
        starts.push(text.left - card.x)
      }
      expect(Math.abs(starts[0]! - starts[1]!)).toBeLessThanOrEqual(1)
    })
  }

  test(`a long slider unit stays on one line in its slide at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE,
      questions: [{ ...slider, step: 1, unit: "kilomètres par heure" }],
    })
    const range = slides(page).getByText("50 kilomètres par heure")
    await range.waitFor()
    await shoot(page, `slide-unit-${size}`)
    const frame = await box(range)
    const text = await textRect(range)
    expect(text.lines).toBe(1)
    // The box of a fallback font may be a pixel taller than its glyphs.
    expect(text.top).toBeGreaterThanOrEqual(frame.y - 1)
    expect(text.bottom).toBeLessThanOrEqual(frame.y + frame.height + 1)
  })
}

/** The rendered text itself, not the element around it. */
const textRect = (locator: Locator) =>
  locator.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const { top, bottom, left } = range.getBoundingClientRect()
    return { top, bottom, left, lines: new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size }
  })

/** Text colour against everything painted behind it. */
const contrast = (locator: Locator) =>
  locator.evaluate((element) => {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
    const layers: string[] = []
    for (let el: Element | null = element; el; el = el.parentElement) {
      layers.unshift(getComputedStyle(el).backgroundColor)
    }
    const paint = (color: string) => {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [red, green, blue] = Array.from(context.getImageData(0, 0, 1, 1).data, (channel) => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!
    }
    const [back] = ["white", ...layers].map(paint).slice(-1)
    const front = paint(getComputedStyle(element).color)
    return (Math.max(front, back!) + 0.05) / (Math.min(front, back!) + 0.05)
  })

const words = {
  type: "wortarten",
  question: "Welche Wortarten?",
  sentence: "Igel",
  tokens: ["Igel"],
  posSet: ["Nomen", "Verb"],
  solutions: [0],
  cooldown: 5,
  time: 20,
}
const maths = { type: "mathematik", question: "Wie viel?", correct: 1, tolerance: 0, decimals: 0, cooldown: 5, time: 20 }
const errorCases: { name: string; questions: unknown[]; error: (page: Page) => Promise<Locator> }[] = [
  {
    name: "missing title",
    questions: [choice],
    error: async (page) => {
      await quizTitle(page).fill("")
      await saveButton(page).click()
      await expect(quizTitle(page)).toBeFocused()
      return page.locator("#quizz-subject-error")
    },
  },
  {
    name: "missing question",
    questions: [{ ...choice, question: "" }],
    error: async (page) => {
      await saveButton(page).click()
      return page.getByText(/^Frage 1:/)
    },
  },
  {
    name: "missing picture",
    questions: [{ ...dropPin, media: undefined, hotspots: [] }],
    error: async (page) => page.getByText("Bild erforderlich", { exact: true }),
  },
  {
    name: "zone out of range",
    questions: [dropPin],
    error: async (page) => {
      await page.getByText("Zone 1: genaue Position").click()
      await page.getByTestId("droppin-x-0").fill("200")
      return page.getByTestId("droppin-range-error-0-x")
    },
  },
  ...(["correct", "tolerance", "decimals"] as const).map((field, index) => ({
    name: `maths ${field}`,
    questions: [maths],
    error: async (page: Page) => {
      const hint = page.locator(`#mathe-${field}-hint`)
      await hint.locator("..").locator("input").fill(["", "-1", "9"][index]!)
      return hint
    },
  })),
  {
    name: "last word",
    questions: [words],
    error: async (page) => {
      await page.getByTestId("wortarten-editor-disable-0").click()
      return page.getByRole("alert")
    },
  },
]

for (const { name, questions, error } of errorCases) {
  test(`the ${name} error is readable`, async ({ page }) => {
    await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions })
    await quizTitle(page).waitFor()
    const message = await error(page)
    await expect(message).not.toBeEmpty()
    await message.scrollIntoViewIfNeeded()
    await shoot(page, `error-${name.replaceAll(" ", "-")}-390x844`)
    expect(await contrast(message)).toBeGreaterThanOrEqual(4.5)
  })
}

const fieldCases = [
  {
    name: "missing solution",
    question: { ...choice, answers: ["Leise", "Laut", "Dumpf", "Hell"], solutions: [] },
    message: "Markiere eine Antwort als richtig.",
    field: (page: Page) => page.getByRole("button", { name: /Antwort A .*richtig/ }),
    fix: (page: Page) => page.getByRole("button", { name: /Antwort B .*richtig/ }).click(),
  },
  {
    name: "blank marked answer",
    question: { ...choice, answers: ["Leise", "Laut", "Dumpf", " "], solutions: [3] },
    message: "Die als richtig markierte Antwort D ist leer.",
    field: (page: Page) => page.getByTestId("answer-input-3"),
    fix: (page: Page) => page.getByTestId("answer-input-3").fill("Hell"),
  },
  {
    name: "missing accepted answer",
    question: { ...base, type: "type-answer", acceptedAnswers: [] },
    message: "Gib mindestens eine gültige Antwort an.",
    field: (page: Page) => page.getByRole("textbox", { name: "Richtige Antwort 1" }),
    fix: (page: Page) => page.getByRole("textbox", { name: "Richtige Antwort 1" }).fill("Leise"),
  },
  {
    name: "missing second solution",
    question: { ...choice, type: "multiple-select", answers: ["Leise", "Laut", "", " "], solutions: [0] },
    message: "Wähle mindestens zwei richtige Antworten aus.",
    field: (page: Page) => page.getByRole("button", { name: /Antwort B .*richtig/ }),
    fix: (page: Page) => page.getByRole("button", { name: /Antwort B .*richtig/ }).click(),
  },
  {
    name: "marked empty answer",
    question: { ...choice, type: "multiple-select", answers: ["Leise", "Laut", "", " "], solutions: [0, 3] },
    message: "Die als richtig markierte Antwort D ist leer.",
    field: (page: Page) => page.getByTestId("answer-input-3"),
    fix: (page: Page) => page.getByTestId("answer-input-3").fill("Hell"),
  },
  {
    name: "blank line",
    question: { ...choice, type: "poll", answers: ["Leise", ""], solutions: [] },
    message: "Eine Antwort darf nicht leer sein",
    field: (page: Page) => page.getByTestId("answer-input-1"),
    fix: (page: Page) => page.getByTestId("answer-input-1").fill("Laut"),
  },
  {
    name: "missing picture",
    question: { ...dropPin, media: undefined },
    message: "Bild erforderlich",
    field: (page: Page) => page.getByTestId("media-upload"),
    fix: async (page: Page) => {
      await moreMedia(page).click()
      await page.getByTestId("media-url-input").fill(`${FIXTURE_URL}star.svg`)
      await expect(page.getByText("Bild erforderlich", { exact: true })).toBeVisible()
      await page.getByRole("button", { name: "Bild", exact: true }).click()
    },
  },
  {
    name: "wrong step",
    question: slider,
    message: "Die Schrittweite muss grösser als 0 sein",
    field: (page: Page) => configAside(page).getByLabel("Schrittweite", { exact: true }),
    fix: (page: Page) => configAside(page).getByLabel("Schrittweite", { exact: true }).fill("5"),
  },
  {
    name: "repeated blank option",
    question: { ...base, type: "fill-blank", segments: ["Der", "schläft."], slots: [{ options: ["Igel", "Fuchs", " Igel "], correctIndex: 0 }] },
    message: "Antworten dürfen nicht doppelt vorkommen.",
    field: (page: Page) => page.getByTestId("fillblank-slot-0-opt-2"),
    fix: (page: Page) => page.getByTestId("fillblank-slot-0-opt-2").fill("Dachs"),
  },
  {
    name: "repeated pair option",
    question: { ...base, type: "matching", leftItems: [
      { label: "Hund", options: ["Welpe", "Kätzchen"], correctIndex: 0 },
      { label: "Katze", options: ["Kätzchen", "Kätzchen"], correctIndex: 1 },
    ] },
    message: "Antworten dürfen nicht doppelt vorkommen.",
    field: (page: Page) => page.getByTestId("matching-item-1-opt-1"),
    fix: (page: Page) => page.getByTestId("matching-item-1-opt-1").fill("Welpe"),
  },
]

for (const { name, question, message, field, fix } of fieldCases) {
  for (const viewport of tablets) {
    const size = `${viewport.width}x${viewport.height}`
    test(`saving with a ${name} shows one message at the focused field at ${size}`, async ({ page }) => {
      await openFixture(page, viewport, "renderShell", { subject: TITLE, questions: [question] })
      await saveButton(page).click()
      const control = field(page)
      await expect(control).toBeFocused()
      await shoot(page, `field-${name.replaceAll(" ", "-")}-${size}`)
      await expect(control).toHaveAttribute("aria-invalid", "true")
      await expect(control).toHaveAccessibleDescription(message)
      const shown = page.getByText(message).filter({ visible: true })
      await expect(shown).toHaveCount(1)
      // The browser may stop a fraction of a pixel short.
      await expect(shown).toBeInViewport({ ratio: 0.95 })
      // On a small phone the message and the second answer do not both fit whole.
      await expect(control).toBeInViewport({ ratio: viewport.width < 640 ? 0.5 : 1 })

      await fix(page)
      await expect(shown).toHaveCount(0)
      await expect(control.and(page.locator('[aria-invalid="true"]'))).toHaveCount(0)
    })
  }
}

test("saving a pair without a right option turns the note at its options into the message", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [{ ...base, type: "matching", leftItems: [
    { label: "Hund", options: ["Welpe", "Kätzchen"], correctIndex: 0 },
    { label: "Katze", options: ["Welpe", "Kätzchen"], correctIndex: -1 },
  ] }] })
  await saveButton(page).click()
  const option = page.getByTestId("matching-item-1-correct-0")
  await expect(option).toBeFocused()
  await expect(option).toHaveAccessibleDescription("Markiere eine Antwort als richtig.")
  // Each pair has its note, and none stands above the question as well.
  const notes = page.getByText("Markiere eine Antwort als richtig.").filter({ visible: true })
  await expect(notes).toHaveCount(2)
  const color = (index: number) => notes.nth(index).evaluate((el) => getComputedStyle(el).color)
  await expect.poll(() => color(1)).not.toBe(await color(0))
  await expect(notes.nth(1)).toBeInViewport({ ratio: 1 })
  await shoot(page, "field-missing-pair-option-390x844")

  await page.getByTestId("matching-item-1-correct-1").check()
  await expect.poll(() => color(1)).toBe(await color(0))
})

// Hidden labels made the whole editor scrollable, and moving to the mistake took the header along.
for (const viewport of [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`the editor header stays in place after a failed save at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", {
      subject: TITLE,
      // The picture pushes the answers below the fold.
      questions: [{
        ...choice, answers: ["Leise", "Laut", "Dumpf", "Hell"], solutions: [],
        media: { type: "image", url: `${FIXTURE_URL}tall.svg` },
      }],
    })
    await expect.poll(() => page.getByTestId("question-media-card").locator("img").evaluate((el) => el.clientHeight)).toBeGreaterThan(0)
    await saveButton(page).click()
    await expect(page.getByRole("button", { name: /Antwort A .*richtig/ })).toBeFocused()
    await expect(page.getByText("Markiere eine Antwort als richtig.", { exact: true })).toBeInViewport({ ratio: 1 })
    await shoot(page, `failed-save-${size}`)
    const expectHeader = async () => {
      expect(await page.locator(".console-shell").evaluate((el) => el.scrollTop)).toBe(0)
      await expect(page.locator("header")).toBeInViewport({ ratio: 1 })
    }
    await expectHeader()

    await page.getByRole("button", { name: /Antwort D .*richtig/ }).click()
    await expectHeader()
    await saveButton(page).click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
  })
}

test("saving with an open word list leads to its create button and an empty one to the first word", async ({ page }) => {
  const list = forms.vokabelliste
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE,
    questions: [{ ...list, question: "" }, { ...list, vokabel: { ...list.vokabel, rows: [{ word: "", translation: "" }] } }],
  })
  const message = /Mach aus der Wortliste zuerst Fragen/
  await saveButton(page).click()
  const create = page.getByRole("button", { name: "Fragen erstellen" })
  await expect(create).toBeFocused()
  await expect(create).toHaveAccessibleDescription(message)
  await expect(create).toBeInViewport({ ratio: 1 })
  await expect(page.getByText(message).filter({ visible: true })).toBeInViewport({ ratio: 1 })

  await create.click()
  await expect(slides(page)).toHaveCount(3)
  await saveButton(page).click()
  await expect(page.getByRole("textbox", { name: "Wort", exact: true })).toBeFocused()
  await expect(page.getByText(/^Frage 3:/)).toHaveText(message)
})

test("a rejected drop-pin URL keeps the image requirement at the field until attachment", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE, questions: [{ ...dropPin, media: undefined }],
  })
  const address = page.getByTestId("media-url-input")
  const image = page.getByRole("button", { name: "Bild", exact: true })
  const required = page.getByText("Bild erforderlich", { exact: true })
  const invalidUrl = "Die Medien-URL muss eine gültige URL sein"
  await moreMedia(page).click()
  await address.fill("not a URL")
  await image.click()
  await moreMedia(page).click()
  await expect(address).toBeHidden()
  await saveButton(page).click()
  await expect(address).toBeFocused()
  await expect(address).toHaveAccessibleDescription(invalidUrl)
  await expect(page.getByText(invalidUrl).filter({ visible: true })).toHaveCount(1)
  await expect(required).toBeVisible()

  await address.fill(dropPin.media.url)
  await expect(address).not.toHaveAttribute("aria-invalid", "true")
  await expect(required).toBeVisible()
  await image.click()
  await expect(required).toHaveCount(0)
  await expect(slides(page).locator("img")).toHaveAttribute("src", dropPin.media.url)
})

test("editing a legacy media URL keeps it until a replacement is attached", async ({ page }) => {
  const media = { url: `${FIXTURE_URL}old.svg` }
  const replacement = `${FIXTURE_URL}star.svg`
  await openFixture(page, { width: 1366, height: 768 }, "renderShell", {
    subject: TITLE, questions: [{ ...choice, media }],
  })
  const address = page.getByTestId("media-url-input")
  const savedQuestion = () => page.evaluate(() =>
    (window as unknown as { lastQuizUpdate: () => { questions: unknown[] } | undefined })
      .lastQuizUpdate()?.questions[0],
  )
  await address.fill(replacement)
  await saveButton(page).click()
  expect(await savedQuestion()).toBeUndefined()
  await expect(address).toBeFocused()
  await expect(address).toHaveAccessibleDescription(/Wähle den Medientyp vor dem Speichern/)

  await address.clear()
  await saveButton(page).click()
  expect(await savedQuestion()).toMatchObject({ media })
  await expect(page.getByRole("alertdialog")).toBeVisible()
  await page.keyboard.press("Escape")

  await address.fill(replacement)
  await page.getByRole("button", { name: "Bild", exact: true }).click()
  await saveButton(page).click()
  expect(await savedQuestion()).toMatchObject({ media: { type: "image", url: replacement } })
  expect(await savedQuestion()).not.toHaveProperty("mediaUrlDraft")
})

test("a restored draft with an unknown type and empty title remains editable", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE, questions: [choice], draftQuestions: [{ ...choice, type: "retired-type", question: "" }],
  })
  await page.getByRole("button", { name: "Wiederherstellen", exact: true }).click()
  await expect(slides(page)).toContainText("Unbekannter Fragetyp")
  const title = page.getByRole("textbox", { name: "Frage", exact: true })
  await title.fill("Wiederhergestellte Frage")
  await page.getByTestId("question-type-trigger").click()
  await page.getByTestId("question-type-option-choice").click()
  await expect(slides(page)).toContainText("Wiederhergestellte Frage")
  await saveButton(page).click()
  await expect(page.getByRole("alertdialog")).toContainText("Quiz wurde zwischenzeitlich geändert")
})

test("a drop-pin question with a video leads to the upload button", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", {
    subject: TITLE, questions: [{ ...dropPin, media: { type: "video", url: `${FIXTURE_URL}clip.mp4` } }],
  })
  await saveButton(page).click()
  const upload = page.getByTestId("media-upload")
  await expect(upload).toBeFocused()
  await expect(upload).toHaveAccessibleDescription("Frage 1: Bild erforderlich")
  await expect(page.getByText("Bild erforderlich").filter({ visible: true })).toHaveCount(1)
})

test("a mistake found while leaving is focused once the dialog is gone", async ({ page }) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions: [choice] })
  await quizTitle(page).fill("")
  await page.getByTestId("editor-exit").click()
  const dialog = page.getByRole("alertdialog")
  await dialog.getByRole("button", { name: "Speichern" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(quizTitle(page)).toBeFocused()
})

for (const viewport of tablets) {
  const size = `${viewport.width}x${viewport.height}`
  test(`the conflict dialog names both losses and marks overwriting as dangerous at ${size}`, async ({ page }) => {
    await openFixture(page, viewport, "renderShell", { subject: TITLE, questions: [choice] })
    const saveColor = await saveButton(page).evaluate((el) => getComputedStyle(el).backgroundColor)
    await saveButton(page).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeFocused()
    await shoot(page, `conflict-${size}`)
    const buttons = dialog.getByRole("button")
    await expectTouchSize(buttons)
    const frames = await Promise.all((await buttons.all()).map(box))
    if (viewport.width < 640) {
      expect(new Set(frames.map((frame) => frame.width)).size).toBe(1)
      expect(new Set(frames.map((frame) => frame.y)).size).toBe(3)
    } else {
      expect(new Set(frames.map((frame) => frame.y)).size).toBe(1)
    }
    await expect(dialog).toContainText("«Neu laden» verwirft deine ungespeicherten Änderungen")
    await expect(dialog).toContainText("«Trotzdem überschreiben» ersetzt den gespeicherten Stand")

    const overwrite = dialog.getByRole("button", { name: "Trotzdem überschreiben" })
    const [color, danger] = await overwrite.evaluate((el) => {
      const probe = document.createElement("div")
      probe.style.backgroundColor = "var(--status-offline-bg)"
      el.append(probe)
      const expected = getComputedStyle(probe).backgroundColor
      probe.remove()
      return [getComputedStyle(el).backgroundColor, expected]
    })
    expect(color).toBe(danger)
    expect(color).not.toBe(saveColor)
  })
}

for (const [type, question] of Object.entries({ ...forms, slider })) {
  test(`every control shows the same focus outline in the ${type} form`, async ({ page }) => {
    await openFixture(page, { width: 1366, height: 768 }, "renderEditor", question)
    const primary = await page.evaluate(() => {
      const probe = document.createElement("div")
      probe.style.color = "var(--color-primary)"
      document.querySelector(".console-shell")?.appendChild(probe)
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    })
    const inForm = await lastCanvasBlock(page).locator("input, textarea, select, button, [tabindex]").count()
    const seen = new Set<string>()
    const wrong: string[] = []
    for (let step = 0; step < 90; step += 1) {
      await page.keyboard.press("Tab")
      const focused = await page.evaluate(async () => {
        // Reduced motion leaves a 0.001ms transition on every property.
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        const el = document.activeElement as HTMLElement | null
        // The media card and the type picker belong to other components.
        if (!el || el === document.body || el.closest('[data-testid="question-media-card"], [data-testid="question-type-trigger"]')) return null
        const style = getComputedStyle(el)
        const id = `${el.tagName}|${el.getAttribute("data-testid") ?? el.getAttribute("aria-label") ?? el.textContent}|${[...document.querySelectorAll("*")].indexOf(el)}`
        return { id, outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineOffset} ${style.outlineColor}` }
      })
      if (!focused) continue
      seen.add(focused.id)
      if (focused.outline !== `solid 2px 2px ${primary}`) wrong.push(`${focused.id}: ${focused.outline}`)
    }
    // The walk must have gone through the whole form, not just the header.
    expect(seen.size).toBeGreaterThanOrEqual(inForm)
    expect([...new Set(wrong)]).toEqual([])
  })
}

for (const [type, question] of Object.entries(forms)) {
  test(`cards of the ${type} form match the question card`, async ({ page }) => {
    await openFixture(page, { width: 1366, height: 768 }, "renderEditor", question)
    const surface = (locator: Locator) =>
      locator.evaluate((el) => {
        const style = getComputedStyle(el)
        return { radius: style.borderTopLeftRadius, shadow: style.boxShadow }
      })
    const title = await surface(page.locator("main textarea").first().locator(".."))
    await shoot(page, `cards-${type}-1366x768`)
    expect(await surface(typeCard(page))).toEqual(title)
    if (type === "vokabelliste") return
    const media = page.getByTestId("question-media-card")
    expect(await surface(media)).toEqual(title)
    // The empty media card sits flat inside it.
    if (type !== "drop-pin") {
      const inner = media.getByText("Bild, Video oder Ton (freiwillig)").locator("../..")
      // shadow-none computes to a list of transparent layers.
      const { shadow } = await surface(inner)
      expect(shadow.replaceAll("rgba(0, 0, 0, 0)", "")).not.toContain("rgb")
      await expect(inner).toHaveCSS("border-top-width", "0px")
    }
  })
}

/** Tabs through the card and expects every stop right of or below the one before. */
const expectTabOrder = async (page: Page, card: Locator) => {
  await card.locator("input").first().focus()
  const stops: { x: number; y: number; width: number; height: number }[] = []
  while (await card.evaluate((el) => el.contains(document.activeElement))) {
    // Relative to the card: focusing scrolls the page under the measurement.
    const frame = await box(card)
    const stop = await box(card.locator(":focus"))
    stops.push({ ...stop, x: stop.x - frame.x, y: stop.y - frame.y })
    await page.keyboard.press("Tab")
  }
  // Three rows of at least an input and two buttons.
  expect(stops.length).toBeGreaterThanOrEqual(9)
  for (const [index, next] of stops.slice(1).entries()) {
    const last = stops[index]
    const below = next.y >= last.y + last.height - 1
    const beside = next.y < last.y + last.height && next.x >= last.x + last.width
    expect(below || beside, `stop ${index + 2} jumps back`).toBe(true)
  }
}

for (const viewport of [{ width: 375, height: 667 }, { width: 820, height: 1180 }]) {
  const size = `${viewport.width}x${viewport.height}`
  for (const type of ["sentence-builder", "sequencing"] as const) {
    test(`${type} tabs in the order shown at ${size}`, async ({ page }) => {
      await openFixture(page, viewport, "renderEditor", forms[type])
      await expectTabOrder(page, typeCard(page))
    })
  }
}

for (const [type, add, group] of [
  ["fill-blank", "Lücke hinzufügen", "Lücke"],
  ["matching", "Paar hinzufügen", "Paar"],
] as const) {
  test(`${type} names each option group`, async ({ page }) => {
    await openFixture(page, { width: 375, height: 667 }, "renderEditor", forms[type])
    await page.getByRole("button", { name: add }).click()
    for (const index of [1, 2]) {
      const options = page.getByRole("group", { name: `${group} ${index}`, exact: true })
      await expect(options.getByRole("radio", { name: "Richtige Option 1" })).toBeVisible()
    }
  })
}

test("the public sentence builder tabs in the order shown at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderSubmit")
  await page.getByTestId("question-type-trigger").click()
  await page.getByRole("option", { name: /Satzbau/ }).click()
  const card = page.locator("#submit-section-answers div.z-10").filter({ has: page.locator("input") })
  await card.locator("input").first().fill(LONG)
  await card.getByRole("button", { name: "In Bausteine teilen" }).click()
  await expectTabOrder(page, card)
})

test("the public sentence builder keeps every control inside its card at 375", async ({ page }) => {
  await openFixture(page, { width: 375, height: 667 }, "renderSubmit")
  await page.getByTestId("question-type-trigger").click()
  await page.getByRole("option", { name: /Satzbau/ }).click()
  const card = page.locator("#submit-section-answers div.z-10").filter({ has: page.locator("input") })
  await card.scrollIntoViewIfNeeded()
  await card.locator("input").first().fill(LONG)
  await card.getByRole("button", { name: "In Bausteine teilen" }).click()
  await shoot(page, "submit-sentence-375x667")
  await expectInside(card)
  await expectTouchSize(card.locator("button"))
})
