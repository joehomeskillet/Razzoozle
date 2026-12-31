// Shared Vite bundle fixture, render helpers and assertions for editor-* layout specs.
// Builds the editor, submit and catalog pages once per worker without a server.
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import deManager from "../../locales/de/manager.json" with { type: "json" }
import deQuizz from "../../locales/de/quizz.json" with { type: "json" }
import { app } from "./fixtures/app"

export { deManager, deQuizz }

const SRC = fileURLToPath(new URL("../../", import.meta.url))
export const FIXTURE_URL = "https://editor-layout-fixture.invalid/"
const ENTRY = "editor-layout-fixture"
const SOCKET = "editor-layout-socket"
const SHOTS =
  process.env.ED3_SHOTS_DIR ??
  process.env.DP15_SHOTS_DIR ??
  process.env.DP18_SHOTS_DIR ??
  process.env.DP11_SHOTS_DIR ??
  process.env.DP6_SHOTS_DIR

const fixture = { js: "", css: "" }
let bundlePromise: Promise<void> | undefined

export const TITLE = "Der Igel im Laubhaufen"
export const LONG = "Gemeindeversammlung und Gesamtschulkommission."

export const slider = {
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

export const choice = {
  type: "choice",
  question: "Wie klingt Stille?",
  answers: ["Leise", "Laut"],
  solutions: [0],
  cooldown: 5,
  time: 20,
}

export const four = { ...choice, answers: ["Leise", "Laut", "Dumpf", "Hell"] }

export const base = { question: "Wie klingt Stille?", cooldown: 5, time: 20 }

export const audio = { type: "audio", url: `${FIXTURE_URL}tone.wav` }
export const hill = { type: "image", url: `${FIXTURE_URL}hill.svg` }

export const libraryImage = (id: string, filename: string) => ({
  id,
  filename,
  url: `${FIXTURE_URL}${filename}`,
  category: "questions",
  type: "image",
})

export const forms = {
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

export const dropPin = {
  type: "drop-pin",
  question: "Wo?",
  media: { type: "image", url: `${FIXTURE_URL}star.svg` },
  hotspots: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { x: 0.6, y: 0.5, w: 0.2, h: 0.2 }],
  cooldown: 5,
  time: 20,
}

export const deck = [
  { ...choice, question: "Wie heisst die Hauptstadt der Schweiz?", answers: ["Basel", "Bern", "Zürich", "Genf"], solutions: [1] },
  { ...choice, type: "boolean", question: "Der Rhein fliesst durch Basel.", answers: ["Wahr", "Falsch"] },
  { ...choice, question: "Wie viele Kantone gibt es?", answers: ["23", "26"], solutions: [1], bonus: true },
  { ...choice, question: "Welcher See ist hier abgebildet?", media: { type: "image", url: FIXTURE_URL + "see.svg" } },
  { ...slider, step: 1, question: "Wie hoch ist der Turm?", unit: "m" },
  { ...choice, question: "Auf welchem Pass beginnt die Fahrt ins Tessin?" },
  { ...choice, question: "In welcher Stadt steht das Bundeshaus?" },
]

export const phones = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 440, height: 956 },
]

export const tablets = [
  { width: 375, height: 667 },
  { width: 820, height: 1180 },
  { width: 1366, height: 768 },
]

export const laptop = { width: 1366, height: 768 }

export const formSizes = [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
]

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

