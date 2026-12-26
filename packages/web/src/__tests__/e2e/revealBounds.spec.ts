// Browser checks without a server. Set STAGE_SHOTS_DIR to keep the CSS-pixel screenshots.
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import de from "../../locales/de/game.json" with { type: "json" }
import es from "../../locales/es/game.json" with { type: "json" }
import fr from "../../locales/fr/game.json" with { type: "json" }

const src = fileURLToPath(new URL("../../", import.meta.url))
const entry = "reveal-fixture"
const socket = "reveal-socket"
const fixture = { js: "", css: "" }

test.use({ contextOptions: { reducedMotion: "reduce" } })

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: join(src, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": socket,
        "@razzoozle/web": src.replace(/\/$/, ""),
        "@razzoozle/common": join(src, "../../common/src"),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry || id === socket) return `\0${id}`
        },
        load(id) {
          if (id === `\0${socket}`) return `
            export const useEvent = () => {}
            export const useClockSync = useEvent
            export const socketClient = { connected: true, on: useEvent, off: useEvent, emit: useEvent }
            export const getClientId = () => "player"
            export const useSocket = () => ({ socket: socketClient, isConnected: true, clientId: "player" })
          `
          if (id !== `\0${entry}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement as h } from "react"
            import { createRoot } from "react-dom/client"
            import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
            import Result from "@razzoozle/web/features/game/components/states/Result"
            import Responses from "@razzoozle/web/features/game/components/states/Responses"
            import Answers from "@razzoozle/web/features/game/components/states/Answers"
            import SoloFinishedScreen from "@razzoozle/web/features/game/components/solo/SoloFinishedScreen"
            import SubmitPage from "@razzoozle/web/features/submission/SubmitPage/SubmitPage"
            import QuestionPreview from "@razzoozle/web/features/quizz/components/QuestionPreview"
            import { useDisplayTypeScale } from "@razzoozle/web/features/game/hooks/useDisplayTypeScale"
            import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
            import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
            import i18n from "@razzoozle/web/i18n"

            function Kiosk({ children }) {
              useDisplayTypeScale()
              return h("div", { className: "display-kiosk cream-field relative h-dvh w-dvw overflow-hidden" },
                h("div", { className: "display-stage h-full w-full" }, children))
            }

            const root = createRoot(document.getElementById("root"))
            useManagerStore.setState({ gameId: "game-1", inviteCode: "123456", players: [] })
            usePlayerStore.setState({ gameId: "game-1", player: { username: "Lena", points: 0 } })
            useQuestionStore.setState({ questionStates: { current: 1, total: 6 } })
            window.showReveal = async ({ status, data, beamer, lang, presenter }) => {
              await i18n.changeLanguage(lang)
              await i18n.loadNamespaces(["quizz", "manager", "display"])
              if (status === "preview") return root.render(h(QuestionPreview, { question: data }))
              if (status === "submit") return root.render(h(SubmitPage))
              if (status === "solo") return root.render(h(SoloFinishedScreen, {
                subject: "Hauptstädte", leaderboard: [], playerName: "Lena", totalPoints: 100, onReplay: () => {},
              }))
              const manager = status === "SHOW_RESPONSES" || presenter
              useAnswerStore.getState().setSubmittedChunks(data.submittedChunks)
              const content = h(status === "SHOW_RESPONSES" ? Responses : status === "SELECT_ANSWER" ? Answers : Result, { data, audience: "player" })
              const stage = h(GameWrapper, {
                key: status + data.type, statusName: status,
                manager, controls: !beamer, managerKioskFullBleed: beamer, onNext: () => {},
              }, content)
              root.render(beamer ? h(Kiosk, null, stage) : stage)
            }
          `
        },
      },
    ],
    build: {
      write: false, assetsInlineLimit: Infinity, target: ["chrome100", "ios16.0"],
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a single bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

test.beforeEach(async ({ page }) => {
  const url = "https://reveal.invalid/"
  await page.route("**/*", (route) => route.request().url() === url
    ? route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="de"><meta name="viewport" content="width=device-width"><body><div id="root"></div></body></html>' })
    : route.abort())
  await page.goto(url)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "showReveal" in window)
})