const buildFixtureBundle = async () => {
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
              // Every request in order, also those with an acknowledgement.
              export const requests = []
              /** Deliver a server event whose data the test only knows after the request. */
              export const deliver = (name, data) => {
                for (const callback of listeners.get(name) ?? []) callback(data)
              }
              const socket = {
                connected: true,
                // Requests with a time limit are answered through their acknowledgement.
                timeout: () => ({
                  emit(event, payload, ack) {
                    requests.push([event, payload])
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
                  requests.push([event, payload])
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
                socket, isConnected: !window.editorOffline, clientId: "client-0",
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
            import { createElement, useEffect, useState } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
            import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
            import QuizzEditorShell from "@razzoozle/web/features/quizz/components/QuizzEditorShell"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { SliderBoard } from "@razzoozle/web/features/game/phone/answers/SliderBoard"
            import { QuizzEditorProvider, useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
            import SubmitPage from "@razzoozle/web/features/submission/SubmitPage/SubmitPage"
            import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
            import { MicroLessonViewer } from "@razzoozle/web/features/game/components/answers/MicroLessonViewer"
            import { SlotDropdownBoard } from "@razzoozle/web/features/game/components/answers/SlotDropdownBoard"
            import ResultModal from "@razzoozle/web/features/manager/components/ResultModal"
            import { SubmissionQuestionView } from "@razzoozle/web/features/manager/components/configurations/submissions/SubmissionQuestionView"
            import { MediaDialog } from "@razzoozle/web/features/quizz/components/MediaDialog"
            import CatalogPickerModal from "@razzoozle/web/features/quizz/components/CatalogPickerModal"
            import { CatalogQuestionModal } from "@razzoozle/web/features/manager/components/configurations/catalog/CatalogQuestionModal"
            import { EVENTS } from "@razzoozle/common/constants"
            import { deliver, replies, requests, sent } from "${SOCKET}"
            import Toaster from "@razzoozle/web/components/Toaster"
            import i18n from "@razzoozle/web/i18n"

            const prepare = async () => {
              await i18n.changeLanguage(window.editorLanguage ?? "de")
              await i18n.loadNamespaces(["quizz", "errors", "game", "submit", "manager"])
            }

            // Same height chain as QuizzEditorShell (header, rail, canvas) without
            // the header's router. The header stand-in is as high as the real one.
            window.renderEditor = async (question) => {
              await prepare()
              createRoot(document.getElementById("root")).render(
                createElement(QuizzEditorProvider, {
                  initialData: { id: "quiz-1", subject: "Winter", questions: [question] },
                }, createElement("div", { className: "relative flex h-svh flex-col overflow-hidden" },
                  createElement("div", { className: "console-shell relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden bg-surface" },
                    createElement("div", { className: "flex h-31 shrink-0 items-center border-b border-line px-4 text-lg font-semibold text-ink" }, "Winter"),
                    createElement("div", { className: "flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row md:pl-4" },
                      createElement("div", { className: "hidden shrink-0 md:block md:w-56.25 lg:w-75" }),
                      createElement("main", { className: "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:ml-1.75 md:border-l md:border-line lg:ml-3.5" },
                        createElement(QuestionEditor, { lead: createElement("p", null, "Frage 1 von 1") }),
                      ),
                    ),
                  ),
                )),
              )
              await document.fonts.ready
            }

            // Saving needs a change. The design shows only in the quiz options.
            const UnsavedChange = () => {
              const { setThemeId } = useQuizzEditor()
              useEffect(() => setThemeId("fixture"), [])
              return null
            }

            // The whole editor of a stored quiz. Every save ends in a conflict.
            window.renderShell = async ({ subject, questions, draftQuestions, unchanged, textAiConfigured, imageAiConfigured, aiQuestion, klassenEnabled, toasts, library }) => {
              await prepare()
              if (library) replies[EVENTS.MEDIA.LIST] = [EVENTS.MEDIA.DATA, library]
              replies[EVENTS.QUIZZ.UPDATE] = [EVENTS.QUIZZ.ERROR, "errors:quizz.conflict"]
              if (aiQuestion) replies[EVENTS.AI.GENERATE_QUESTION] = [EVENTS.AI.QUESTION_GENERATED, { question: aiQuestion }]
              useManagerStore.setState({ username: "test", role: "admin", config: { themeTemplates: [], textAiConfigured, imageAiConfigured, klassenEnabled } })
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
                  }, !unchanged && !draftQuestions && createElement(UnsavedChange), createElement(QuizzEditorShell), toasts && createElement(Toaster)),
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
            window.requests = requests
            window.deliver = deliver

            const mount = async (element) => {
              await prepare()
              createRoot(document.getElementById("root")).render(element)
              await document.fonts.ready
            }

            function PlayerSlider(question) {
              const [value, onChange] = useState(null)
              return createElement(SliderBoard, { question, value, onChange, onSubmit() {}, prefix: "" })
            }
            window.renderPlayerSlider = (slider) => mount(createElement(PlayerSlider, slider))

            window.renderMathLesson = (slides) => mount(createElement(MicroLessonViewer, { slides }))
            window.renderMathSlot = (props) => mount(createElement(SlotDropdownBoard, {
              ...props, i18nPrefix: "matching",
            }))
            window.renderSubmissionPreview = (question) => mount(createElement(SubmissionQuestionView, { question }))
            function MathResultModal({ result }) {
              const [view, onViewChange] = useState("fragen")
              return createElement(ResultModal, { result, view, onViewChange, onClose() {}, onShare() {} })
            }
            window.renderResultModal = (result) => mount(createElement(MathResultModal, { result }))

            // As on the study page: a plain block container.
            window.renderMedia = (media) => mount(
              createElement("div", { className: "p-4" }, createElement(QuestionMedia, { media })),
            )

            window.renderLibrary = async (items) => {
              replies[EVENTS.MEDIA.LIST] = [EVENTS.MEDIA.DATA, items]
              await mount(createElement(QuizzEditorProvider, null, createElement(MediaDialog, {
                open: true, onOpenChange() {}, onFile() {}, onPick(media) { window.picked = media },
              })))
              const tab = () => [...document.querySelectorAll("button")].find((button) => button.textContent === "Aus Razzoozle")
              while (!tab()) await new Promise(requestAnimationFrame)
              tab().click()
            }

            window.renderCatalogPicker = (argument) => {
              const { entries, quiz } = Array.isArray(argument) ? { entries: argument } : argument
              replies[EVENTS.CATALOG.LIST] = [EVENTS.CATALOG.DATA, entries]
              if (quiz) {
                replies[EVENTS.QUIZZ.GET] = [EVENTS.QUIZZ.DATA, quiz]
                useManagerStore.setState({ config: { quizz: [{ id: quiz.id, subject: quiz.subject }] } })
              }
              return mount(createElement(CatalogPickerModal, { open: true, existing: [], onClose() {}, onPick() {} }))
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
}

export const ensureEditorBundle = () => (bundlePromise ??= buildFixtureBundle())

export const registerEditorFixture = () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } })
  test.beforeAll(async () => {
    test.setTimeout(180_000)
    await ensureEditorBundle()
  })
}

export type Render =
  | "renderEditor"
  | "renderShell"
  | "renderSubmit"
  | "renderMedia"
  | "renderPlayerSlider"
  | "renderLibrary"
  | "renderCatalog"
  | "renderCatalogPicker"
  | "renderMathLesson"
  | "renderMathSlot"
  | "renderSubmissionPreview"
  | "renderResultModal"

// Files named "late-…" are answered only once `held` resolves.
export const openFixture = async (
  page: Page,
  viewport: { width: number; height: number },
  render: Render,
  argument?: unknown,
  held?: Promise<void>,
) => {
  await ensureEditorBundle()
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
    if (render === "renderSubmissionPreview" && app.html) {
      const path = new URL(url).pathname
      if (path === "/party/editor") return route.fulfill({ contentType: "text/html", body: app.html })
      if (path === "/app.js") return route.fulfill({ contentType: "text/javascript", body: app.js })
      if (path === "/app.css") return route.fulfill({ contentType: "text/css", body: app.css })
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

export const shoot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" })
}

export const box = async (locator: Locator) => {
  const rect = await locator.boundingBox()
  if (!rect) throw new Error("Element has no box")
  return rect
}

export const configAside = (page: Page) =>
  page.locator("aside").filter({ has: page.getByTestId("question-type-trigger") })

export const points = (page: Page) =>
  configAside(page).getByRole("combobox", { name: deQuizz.question.config.scoring })

/** Opens the media dialog of the open question at one of its sources. */
export const openMedia = async (page: Page, source: "Datei vom Gerät" | "Aus Razzoozle" | "Link" | "Bild mit KI erzeugen") => {
  await page.getByTestId("media-upload").click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("button", { name: source, exact: true }).click()
  return dialog
}

/** On a phone, type, time and points are folded in below the question. */
export const openSettings = async (page: Page) => {
  const summary = configAside(page).locator("summary").first()
  await summary.waitFor({ state: "attached" })
  if (await summary.isVisible()) await summary.click()
}

/** On a phone, the question list is a page of its own. */
export const openList = async (page: Page) => {
  const trigger = page.getByRole("button", { name: "Fragenliste", exact: true })
  await slides(page).first().waitFor({ state: "attached" })
  if (await trigger.isVisible()) await trigger.click()
}

/** The form of the open question type: the block between the question text and the media. */
export const typeBlock = (page: Page) => page.locator("main > div > div").first().locator("> div").nth(1)
export const typeCard = (page: Page) => typeBlock(page).locator("> div")

/** Nothing scrolls sideways and every control ends inside the card. */
export const expectInside = async (card: Locator) => {
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  const frame = await box(card)
  for (const control of await card.locator("input, textarea, select, button").all()) {
    const rect = await box(control)
    expect(rect.x).toBeGreaterThanOrEqual(frame.x)
    expect(rect.x + rect.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5)
  }
}

export const expectTouchSize = async (targets: Locator) => {
  expect(await targets.count()).toBeGreaterThan(0)
  for (const target of await targets.all()) {
    const rect = await box(target)
    expect(Math.round(rect.width)).toBeGreaterThanOrEqual(44)
    expect(Math.round(rect.height)).toBeGreaterThanOrEqual(44)
  }
}

export const quizTitle = (page: Page) => page.locator("#quizz-subject-input")
export const slides = (page: Page) => page.locator('[id^="slide-"][role=button]')
export const saveButton = (page: Page) => page.getByRole("button", { name: "Speichern", exact: true })

/** The rendered text itself, not the element around it. */
export const textRect = (locator: Locator) =>
  locator.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const { top, bottom, left } = range.getBoundingClientRect()
    return { top, bottom, left, lines: new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size }
  })

/** Text colour against everything painted behind it. */
export const contrast = (locator: Locator) =>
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

/** Tabs through the card and expects every stop right of or below the one before. */
export const expectTabOrder = async (page: Page, card: Locator) => {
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

export const expectNoHitsSearchClears = async (
  page: Page,
  name: string,
  render: Render,
  entries: unknown[],
  hit: RegExp,
  viewport: { width: number; height: number },
) => {
  const size = `${viewport.width}x${viewport.height}`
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
}

interface SampleFile {
  name: string
  type: string
  /** A picture of this size. Without it the file holds only `text`. */
  size?: [width: number, height: number]
  /** Noise hardly compresses, "half" leaves the right half transparent. */
  fill?: "noise" | "half"
  /** EXIF orientation 6, as phones store upright photos. */
  turned?: boolean
  text?: string
  /** Other flavours on the same clipboard. */
  also?: Record<string, string>
}

/** Drops or pastes a file the way the browser hands it over. Resolves to its size and whether it was taken. */
export const giveFile = (target: Locator, gesture: "drop" | "paste", file: SampleFile) =>
  target.evaluate(async (element, { gesture, file }) => {
    let parts: BlobPart[] = [file.text ?? ""]
    if (file.size) {
      const [width, height] = file.size
      const tile = document.createElement("canvas")
      tile.width = 256
      tile.height = 256
      const ink = tile.getContext("2d")!
      const pixels = ink.createImageData(256, 256)
      if (file.fill === "noise") {
        for (let at = 0; at < pixels.data.length; at += 65_536) crypto.getRandomValues(pixels.data.subarray(at, at + 65_536))
      }
      for (let at = 3; at < pixels.data.length; at += 4) pixels.data[at] = 255
      ink.putImageData(pixels, 0, 0)
      const canvas = document.createElement("canvas")
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext("2d")!
      context.fillStyle = context.createPattern(tile, "repeat")!
      context.fillRect(0, 0, file.fill === "half" ? width / 2 : width, height)
      const blob = (await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, file.type, 1) }))!
      const exif = [
        0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8,
        0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
      ]
      parts = file.turned ? [blob.slice(0, 2), new Uint8Array(exif), blob.slice(2)] : [blob]
    }
    const given = new File(parts, file.name, { type: file.type })
    const data = new DataTransfer()
    for (const [type, value] of Object.entries(file.also ?? {})) data.setData(type, value)
    data.items.add(given)
    const init = { bubbles: true, cancelable: true }
    const event = gesture === "drop"
      ? new DragEvent("drop", { ...init, dataTransfer: data })
      : new ClipboardEvent("paste", { ...init, clipboardData: data })
    return { bytes: given.size, taken: !element.dispatchEvent(event) }
  }, { gesture, file })