async function show(page: Page, status: string, data: object, beamer = false, lang = "de", presenter = false) {
  await page.evaluate((options) =>
    (window as unknown as { showReveal: (_: unknown) => Promise<void> }).showReveal(options),
  { status, data, beamer, lang, presenter })
}

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const dir = process.env.STAGE_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`), scale: "css", animations: "disabled" })
}

const responses = { answers: [], solutions: [], responses: {} }
const result = { correct: true, message: "game:correct", points: 100, myPoints: 100, rank: 2, aheadOfMe: "Anna", playerCount: 3 }
const dropPin = {
  imageUrl: "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="400"><rect width="200" height="400" opacity=".05"/><text x="32" y="122" font-size="40">A</text><text x="133" y="313" font-size="36">B</text></svg>',
  ),
  hotspotSpace: "image",
  hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, { x: 0.65, y: 0.7, w: 0.2, h: 0.1 }],
}

test.describe("stage answer phase", () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  for (const beamer of [true, false]) {
    test(`answer controls stay readable and cannot take focus on ${beamer ? "beamer" : "host"}`, async ({ page }) => {
      for (const { type, fields, label } of [
        { type: "choice", fields: { answers: ["[Saturn](https://example.invalid/)", "Erde"] }, label: "Saturn" },
        { type: "multiple-select", fields: { answers: ["Saturn", "Erde"] }, label: "Saturn" },
        { type: "sentence-builder", fields: { shuffledChunks: ["Eine", "Antwort"] }, label: "Antwort" },
        { type: "sequencing", fields: { shuffledItems: [{ id: "a", label: "Erstens" }, { id: "b", label: "Zweitens" }] }, label: "Erstens" },
        { type: "wortarten", fields: { tokens: ["Heute"], posSet: ["Adverb"] }, label: "Heute" },
        { type: "fill-blank", fields: { segments: ["Am ", "!"], slotOptions: [["Montag", "Dienstag"]] }, label: "Am" },
        { type: "matching", fields: { matchItems: [{ label: "Schweiz", options: ["Bern", "Paris"] }] }, label: "Schweiz" },
      ]) {
        await show(page, "SELECT_ANSWER", { type, question: "Welche Antwort passt?", time: 30, cooldown: 30, ...fields }, beamer, "de", true)
        const text = page.getByText(label, { exact: true }).first()
        await expect(text, type).toBeInViewport()
        const control = type === "fill-blank" || type === "matching"
          ? page.getByTestId("slot-select-0")
          : text.locator("xpath=ancestor-or-self::button")
        await expect(control, type).toBeVisible()
        await expect.soft(control, type).toBeDisabled({ timeout: 600 })
        await control.evaluate(node => (node as HTMLElement).focus())
        await expect.soft(control, type).not.toBeFocused({ timeout: 600 })
        if (type === "wortarten" || type === "matching" || type === "fill-blank") {
          await expect(control, type).toHaveCSS("background-color", "rgb(255, 255, 255)")
        }
        if (type === "choice" || type === "multiple-select") {
          if (type === "choice") await expect.soft(page.getByRole("link", { name: label })).toHaveCount(0, { timeout: 600 })
          const tile = text.locator("xpath=ancestor::*[contains(@class, 'bg-answer-1')]")
          await expect(tile).toBeVisible()
          await expect(tile).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
          const { x, y, width, height } = (await text.boundingBox())!
          await page.mouse.click(x + width / 2, y + height / 2)
          await expect(control).toHaveAttribute("aria-pressed", "false")
        }
      }
    })
  }
})

for (const [width, height] of [[1280, 720], [1366, 768], [1920, 1080], [3840, 2160], [390, 844]]) {
  test.describe(`${width}x${height} polish`, () => {
    test.use({ viewport: { width, height } })

    for (const lang of ["de", "fr"]) {
      test(`reveal screenshots in ${lang}`, async ({ page }) => {
        const player = width === 390
        const name = `pb2-${lang}`
        const strings = lang === "fr" ? fr : de
        const chunks = lang === "fr" ? ["Le petit chien", "aboie devant la maison."] : ["Der kleine Hund", "bellt vor dem Haus."]
        if (player) {
          await show(page, "SHOW_RESULT", { ...result, type: "sentence-builder", correctChunks: chunks }, false, lang)
          await expect(page.getByText(chunks[1], { exact: true })).toBeInViewport()
          const title = page.getByText(strings.sentenceBuilder.correctSentence, { exact: true })
          await expect(title.locator("../../..")).toHaveCSS("opacity", "1")
          await shot(page, `${name}-chips`)
          return
        }

        const choice = {
          ...responses, solutions: [1], responses: { 0: 2, 1: 21, 2: 1, 3: 1 }, type: "choice",
          question: lang === "fr" ? "Quelle planète est entourée d’anneaux très visibles ?" : "Welcher Planet hat auffällige Ringe?",
          answers: ["Mars", "Saturn", "Neptun", "Jupiter"],
        }
        await show(page, "SELECT_ANSWER", { ...choice, time: 30, cooldown: 30 }, true, lang, true)
        if (width === 3840) {
          await expect.poll(() => page.locator("html").evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(32)
        }
        await expect(page.getByText("Saturn", { exact: true })).toBeInViewport({ ratio: 1 })
        await shot(page, `${name}-answer`)
        await show(page, "SHOW_RESPONSES", choice, true, lang)
        await expect(page.getByText("Saturn", { exact: true })).toBeInViewport({ ratio: 1 })
        const correctBar = page.getByTestId("distribution-bar-1")
        const wrongBar = page.getByTestId("distribution-bar-0")
        const correctLabel = strings.reveal.correctAnswer
        await expect(correctBar.locator("..").getByRole("img", { name: correctLabel })).toBeVisible()
        await expect(correctBar).toHaveCSS("opacity", "1")
        await expect(wrongBar).toHaveCSS("opacity", "0.55")
        await expect(correctBar.locator("..")).toHaveCSS("opacity", "1")
        const correctTile = page.getByText("Saturn", { exact: true }).locator("xpath=ancestor::div[contains(@class, 'bg-state-correct')]")
        const wrongTile = page.getByText("Mars", { exact: true }).locator("xpath=ancestor::div[contains(@class, 'bg-surface-3')]")
        await expect(correctTile.getByText("B", { exact: true })).toBeVisible()
        await expect(correctTile.locator(".lucide-check")).toBeVisible()
        await expect(correctTile.locator("..")).toHaveCSS("opacity", "1")
        await expect(wrongTile.getByText("A", { exact: true })).toBeVisible()
        await expect(wrongTile.locator(".lucide-x")).toBeVisible()
        await shot(page, `${name}-choice`)
        await show(page, "SHOW_RESPONSES", {
          ...responses, type: "wortarten", question: lang === "fr" ? "À quelles classes grammaticales appartiennent les mots de cette phrase ?" : "Welche Wortarten kommen in diesem Satz vor?",
          correctTokenPos: [{ token: chunks[0], pos: "Nomen" }, { token: chunks[1], pos: "Verb" }],
        }, true, lang)
        const title = page.getByText(correctLabel, { exact: true })
        await expect(title.locator("..").locator(".lucide-check")).toBeVisible()
        await expect(title).toBeInViewport({ ratio: 1 })
        await expect(page.getByText(chunks[1], { exact: true })).toBeInViewport({ ratio: 1 })
        await shot(page, `${name}-words`)

        for (const { type, solution, heading } of [
          { type: "sentence-builder", solution: { correctChunks: chunks }, heading: strings.sentenceBuilder.correctSentence },
          { type: "fill-blank", solution: { correctOptions: chunks }, heading: strings.fillBlank.correctAnswers },
        ]) {
          const question = lang === "fr" ? "Comment la phrase se termine-t-elle ?" : "Wie endet der Satz?"
          await show(page, "SHOW_RESPONSES", { ...responses, ...solution, question, type }, true, lang)
          const title = page.getByText(heading, { exact: true })
          await expect(title.locator("..").locator(".lucide-check")).toBeInViewport({ ratio: 1 })
          await expect(title.locator("../../..")).toHaveCSS("opacity", "1")
          await expect(page.getByText(chunks[1], { exact: true })).toBeInViewport({ ratio: 1 })
          await shot(page, `${name}-${type}`)
        }
      })
    }
  })
}

async function checkMap(page: Page, player: boolean) {
  const map = page.getByTestId("drop-pin-reveal")
  const first = page.getByTestId("drop-pin-reveal-zone-0")
  await expect(page.getByTestId("drop-pin-reveal-zone-1")).toBeInViewport()
  const original = await first.evaluate(el => getComputedStyle(el).borderTopColor)
  await page.evaluate(() => document.documentElement.style.setProperty("--state-correct", "var(--color-primary)"))
  const themed = await first.evaluate(el => getComputedStyle(el).borderTopColor)
  expect(themed).not.toBe(original)
  await expect(first.locator("span")).toHaveCSS("background-color", themed)
  await expect(first.locator("span")).toHaveCSS("opacity", "0.2")
  await page.evaluate(() => document.documentElement.style.removeProperty("--state-correct"))
  const image = await map.locator("img").boundingBox()
  const zone = await first.boundingBox()
  if (!zone || !image) throw new Error("Missing target or image")
  // The 1:2 portrait fills the height of the 16:9 frame.
  const width = image.height / 2
  const left = image.x + (image.width - width) / 2
  expect(Math.abs(zone.x - left - width * 0.1)).toBeLessThanOrEqual(2)
  expect(Math.abs(zone.y - image.y - image.height * 0.2)).toBeLessThanOrEqual(2)
  expect(Math.abs(zone.width - width * 0.3)).toBeLessThanOrEqual(2)
  expect(Math.abs(zone.height - image.height * 0.4)).toBeLessThanOrEqual(2)
  const pin = page.getByTestId("drop-pin-reveal-pin")
  if (player) {
    const point = await pin.boundingBox()
    if (!point) throw new Error("Missing player pin")
    expect(Math.abs(point.x + point.width / 2 - left - width * 0.25)).toBeLessThanOrEqual(2)
    expect(Math.abs(point.y + point.height / 2 - image.y - image.height * 0.45)).toBeLessThanOrEqual(2)
  } else await expect(pin).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText("zone(s)")
  expect.soft(await map.textContent()).toContain("2 Zonen")
}

const phones = [[375, 667, 2], [390, 844, 3], [440, 956, 3]]
for (const [width, height, dpr] of [...phones, [820, 1180, 1], [1366, 768, 1], [1920, 1080, 1]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: dpr })

    if (width === 375) {
      test("a place that needs two lines stays centred", async ({ page }) => {
        await show(page, "SHOW_RESULT", { ...result, aheadOfMe: "Alexandra Magdalena" })
        const lines = await page.getByText("Alexandra Magdalena").evaluate((place) => {
          const range = document.createRange()
          range.selectNodeContents(place)
          const rows = new Map<number, { left: number; right: number }>()
          for (const { top, left, right } of range.getClientRects()) {
            const row = rows.get(Math.round(top))
            rows.set(Math.round(top), { left: Math.min(left, row?.left ?? left), right: Math.max(right, row?.right ?? right) })
          }
          return [...rows.values()].map(({ left, right }) => (left + right) / 2)
        })
        expect(lines).toHaveLength(2)
        for (const centre of lines) expect(Math.abs(centre - width / 2)).toBeLessThanOrEqual(4)
      })

      for (const hotspotSpace of ["image", "frame"]) {
        test(`drop-pin preview recovers from a broken ${hotspotSpace}-space image`, async ({ page }) => {
          const question = { type: "drop-pin", hotspotSpace }
          const image = page.locator("[data-pin-space] img")
          await show(page, "preview", { ...question, media: { type: "image", url: "data:image/png;base64,AA==" } })
          await expect(image).toHaveCSS("display", "none")
          await show(page, "preview", { ...question, media: { type: "image", url: dropPin.imageUrl } })
          await expect(image).toBeVisible()
          await expect(image).toHaveJSProperty("naturalWidth", 200)
        })
      }
    }

    test("presenter reveals zones, word pairs and confidence", async ({ page }) => {
      const beamer = width >= 1366 || width === 375
      await show(page, "SHOW_RESPONSES", { ...responses, question: "Wo ist A oder B?", type: "drop-pin", dropPin }, beamer)
      await checkMap(page, false)
      await shot(page, "zones")

      await show(page, "SHOW_RESPONSES", {
        ...responses, question: "Welche Wortarten sind das?", type: "wortarten",
        correctAnswer: "Artikel, Nomen, Verb, Adverb",
        correctTokenPos: [
          { token: "Der", pos: "Artikel" }, { token: "Hund", pos: "Nomen" },
          { token: "bellt", pos: "Verb" }, { token: "heute", pos: "Adverb" },
        ],
      }, beamer)
      const word = page.getByText("Hund", { exact: true })
      await expect(word).toBeInViewport()
      const pos = word.locator("..").getByText("Nomen")
      await expect(pos).toBeInViewport()
      if (width >= 1366) {
        for (const item of [word, pos]) {
          expect(await item.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(28)
        }
      }
      await shot(page, "words")

      await show(page, "SHOW_RESPONSES", { ...responses, type: "confidence", question: de.confidence.prompt, responses: { 0: 3, 1: 1 } }, beamer)
      await expect(page.getByText(de.confidence.low, { exact: true })).toBeInViewport()
      await expect(page.getByTestId("responses-view").getByText("0", { exact: true })).toHaveCSS("opacity", "1")
      await shot(page, "confidence")
    })

    if (width === 1366) {
      const longPairs = [
        "Donaudampfschifffahrtsgesellschaft", "Rindfleischetikettierungsüberwachungsaufgaben",
        "Verkehrsinfrastrukturfinanzierung", "Geschwindigkeitsbegrenzungsschild",
        "Kraftfahrzeughaftpflichtversicherung", "Wohngebäudeversicherungspolice",
        "Wasseraufbereitungsanlagenüberwachung", "Lebensmittelunverträglichkeitsprüfung",
        "Elektrizitätsversorgungsunternehmen", "Telekommunikationsdienstleistungen",
        "Kindertagesstättenverwaltung", "Schulbibliotheksbenutzungsordnung",
        "Binnenschifffahrtsverkehrsregelung", "Photovoltaikanlagenbetreiber",
        "Stromnetzanschlussbedingungen", "Rettungshubschrauberlandeplatz",
        "Krankenhausfinanzierungsgesetz", "Straßenverkehrszulassungsordnung",
        "Lebensmittelkennzeichnungsverordnung", "Wasserschutzgebietsverordnung",
      ].map(token => ({ token, pos: "Substantiv" }))
      const shortPairs = [
        { token: "Der", pos: "Artikel" },
        { token: "kleine", pos: "Adjektiv" },
        { token: "braune", pos: "Adjektiv" },
        { token: "Hund", pos: "Nomen" },
        { token: "läuft", pos: "Verb" },
        { token: "heute", pos: "Adverb" },
        { token: "sehr", pos: "Adverb" },
        { token: "schnell", pos: "Adjektiv" },
        { token: "über", pos: "Präposition" },
        { token: "die", pos: "Artikel" },
        { token: "weite", pos: "Adjektiv" },
        { token: "grüne", pos: "Adjektiv" },
        { token: "Wiese", pos: "Nomen" },
        { token: "und", pos: "Konjunktion" },
        { token: "bellt", pos: "Verb" },
        { token: "laut", pos: "Adverb" },
        { token: "vor", pos: "Präposition" },
        { token: "dem", pos: "Artikel" },
        { token: "alten", pos: "Adjektiv" },
        { token: "Tor", pos: "Nomen" },
      ]
      const mediumPairs = [
        "Verkehrsteilnehmer", "Fussgängerstreifen", "Lastwagenchauffeur",
        "Geschwindigkeitslimite", "Verkehrskontrolle", "Blinkersignal", "Spurwechsel",
      ].map(token => ({ token, pos: "Substantiv" }))
      const mixedPairs = [...shortPairs, ...shortPairs.slice(0, 19), { token: "Geschwindigkeitsbegrenzung", pos: "Nomen" }]

      for (const { pairs, name, minFont, columns, grid, lang = "de" } of [
        { pairs: longPairs.slice(0, 7), name: "7 long", minFont: 24, columns: 2, grid: true },
        { pairs: longPairs.slice(0, 16), name: "16 long", minFont: 24, columns: 2, grid: true },
        { pairs: longPairs, name: "20 long", minFont: 20, columns: 2, grid: true },
        { pairs: longPairs.slice(0, 19).map(({ token }) => ({ token, pos: "Nomen" })), name: "19 translated", minFont: 20, columns: 2, grid: true, lang: "es" },
        { pairs: shortPairs.slice(0, 13), name: "13 short", minFont: 36, columns: 3 },
        { pairs: mediumPairs, name: "7 medium", minFont: 36, columns: 2 },
        { pairs: shortPairs, name: "20 short", minFont: 30, columns: 3 },
        { pairs: mixedPairs, name: "40 mixed", minFont: 30, columns: 3 },
      ]) {
        for (const beamer of [true, false]) {
          test(`wortarten fits ${name} pairs on ${beamer ? "beamer" : "host"}`, async ({ page }) => {
            const question = grid
              ? "Welche Wortarten gehören zu diesen langen zusammengesetzten Wörtern?"
              : "Welche Wortarten gehören zu diesem langen Satz?"
            await show(page, "SHOW_RESPONSES", {
              ...responses, question, type: "wortarten", correctTokenPos: pairs,
            }, beamer, lang)
            const heading = page.getByRole("heading", { name: question })
            const title = page.getByText((lang === "es" ? es : de).reveal.correctAnswer, { exact: true })
            const header = title.locator("..")
            const card = header.locator("..")
            await expect(title).toBeVisible()
            await page.evaluate(() => document.fonts.ready)
            await expect(heading).toBeInViewport({ ratio: 1 })
            await expect(card).toBeInViewport({ ratio: 1 })
            if (!beamer) {
              const toolbar = (await page.getByTestId("presenter-toolbar").boundingBox())!
              expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height)
            }

            const layout = header.locator("xpath=following-sibling::div")
            await expect(layout).toHaveCSS("display", grid ? "grid" : "flex")
            const rendered = await layout.locator(":scope > div").evaluateAll(items => items.map(item => {
              const { y } = item.getBoundingClientRect()
              const [word, , pos] = Array.from(item.children)
              const font = Math.min(parseFloat(getComputedStyle(word).fontSize), parseFloat(getComputedStyle(pos).fontSize))
              return { y, font, token: word.textContent, pos: pos.textContent }
            }))
            const expected = lang === "es" ? pairs.map(({ token }) => ({ token, pos: "Sustantivo" })) : pairs
            expect(rendered.map(({ token, pos }) => ({ token, pos }))).toEqual(expected)
            expect(Math.min(...rendered.map(({ font }) => font))).toBeGreaterThanOrEqual(minFont)
            const rows = new Map<number, number>()
            for (const { y } of rendered) rows.set(y, (rows.get(y) ?? 0) + 1)
            const widestRow = Math.max(...rows.values())
            if (grid) expect(widestRow).toBe(columns)
            else expect(widestRow).toBeGreaterThanOrEqual(columns)
            expect(await card.evaluate(el => el.scrollHeight === el.clientHeight && el.scrollWidth === el.clientWidth)).toBe(true)
          })
        }
      }
    }

    if (width > 820) return

    if (width < 820) {
      test("player sees rank and three rewards above the footer without scrolling", async ({ page }) => {
        const chunks = ["Der Hund", "spielt", "im tiefen", "Schnee."]
        await show(page, "SHOW_RESULT", {
          ...result, type: "sentence-builder", correctChunks: chunks, submittedChunks: chunks,
          achievements: ["first_correct", "speed_demon", "sharpshooter"],
        })
        await expect(page.getByText("Der Hund", { exact: true })).toHaveCount(1)
        await expect(page.getByText("Du bist auf dem 2. Platz, hinter Anna")).toBeInViewport({ ratio: 1 })
        const rewards = page.getByTestId("answer-result").getByRole("listitem")
        await expect(rewards).toHaveCount(3)
        const footer = (await page.getByTestId("player-footer").boundingBox())!
        for (const reward of await rewards.all()) {
          await expect(reward).toBeInViewport({ ratio: 1 })
          const box = (await reward.boundingBox())!
          expect(box.y + box.height).toBeLessThanOrEqual(footer.y)
        }
      })
    }

    test("player sees the pin and centered solution chips", async ({ page }) => {
      await show(page, "SHOW_RESULT", { ...result, type: "drop-pin", dropPin: { ...dropPin, playerPin: { x: 0.25, y: 0.45 } } })
      await checkMap(page, true)
      await expect(page.getByText("Du bist auf dem 2. Platz, hinter Anna")).toBeInViewport({ ratio: 1 })
      await shot(page, "pin")
      await show(page, "SHOW_RESULT", { ...result, type: "sentence-builder", correctChunks: ["Der", "Hund", "bellt."] })
      const chip = page.getByText("Hund", { exact: true })
      await expect(chip).toBeInViewport()
      await shot(page, "chips")
      const { offset, fill, expected } = await chip.evaluate(el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const text = range.getBoundingClientRect()
        const box = el.getBoundingClientRect()
        const probe = document.createElement("div")
        probe.style.backgroundColor = "var(--state-correct)"
        el.append(probe)
        const expected = getComputedStyle(probe).backgroundColor
        probe.remove()
        return { offset: (text.top + text.bottom - box.top - box.bottom) / 2, fill: getComputedStyle(el).backgroundColor, expected }
      })
      expect.soft(Math.abs(offset)).toBeLessThanOrEqual(2)
      expect(fill).toBe(expected)
    })

    test("matching, empty leaderboard and missing name", async ({ page }) => {
      await show(page, "SELECT_ANSWER", {
        question: "Ordne die Hauptstädte zu.", type: "matching", time: 30, cooldown: 30,
        matchItems: ["Schweiz", "Frankreich"].map(label => ({ label, options: ["Bern", "Paris"] })),
      })
      await expect(page.getByText(de.matching.fillAllSlots)).toBeInViewport()
      await shot(page, "matching")
      await show(page, "solo", {})
      await expect(page.getByText(de.solo.noScores, { exact: true })).toBeInViewport()
      await expect(page.getByTestId("solo-finished-score")).toContainText("100")
      await expect(page.getByTestId("solo-finished-score").locator("..")).toHaveCSS("opacity", "1")
      await shot(page, "empty")
      const lang = width === 390 ? "fr" : "de"
      await show(page, "submit", {}, false, lang)
      await page.getByRole("button", { name: lang === "fr" ? "Envoyer la question" : "Frage einreichen" }).click()
      await expect(page.getByRole("alert")).toBeInViewport()
      await shot(page, "name")
    })
  })
}

test.describe("360x640 phone", () => {
  test.use({ viewport: { width: 360, height: 640 } })

  test("marks each part of the answer with an icon, on one line and inside the screen", async ({ page }) => {
    const partial = { ...result, correct: false, partial: true, message: "game:wrong", points: 500 }
    const long = "Donaudampfschifffahrtsgesellschaftskapitänsmütze"
    for (const { name, chunks, solution, rows } of [
      { name: "blanks", chunks: ["Frankreich und Italien", "im Winterschlaf", "Eichhörnchen"], solution: { correctOptions: ["Frankreich und Italien", "im Sommer", "Eichhörnchen"] }, rows: 1 },
      { name: "sentence", chunks: ["Der kleine Hund", "bellt laut", "vor dem Haus."], solution: { correctChunks: ["Der kleine Hund", "vor dem Haus.", "bellt laut"] }, rows: 1 },
      { name: "order", chunks: ["b", "a"], solution: { correctOrder: ["a", "b"], items: [{ id: "a", label: "Der Samen keimt in der Erde" }, { id: "b", label: "Die Blume blüht" }] }, rows: 1 },
      { name: "long", chunks: [long, "kurz"], solution: { correctOptions: [long, "lang"] }, rows: 2 },
    ]) {
      await show(page, "SHOW_RESULT", { ...partial, type: name, ...solution, submittedChunks: chunks })
      const chips = page.locator("[data-testid=answer-result] span:has(> .sr-only)")
      await expect(chips).toHaveCount(chunks.length)
      for (const chip of await chips.all()) {
        await expect(chip.locator(".lucide-check, .lucide-x")).toBeVisible()
        const box = await chip.evaluate((el) => {
          const text = el.querySelector("span:not(.sr-only)")!
          return {
            left: el.getBoundingClientRect().left,
            right: el.getBoundingClientRect().right,
            clipped: text.scrollWidth > text.clientWidth + 1,
            lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)),
          }
        })
        expect(box.left, name).toBeGreaterThanOrEqual(0)
        expect(box.right, name).toBeLessThanOrEqual(360)
        expect(box.clipped, name).toBe(false)
        expect(box.lines, name).toBeLessThanOrEqual(rows)
      }
      await shot(page, `rga-${name}`)
    }
  })

  test("number field keeps room for the sign button", async ({ page }) => {
    await show(page, "SELECT_ANSWER", { question: "3 − 7 = ?", type: "mathematik", time: 30, cooldown: 30 })
    const field = page.getByTestId("mathematik-input")
    const sign = page.getByRole("button", { name: de.mathematik.toggleSign })
    const { width, height } = (await sign.boundingBox())!
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    await field.fill("4")
    await sign.click()
    await expect(field).toHaveValue("-4")
    await expect(field).toBeFocused()
    await shot(page, "rga-sign")
  })

  test("the next lesson slide starts at its top with the focus on it", async ({ page }) => {
    const slide = "Ein langer Satz über Tiere im Winter. ".repeat(30)
    await show(page, "SELECT_ANSWER", { question: "Winter", type: "micro-lesson", time: 60, cooldown: 60, answers: [`Eins. ${slide}`, `Zwei. ${slide}`] })
    await page.getByTestId("microlesson-slide-s1").evaluate((el) => el.scrollIntoView({ block: "end" }))
    const counter = page.getByText("Abschnitt", { exact: false }).first()
    await expect(counter).not.toBeInViewport()
    await page.getByTestId("microlesson-next").click()
    await expect(page.getByTestId("microlesson-slide-s2")).toBeFocused()
    await expect(page.getByText("Abschnitt 2 von 2")).toBeInViewport({ ratio: 1 })
    await shot(page, "rga-lesson")
  })
})