/** The files sent with this request, as the server would receive them. */
export const sentFiles = (page: Page, request: string) =>
  page.evaluate((request) => {
    const { requests } = window as unknown as { requests: [string, { filename: string; dataUrl: string; category?: string }][] }
    return Promise.all(requests.filter(([event]) => event === request).map(async ([, { dataUrl, ...rest }]) => {
      const blob = await (await fetch(dataUrl)).blob()
      const sent = { ...rest, type: blob.type, bytes: blob.size }
      if (!blob.type.startsWith("image/")) return sent
      const picture = await createImageBitmap(blob)
      const { width, height } = picture
      const context = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d")!
      context.drawImage(picture, 0, 0)
      // How opaque the middle of the left and of the right half is.
      const alpha = [0.25, 0.75].map((x) => context.getImageData(Math.floor(width * x), height >> 1, 1, 1).data[3])
      return { ...sent, width, height, alpha }
    }))
  }, request)

export type AddFocusEntry = readonly [type: string, add: string, field: string | null]

export const expectAddFocus = async (page: Page, [type, add, field]: AddFocusEntry) => {
  const pair = { options: ["wau", "miau"], correctIndex: 0 }
  await openFixture(page, laptop, "renderShell", {
    subject: TITLE,
    questions: [{
      ...choice,
      type,
      answers: type === "micro-lesson" ? ["A"] : undefined,
      solutions: undefined,
      acceptedAnswers: ["Bern"],
      chunks: ["Der Hund", "bellt"],
      segments: ["Der Hund macht", ""],
      slots: [pair],
      leftItems: [{ label: "Hund", ...pair }],
      vokabel: { direction: "word-to-translation", rows: [{ word: "Hund", translation: "dog" }] },
    }],
  })
  const inputs = page.locator("[data-editor-fields] input:not([type=radio])")
  const count = await inputs.count()
  await page.getByRole("button", { name: add, exact: true }).last().click()
  expect(await inputs.count()).toBeGreaterThan(count)
  const focused = field ? page.getByTestId(field) : page.locator("input:focus")
  await expect(focused).toBeFocused()
  await expect(focused).toHaveValue("")
  if (type === "matching") await expect(page.getByTestId("matching-item-0-opt-1")).toHaveValue("miau")
}

export interface ErrorCase {
  name: string
  questions: unknown[]
  error: (page: Page) => Promise<Locator>
}

export const expectReadableError = async (page: Page, { name, questions, error }: ErrorCase) => {
  await openFixture(page, { width: 390, height: 844 }, "renderShell", { subject: TITLE, questions })
  await quizTitle(page).waitFor()
  const message = await error(page)
  await expect(message).not.toBeEmpty()
  await message.scrollIntoViewIfNeeded()
  await shoot(page, `error-${name.replaceAll(" ", "-")}-390x844`)
  expect(await contrast(message)).toBeGreaterThanOrEqual(4.5)
}

export interface FieldCase {
  name: string
  question: unknown
  message: string
  field: (page: Page) => Locator
  fix: (page: Page) => Promise<void>
}

export const expectFieldErrorMessage = async (
  page: Page,
  { name, question, message, field, fix }: FieldCase,
  viewport: { width: number; height: number },
) => {
  const size = `${viewport.width}x${viewport.height}`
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
  await expect(shown).toBeInViewport({ ratio: 0.99 })
  await expect(control).toBeInViewport({ ratio: 0.99 })

  await fix(page)
  await expect(shown).toHaveCount(0)
  await expect(control.and(page.locator('[aria-invalid="true"]'))).toHaveCount(0)
}

export const expectFormFocusOutline = async (page: Page, question: unknown) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderEditor", question)
  const primary = await page.evaluate(() => {
    const probe = document.createElement("div")
    probe.style.color = "var(--color-primary)"
    document.querySelector(".console-shell")?.appendChild(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  })
  const inForm = await typeBlock(page).locator("input, textarea, select, button, [tabindex]").count()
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
}

export const expectFormCardsMatch = async (page: Page, type: string, question: unknown) => {
  await openFixture(page, { width: 1366, height: 768 }, "renderEditor", question)
  const surface = (locator: Locator) =>
    locator.evaluate((el) => {
      const style = getComputedStyle(el)
      // shadow-none computes to a list of transparent layers.
      return { radius: style.borderTopLeftRadius, shadow: /rgb\(|rgba\((?!0, 0, 0, 0\))/.test(style.boxShadow) }
    })
  // Lines instead of cards: the question text stands on the page itself.
  const title = await surface(page.locator("main textarea").first().locator("../.."))
  expect(title).toEqual({ radius: "0px", shadow: false })
  await shoot(page, `cards-${type}-1366x768`)
  expect(await surface(typeCard(page))).toEqual(title)
  // The media line of a picture question is part of the card of its zones.
  if (type === "vokabelliste" || type === "drop-pin") return
  const media = page.getByTestId("question-media-card")
  expect(await surface(media)).toEqual(title)
  // The media line sits flat inside it.
  const inner = media.getByText("Bild, Video oder Ton · freiwillig").locator("../..")
  expect((await surface(inner)).shadow).toBe(false)
  await expect(inner).toHaveCSS("border-top-width", "0px")
  await expect(inner).toHaveCSS("padding-top", "0px")
}
